"""Build web/public/towns.json: Indian towns with coordinates, from GeoNames (CC BY 4.0).

Used to place any town a visitor searches for on the map, so the site can show the nearest races.
Run rarely (towns don't move):  python build_towns.py            # downloads IN.zip + admin1 codes
                                python build_towns.py --dir DIR  # uses IN.zip + admin1.txt already in DIR
"""
from __future__ import annotations

import argparse
import io
import json
import zipfile
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "web" / "public" / "towns.json"
BASE = "https://download.geonames.org/export/dump/"
MIN_POPULATION = 1000
ALWAYS = {"PPLC", "PPLA", "PPLA2", "PPLA3"}  # capitals and district HQs, whatever GeoNames says about population
SKIP = {"PPLQ", "PPLH", "PPLW"}               # abandoned, historical, destroyed
BIG_SECTION = 100_000                          # city sections (PPLX) kept only if this big, e.g. Navi Mumbai


def load(directory: Path | None) -> tuple[str, str]:
    if directory:
        zdata = (directory / "IN.zip").read_bytes()
        admin1 = (directory / "admin1.txt").read_text(encoding="utf-8")
    else:
        with httpx.Client(timeout=300, headers={"User-Agent": "MarathonFinderBot/0.1"}) as c:
            zdata = c.get(BASE + "IN.zip").raise_for_status().content
            admin1 = c.get(BASE + "admin1CodesASCII.txt").raise_for_status().text
    with zipfile.ZipFile(io.BytesIO(zdata)) as z:
        places = z.read("IN.txt").decode("utf-8")
    return places, admin1


def build(places: str, admin1: str) -> dict:
    state_names = {}
    for line in admin1.splitlines():
        parts = line.split("\t")
        if parts[0].startswith("IN."):
            state_names[parts[0][3:]] = parts[1]

    best: dict[tuple[str, str], tuple[int, list]] = {}
    for line in places.splitlines():
        f = line.split("\t")
        if len(f) < 15 or f[6] != "P" or f[7] in SKIP:
            continue
        pop = int(f[14] or 0)
        if f[7] == "PPLX" and pop < BIG_SECTION:
            continue
        if pop < MIN_POPULATION and f[7] not in ALWAYS:
            continue
        state = state_names.get(f[10])
        if not state:
            continue
        name = f[2] or f[1]  # ASCII name: "Jaitaran", not "Jaitāran"
        key = (name.lower(), state)
        if key not in best or pop > best[key][0]:
            best[key] = (pop, [name, state, round(float(f[4]), 3), round(float(f[5]), 3)])

    rows = [r for _, r in sorted(best.values(), key=lambda x: -x[0])]  # biggest first: better suggestions
    states = sorted({r[1] for r in rows})
    idx = {s: i for i, s in enumerate(states)}
    return {
        "source": "GeoNames (geonames.org), CC BY 4.0",
        "states": states,
        "towns": [[n, idx[s], lat, lon] for n, s, lat, lon in rows],
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", type=Path, help="folder holding IN.zip and admin1.txt (skips download)")
    args = ap.parse_args()
    data = build(*load(args.dir))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {len(data['towns'])} towns, {OUT.stat().st_size // 1024} KB -> {OUT}")


if __name__ == "__main__":
    main()
