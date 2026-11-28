# Pudim Map

A public flight log at [map.pudim.xyz](https://map.pudim.xyz/). Explore recorded routes, airports, and estimated great-circle distances. Filter by year or search for an airport, airline, or aircraft.

## Update the flight log

The public CSVs live in `data/`. Add new airports to `data/airports.csv` before referencing them in `data/flights.csv`. Run `make data` and commit the generated `site/flights.json` alongside the CSV changes.

To import the original semicolon-delimited spreadsheet export:

```sh
python3 scripts/import-flights.py backend/flights.csv data/flights.csv
make data
```

The import keeps the year, route, airline, and aircraft model. The original spreadsheet, boarding passes, and prototype directories are local inputs excluded from Git and the image. Each CSV row represents a flight leg. Repeated routes count toward the total distance.

## Preview and release

```sh
make build
docker run --rm --read-only --cap-drop=ALL --security-opt=no-new-privileges -p 127.0.0.1:8080:8080 "registry.internal.pudim.xyz/lerenner/pudim-map:$(git rev-parse --short HEAD)"
make push
```

After committing the release, run `make push` and update the image digest in `NeuPudimnetes/apps/pudim-map/manifests/pudim-map.deployment.yml`. Argo CD rolls out the digest when the GitOps change is pushed. The runtime is a single Go binary serving embedded static files.

## Data sources

The basemap uses [Natural Earth 1:110m](https://www.naturalearthdata.com/downloads/110m-physical-vectors/) v5.1.2 land and land borders. To regenerate it, pass `ne_110m_land.geojson` and `ne_110m_admin_0_boundary_lines_land.geojson` from the [Natural Earth v5.1.2 release](https://github.com/nvkelso/natural-earth-vector/tree/v5.1.2/geojson) to `scripts/export-basemap.py`.

The airport subset comes from [airportsdata](https://github.com/mborsetti/airportsdata) 20260315. See [its license](data/airports.LICENSE).
