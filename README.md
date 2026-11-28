# Pudim Map

A public flight log at [map.pudim.xyz](https://map.pudim.xyz/). Explore recorded routes and airports on the map, or open the Flights tab for dates, aircraft, comments, and estimated great-circle distances. Select a flight to view its route on the map. Filter either view by year or search for an airport, airline, or aircraft.

## Update the flight log

The public CSVs live in `data/`. Add new airports to `data/airports.csv` before referencing them in `data/flights.csv`. Run `make data` and commit the generated site data alongside the CSV changes. Refresh the basemap extracts when adding airport coverage.

To import the original semicolon-delimited spreadsheet export:

```sh
python3 scripts/import-flights.py backend/flights.csv data/flights.csv
make data
```

The import publishes trip dates, routes, airlines, aircraft models, and flight comments. Review these fields before publishing new flights. The original spreadsheet, boarding passes, and prototype directories are local inputs excluded from Git and the image. Each CSV row represents a flight leg. Repeated routes count toward the total distance.

## Preview and release

```sh
make build
docker run --rm --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  -v "${MAP_DATA_DIR:?Set MAP_DATA_DIR to the archive directory}:/map-data:ro" \
  -p 127.0.0.1:8080:8080 "registry.internal.pudim.xyz/lerenner/pudim-map:$(git rev-parse --short HEAD)"
make push
```

After committing the release, run `make push` and update the image digest in `NeuPudimnetes/apps/pudim-map/manifests/pudim-map.deployment.yml`. Argo CD rolls out the digest when the GitOps change is pushed. The Go runtime serves embedded site assets and byte ranges from two read-only PMTiles archives.

## Refresh map tiles

The [Protomaps vector basemap](https://docs.protomaps.com/basemaps/downloads) is derived from OpenStreetMap and Natural Earth. MapLibre uses a global overview through zoom 10 and switches to the detail archive through zoom 15 when the zoomed-in viewport is inside an airport coverage area. The site serves tiles, styles, fonts, and sprites from its own origin.

LeServer stores the archives in `/home/renner/special/k8s/pudimMap/mapFIles`. The first deployment uses the 2026-11-26 build. To refresh, use the [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli) to extract a recent Protomaps v4 tileset. Copy `site/map-coverage.json` to the machine running the extraction.

```sh
date_tag=20261126
source="https://build.protomaps.com/$date_tag.pmtiles"
data_dir=/home/renner/special/k8s/pudimMap/mapFIles
pmtiles extract "$source" "$data_dir/world-$date_tag.pmtiles.part" --maxzoom=10
pmtiles extract "$source" "$data_dir/airports-$date_tag.pmtiles.part" --region=map-coverage.json --maxzoom=15
for area in world airports; do
  file="$area-$date_tag.pmtiles"
  pmtiles verify "$data_dir/$file.part"
  chmod 0644 "$data_dir/$file.part"
  mv "$data_dir/$file.part" "$data_dir/$file"
  ln -s "$file" "$data_dir/.$area-$date_tag.next"
  mv -Tf "$data_dir/.$area-$date_tag.next" "$data_dir/$area.pmtiles"
done
```

Use a fresh build date for each refresh. Keep both active and staged archives within the 30 GB storage budget.

## Airport data

The airport subset comes from [airportsdata](https://github.com/mborsetti/airportsdata) 20260315. See [its license](data/airports.LICENSE).
