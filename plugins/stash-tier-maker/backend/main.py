"""Tier Maker persistence. Stash owns library records."""
import json
import random
import re
import sqlite3
import threading
import uuid
from pathlib import Path
from typing import NamedTuple

ROOT = Path(__file__).resolve().parents[1]
BATCH = 25
GAP = 1 << 32
COMMON_SORTS = {"o_counter", "play_count", "play_duration", "rating", "created_at"}
SORTS = {
    "scenes": COMMON_SORTS | {"title", "date", "last_played_at"},
    "performers": COMMON_SORTS | {"name", "scenes_count"},
    "studios": {"name", "scenes_count", "performer_count", "child_count", "o_counter", "rating", "created_at"},
}
DEFAULTS = [
    dict(id=name, name=name, color=color, low=low)
    for name, color, low in zip("SABCDF",
        ("#ff8282", "#ffb77a", "#ffe083", "#bdea8a", "#75d9a1", "#83c6fa"),
        (90, 80, 70, 60, 50, 1))
]
SCHEMA = """
CREATE TABLE IF NOT EXISTS boards(kind TEXT PRIMARY KEY, rev INTEGER, tiers TEXT, history TEXT);
CREATE TABLE IF NOT EXISTS card_appearance(id INTEGER PRIMARY KEY, rev INTEGER, settings TEXT);
CREATE TABLE IF NOT EXISTS card_labels(kind TEXT, tier TEXT, label TEXT, PRIMARY KEY(kind,tier));
CREATE TABLE IF NOT EXISTS placements(
 kind TEXT, item TEXT, tier TEXT, pos INTEGER, PRIMARY KEY(kind,item));
CREATE INDEX IF NOT EXISTS ordering ON placements(kind,tier,pos);
CREATE TABLE IF NOT EXISTS inactive_placements(kind TEXT, item TEXT, PRIMARY KEY(kind,item));
CREATE VIEW IF NOT EXISTS active_placements AS
 SELECT p.* FROM placements p WHERE NOT EXISTS (
   SELECT 1 FROM inactive_placements i WHERE i.kind=p.kind AND i.item=p.item);
CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY, kind TEXT, name TEXT, parent TEXT);
CREATE TABLE IF NOT EXISTS views(id TEXT PRIMARY KEY, kind TEXT, name TEXT, filters TEXT, folder TEXT);
CREATE TABLE IF NOT EXISTS sessions(
 kind TEXT, view TEXT, signature TEXT, generation INTEGER, hand TEXT, bag TEXT, deferred TEXT,
 PRIMARY KEY(kind,view));
CREATE TABLE IF NOT EXISTS candidate_orders(
 kind TEXT, view TEXT, ordering TEXT, PRIMARY KEY(kind,view));
CREATE TABLE IF NOT EXISTS skip_history(
 kind TEXT, view TEXT, steps TEXT, PRIMARY KEY(kind,view));
PRAGMA user_version=1;
"""


def encode(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=False)


def need(condition, message):
    if not condition:
        raise ValueError(message)


def name(value):
    need(isinstance(value, str) and 0 < len(value.strip()) <= 120, "Use a name of 1–120 characters.")
    return value.strip()


def item(value):
    value = str(value)
    need(0 < len(value) <= 19 and value[0] != "0" and value.isascii() and value.isdecimal(), "Invalid library ID.")
    return value


