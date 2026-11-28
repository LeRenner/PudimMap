import {addProtocol, Map as MapView, setWorkerUrl} from "/vendor/maplibre-gl.mjs";

setWorkerUrl("/vendor/maplibre-gl-worker.mjs");
const tiles = new window.pmtiles.Protocol();
addProtocol("pmtiles", tiles.tile);

const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en");
const dateLabel = new Intl.DateTimeFormat("en", {dateStyle: "medium", timeZone: "UTC"});
const degrees = Math.PI / 180;
const search = byId("search");
const year = byId("year");
const routeList = byId("route-list");
const flightList = byId("flight-list");
const viewTabs = [...document.querySelectorAll('[role="tab"]')];
const rows = new Map();
let airports;
let flights;
let visibleAirports = new Set();
let selected = null;
let map;
let baseStyle;
let detailBounds;
let archive = "world";
let routeFeatures = collection([]);
let airportFeatures = collection([]);
let pinFeatures = collection([]);

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function collection(features) {
  return {type: "FeatureCollection", features};
}

function feature(type, coordinates, properties) {
  return {type: "Feature", geometry: {type, coordinates}, properties};
}

function vector({lat, lon}) {
  const phi = lat * degrees;
  const lambda = lon * degrees;
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
}

function routeGeometry({codes}) {
  const start = vector(airports[codes[0]]);
  const end = vector(airports[codes[1]]);
  const dot = start.reduce((result, value, i) => result + value * end[i], 0);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot)));
  const route = [];
  let previous = airports[codes[0]].lon;
  for (let step = 0; step <= 48; step += 1) {
    const t = step / 48;
    const a = angle < 1e-8 ? 1 - t : Math.sin((1 - t) * angle) / Math.sin(angle);
    const b = angle < 1e-8 ? t : Math.sin(t * angle) / Math.sin(angle);
    const [x, y, z] = start.map((value, i) => a * value + b * end[i]);
    let lon = Math.atan2(y, x) / degrees;
    lon += 360 * Math.round((previous - lon) / 360);
    previous = lon;
    route.push([lon, Math.atan2(z, Math.hypot(x, y)) / degrees]);
  }
  return { distance: angle * 6371, points: route };
}

const overlayLayers = [
  {id: "flight-routes", type: "line", source: "routes",
    paint: {
      "line-color": ["case", ["get", "selected"], "#fff2b8", "#efb972"],
      "line-width": ["case", ["get", "selected"], 3, 1.7],
      "line-opacity": ["case", ["get", "dim"], .25, .85],
    }},
  {id: "flight-airports", type: "circle", source: "airports",
    paint: {"circle-radius": 4, "circle-color": "#fff1c7", "circle-stroke-color": "#523922", "circle-stroke-width": 1}},
  {id: "airport-codes", type: "symbol", source: "airports",
    layout: {"text-field": ["get", "code"], "text-font": ["Noto Sans Medium"], "text-size": 11,
      "text-anchor": "left", "text-offset": [.6, 0]},
    paint: {"text-color": "#fff5d7", "text-halo-color": "#17363d", "text-halo-width": 1.5}},
  {id: "place-pin", type: "circle", source: "pins",
    paint: {"circle-radius": 8, "circle-color": "#ed8863", "circle-stroke-color": "#fff5df", "circle-stroke-width": 2}},
];

function mapStyle() {
  return {
    ...baseStyle,
    glyphs: location.origin + baseStyle.glyphs,
    sprite: location.origin + baseStyle.sprite,
    sources: {
      basemap: {
        type: "vector",
        url: `pmtiles://${location.origin}/tiles/${archive}.pmtiles`,
        attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · <a href="https://protomaps.com/">Protomaps</a>',
      },
      routes: {type: "geojson", data: routeFeatures},
      airports: {type: "geojson", data: airportFeatures},
      pins: {type: "geojson", data: pinFeatures},
    },
    layers: [...baseStyle.layers, ...overlayLayers],
  };
}

