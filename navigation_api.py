"""Flask endpoints. In app.py:

    from navigation_api import nav_bp
    app.register_blueprint(nav_bp)
"""
from pathlib import Path
from flask import Blueprint, jsonify, request
import navigation as nav

DATA_DIR = Path(__file__).parent / "data"
nav_bp = Blueprint("nav", __name__)


def _load():                       # reloaded each request so data edits show up instantly
    floors = nav.load_floors(DATA_DIR)
    rooms = nav.all_rooms(floors)
    return floors, rooms, nav.build_graph(floors, rooms)


@nav_bp.get("/api/floors")
def api_floors():
    floors, _, _ = _load()
    return jsonify({"floors": [floors[n] for n in sorted(floors)]})


@nav_bp.get("/api/search")
def api_search():
    _, rooms, _ = _load()
    hits = nav.search(rooms, request.args.get("q", ""))
    return jsonify([{"id": r["id"], "name": r["name"], "category": r["category"], "wing": r["wing"],
                     "floor": r["floor"], "floor_label": r["floor_label"]} for r in hits])


@nav_bp.get("/api/route")
def api_route():
    floors, rooms, graph = _load()
    a, b = request.args.get("from"), request.args.get("to")
    if a not in rooms or b not in rooms:
        return jsonify({"error": "Unknown start or destination"}), 400
    return jsonify(nav.directions(floors, rooms, graph, a, b))
