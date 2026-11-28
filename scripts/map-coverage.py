#!/usr/bin/env python3
"""Create roughly 100 km wide detail areas around the flight log airports."""
import csv
import json
import math
from pathlib import Path

root = Path(__file__).resolve().parents[1]
with (root / "data" / "airports.csv").open(encoding="utf-8", newline="") as file:
    boxes = []
    for airport in csv.DictReader(file):
        lat, lon = float(airport["lat"]), float(airport["lon"])
        width = 0.45 / math.cos(math.radians(lat))
        boxes.append((lon - width, lat - 0.45, lon + width, lat + 0.45))

# Combine intersecting rectangles so the MultiPolygon has disjoint shapes.
areas = []
for box in boxes:
    west, south, east, north = box
    i = 0
    while i < len(areas):
        w, s, e, n = areas[i]
        if west <= e and w <= east and south <= n and s <= north:
            west, south, east, north = min(west, w), min(south, s), max(east, e), max(north, n)
            areas.pop(i)
            i = 0
        else:
            i += 1
    areas.append((west, south, east, north))

print(json.dumps({
    "type": "MultiPolygon",
    "coordinates": [
        [[[w, s], [e, s], [e, n], [w, n], [w, s]]] for w, s, e, n in areas
    ],
}))