function updateBasemap() {
  const view = map.getBounds();
  const withinDetail = map.getZoom() >= 11 && detailBounds.some(([west, south, east, north]) => {
    const shift = 360 * Math.round((map.getCenter().lng - (west + east) / 2) / 360);
    return view.getWest() >= west + shift && view.getEast() <= east + shift
      && view.getSouth() >= south && view.getNorth() <= north;
  });
  const next = withinDetail ? "airports" : "world";
  if (next !== archive) {
    archive = next;
    map.setStyle(mapStyle());
  }
}

function fitMap() {
  const points = [...visibleAirports].map((code) => [airports[code].lon, airports[code].lat]);
  fitCoordinates(points);
}

function fitCoordinates(points) {
  if (!map || byId("map-panel").hidden) return;
  if (!points.length) {
    map.jumpTo({center: [-40, 15], zoom: 2});
    return;
  }
  const lons = points.map(([lon]) => ((lon + 180) % 360 + 360) % 360 - 180).sort((a, b) => a - b);
  const lats = points.map(([, lat]) => lat);
  const gaps = lons.map((value, i) => (lons[i + 1] ?? lons[0] + 360) - value);
  const gap = gaps.indexOf(Math.max(...gaps));
  const west = lons[(gap + 1) % lons.length];
  const east = west + 360 - gaps[gap];
  map.fitBounds([[west, Math.min(...lats)], [east, Math.max(...lats)]], {
    padding: 36, maxZoom: 8, duration: 0,
  });
}

function updateFlightLayers() {
  for (const point of routeFeatures.features) {
    point.properties.selected = point.properties.key === selected;
    point.properties.dim = selected !== null && !point.properties.selected;
  }
  map?.getSource("routes")?.setData(routeFeatures);
  map?.getSource("airports")?.setData(airportFeatures);
  map?.getSource("pins")?.setData(pinFeatures);
}

function showPin(pin) {
  showView("map");
  setRouteSelection(null, pin.name);
  pinFeatures = collection([feature("Point", pin.coordinates, {})]);
  map?.getSource("pins")?.setData(pinFeatures);
  map?.jumpTo({center: pin.coordinates, zoom: 14});
  byId("map-heading").focus({preventScroll: true});
  byId("explorer-toolbar").scrollIntoView({block: "start"});
}

function clearPin() {
  pinFeatures = collection([]);
  map?.getSource("pins")?.setData(pinFeatures);
  byId("map-heading").textContent = "Route map";
}

function renderPins(places) {
  const list = byId("pin-list");
  const search = byId("pin-search");
  const filter = byId("pin-list-filter");
  const more = byId("more-pins");
  const pageSize = 48;
  let matches = [];

  const lists = new Set(places.flatMap(({lists}) => lists));
  for (const name of [...lists].sort((a, b) => a.localeCompare(b))) {
    filter.add(new Option(name, name));
  }

  function appendPage() {
    for (const pin of matches.slice(list.childElementCount, list.childElementCount + pageSize)) {
      const item = element("li");
      const action = element(pin.coordinates ? "button" : "a", undefined, "flight-button");
      if (pin.coordinates) {
        action.type = "button";
        action.addEventListener("click", () => showPin(pin));
      } else {
        action.href = pin.url;
        action.target = "_blank";
        action.rel = "noopener noreferrer";
      }
      action.append(
        element("strong", pin.name),
        element("span", pin.lists.join(" · "), "flight-meta"),
        element("span", pin.coordinates ? "Show on map →" : "Open in Google Maps ↗", "flight-map-label"),
      );
      item.append(action);
      list.append(item);
    }
    more.hidden = list.childElementCount >= matches.length;
  }

  function filterPins() {
    const query = search.value.trim().toLocaleLowerCase();
    matches = places.filter((pin) =>
      (!filter.value || pin.lists.includes(filter.value)) &&
      [pin.name, ...pin.lists].some((label) => label.toLocaleLowerCase().includes(query))
    );
    list.replaceChildren();
    byId("pin-results").textContent = matches.length + (matches.length === 1 ? " place" : " places");
    const empty = byId("empty-pins");
    empty.hidden = matches.length > 0;
    empty.textContent = places.length ? "No places match your search." : "No pins have been published yet.";
    appendPage();
  }

  search.addEventListener("input", filterPins);
  filter.addEventListener("change", filterPins);
  more.addEventListener("click", appendPage);
  filterPins();
}

