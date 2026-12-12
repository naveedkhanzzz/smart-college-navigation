"""Flask endpoints. In app.py:

    from navigation_api import nav_bp
    app.register_blueprint(nav_bp)
"""
from pathlib import Path
from flask import Blueprint, jsonify, request
import navigation as nav

DATA_FILE = Path(__file__).parent / "data" / "floor2.json"
nav_bp = Blueprint("nav", __name__)


def _load():                       # reloaded each request so later admin edits show up instantly
    data = nav.load_floor(DATA_FILE)
    graph, rooms = nav.build_graph(data)
    return data, graph, rooms


@nav_bp.get("/api/floor")
def api_floor():
    data, _, _ = _load()
    return jsonify(data)


@nav_bp.get("/api/search")
def api_search():
    data, _, _ = _load()
    hits = nav.search(data, request.args.get("q", ""))
    return jsonify([{"id": r["id"], "name": r["name"], "category": r["category"],
                     "wing": r["wing"]} for r in hits])


@nav_bp.get("/api/route")
def api_route():
    data, graph, rooms = _load()
    a, b = request.args.get("from"), request.args.get("to")
    if a not in rooms or b not in rooms:
        return jsonify({"error": "Unknown start or destination"}), 400
    return jsonify(nav.directions(data, graph, rooms, a, b))