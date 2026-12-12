"""Indoor navigation core: graph building, Dijkstra shortest path, text directions.

Distances are RELATIVE units taken from the hand-drawn floor map (not meters).
Replace the 's' values in the data file with measured distances when available.
"""
import heapq, json, re

DOOR_COST = 0.5  # relative cost from a corridor point to a room door


def load_floor(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def build_graph(data):
    """Return (graph, rooms_by_id). graph: {node: {neighbour: weight}}."""
    g, rooms = {}, {r["id"]: r for r in data["rooms"]}

    def link(a, b, w):
        g.setdefault(a, {})[b] = w
        g.setdefault(b, {})[a] = w

    for wing in ("left", "right"):
        wr = [r for r in data["rooms"] if r["wing"] == wing]
        s_vals = sorted({0.0, data["bend_s"], data["wing_end_s"]} | {r["s"] for r in wr})
        for a, b in zip(s_vals, s_vals[1:]):
            link(f"{wing}@{a}", f"{wing}@{b}", b - a)
        for r in wr:
            link(r["id"], f"{wing}@{r['s']}", DOOR_COST)
        link("F2-BAL", f"{wing}@0.0", 1.0)      # wings meet only via the balcony
    link("F2-MS", "F2-BAL", 1.0)                # main stairs landing joins the balcony
    return g, rooms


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
        path.append(n); n = prev[n]
    path.append(start)
    return dist[goal], path[::-1]


def _hand(room):
    """Side of the corridor (left/right) when walking OUTWARD from the main stairs."""
    inner_hand = "left" if room["wing"] == "left" else "right"
    other = "right" if inner_hand == "left" else "left"
    return inner_hand if room["side"] == "inner" else other


def _flip(h):
    return "right" if h == "left" else "left"


def directions(data, graph, rooms, start, goal):
    """Dijkstra shortest path + plain-text steps."""
    dist, path = dijkstra(graph, start, goal)
    if not path:
        return None
    S, G = rooms[start], rooms[goal]
    if start == goal:
        return {"distance": 0, "path": path, "steps": ["You are already here."]}

    def sp(node):                       # 'left@6.5' -> ('left', 6.5)
        w, s = node.split("@")
        return w, float(s)

    spine = [sp(n) for n in path if "@" in n]
    steps, crossed = [], False

    if S["wing"] == "centre":
        steps.append(f"Start at {S['name']}.")
    else:
        steps.append(f"Start at {S['name']} and step out into the {S['wing']} wing corridor.")

    # both ends in the centre area (Main Stairs <-> Balcony)
    if not spine:
        steps.append(f"{G['name']} is right ahead. You have arrived.")
        return {"distance": round(dist, 2), "path": path, "steps": steps}

    # same corridor point (next door / across the corridor)
    if len(spine) == 1:
        same = S.get("side") == G.get("side")
        steps.append(f"{G['name']} is {'right next door' if same else 'directly across the corridor'}.")
        return {"distance": round(dist, 2), "path": path, "steps": steps}

    # split the spine into runs inside one wing
    runs, cur = [], [spine[0]]
    for p in spine[1:]:
        if p[0] == cur[-1][0]:
            cur.append(p)
        else:
            runs.append(cur); cur = [p]
    runs.append(cur)

    arriving_outward = True
    for idx, run in enumerate(runs):
        wing, s_from, s_to = run[0][0], run[0][1], run[-1][1]
        outward = s_to > s_from
        if s_to == s_from:
            continue
        if idx == 0 and S["wing"] == wing:
            turn = _hand(S) if outward else _flip(_hand(S))
            steps.append(f"Turn {turn} and walk {'away from' if outward else 'towards'} the main stairs.")
        elif outward:
            if not crossed and S["wing"] != "centre":
                steps.append("Pass through the main stairs / balcony area.")
            crossed = True
            steps.append(f"Enter the {wing} wing corridor and walk straight, away from the main stairs.")
        else:
            steps.append("Walk straight towards the main stairs.")
        lo, hi = min(s_from, s_to), max(s_from, s_to)
        if lo < data["bend_s"] < hi:
            steps.append("The corridor bends here. Keep following it.")
        between = [r for r in data["rooms"] if r.get("wing") == wing and "s" in r
                   and lo < r["s"] < hi and r["id"] not in (start, goal)]
        between.sort(key=lambda r: r["s"], reverse=not outward)
        if between:
            names = ", ".join(r["name"] for r in between[:4])
            steps.append(f"You will pass: {names}{'...' if len(between) > 4 else ''}.")
        arriving_outward = outward

    if G["wing"] == "centre":
        steps.append(f"{G['name']} is ahead of you. You have arrived.")
    else:
        hand = _hand(G) if arriving_outward else _flip(_hand(G))
        steps.append(f"{G['name']} is on your {hand}. You have arrived.")
    return {"distance": round(dist, 2), "path": path, "steps": steps}


def search(data, query):
    q = re.sub(r"\s+", " ", query.strip().lower())
    if not q:
        return []
    out = []
    for r in data["rooms"]:
        hay = f"{r['name']} {r['category']}".lower()
        if q in hay or q.replace(" ", "") in hay.replace(" ", ""):
            out.append(r)
    return out