function inspectAirport(code) {
  const {lon, lat} = airports[code];
  map?.flyTo({center: [lon, lat], zoom: 14, speed: 1.7});
}

function selectRoute(key) {
  clearPin();
  setRouteSelection(selected === key ? null : key);
}

function setRouteSelection(key, heading = "Route map") {
  selected = key;
  byId("map-heading").textContent = heading;
  for (const [routeKey, { button, details }] of rows) {
    const active = routeKey === selected;
    button.setAttribute("aria-expanded", String(active));
    details.hidden = !active;
    if (active) {
      routeList.scrollTop += button.getBoundingClientRect().top - routeList.getBoundingClientRect().top;
    }
  }
  updateFlightLayers();
}

function flightDate(date) {
  return dateLabel.format(new Date(date));
}

function flightMetadata({airline, aircraft, callsign}) {
  return [airline, aircraft || "Aircraft unrecorded", callsign && "Callsign " + callsign].filter(Boolean);
}

function openFlight(flight, key) {
  showView("map");
  clearPin();
  setRouteSelection(key, `${flight.origin} → ${flight.destination} · ${flightDate(flight.date)}`);
  const route = routeFeatures.features.find(({properties}) => properties.key === key);
  fitCoordinates(route.geometry.coordinates);
  const heading = byId("map-heading");
  heading.focus({preventScroll: true});
  byId("explorer-toolbar").scrollIntoView({block: "start"});
}

function renderFlights(routes) {
  const entries = [...routes].flatMap(([key, {entries, distance}]) =>
    entries.map((flight) => ({key, flight, distance}))
  ).sort((a, b) => b.flight.date.localeCompare(a.flight.date));
  flightList.replaceChildren();
  for (const {key, flight, distance} of entries) {
    const {origin, destination, date, comment} = flight;
    const item = element("li");
    const button = element("button", undefined, "flight-button");
    button.type = "button";
    const topline = element("span", undefined, "flight-topline");
    const time = element("time", flightDate(date), "flight-date");
    time.dateTime = date;
    topline.append(element("span", origin + " → " + destination, "flight-route"), time);
    const meta = flightMetadata(flight);
    meta.push(number.format(Math.round(distance)) + " km est.");
    button.append(
      topline,
      element("span", airports[origin].city + " → " + airports[destination].city, "flight-cities"),
      element("span", meta.join(" · "), "flight-meta"),
    );
    if (comment) button.append(element("span", comment, "flight-comment"));
    button.append(element("span", "Show on map →", "flight-map-label"));
    button.addEventListener("click", () => openFlight(flight, key));
    item.append(button);
    flightList.append(item);
  }
  byId("flight-results").textContent = entries.length + (entries.length === 1 ? " flight" : " flights");
  byId("empty-flights").hidden = entries.length > 0;
}

