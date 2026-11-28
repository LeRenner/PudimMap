#!/usr/bin/env python3
"""Generate browser data from the checked-in public flight and airport tables."""
import csv
from datetime import date
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]


def read_table(name):
    with (root / "data" / name).open(encoding="utf-8", newline="") as source:
        return list(csv.DictReader(source))


airports = {}
for row in read_table("airports.csv"):
    code = row["iata"]
    if code in airports:
        raise SystemExit(f"Duplicate airport: {code}")
    airports[code] = {
        "name": row["name"],
        "city": row["city"],
        "country": row["country"],
        "lat": float(row["lat"]),
        "lon": float(row["lon"]),
    }

flights = []
for row in read_table("flights.csv"):
    origin, destination = row["origin"], row["destination"]
    for code in (origin, destination):
        if code not in airports:
            raise SystemExit(f"Add airport {code} to data/airports.csv before exporting")
    flights.append({
        "date": date.fromisoformat(row["date"]).isoformat(),
        "origin": origin,
        "destination": destination,
        "airline": row["airline"],
        "aircraft": row["aircraft"],
        "callsign": row.get("callsign") or "",
        "comment": row["comment"],
    })

payload = {"airports": airports, "flights": flights}
(root / "site" / "flights.json").write_text(
    json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8"
)
