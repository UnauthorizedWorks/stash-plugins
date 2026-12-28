"""Instance-wide card preferences, independent of board revisions and Undo."""
import json


CHOICES = {"style": ("stacked", "split", "flag"), "position": ("tl", "tr", "bl", "br")}
RANGES = {"spacing": (0, 100), "size": (80, 140), "text": (85, 125),
          "angle": (20, 55), "tilt": (0, 20), "opacity": (45, 100)}


def validate(settings):
    if not isinstance(settings, dict):
        raise ValueError("Invalid card settings.")
    for key, value in settings.items():
        if key in CHOICES:
            valid = value in CHOICES[key]
        elif key in RANGES:
            low, high = RANGES[key]
            valid = type(value) is int and low <= value <= high
        else:
            valid = key in ("tier", "rating", "rank") and type(value) is bool
        if not valid:
            raise ValueError("Invalid card setting: " + key)


def preferences(store):
    row = store.one("SELECT rev,settings FROM card_appearance WHERE id=1")
    if row:
        return dict(version=row["rev"], **json.loads(row["settings"]))
    return dict(version=0, defaults={}, overrides={})


def editor(store, args):
    boards, revisions = {}, {}
    for kind, rev, tiers in store.query("SELECT kind,rev,tiers FROM boards"):
        boards[kind] = json.loads(tiers)
        revisions[kind] = rev
    current = preferences(store)
    if args["op"] in ("cardAppearance", "tierSettings"):
        labels = {kind: {} for kind in boards}
        for kind, tier, text in store.query("SELECT kind,tier,label FROM card_labels"):
            labels[kind][tier] = text
        if args["op"] == "tierSettings":
            counts = {kind: {} for kind in boards}
            for kind, tier, count in store.query(
                    "SELECT kind,tier,count(*) FROM active_placements GROUP BY kind,tier"):
                counts[kind][tier] = count
            current.update(counts=counts, revisions=revisions)
        return dict(current, boards=boards, labels=labels)

    if args.get("version") != current["version"]:
        raise ValueError("Settings changed elsewhere. Reopen settings before saving.")
    defaults, overrides, labels = (args.get(k) for k in ("defaults", "overrides", "labels"))
    validate(defaults)
    if not isinstance(overrides, dict) or overrides.keys() - boards.keys():
        raise ValueError("Invalid card types.")
    for fields in overrides.values():
        validate(fields)
    if not isinstance(labels, dict) or labels.keys() != boards.keys():
        raise ValueError("Missing card labels.")
    if args["op"] == "saveTierSettings":
        # Reuse the board editor's destination checks in this same transaction.
        # Label and layout edits alone never advance a board or clear Undo.
        changes = args.get("changes", {})
        if not isinstance(changes, dict) or changes.keys() - boards.keys():
            raise ValueError("Invalid tier changes.")
        for kind, change in changes.items():
            if not isinstance(change, dict) or change.get("rev") != revisions[kind]:
                raise ValueError("This board changed elsewhere. Reopen settings before saving.")
            new = store.configure(kind, boards[kind], change)
            if new != boards[kind]:
                store.save_board(kind, revisions[kind], new, [])
                boards[kind] = new
    rows = []
    for kind, values in labels.items():
        if not isinstance(values, dict) or values.keys() - {t["id"] for t in boards[kind]}:
            raise ValueError("Tiers changed. Reopen settings before saving.")
        for tier, value in values.items():
            if not isinstance(value, str) or len(value) > 120:
                raise ValueError("Use up to 120 characters for a card label.")
            if value.strip():
                rows.append((kind, tier, value.strip()))
    version = current["version"] + 1
    store.query("INSERT OR REPLACE INTO card_appearance VALUES (1,?,?)", version,
                json.dumps(dict(defaults=defaults, overrides=overrides)))
    store.query("DELETE FROM card_labels")
    store.db.executemany("INSERT INTO card_labels VALUES (?,?,?)", rows)
    if args["op"] == "saveTierSettings":
        return editor(store, dict(op="tierSettings"))
    return dict(version=version)


def samples(store, kind):
    # A short prefix lets the preview derive overall ranks after excluding
    # deleted Stash records. Never open a board or draw from its candidate tray.
    tiers = json.loads(store.one("SELECT tiers FROM boards WHERE kind=?", kind)[0])
    items = []
    for tier in tiers:
        items.extend(dict(id=row[0], tier=tier["id"]) for row in store.query(
            "SELECT item FROM active_placements WHERE kind=? AND tier=? ORDER BY pos LIMIT ?",
            kind, tier["id"], 16-len(items)))
        if len(items) == 16:
            break
    return dict(items=items)


def decorate(store, kind, result, matched, last):
    prefs = preferences(store)
    layout = {**prefs["defaults"], **prefs["overrides"].get(kind, {})}
    result.update(appearance=layout, version=prefs["version"])
    if not matched:
        return result
    labels = dict(store.query("SELECT tier,label FROM card_labels WHERE kind=?", kind))
    for group, tier in zip(result["tiers"], matched):
        if tier in labels:
            group["short"] = labels[tier]
    if layout.get("rank"):
        # One ordered prefix for the entire grid, never one query per card.
        result["prefix"] = store.rank_context(kind, last[matched[-1]][1], False)["ids"]
    return result


def verify_ranks(result, kind, conn):
    from rank_snapshot import verified_context
    # Run outside the board lock. Remote libraries use batched API lookups
    # in the browser when the local read-only snapshot isn't available.
    context = verified_context(conn, kind, dict(ids=result["prefix"]))
    if "facts" in context:
        wanted = {key for group in result["tiers"] for key in group["ids"]}
        result["ranks"] = {key: i for i, key in enumerate(context["ids"], 1) if key in wanted}
        del result["prefix"]
