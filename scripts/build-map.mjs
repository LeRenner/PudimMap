import {copyFile, mkdir, writeFile} from "node:fs/promises";
import {layers, namedFlavor} from "@protomaps/basemaps";

const sources = {
  "maplibre-gl": ["maplibre-gl.mjs", "maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs", "maplibre-gl.css"],
  pmtiles: ["pmtiles.js"],
};

await mkdir("site/vendor", {recursive: true});
for (const [name, files] of Object.entries(sources)) {
  for (const file of files) await copyFile(`node_modules/${name}/dist/${file}`, `site/vendor/${file}`);
}
const roadColors = {
  roads_minor: "#536663",
  roads_major: "#85928a",
  roads_highway: "#abb19b",
};
const mapLayers = layers("basemap", namedFlavor("dark"), {lang: "en"});
for (const layer of mapLayers) {
  if (layer.id === "earth") layer.paint["fill-color"] = "#23383c";
  if (layer.id === "water") layer.paint["fill-color"] = "#16323e";
  if (layer.id === "buildings") layer.paint["fill-color"] = "#60716b";
  if (roadColors[layer.id]) layer.paint["line-color"] = roadColors[layer.id];
  if (layer.id.startsWith("roads_bridges_") && !layer.id.endsWith("_casing")) {
    layer.paint["line-color"] = "#ab906f";
  }
  if (layer.id.startsWith("places_") || layer.id.startsWith("roads_labels_")) {
    layer.paint["text-color"] = "#b3c4c0";
  }
}

const style = {
  version: 8,
  glyphs: "/map-assets/fonts/{fontstack}/{range}.pbf",
  sprite: "/map-assets/sprites/dark",
  sources: {},
  layers: mapLayers,
};
await writeFile("site/map-style.json", JSON.stringify(style));
