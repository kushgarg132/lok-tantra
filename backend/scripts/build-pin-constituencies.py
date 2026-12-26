#!/usr/bin/env python3
"""PIN code -> Lok Sabha constituencies, by area (Story 12.10, spike S3). Writes prisma/data/pin-constituencies.json.

Run only when a source file changes, in a folder with the five files (URLs below):
    uv run --with shapely python backend/scripts/build-pin-constituencies.py <folder> <places.txt> <out.json>
places.txt: one "PC-IN-XX-n|name" line per seat, from "Jurisdiction". A seat that does not match by number and name stops it.

  pins.geojsonl       github.com/ramSeraph/indian_admin_boundaries, release `postal`, Datagov_Pincode_Boundaries.geojsonl.7z:
                      data.gov.in "All India Pincode Boundary", Department of Posts, Government Open Data License - India
  india.geojson       github.com/datameet/maps, parliamentary-constituencies/india_pc_2019_simplified.geojson, CC0 (Arun Ganesh)
  assam.geojson, jk.geojson, ladakh.geojson
                      github.com/shijithpk/2024_maps_supplement (Unlicense), as packaged by github.com/yashveeeeeeer/india-geodata,
                      release electoral-boundaries-2026-11: the 2023 and 2022 delimitations, which india.geojson predates
"""
import collections, difflib, json, re, sys
from pathlib import Path
from shapely import STRtree, make_valid, union_all
from shapely.geometry import shape

MIN_SHARE = 0.02  # below this it is the maps' borders that differ, not the PIN area that is split
STATES = {"andaman and nicobar": "AN", "andhra pradesh": "AP", "arunachal pradesh": "AR", "bihar": "BR", "chandigarh": "CH", "chhattisgarh": "CG", "delhi": "DL",
          "goa": "GA", "gujarat": "GJ", "haryana": "HR", "himachal pradesh": "HP", "jharkhand": "JH", "karnataka": "KA", "kerala": "KL", "lakshadweep": "LD",
          "madhya pradesh": "MP", "maharashtra": "MH", "manipur": "MN", "meghalaya": "ML", "mizoram": "MZ", "nagaland": "NL", "odisha": "OD", "orissa": "OD",
          "puducherry": "PY", "punjab": "PB", "rajasthan": "RJ", "sikkim": "SK", "tamil nadu": "TN", "telangana": "TS", "tripura": "TR", "uttar pradesh": "UP",
          "uttarakhand": "UK", "west bengal": "WB"}


def main(folder: Path, places: Path, out: Path) -> None:
    names = dict(line.split("|")[:2] for line in places.read_text().splitlines() if line)
    fold = lambda s: re.sub(r"[^a-z]", "", re.sub(r"\(.*?\)", "", s.lower().replace("&", "and")))
    seats = {}

    def add(code, name, geometry):
        ours = names.get(code)
        if not ours or difflib.SequenceMatcher(None, fold(name), fold(ours)).ratio() < 0.6:
            raise SystemExit(f"{code}: the map says {name!r}, the record {ours!r}")
        if code in seats:
            raise SystemExit(f"{code} is in the maps twice")
        g = shape(geometry)
        seats[code] = g if g.is_valid else make_valid(g, method="structure", keep_collapsed=False)

    read = lambda f: json.loads((folder / f).read_text())["features"]
    for f in read("india.geojson"):
        p = f["properties"]
        state = p["st_name"].lower().replace("&", "and").replace(" islands", "").replace("nct of ", "")
        if state in ("assam", "jammu and kashmir"):
            continue
        # Two Union Territories until 2020, one with two seats since.
        code = {"daman and diu": "PC-IN-DH-1", "dadra and nagar haveli": "PC-IN-DH-2"}.get(state) or f"PC-IN-{STATES[state]}-{p['pc_no']}"
        add(code, p["pc_name"], f["geometry"])
    for file, state in (("assam.geojson", "AS"), ("jk.geojson", "JK"), ("ladakh.geojson", "LA")):
        for f in read(file):
            if f["properties"]["is_constituency"]:
                add(f"PC-IN-{state}-{f['properties']['ls_seat_code']}", f["properties"]["ls_seat_name"], f["geometry"])
    if missing := names.keys() - seats.keys():
        raise SystemExit(f"no outline for {sorted(missing)}")

    pins = collections.defaultdict(list)
    for line in (folder / "pins.geojsonl").open():
        f = json.loads(line)
        if f["geometry"] and re.fullmatch(r"[1-9]\d{5}", str(f["properties"]["Pincode"])):
            g = shape(f["geometry"])
            pins[str(f["properties"]["Pincode"])].append(g if g.is_valid else make_valid(g, method="structure", keep_collapsed=False))
    codes = list(seats)
    tree = STRtree(list(seats.values()))
    result, nowhere = {}, []
    for pin, parts in sorted(pins.items()):
        area = union_all(parts)
        inside = {codes[i]: area.intersection(seats[codes[i]]).area for i in tree.query(area)}
        total = sum(inside.values())
        found = sorted(((c, a / total) for c, a in inside.items() if total and a / total >= MIN_SHARE), key=lambda x: (-x[1], x[0]))
        if found:
            result[pin] = [[c.removeprefix("PC-IN-"), max(1, round(share * 100))] for c, share in found]
        else:
            nowhere.append(pin)
    out.write_text("{\n" + ",\n".join(f'"{p}":{json.dumps(v, separators=(",", ":"))}' for p, v in result.items()) + "\n}\n")
    print(len(result), "PINs,", sum(map(len, result.values())), "pairs,", len({c for v in result.values() for c, _ in v}), "seats; outside every seat:", nowhere)


main(*map(Path, sys.argv[1:4]))
