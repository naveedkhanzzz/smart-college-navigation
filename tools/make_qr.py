"""Make QR code PNG files for the printed signs.

Usage (run from the project folder):

    pip install "qrcode[pil]"
    python tools/make_qr.py https://YOUR-APP.onrender.com

What it makes (inside the qr_codes folder):
  * one "you are here" QR for every Main Stairs, stairs and lift on every floor.
    Scanning it opens the site with the starting point already set (?from=ID),
    so the visitor only has to search where they want to go.
  * with --rooms, also one "take me here" QR for every searchable room (?to=ID).
    That one still asks the visitor where they are.

Stick a QR at each staircase and lift on each floor. Keep the printed ID under the code.
"""
import argparse
import sys
from pathlib import Path

try:
    import qrcode
except ImportError:
    sys.exit('The qrcode package is missing. Run:  pip install "qrcode[pil]"')

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import navigation as nav  # noqa: E402


def main():
    ap = argparse.ArgumentParser(description="Make QR code PNGs for the navigation site.")
    ap.add_argument("base_url", help="live site address, for example https://your-app.onrender.com")
    ap.add_argument("--rooms", action="store_true", help="also make a destination QR for every searchable room")
    ap.add_argument("--out", default=str(ROOT / "qr_codes"), help="folder for the PNG files")
    args = ap.parse_args()

    base = args.base_url.rstrip("/")
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    floors = nav.load_floors(ROOT / "data")
    rooms = nav.all_rooms(floors)

    made = 0
    for rid, r in rooms.items():
        landmark = r["category"] in ("stairs", "lift") or rid.endswith("-MS")
        jobs = []
        if landmark:
            jobs.append(("here", f"{base}/?from={rid}"))
        if args.rooms and r.get("searchable", True):
            jobs.append(("to", f"{base}/?to={rid}"))
        for kind, url in jobs:
            img = qrcode.make(url)
            img.save(out / f"QR_{kind}_{rid}.png")
            made += 1
    print(f"Made {made} QR codes in {out}")


if __name__ == "__main__":
    main()
