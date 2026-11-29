#!/usr/bin/env python3
"""Export the public fields from a semicolon-separated flight log."""
import argparse
import csv
from datetime import date
from pathlib import Path
import re

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("input", type=Path)
parser.add_argument("output", type=Path)
args = parser.parse_args()

with args.input.open(encoding="utf-8-sig", newline="") as source:
    reader = csv.DictReader(source, delimiter=";")
    required_fields = ("Date", "From", "To", "Airline", "Aircraft Model")
    missing_headers = [field for field in required_fields if field not in (reader.fieldnames or ())]
    if missing_headers:
        parser.exit(1, f"{args.input}: expected a semicolon-delimited export with columns: {', '.join(missing_headers)}\n")

    flights = []
    for row in reader:
        line = reader.line_num
        if None in row or any(row[field] is None for field in required_fields):
            parser.exit(1, f"{args.input}:{line}: row does not match the semicolon-delimited header\n")
        origin = row["From"].strip().upper()
        destination = row["To"].strip().upper()
        if any(not re.fullmatch("[A-Z]{3}", code) for code in (origin, destination)):
            parser.exit(1, f"Line {line}: expected two IATA airport codes\n")
        try:
            flight_date = date.fromisoformat(row["Date"].strip()).isoformat()
        except ValueError:
            parser.exit(1, f"Line {line}: expected a date in YYYY-MM-DD format\n")
        flights.append((
            flight_date, origin, destination, row["Airline"].strip(),
            row["Aircraft Model"].strip(), (row.get("Callsign") or "").strip(),
            (row.get("Notes") or "").strip(),
        ))

with args.output.open("w", encoding="utf-8", newline="") as target:
    writer = csv.writer(target, lineterminator="\n")
    writer.writerow(("date", "origin", "destination", "airline", "aircraft", "callsign", "comment"))
    writer.writerows(flights)
