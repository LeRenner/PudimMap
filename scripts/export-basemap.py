#!/usr/bin/env python3
"""Convert Natural Earth 1:110m land and land boundaries to compact SVG paths."""
import argparse
import json
from pathlib import Path

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("land", type=Path)
parser.add_argument("boundaries", type=Path)
args = parser.parse_args()


def geometries(path):
    return (feature["geometry"] for feature in json.loads(path.read_text())["features"])


def svg_path(points, close=False):
    coordinates = " ".join(f"{lon:.2f},{-lat:.2f}" for lon, lat, *_ in points)
    return f"M{coordinates}{'Z' if close else ''}"


land = []
for shape in geometries(args.land):
    polygons = shape["coordinates"] if shape["type"] == "MultiPolygon" else [shape["coordinates"]]
    for polygon in polygons:
        # The map crops the Antarctic coastline at 75°S.
        if any(lat > -75 for _, lat, *_ in polygon[0]):
            land.extend(svg_path(ring, close=True) for ring in polygon)

borders = []
for shape in geometries(args.boundaries):
    lines = shape["coordinates"] if shape["type"] == "MultiLineString" else [shape["coordinates"]]
    borders.extend(svg_path(line) for line in lines)

output = Path(__file__).resolve().parents[1] / "site" / "basemap.json"
output.write_text(json.dumps({"land": "".join(land), "borders": "".join(borders)}, separators=(",", ":")) + "\n")
