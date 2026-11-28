# Google Maps Takeout inbox

Drop your Google Maps Takeout ZIP here, including all parts of a split export.
`make send` imports the newest export and publishes its pins and saved places.
Run `make prepare-pins` to inspect the generated `pins.json` before releasing.
ZIP archives and the prepared snapshot are ignored by Git.
