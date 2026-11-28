# Pudim Map

A public flight log at [map.pudim.xyz](https://map.pudim.xyz/). Explore recorded routes and airports on the map, or open the Flights tab for dates, aircraft, comments, and estimated great-circle distances. Select a flight to view its route on the map. Filter either view by year or search for an airport, airline, or aircraft.

## Update the flight log

The public CSVs live in `data/`. Add new airports to `data/airports.csv` before referencing them in a flight. Refresh the basemap extracts when adding airport coverage.

On a machine with the original semicolon-delimited export at `backend/flights.csv`, edit that file. `make send` imports it automatically. To preview the public changes locally:

```sh
make import-flights
git diff -- data/flights.csv
make data
```

The import publishes trip dates, routes, airlines, aircraft models, callsigns, and flight comments. Review these fields before publishing new flights. The original spreadsheet, boarding passes, and prototype directories are local inputs excluded from Git and the image. Each CSV row represents a flight leg. Repeated routes count toward the total distance.

## Preview and release

```sh
make build
docker run --rm --read-only --cap-drop=ALL --security-opt=no-new-privileges \
  -v "${MAP_DATA_DIR:?Set MAP_DATA_DIR to the archive directory}:/map-data:ro" \
  -p 127.0.0.1:8080:8080 "registry.internal.pudim.xyz/lerenner/pudim-map:$(git rev-parse --short HEAD)"
make push
```

`make build` builds locally. `make push` uploads the image to Zot. To publish and deploy in one step, run from the `main` branch with a clean sibling `NeuPudimnetes` checkout:

```sh
make send MESSAGE="Update the flight log"
```

`make send` imports `backend/flights.csv` if it exists and otherwise uses the checked-in `data/flights.csv`. It generates the public data, commits and pushes the changes, then uploads the image to Zot, updates the digest in NeuPudimnetes, and waits for the Argo CD rollout. Use `FLIGHT_SOURCE` to specify a different local export, and `make check-send` to check the live deployment before a release. Set `GITOPS` or `KUBECTL` if your checkout or executable is at a different path.

The Go runtime serves embedded site assets and byte ranges from two read-only PMTiles archives.

## Update pins and saved places

Drop a Google Maps Takeout ZIP in [`pins-inbox/`](pins-inbox/). Include all parts of a split Takeout export. `make send` imports the most recently modified export and publishes its place names, list names, coordinates, and Maps links in the Pins tab. Use `make prepare-pins` to preview the import in `pins-inbox/pins.json`. A checkout without a ZIP uses the checked-in `site/pins.json`.

The importer reads labeled-place and saved-place GeoJSON plus Saved list CSVs. Entries with coordinates open on Pudim Map. Entries exported as Google Maps links remain searchable and open in Google Maps. The raw archive stays local.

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
