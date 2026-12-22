"""Optional read-only projection of ranked IDs from the local Stash library."""
import http.client
import json
import sqlite3
from contextlib import closing
from pathlib import Path


def database_path(conn):
    # Only use Stash's own connection fragment. Never accept a path or URL
    # from plugin arguments, follow a redirect, or retain session credentials.
    host = conn.get("Host")
    if host in ("0.0.0.0", "127.0.0.1", "localhost", "::", "[::]"):
        host = "127.0.0.1"
    elif host in ("::1", "[::1]"):
        host = "::1"
    else:
        return None
    headers = {"Content-Type": "application/json"}
    cookie = conn.get("SessionCookie") or {}
    if cookie.get("Name") and cookie.get("Value"):
        headers["Cookie"] = cookie["Name"] + "=" + cookie["Value"]
    if conn.get("ApiKey"):
        headers["ApiKey"] = conn["ApiKey"]
    client = http.client.HTTPSConnection if conn.get("Scheme") == "https" else http.client.HTTPConnection
    with closing(client(host, int(conn["Port"]), timeout=0.5)) as http_conn:
        query = '{"query":"{configuration{general{databasePath}}}"}'
        http_conn.request("POST", "/graphql", query, headers)
        response = http_conn.getresponse()
        if response.status != 200:
            return None
        path = Path(json.load(response)["data"]["configuration"]["general"]["databasePath"])
        return path if path.is_absolute() and path.is_file() else None


# Fixed SQL only. Return IDs and flags, never library names or media paths.
# Play and O counters are presence checks. Exact comparisons stay with Stash.
SCENE = {
    "studios": "s.studio_id",
    "performers": "(SELECT group_concat(performer_id) FROM performers_scenes WHERE scene_id=s.id)",
    "tags": "(SELECT group_concat(tag_id) FROM scenes_tags WHERE scene_id=s.id)",
    "play_count": "EXISTS(SELECT 1 FROM scenes_view_dates WHERE scene_id=s.id)",
    "o_counter": "EXISTS(SELECT 1 FROM scenes_o_dates WHERE scene_id=s.id)",
}
PERFORMER = {
    "gender": "s.gender",
    "tags": "(SELECT group_concat(tag_id) FROM performers_tags WHERE performer_id=s.id)",
    "studios": """(SELECT group_concat(studio_id) FROM (
        SELECT v.studio_id FROM performers_scenes p JOIN scenes v ON v.id=p.scene_id
        WHERE p.performer_id=s.id UNION
        SELECT i.studio_id FROM performers_images p JOIN images i ON i.id=p.image_id
        WHERE p.performer_id=s.id UNION
        SELECT g.studio_id FROM performers_galleries p JOIN galleries g ON g.id=p.gallery_id
        WHERE p.performer_id=s.id))""",
    "filter_favorites": "s.favorite",
    "play_count": """EXISTS(SELECT 1 FROM performers_scenes p JOIN scenes_view_dates v
                     ON v.scene_id=p.scene_id WHERE p.performer_id=s.id)""",
    "o_counter": """EXISTS(SELECT 1 FROM performers_scenes p JOIN scenes_o_dates o
                    ON o.scene_id=p.scene_id WHERE p.performer_id=s.id)
                    OR EXISTS(SELECT 1 FROM performers_images p JOIN images i
                    ON i.id=p.image_id WHERE p.performer_id=s.id AND i.o_counter>0)""",
}
STUDIO = {
    "parents": "s.parent_id",
    "tags": "(SELECT group_concat(tag_id) FROM studios_tags WHERE studio_id=s.id)",
    "favorite": "s.favorite",
    "organized": "s.organized",
    "scene_count": "(SELECT count(*) FROM scenes WHERE studio_id=s.id)",
}
COLUMNS = {"scenes": SCENE, "performers": PERFORMER, "studios": STUDIO}


def projection(kind, views):
    fields = set()
    for view in views:
        f = view["filters"]
        for field in ("performer", "studio", "tag"):
            if f.get(field + "s") or f.get(field + "_exclude"):
                fields.add(field + "s")
        for key, field in (("genders", "gender"), ("o", "o_counter"), ("played", "play_count"),
                           ("rating", "rating100")):
            if f.get(key):
                fields.add(field)
        fields.update(rule["field"] for rule in f.get("rules", []))
    if kind == "studios" and "studios" in fields:
        fields.add("parents")
    columns = COLUMNS[kind]
    return {k: sql for k, sql in dict(columns, rating100="s.rating").items() if k in fields}


def snapshot(path, kind, context):
    """Align compact columns with the board order, omitting deleted records."""
    if kind not in COLUMNS:
        raise ValueError("Invalid board")
    ids = context["ids"]
    views = context.get("views", [])
    columns = projection(kind, views)
    children = None
    with closing(sqlite3.connect(path.as_uri() + "?mode=ro", uri=True, timeout=0.1)) as db:
        db.execute("PRAGMA query_only=ON")
        db.execute("BEGIN")
        # Unsupported schemas fall back to the public API.
        if db.execute("SELECT version,dirty FROM schema_migrations").fetchone() != (86, 0):
            return context
        # Stash has no index on parent_id. Count the children once for all lists.
        if kind == "studios" and any(rule["field"] == "child_count" for view in views
                                      for rule in view["filters"].get("rules", [])):
            children = dict(db.execute("SELECT parent_id, count(*) FROM studios GROUP BY parent_id"))
        select = ", ".join(["s.id", *columns.values()])
        rows = {}
        for start in range(0, len(ids), 500):
            batch = ids[start:start + 500]
            params = ",".join("?" for _ in batch)
            sql = f"SELECT {select} FROM {kind} s WHERE s.id IN ({params})"
            rows.update((str(row[0]), row[1:]) for row in db.execute(sql, batch))
    live = [key for key in ids if key in rows]
    facts = {field: [rows[key][i] for key in live] for i, field in enumerate(columns)}
    if children is not None:
        facts["child_count"] = [children.get(int(key), 0) for key in live]
    return dict(context, ids=live, facts=facts)


def verified_context(conn, kind, context):
    if not conn or not context["ids"]:
        return context
    try:
        path = database_path(conn)
        if path:
            return snapshot(path, kind, context)
    except (OSError, sqlite3.Error, http.client.HTTPException, KeyError, TypeError, ValueError):
        # A remote, unavailable or locked database must not break detail pages.
        pass
    return context
