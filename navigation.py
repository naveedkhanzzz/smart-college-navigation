"""Indoor navigation core (multi-floor): graph building, Dijkstra, text directions.

Distances are RELATIVE units read from the hand-drawn maps (not meters).
Floors are joined through stairs and lifts that sit in the same place on every floor.
"""
import heapq, json, re
from pathlib import Path

DOOR_COST = 0.5                              # corridor point -> room door
FLOOR_COST = {"stairs": 4.0, "lift": 6.0}    # cost of changing ONE floor (relative units).
#   A lift needs waiting time, so it costs more than the stairs by default.
#   Tune these two numbers after timing real walks.
WING_ORDER = {"centre": 0, "left": 1, "right": 2}


# ---------------------------------------------------------------- loading
def load_floors(folder):
    floors = {}
    for p in sorted(Path(folder).glob("floor*.json")):
        with open(p, encoding="utf-8") as f:
            d = json.load(f)
        floors[d["floor"]] = d
    return floors


def all_rooms(floors):
    rooms = {}
    for n, d in floors.items():
        for r in d["rooms"]:
            r = dict(r)
            r["floor"], r["floor_label"] = n, d["floor_label"]
            rooms[r["id"]] = r
    return rooms


# ---------------------------------------------------------------- graph
def spine(floor, wing, s):
    return f"F{floor}:{wing}@{float(s)}"


def build_graph(floors, rooms, allow=("stairs", "lift")):
    g = {}

    def link(a, b, w):
        g.setdefault(a, {})[b] = w
        g.setdefault(b, {})[a] = w

    for n, d in floors.items():
        hub = next(r["id"] for r in d["rooms"] if r.get("hub"))
        ms = next(r["id"] for r in d["rooms"] if r["id"].endswith("-MS"))
        link(ms, hub, 1.0)
        for r in d["rooms"]:                         # any other centre landmark (e.g. Direct Entry Stairs) opens onto the hub
            if r["wing"] == "centre" and r["id"] not in (hub, ms):
                link(r["id"], hub, 1.0)
        for wing in ("left", "right"):
            wr = [r for r in d["rooms"] if r["wing"] == wing]
            s_vals = sorted({0.0, float(d["bend_s"]), float(d["wing_end_s"])} | {float(r["s"]) for r in wr})
            for a, b in zip(s_vals, s_vals[1:]):
                link(spine(n, wing, a), spine(n, wing, b), b - a)
            for r in wr:
                link(r["id"], spine(n, wing, r["s"]), DOOR_COST)
            link(hub, spine(n, wing, 0.0), 1.0)      # wings meet only through the hub

    groups = {}
    for rid, r in rooms.items():
        if r["category"] in FLOOR_COST and r["category"] in allow:
            groups.setdefault(rid.split("-", 1)[1], []).append(r)
    for grp in groups.values():                      # same shaft on every floor
        grp.sort(key=lambda r: r["floor"])
        for a, b in zip(grp, grp[1:]):
            link(a["id"], b["id"], FLOOR_COST[a["category"]] * abs(b["floor"] - a["floor"]))
    return g


def dijkstra(graph, start, goal):
    dist, prev, pq = {start: 0.0}, {}, [(0.0, start)]
    while pq:
        d, u = heapq.heappop(pq)
        if u == goal:
            break
        if d > dist.get(u, float("inf")):
            continue
        for v, w in graph[u].items():
            nd = d + w
            if nd < dist.get(v, float("inf")):
                dist[v], prev[v] = nd, u
                heapq.heappush(pq, (nd, v))
    if goal not in dist:
        return None, []
    path, n = [], goal
    while n != start:
        path.append(n)
        n = prev[n]
    path.append(start)
    return dist[goal], path[::-1]


# ---------------------------------------------------------------- directions
def _hand(room):
    """Corridor side (left/right) when walking OUTWARD, away from the main stairs."""
    inner = "left" if room["wing"] == "left" else "right"
    other = "right" if inner == "left" else "left"
    return inner if room["side"] == "inner" else other


def _flip(h):
    return "right" if h == "left" else "left"


def _floor_of(node, rooms):
    return rooms[node]["floor"] if node in rooms else int(node[1:node.index(":")])


def _sp(node):                        # 'F2:left@6.4' -> ('left', 6.4)
    wing, s = node.split(":")[1].split("@")
    return wing, float(s)