function renderRoute(key, route, index) {
  const {codes, entries, distance} = route;
  const [a, b] = codes;
  const item = element("div", undefined, "route-item");
  const button = element("button", undefined, "route-button");
  button.type = "button";
  button.setAttribute("aria-expanded", "false");
  const name = element("span");
  name.append(
    element("span", a + " ↔ " + b, "route-codes"),
    element("span", airports[a].city + " · " + airports[b].city, "route-cities")
  );
  button.append(name, element("span", entries.length + (entries.length === 1 ? " flight" : " flights"), "route-count"));

  const details = element("div", undefined, "route-detail");
  details.id = "route-detail-" + index;
  details.hidden = true;
  button.setAttribute("aria-controls", details.id);
  details.append(element("p", number.format(Math.round(distance)) + " km per leg"));
  const list = element("ul");
  for (const entry of entries.toSorted((left, right) => right.date.localeCompare(left.date))) {
    const {date, origin, destination, comment} = entry;
    const info = [flightDate(date), origin + " → " + destination, ...flightMetadata(entry)];
    const flight = element("li", info.join(" · "));
    if (comment) flight.append(element("p", comment, "flight-comment"));
    list.append(flight);
  }
  const airportViews = element("div", undefined, "airport-views");
  for (const code of new Set(codes)) {
    const airportView = element("button", "Map near " + code);
    airportView.type = "button";
    airportView.addEventListener("click", () => inspectAirport(code));
    airportViews.append(airportView);
  }
  details.append(list, airportViews);
  item.append(button, details);
  routeList.append(item);
  rows.set(key, {button, details});
  button.addEventListener("click", () => selectRoute(key));
}

function filterFlights() {
  const query = search.value.trim().toLocaleLowerCase();
  const activeYear = year.value;
  const data = flights.filter((flight) =>
    (!activeYear || Number(activeYear) === flight.year) && flight.search.includes(query)
  );
  const counts = new Map();
  const routes = new Map();
  for (const entry of data) {
    const codes = [entry.origin, entry.destination].sort();
    const key = codes.join("-");
    if (!routes.has(key)) {
      const route = {codes, entries: []};
      routes.set(key, Object.assign(route, routeGeometry(route)));
    }
    routes.get(key).entries.push(entry);
    for (const code of codes) counts.set(code, (counts.get(code) ?? 0) + 1);
  }

  visibleAirports = new Set(counts.keys());
  selected = null;
  clearPin();
  rows.clear();
  routeList.replaceChildren();
  const sorted = [...routes].sort(([ka, a], [kb, b]) => b.entries.length - a.entries.length || ka.localeCompare(kb));
  sorted.forEach(([key, route], index) => renderRoute(key, route, index));
  renderFlights(routes);
  routeFeatures = collection(sorted.map(([key, {points}]) => feature("LineString", points, {key})));
  airportFeatures = collection([...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a)).map((code) => {
    const {lat, lon} = airports[code];
    return feature("Point", [lon, lat], {code});
  }));
  updateFlightLayers();
  fitMap();

  const distance = sorted.reduce((sum, [, route]) => sum + route.distance * route.entries.length, 0);
  byId("flight-count").textContent = number.format(data.length);
  byId("airport-count").textContent = number.format(counts.size);
  byId("route-count").textContent = number.format(routes.size);
  byId("distance").textContent = number.format(Math.round(distance));
  byId("result-count").textContent = routes.size + (routes.size === 1 ? " route" : " routes") + " · " + data.length + (data.length === 1 ? " flight" : " flights");
  byId("clear").hidden = !(query || activeYear);
  byId("map-status").textContent = data.length ? "" : "No flights match these filters.";
  if (!data.length) routeList.append(element("p", "Try a different airport, airline, or year.", "empty"));
}

function showView(name) {
  for (const tab of viewTabs) {
    const active = tab.id === name + "-tab";
    tab.setAttribute("aria-selected", String(active));
    tab.tabIndex = active ? 0 : -1;
    byId(tab.getAttribute("aria-controls")).hidden = !active;
  }
  byId("flight-filters").hidden = name === "pins";
  if (name === "map") map?.resize();
}

