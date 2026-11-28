#!/usr/bin/env python3
"""Prepare a Google Maps Takeout ZIP as a list of map pins and saved places."""
import argparse
import csv
import io
import json
from pathlib import Path, PurePosixPath
import math
import re
from urllib.parse import parse_qs, unquote, urlsplit, urlunsplit
from zipfile import ZipFile


def point(lon, lat):
    if (not isinstance(lon, (float, int)) or not isinstance(lat, (float, int))
            or not math.isfinite(lon) or not math.isfinite(lat)
            or abs(lon) > 180 or abs(lat) > 90 or (lon, lat) == (0, 0)):
        return None
    return [round(lon, 6), round(lat, 6)]


def map_link(value):
    try:
        url = urlsplit(value.strip())
    except ValueError:
        return ""
    if url.scheme not in {"http", "https"}:
        return ""
    if not (url.netloc in {"maps.google.com", "maps.app.goo.gl"}
            or (url.netloc in {"www.google.com", "google.com", "goo.gl"}
                and (url.path == "/maps" or url.path.startswith("/maps/")))):
        return ""
    return urlunsplit(("https", url.netloc, url.path, url.query, ""))


def coordinates_from_link(link):
    url = urlsplit(link)
    query = parse_qs(url.query)
    value = (query.get("q") or query.get("query") or [""])[0].strip()
    match = re.fullmatch(r"(-?\d+(?:\.\d+)?),\s*(-?\d+(?:\.\d+)?)", value)
    if not match:
        match = re.search(r"!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)", unquote(url.path))
    if match:
        lat, lon = map(float, match.groups())
        return point(lon, lat)
    return None


def link_key(link):
    url = urlsplit(link)
    cid = parse_qs(url.query).get("cid", [""])[0]
    if cid.isdecimal():
        return f"cid:{cid}"
    feature = re.search(r"0x[0-9a-fA-F]+:0x([0-9a-fA-F]+)", unquote(url.path))
    if feature:
        return f"cid:{int(feature[1], 16)}"
    return link


def geojson_entries(source, label):
    for feature in json.load(source)["features"]:
        properties = feature.get("properties") or {}
        location = properties.get("location") or {}
        geometry = feature.get("geometry") or {}
        link = map_link(properties.get("google_maps_url") or "")
        coords = geometry.get("coordinates") or []
        coordinates = point(*coords[:2]) if geometry.get("type") == "Point" and len(coords) >= 2 else None
        coordinates = coordinates or coordinates_from_link(link)
        name = (properties.get("name") or location.get("name") or "").strip()
        if name or coordinates or link:
            yield name or "Dropped pin", label, coordinates, link


def csv_entries(source, label):
    rows = csv.reader(source)
    # Custom Google lists can put their description ahead of the tabular header.
    for header in rows:
        if {"Title", "URL"} <= set(header):
            break
    else:
        return
    for row in rows:
        values = dict(zip(header, row))
        link = map_link(values.get("URL", ""))
        if link:
            name = values.get("Title", "").strip()
            yield name or "Saved place", label, coordinates_from_link(link), link


def takeout_entries(archive):
    with ZipFile(archive) as takeout:
        for member in sorted(takeout.namelist()):
            path = PurePosixPath(member)
            if path.suffix.lower() == ".csv" and path.parent.name == "Saved":
                with takeout.open(member) as raw, io.TextIOWrapper(raw, encoding="utf-8-sig", newline="") as source:
                    yield from csv_entries(source, path.stem)
            elif path.name.lower() in {"labeled places.json", "saved places.json", "starred places.json"}:
                label = "Pinned" if path.name.lower() == "labeled places.json" else "Saved places"
                with takeout.open(member) as source:
                    yield from geojson_entries(source, label)


def merge_places(archives):
    places = {}
    for archive in archives:
        for name, label, coordinates, link in takeout_entries(archive):
            key = link_key(link) if link else (name.casefold(), tuple(coordinates or []))
            entry = places.setdefault(key, {"name": name, "lists": [], "coordinates": coordinates, "url": link})
            if label not in entry["lists"]:
                entry["lists"].append(label)
            if coordinates and not entry["coordinates"]:
                entry["coordinates"] = coordinates
    return sorted(places.values(), key=lambda place: place["name"].casefold())


def current_archives(inbox):
    archives = sorted(inbox.glob("*.zip"))
    if not archives:
        return []
    latest = max(archives, key=lambda path: (path.stat().st_mtime_ns, path.name))
    group = re.fullmatch(r"(takeout-\d{8}T\d{6}Z-\d+)-\d+", latest.stem, re.I)
    if not group:
        return [latest]
    shard = re.compile(re.escape(group[1]) + r"-\d+", re.I)
    return [archive for archive in archives if shard.fullmatch(archive.stem)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inbox", type=Path)
    args = parser.parse_args()
    archives = current_archives(args.inbox)
    if not archives:
        parser.error(f"no ZIP archives found in {args.inbox}")
    places = merge_places(archives)
    if not places:
        parser.error("the archives contain no supported Google Maps places")
    snapshot = args.inbox / "pins.json"
    rows = (json.dumps(place, ensure_ascii=False, separators=(",", ":")) for place in places)
    snapshot.write_text("[\n" + ",\n".join(rows) + "\n]\n", encoding="utf-8")
    located = sum(bool(place["coordinates"]) for place in places)
    print(f"Prepared {len(places)} entries, including {located} with coordinates, in {snapshot}")


if __name__ == "__main__":
    main()