def _leg_steps(d, nodes, rooms, first, last):
    S, G = rooms[nodes[0]], rooms[nodes[-1]]
    fl, floor_no = d["floor_label"], d["floor"]
    out = []

    def add(text, kind="walk"):
        out.append({"text": text, "floor": floor_no, "kind": kind})

    where = f" and step out into the {S['wing']} wing corridor." if S["wing"] != "centre" else "."
    if first:
        add(f"Start at {S['name']}{where}", "start")
    else:
        add(f"You arrive on the {fl} at {S['name']}{where}", "arrive")

    def finish(text):
        add(text + (" You have arrived." if last else ""), "end" if last else "walk")

    sp = [_sp(n) for n in nodes if ":" in n]
    if not sp:                                        # both ends in the centre area
        if S["id"] != G["id"]:
            finish(f"{G['name']} is right ahead.")
        return out
    if len(sp) == 1:                                  # same corridor point
        same = S.get("side") == G.get("side")
        finish(f"{G['name']} is {'right next door' if same else 'directly across the corridor'}.")
        return out

    runs, cur = [], [sp[0]]
    for p in sp[1:]:
        if p[0] == cur[-1][0]:
            cur.append(p)
        else:
            runs.append(cur)
            cur = [p]
    runs.append(cur)

    arriving_outward, crossed = True, False
    for idx, run in enumerate(runs):
        wing, s_from, s_to = run[0][0], run[0][1], run[-1][1]
        outward = s_to > s_from
        if s_to == s_from:
            continue
        if idx == 0 and S["wing"] == wing:
            turn = _hand(S) if outward else _flip(_hand(S))
            add(f"Turn {turn} and walk {'away from' if outward else 'towards'} the main stairs.")
        elif outward:
            if not crossed and S["wing"] != "centre":
                add(f"Pass through the {d['hub_phrase']}.")
            crossed = True
            add(f"Enter the {wing} wing corridor and walk straight, away from the main stairs.")
        else:
            add("Walk straight towards the main stairs.")
        lo, hi = min(s_from, s_to), max(s_from, s_to)
        if lo < d["bend_s"] < hi:
            add("The corridor bends here. Keep following it.", "note")
        between = [r for r in d["rooms"] if r.get("wing") == wing and "s" in r
                   and lo < r["s"] < hi and r["id"] not in (S["id"], G["id"])
                   and r.get("searchable", True)]
        between.sort(key=lambda r: r["s"], reverse=not outward)
        if between:
            names = ", ".join(r.get("short", r["name"]) for r in between[:4])
            add(f"You will pass: {names}{'...' if len(between) > 4 else ''}.", "note")
        arriving_outward = outward

    if G["wing"] == "centre":
        finish(f"{G['name']} is ahead of you.")
    else:
        hand = _hand(G) if arriving_outward else _flip(_hand(G))
        finish(f"{G['name']} is on your {hand}.")
    return out


def directions(floors, rooms, graph, start, goal):
    dist, path = dijkstra(graph, start, goal)
    if not path:
        return None
    if start == goal:
        return {"distance": 0, "legs": [], "steps": [{"text": "You are already here.", "floor": rooms[start]["floor"], "kind": "end"}], "via": []}

    legs = []
    for node in path:
        f = _floor_of(node, rooms)
        if legs and legs[-1]["floor"] == f:
            legs[-1]["path"].append(node)
        else:
            legs.append({"floor": f, "path": [node]})

    steps, via = [], []
    for i, leg in enumerate(legs):
        first, last = i == 0, i == len(legs) - 1
        steps += _leg_steps(floors[leg["floor"]], leg["path"], rooms, first, last)
        if not last:
            conn = rooms[leg["path"][-1]]
            to_floor = legs[i + 1]["floor"]
            way = "up" if to_floor > leg["floor"] else "down"
            lbl = floors[to_floor]["floor_label"]
            if conn["category"] == "stairs":
                text = f"Climb {conn['name']} up to the {lbl}." if way == "up" else f"Walk down {conn['name']} to the {lbl}."
            else:
                text = f"Take {conn['name']} {way} to the {lbl}."
            via.append({"name": conn["name"], "mode": conn["category"]})
            steps.append({"text": text, "floor": leg["floor"], "to_floor": to_floor, "kind": "change"})
    return {"distance": round(dist, 2), "legs": legs, "steps": steps, "via": via}


# ---------------------------------------------------------------- search
def _norm(t):
    return re.sub(r"\s+", "", t.lower())


def search(rooms, query):
    q = _norm(query)
    if not q:
        return []
    hits = []
    for r in rooms.values():
        if not r.get("searchable", True):
            continue
        # "|" keeps the three fields apart, so "lift" + "3rd floor" can never fake a match for "lift 3"
        if q in _norm("|".join([r["name"], r["category"], r["floor_label"]])):
            starts = 0 if _norm(r["name"]).startswith(q) else 1
            hits.append((starts, r["floor"], WING_ORDER[r["wing"]], r.get("s", 0), r))
    hits.sort(key=lambda h: h[:4])
    return [h[4] for h in hits]