function wireControls() {
  for (const tab of viewTabs) {
    tab.addEventListener("click", () => {
      const returningToMap = tab.id === "map-tab" && byId("map-panel").hidden;
      showView(tab.id.slice(0, -4));
      if (returningToMap) {
        clearPin();
        fitMap();
      }
    });
    tab.addEventListener("keydown", (event) => {
      const keys = ["Home", "End", "ArrowLeft", "ArrowRight"];
      const index = keys.indexOf(event.key);
      if (index === -1) return;
      const current = viewTabs.indexOf(tab);
      const offset = event.key === "ArrowLeft" ? -1 : 1;
      const next = viewTabs[index < 2 ? index * (viewTabs.length - 1) :
        (current + offset + viewTabs.length) % viewTabs.length];
      event.preventDefault();
      next.focus();
      next.click();
    });
  }
  search.addEventListener("input", filterFlights);
  year.addEventListener("change", filterFlights);
  byId("clear").addEventListener("click", () => {
    search.value = "";
    year.value = "";
    filterFlights();
    search.focus();
  });
  byId("zoom-in").addEventListener("click", () => map?.zoomIn());
  byId("zoom-out").addEventListener("click", () => map?.zoomOut());
  byId("fit").addEventListener("click", () => {
    clearPin();
    fitMap();
  });
}

function startMap() {
  map = new MapView({
    container: "map",
    style: mapStyle(),
    center: [-40, 15],
    zoom: 2,
    maxZoom: 18,
    maxPitch: 0,
    dragRotate: false,
    pitchWithRotate: false,
    attributionControl: {compact: false},
  });
  map.touchZoomRotate.disableRotation();
  map.on("moveend", updateBasemap);
  map.on("style.load", updateFlightLayers);
  map.on("click", (event) => {
    if (!map.getLayer("flight-airports")) return;
    const {x, y} = event.point;
    const hits = map.queryRenderedFeatures([[x - 5, y - 5], [x + 5, y + 5]], {
      layers: ["flight-airports", "flight-routes"],
    });
    const airport = hits.find((item) => item.layer.id === "flight-airports");
    if (airport) {
      search.value = airport.properties.code;
      filterFlights();
    } else if (hits.length) {
      selectRoute(hits[0].properties.key);
    }
  });
  map.on("error", ({error}) => {
    console.error(error);
    byId("map-status").textContent = "Some map details could not load.";
  });
  fitMap();
}

async function loadJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ": HTTP " + response.status);
  return response.json();
}

async function start() {
  const [data, style, regions, pins] = await Promise.all([
    loadJSON("/flights.json"), loadJSON("/map-style.json"), loadJSON("/map-coverage.json"),
    loadJSON("/pins.json"),
  ]);
  baseStyle = style;
  detailBounds = regions.coordinates.map(([ring]) => [...ring[0], ...ring[2]]);
  airports = data.airports;
  flights = data.flights;
  const countryNames = new Intl.DisplayNames("en", {type: "region"});
  for (const flight of flights) {
    flight.year = Number(flight.date.slice(0, 4));
    const fields = [flight.origin, flight.destination, flight.airline, flight.aircraft];
    for (const code of [flight.origin, flight.destination]) {
      const airport = airports[code];
      fields.push(airport.city, airport.name, countryNames.of(airport.country));
    }
    flight.search = fields.join(" ").toLocaleLowerCase();
  }
  const years = [...new Set(flights.map((flight) => flight.year))].sort((a, b) => b - a);
  for (const option of years) year.add(new Option(option, option));
  if (years.length) {
    byId("date-range").textContent = years.length === 1 ? years[0] : years.at(-1) + " — " + years[0];
    byId("date-range").hidden = false;
  }
  wireControls();
  renderPins(pins);
  filterFlights();
  try {
    startMap();
  } catch (error) {
    byId("map-status").textContent = "The interactive map requires WebGL.";
    console.error(error);
  }
}

start().catch((error) => {
  byId("map-status").textContent = "The flight log could not load. Try refreshing.";
  console.error(error);
});