def validate_tiers(rows):
    need(isinstance(rows, list) and 1 <= len(rows) <= 100, "Use between 1 and 100 tiers.")
    result, seen, ceiling = [], set(), 101
    for row in rows:
        key, color, low = row["id"], row["color"], row["low"]
        need(re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", key) and key not in seen, "Invalid tier ID.")
        need(re.fullmatch(r"#[a-fA-F0-9]{6}", color), "Invalid tier color.")
        need(type(low) is int and 0 < low < ceiling, "Score cutoffs must decrease from top to bottom.")
        seen.add(key)
        ceiling = low
        result.append(dict(id=key, color=color, low=low, name=name(row["name"])))
    need(ceiling == 1, "The lowest tier must start at 0.1.")
    return result


class PlacementCheck(NamedTuple):
    rev: int
    missing: set
    returning: set

    def verify(self, conn, kind):
        from rank_snapshot import verified_context
        result = verified_context(conn, kind, dict(ids=list(self.missing | self.returning)))
        if "facts" not in result:  # Unavailable library or unsupported schema.
            return None
        live = set(result["ids"])
        missing, returning = self.missing - live, self.returning & live
        if missing or returning:
            return PlacementCheck(self.rev, missing, returning)


class Store:
    def __init__(self, path):
        path.parent.mkdir(parents=True, exist_ok=True)
        self.db = sqlite3.connect(path, timeout=12, check_same_thread=False)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA synchronous=FULL")
        need(self.db.execute("PRAGMA user_version").fetchone()[0] in (0, 1), "Unsupported database version.")
        self.db.executescript(SCHEMA)
        with self.db:
            self.db.execute("BEGIN IMMEDIATE")
            if "parent" not in {row["name"] for row in self.db.execute("PRAGMA table_info(folders)")}:
                self.db.execute("ALTER TABLE folders ADD COLUMN parent TEXT")
            for kind in SORTS:
                self.db.execute("INSERT OR IGNORE INTO boards VALUES (?,0,?,'[]')", (kind, encode(DEFAULTS)))
        self.lock = threading.Lock()

    def query(self, sql, *params):
        return self.db.execute(sql, params)

    def one(self, sql, *params):
        return self.query(sql, *params).fetchone()

    def library(self, a, kind):
        op = a["op"]
        ident = a.get("id")
        if op == "moveItems":
            # The entire selection is moved in the transaction opened by request().
            target = self.folder(a, kind)
            folders, views = a.get("folders", []), a.get("views", [])
            need(isinstance(folders, list) and isinstance(views, list) and (folders or views), "Empty selection.")
            parents = dict(self.query("SELECT id,parent FROM folders WHERE kind=?", kind))
            moving = set(folders)
            need(moving.issubset(parents), "Unknown folder.")
            ancestor = target
            while ancestor:
                need(ancestor not in moving, "Cannot move a folder inside itself.")
                ancestor = parents[ancestor]
            for entry in moving:
                self.query("UPDATE folders SET parent=? WHERE id=?", target, entry)
            for entry in views:
                changed = self.query("UPDATE views SET folder=? WHERE kind=? AND id=?", target, kind, entry)
                need(changed.rowcount, "Unknown tier list.")
        elif op != "library":
            folder = op.endswith("Folder")
            table = "folders" if folder else "views"
            if ident or op not in ("saveView", "saveFolder"):
                need(self.one(f"SELECT 1 FROM {table} WHERE kind=? AND id=?", kind, ident),
                     "This entry no longer exists. Reload the sidebar.")
            if op == "renameView":
                self.query("UPDATE views SET name=? WHERE kind=? AND id=?", name(a["name"]), kind, ident)
            elif op == "moveView":
                self.query("UPDATE views SET folder=? WHERE kind=? AND id=?", self.folder(a, kind), kind, ident)
            elif op.startswith("delete"):
                if folder:
                    parent = self.one("SELECT parent FROM folders WHERE id=?", ident)[0]
                    self.query("UPDATE views SET folder=? WHERE folder=?", parent, ident)
                    self.query("UPDATE folders SET parent=? WHERE parent=?", parent, ident)
                else:
                    self.query("DELETE FROM sessions WHERE view=?", ident)
                    self.query("DELETE FROM candidate_orders WHERE view=?", ident)
                    self.query("DELETE FROM skip_history WHERE view=?", ident)
                self.query(f"DELETE FROM {table} WHERE id=?", ident)
            elif folder:
                if ident:
                    self.query("UPDATE folders SET name=? WHERE id=?", name(a["name"]), ident)
                else:
                    ident = uuid.uuid4().hex
                    self.query("INSERT INTO folders(id,kind,name,parent) VALUES(?,?,?,?)",
                               ident, kind, name(a["name"]), self.folder(a, kind))
            else:
                target = self.folder(a, kind)
                filters = a["filters"]
                need(isinstance(filters, dict) and len(encode(filters)) <= 200000, "Invalid filters.")
                ident = ident or uuid.uuid4().hex
                self.query("INSERT OR REPLACE INTO views VALUES(?,?,?,?,?)",
                           ident, kind, name(a["name"]), encode(filters), target)
                source = a.get("fromView")
                if source and source != ident:
                    if not a.get("id"):
                        self.query("INSERT INTO candidate_orders SELECT kind,?,ordering FROM candidate_orders "
                                   "WHERE kind=? AND view=?", ident, kind, source)
                    old = self.one("SELECT * FROM sessions WHERE kind=? AND view=?", kind, source)
                    if (old and old["signature"] == a.get("signature")
                            and self.order(kind, source) == self.order(kind, ident)):
                        current = self.one("SELECT generation FROM sessions WHERE kind=? AND view=?", kind, ident)
                        self.query("INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?,?,?)", kind, ident,
                                   old["signature"], (current[0] if current else 0)+1,
                                   old["hand"], old["bag"], old["deferred"])
                        self.query("DELETE FROM skip_history WHERE kind=? AND view=?", kind, ident)
                        self.query("INSERT INTO skip_history SELECT kind,?,steps FROM skip_history "
                                   "WHERE kind=? AND view=?", ident, kind, source)
        return dict(id=ident, views=self.saved_views(),
                    orders=dict(self.query("SELECT view,ordering FROM candidate_orders WHERE kind=?", kind)),
                    folders=[dict(r) for r in self.query("SELECT * FROM folders ORDER BY name COLLATE NOCASE")])

    def saved_views(self, kind=None):
        views = [dict(r) for r in self.query(
            "SELECT * FROM views WHERE ? IS NULL OR kind=? ORDER BY name COLLATE NOCASE", kind, kind)]
        for row in views:
            row["filters"] = json.loads(row["filters"])
        return views

    def order(self, kind, view):
        stored = self.one("SELECT ordering FROM candidate_orders WHERE kind=? AND view=?", kind, view)
        return stored[0] if stored else ""

    def skip_steps(self, kind, view, deferred):
        # A slot restores one skipped card in place. A null slot restores a whole hand.
        # Older sessions only have the flat deferred list, so recover those in batches.
        if not deferred:
            return []
        stored = self.one("SELECT steps FROM skip_history WHERE kind=? AND view=?", kind, view)
        valid = set(deferred)
        steps = []
        for slot, ids in (json.loads(stored[0]) if stored else []):
            remaining = [k for k in ids if k in valid]
            if remaining:
                steps.append([slot, remaining])
        if [k for _, group in steps for k in group] != deferred:
            return [[None, deferred[i:i+BATCH]] for i in range(0, len(deferred), BATCH)]
        return steps

    def folder(self, a, kind):
        target = a.get("folder") or None
        if target:
            need(self.one("SELECT 1 FROM folders WHERE id=? AND kind=?", target, kind), "Unknown folder.")
        return target

    def ordered(self, kind, tier, *, include_inactive=False):
        table = "placements" if include_inactive else "active_placements"
        return [r[0] for r in self.query(f"SELECT item FROM {table} WHERE kind=? AND tier=? ORDER BY pos", kind, tier)]

    def layout(self, kind, tiers):
        return dict(tiers=tiers, rows={t["id"]: self.ordered(kind, t["id"]) for t in tiers})

    def card_tiers(self, kind, ids, appearance=False):
        need(isinstance(ids, list) and 1 <= len(ids) <= 500, "Expected 1–500 card IDs.")
        keys = [item(key) for key in ids]
        # Keep the original payload for old clients and avoid a board scan by default.
        markers = ",".join("?" for _ in keys)
        groups, last = {}, {}
        for key, tier, pos in self.query(
                f"SELECT item,tier,pos FROM active_placements WHERE kind=? AND item IN ({markers})", kind, *keys):
            groups.setdefault(tier, []).append(key)
            if tier not in last or pos > last[tier][0]:
                last[tier] = (pos, key)
        tiers = json.loads(self.one("SELECT tiers FROM boards WHERE kind=?", kind)[0]) if groups else []
        matched = [t for t in tiers if t["id"] in groups]
        result = dict(tiers=[dict(name=t["name"], color=t["color"], ids=groups[t["id"]]) for t in matched])
        if appearance:
            from appearance import decorate
            return decorate(self, kind, result, [t["id"] for t in matched], last)
        return result

    def rank_context(self, kind, key, include_lists, preview=False):
        rev, tiers = self.one("SELECT rev,tiers FROM boards WHERE kind=?", kind)
        place = self.one("SELECT tier,pos FROM active_placements WHERE kind=? AND item=?", kind, key)
        tiers = json.loads(tiers)
        ids = []
        result = dict(rev=rev, ids=ids)
        if include_lists:
            result.update(tier=place["tier"] if place else None, tiers=tiers)
        if not place and not (preview and include_lists):
            return result
        # Overall-only requests need just the prefix. List ranks also need
        # later placements to break ties by ranked population.
        for tier in tiers:
            if not include_lists and tier["id"] == place["tier"]:
                ids.extend(r[0] for r in self.query(
                    "SELECT item FROM active_placements WHERE kind=? AND tier=? AND pos<=? ORDER BY pos",
                    kind, place["tier"], place["pos"]))
                break
            ids.extend(self.ordered(kind, tier["id"]))
        if preview and include_lists:
            # The last column entry is the subject, even if it has no placement yet.
            # All earlier entries follow the board with that item lifted out.
            if place:
                ids.remove(key)
            ids.append(key)
        if include_lists:
            result.update(views=self.saved_views(kind),
                          folders=[dict(r) for r in self.query("SELECT * FROM folders WHERE kind=?", kind)])
        return result

    def inactive(self, kind):
        # Start with the small inactive index, even on heavily ranked boards.
        return dict(self.query(
            "SELECT i.item,p.tier FROM inactive_placements i LEFT JOIN placements p USING(kind,item) WHERE i.kind=?",
            kind))

    def snapshot(self, kind, order):
        # Only unfiltered boards can show placements before Stash returns the matches.
        rev, tiers = self.one("SELECT rev,tiers FROM boards WHERE kind=?", kind)
        result = dict(self.layout(kind, json.loads(tiers)), rev=rev, order=order, hand=[])
        session = self.one("SELECT generation,hand FROM sessions WHERE kind=? AND view='all' AND signature='{}'", kind)
        if session:
            # A candidate may have been placed in another view since the last visit.
            ranked = {key for row in result["rows"].values() for key in row}
            ranked.update(key for key, tier in self.inactive(kind).items() if tier in result["rows"])
            result.update(generation=session["generation"],
                          hand=[key for key in json.loads(session["hand"]) if key not in ranked])
        return result

    def position(self, kind, tier, anchor=None, after=False):
        # Keep inactive slots in the physical order, including during rebalancing.
        if not anchor:
            last = self.one("SELECT max(pos) FROM placements WHERE kind=? AND tier=?", kind, tier)[0]
            return (last or 0) + GAP
        for attempt in range(2):
            row = self.one("SELECT pos FROM active_placements WHERE kind=? AND tier=? AND item=?", kind, tier, anchor)
            need(row, "That placement has changed. Reload the board.")
            pos = row[0]
            if after:
                right = self.one("SELECT min(pos) FROM placements WHERE kind=? AND tier=? AND pos>?",
                                 kind, tier, pos)[0]
                left, right = pos, right if right is not None else pos + GAP * 2
            else:
                left = self.one("SELECT max(pos) FROM placements WHERE kind=? AND tier=? AND pos<?",
                                kind, tier, pos)[0]
                left, right = left if left is not None else pos - GAP * 2, pos
            if right - left > 1:
                return (left + right) // 2
            # Repeated drops in the very same gap exhausted its integer space.
            keys = self.ordered(kind, tier, include_inactive=True)
            self.db.executemany("UPDATE placements SET pos=? WHERE kind=? AND item=?",
                                [(i * GAP, kind, key) for i, key in enumerate(keys, 1)])
        raise ValueError("Could not allocate a rank.")

    def previous(self, kind, key):
        row = self.one("SELECT tier,pos FROM active_placements WHERE kind=? AND item=?", kind, key)
        if not row:
            return dict(item=key, tier=None)
        nxt = self.one("SELECT item FROM active_placements WHERE kind=? AND tier=? AND pos>? ORDER BY pos LIMIT 1",
                       kind, row["tier"], row["pos"])
        return dict(item=key, tier=row["tier"], anchor=nxt[0] if nxt else None, after=False)

    def apply_move(self, kind, move, tiers):
        key, tier = move["item"], move["tier"]
        self.query("DELETE FROM inactive_placements WHERE kind=? AND item=?", kind, key)
        self.query("DELETE FROM placements WHERE kind=? AND item=?", kind, key)
        if tier:
            need(tier in {r["id"] for r in tiers}, "Unknown tier.")
            pos = self.position(kind, tier, move.get("anchor"), move.get("after", False))
            self.query("INSERT INTO placements VALUES(?,?,?,?)", kind, key, tier, pos)

    def save_board(self, kind, rev, tiers, history):
        self.query("UPDATE boards SET rev=?,tiers=?,history=? WHERE kind=?",
                   rev + 1, encode(tiers), encode(history[-60:]), kind)
        return rev + 1

    def set_tier(self, kind, a):
        # A detail page has no candidate session. Every view reconciles its
        # own hand, skips and remaining pool the next time it opens.
        rev, tiers, history = self.one("SELECT rev,tiers,history FROM boards WHERE kind=?", kind)
        need(rev == a.get("rev"), "The board changed. Check the current tier and try again.")
        key, target = item(a["item"]), a["tier"]
        tiers = json.loads(tiers)
        need(target is None or any(t["id"] == target for t in tiers), "Unknown tier.")
        guided = a["op"] == "placeAt"
        move = dict(item=key, tier=target)
        if guided:
            need(target is not None and "anchor" in a, "Expected a placement.")
            anchor = a["anchor"]
            move["anchor"] = item(anchor) if anchor is not None else None
            need(move["anchor"] != key, "An item cannot be its own neighbor.")
        previous = self.previous(kind, key)
        if target == previous["tier"] and (not guided or move["anchor"] == previous["anchor"]):
            return dict(rev=rev, tier=target)
        self.apply_move(kind, move, tiers)
        rev = self.save_board(kind, rev, tiers, json.loads(history) + [previous])
        result = dict(rev=rev, tier=target)
        if guided:
            # Report the confirmed active position, even for a move within this tier.
            index, count = self.one(
                "SELECT SUM(pos < (SELECT pos FROM placements WHERE kind=? AND item=?)), COUNT(*) "
                "FROM active_placements WHERE kind=? AND tier=?", kind, key, kind, target)
            result.update(index=index, count=count)
        elif target is not None:
            # The picker appends, so the new size also gives the item's position
            # for the same rating calculation used by Review ratings.
            result["count"] = self.one(
                "SELECT COUNT(*) FROM active_placements WHERE kind=? AND tier=?", kind, target)[0]
        return result

    def configure(self, kind, old, a):
        new = validate_tiers(a["tiers"])
        keep = {t["id"] for t in new}
        for row in old:
            if row["id"] in keep:
                continue
            keys = self.ordered(kind, row["id"], include_inactive=True)
            if keys:
                dest = a.get("destinations", {}).get(row["id"])
                if not dest and not self.ordered(kind, row["id"]):
                    # An empty tier has no destination picker. Keep its unavailable
                    # records dormant unless the original tier also returns.
                    continue
                need(dest in keep, "Select a destination for every populated tier you remove.")
                start = self.position(kind, dest)
                self.db.executemany("UPDATE placements SET tier=?,pos=? WHERE kind=? AND item=?",
                                    [(dest, start+i*GAP, kind, k) for i,k in enumerate(keys)])
        return new

    def placement_check(self, rev, placed, inactive, history, eligible):
        missing = {key for key in placed if key not in eligible and key not in inactive}
        # An unplaced item can still have an inverse that puts it back on the board.
        missing.update(step["item"] for step in history if step["item"] not in eligible)
        returning = {key for key in inactive if key in eligible and key in placed}
        if missing or returning:
            return PlacementCheck(rev, missing, returning)

    def reconcile(self, kind, changes, placed, history):
        missing, returning = changes.missing, changes.returning
        # Inverses point at the old right neighbor. Only replay tiers that lost
        # an anchor, so an unrelated Undo still lands in the original gap.
        for tier in {step["tier"] for step in history if step.get("anchor") in missing}:
            row = self.ordered(kind, tier)
            for step in reversed(history):
                key = step["item"]
                if key in row:
                    row.remove(key)
                if step["tier"] != tier:
                    continue
                anchor = step.get("anchor")
                index = row.index(anchor) if anchor in row else len(row)
                if anchor in missing:
                    step["anchor"] = next((k for k in row[index:] if k not in missing), None)
                row.insert(index, key)
        history[:] = [step for step in history if step["item"] not in missing]
        # Keep the tier and physical position so the same Stash ID can return.
        self.db.executemany("INSERT INTO inactive_placements VALUES(?,?)",
                            [(kind, key) for key in missing & placed])
        self.db.executemany("DELETE FROM inactive_placements WHERE kind=? AND item=?",
                            [(kind, key) for key in returning])

    def request(self, a, conn=None):
        with self.lock, self.db:
            reads = ("cardTiers", "cardAppearance", "tierSettings", "cardSamples", "rankContext", "revision")
            self.db.execute("BEGIN" if a.get("op") in reads else "BEGIN IMMEDIATE")
            result = self.dispatch(a, check=bool(conn))
        if not isinstance(result, PlacementCheck):
            return result

        # Only a mismatch needs Stash. Release both locks for the read and
        # recheck the board revision and session before applying its answer.
        changes = result.verify(conn, a["kind"])
        with self.lock, self.db:
            self.db.execute("BEGIN IMMEDIATE")
            return self.dispatch(a, changes=changes)

    def dispatch(self, a, *, check=False, changes=None):
        if a["op"] in ("cardAppearance", "saveCardAppearance", "tierSettings", "saveTierSettings"):
            from appearance import editor
            return editor(self, a)
        kind, op = a["kind"], a["op"]
        need(isinstance(kind, str) and kind in SORTS, "Unknown board.")
        if op == "cardTiers":
            return self.card_tiers(kind, a.get("ids"), a.get("appearance") is True)
        if op == "cardSamples":
            from appearance import samples
            return samples(self, kind)
        if op == "setTier":
            return self.set_tier(kind, a)
        if op == "rankContext":
            return self.rank_context(kind, item(a["item"]), a.get("includeLists", False), a.get("preview", False))
        if op == "library" and a.get("snapshot") and a.get("view") == "all":
            lib = self.library(a, kind)
            lib["snapshot"] = self.snapshot(kind, lib["orders"].get("all", ""))
            return lib
        if op in ("library", "saveView", "deleteView", "saveFolder", "deleteFolder", "moveView", "moveItems", "renameView"):
            return self.library(a, kind)
        view = a.get("view", "all")
        guided = op == "placeAt" or (op == "move" and a.get("guided"))
        if view not in ("all", "draft"):
            if guided or (op == "open" and a.get("fromRank")):
                # Editing a saved search in another tab doesn't bump the board
                # revision. Check its filters before using that comparison pool.
                saved = self.one("SELECT filters FROM views WHERE kind=? AND id=?", kind, view)
                if not saved or json.loads(saved["filters"]) != json.loads(a.get("signature", "null")):
                    need(not guided, "The tier list changed. Reload before placing.")
                    return dict(staleView=True)
            else:
                need(self.one("SELECT 1 FROM views WHERE kind=? AND id=?", kind, view), "Tier list was removed.")
        if op == "placeAt":
            return self.set_tier(kind, a)
        if op == "revision":
            return dict(self.one("SELECT rev FROM boards WHERE kind=?", kind))
        board = self.one("SELECT * FROM boards WHERE kind=?", kind)
        rev, tiers, history = board["rev"], json.loads(board["tiers"]), json.loads(board["history"])
        draw = op in ("open", "next", "sort", "unskip")
        columns = "*" if draw else "generation,hand,deferred" + (",signature" if guided else "")
        session = self.one(f"SELECT {columns} FROM sessions WHERE kind=? AND view=?", kind, view)
        generation = session["generation"] if session else 0
        if op != "open" or a.get("resume"):
            need(session and rev == a.get("rev") and generation == a.get("generation"),
                 "This board changed in another tab. Reload before continuing.")
        if guided:
            need(session["signature"] == a.get("signature"), "The tier list changed. Reload before placing.")
        hand = json.loads(session["hand"]) if session else []
        deferred = json.loads(session["deferred"]) if session else []
        move = None
        reconciled = False
        if draw:
            order = a.get("order", "")
            need(isinstance(order, str) and (not order or order.removeprefix("-") in SORTS[kind]),
                 "Invalid candidate order.")
            # Applying a filter creates a separate working board. The previous
            # draft may belong to a different saved view with a different sort.
            origin = a.get("orderFrom") if op == "open" and view == "draft" else None
            if origin:
                need(order == self.order(kind, origin), "Source order changed. Reload this tier list.")
            new_order = bool(origin and order != self.order(kind, view))
            if op == "sort" or new_order:
                self.query("INSERT OR REPLACE INTO candidate_orders VALUES(?,?,?)", kind, view, order)
            else:
                need(order == self.order(kind, view), "Candidate order changed. Reload this tier list.")
            signature = a["signature"]
            need(isinstance(signature, str) and len(signature) <= 200000, "Invalid tier list.")
            # Dict order preserves Stash's sort. A shuffled draw only needs a set.
            ids = map(item, a["ids"])
            eligible = dict.fromkeys(ids) if order else set(ids)
            # Dormant slots in existing tiers stay out of the candidate tray
            # until Stash confirms a returning ID. Ignore slots in removed tiers.
            placed = {r[0] for r in self.query("SELECT item FROM placements WHERE kind=?", kind)}
            inactive = self.inactive(kind)
            if inactive:
                tier_ids = {tier["id"] for tier in tiers}
                placed.difference_update(key for key, tier in inactive.items() if tier not in tier_ids)
            if check and op == "open" and view == "all" and signature == "{}":
                pending = self.placement_check(rev, placed, inactive, history, eligible)
                if pending:
                    return pending
            if changes and changes.rev == rev:
                self.reconcile(kind, changes, placed, history)
                hand = [key for key in hand if key not in changes.missing]
                rev = self.save_board(kind, rev, tiers, history)
                reconciled = True
            if order:
                for key in placed:
                    eligible.pop(key, None)
            else:
                eligible.difference_update(placed)
            restart = new_order or not session or session["signature"] != signature
            if restart:
                hand, deferred = [], []
            else:
                hand = [k for k in hand if k in eligible or (op == "open" and not order and k not in placed)]
                deferred = [k for k in deferred if k in eligible]
            steps = self.skip_steps(kind, view, deferred)
            if op == "sort":
                hand = []
            bag = []
            if not order and not restart and op != "sort":
                bag = [k for k in json.loads(session["bag"]) if k in eligible]
            if op == "unskip" and steps:
                slot, restored = steps.pop()
                deferred = deferred[:-len(restored)]
                if slot is None:
                    bag = hand + bag
                    hand = restored
                else:
                    hand.insert(min(slot, BATCH - 1), restored[0])
                    if len(hand) > BATCH:
                        bag.insert(0, hand.pop())
                if order:
                    active = set(hand)
                    hand = [k for k in eligible if k in active]
            if order:
                waiting = set(hand).union(deferred)
                bag = [k for k in eligible if k not in waiting]
            else:
                fresh = list(eligible.difference(hand, bag, deferred))
                random.shuffle(fresh)
                bag.extend(fresh)
            if op == "next" and hand:
                steps.append([None, hand])
                deferred.extend(hand)
                hand = []
            elif op == "next" and not bag:
                bag = list(eligible) if order else deferred
                deferred, steps = [], []
            if not hand and (restart or op in ("next", "sort") or (bag and session["bag"] == "[]")):
                hand, bag = bag[:BATCH], bag[BATCH:]
            contents = (signature, encode(hand), encode(bag), encode(deferred))
            if op == "sort" or restart or contents != tuple(session[k] for k in ("signature", "hand", "bag", "deferred")):
                generation += 1
                self.query("INSERT OR REPLACE INTO sessions VALUES(?,?,?,?,?,?,?)",
                           kind, view, signature, generation, *contents[1:])
        elif op == "skip":
            key = item(a["item"])
            need(key in hand, "Candidate no longer available.")
            steps = self.skip_steps(kind, view, deferred)
            steps.append([hand.index(key), [key]])
            hand.remove(key)
            deferred.append(key)
        elif op in ("move", "undo"):
            if op == "undo":
                need(history, "Nothing to undo.")
                move = history.pop()
            else:
                key = item(a["item"])
                previous = self.previous(kind, key)
                need(previous["tier"] or key in hand, "This candidate is no longer available.")
                move = dict(item=key, tier=a.get("tier"), anchor=a.get("anchor"), after=bool(a.get("after")))
                need(move["tier"] or previous["tier"], "Already unplaced.")
                history.append(previous)
            self.apply_move(kind, move, tiers)
            key = move["item"]
            hand = [k for k in hand if k != key]
            deferred = [k for k in deferred if k != key]
            if not move["tier"] and (op != "undo" or a.get("visible", True)):
                hand.insert(0, key)
        elif op == "configure":
            tiers = self.configure(kind, tiers, a)
            markers = ",".join("?" for _ in tiers)
            removed = self.query(f"DELETE FROM card_labels WHERE kind=? AND tier NOT IN ({markers})",
                                 kind, *(t["id"] for t in tiers))
            if removed.rowcount:
                self.query("UPDATE card_appearance SET rev=rev+1")
            history = []
        else:
            raise ValueError("Unknown Tier Maker operation.")
        if op in ("move", "undo", "configure"):
            rev = self.save_board(kind, rev, tiers, history)
        if op in ("skip", "move", "undo"):
            generation += 1
            self.query("UPDATE sessions SET generation=?,hand=?,deferred=? WHERE kind=? AND view=?",
                       generation, encode(hand), encode(deferred), kind, view)
        result = dict(rev=rev, generation=generation, hand=hand, skipped=len(deferred),
                      undo=history[-1] if history else None, move=move)
        if draw or op == "skip":
            if steps:
                self.query("INSERT INTO skip_history VALUES(?,?,?) ON CONFLICT(kind,view) "
                           "DO UPDATE SET steps=excluded.steps WHERE steps != excluded.steps",
                           kind, view, encode(steps))
            else:
                self.query("DELETE FROM skip_history WHERE kind=? AND view=?", kind, view)
            result["back"] = ("batch" if steps[-1][0] is None else "single") if steps else None
        if draw:
            # Peek without consuming the queue or changing skip history.
            result.update(remaining=len(bag), order=order, upcoming=bag[:BATCH])
        # A resumed snapshot also needs fresh rows when the active order changed.
        if reconciled or op == "configure" or (draw and a.get("include_rows", True)) or (op == "open" and not a.get("resume")):
            result.update(self.layout(kind, tiers))
        return result


_instance = None
_start = threading.Lock()


def run(fragment):
    global _instance
    with _start:
        if _instance is None:
            _instance = Store(ROOT / "data/tier-maker.sqlite3")
    args = fragment["args"]
    result = _instance.request(args, fragment.get("server_connection"))
    if args["op"] == "cardTiers" and "prefix" in result:
        from appearance import verify_ranks
        verify_ranks(result, args["kind"], fragment.get("server_connection"))
    if args["op"] == "rankContext" and args.get("verify") and result["ids"]:
        from rank_snapshot import verified_context
        # Never hold the board lock or its transaction while waiting for Stash.
        kind = args["kind"]
        result = verified_context(fragment.get("server_connection"), kind, result)
        if result["rev"] != _instance.request(dict(op="revision", kind=kind))["rev"]:
            # A concurrent edit invalidated the snapshot. Use the regular live API path.
            return _instance.request(args)
    return result


def shutdown():
    if _instance is not None:
        _instance.db.close()
