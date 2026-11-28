"use strict";

const byId = (id) => document.getElementById(id);
const number = new Intl.NumberFormat("en");
const degrees = Math.PI / 180;
const svg = byId("map");
const search = byId("search");
const year = byId("year");
const routeList = byId("route-list");
const svgNS = "http://www.w3.org/2000/svg";
const view = { x: -40, y: 0, span: 130 };
const rows = new Map();
let airports;
let flights;
let visibleAirports = new Set();
let selected = null;
let mapScale = 1;
let airportDots = [];
let pointer;

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function graphic(tag, properties) {
  const node = document.createElementNS(svgNS, tag);
  for (const [name, value] of Object.entries(properties)) node.setAttribute(name, value);
  return node;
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
    route.push([lon, -Math.atan2(z, Math.hypot(x, y)) / degrees]);
  }
  return { distance: angle * 6371, points: route };
}

function mapAspect() {
  return svg.clientWidth / Math.max(svg.clientHeight, 1) || 1;
}

function drawView() {
  const aspect = mapAspect();
  const width = view.span * Math.max(1, aspect);
  const height = view.span * Math.max(1, 1 / aspect);
  const x = view.x - width / 2;
  const y = view.y - height / 2;
  svg.setAttribute("viewBox", [x, y, width, height].join(" "));
  mapScale = width / Math.max(svg.clientWidth, 1);
  const occupied = [];
  for (const {dot, label, lon, lat} of airportDots) {
    dot.setAttribute("r", 3.3 * mapScale);
    label.setAttribute("x", lon + 5 * mapScale);
    label.setAttribute("y", -lat + 3 * mapScale);
    label.setAttribute("font-size", 10 * mapScale);
    label.setAttribute("stroke-width", 2 * mapScale);
    const px = (lon - x) / mapScale;
    const py = (-lat - y) / mapScale;
    const show = px > 48 && py > 12 && px < svg.clientWidth - 26 && py < svg.clientHeight - 16
      && !occupied.some(([ox, oy]) => Math.abs(px - ox) < 31 && Math.abs(py - oy) < 15);
    label.toggleAttribute("hidden", !show);
    if (show) occupied.push([px, py]);
  }
}

function fitMap() {
  const points = [...visibleAirports].map((code) => airports[code]);
  if (points.length === 0) {
    Object.assign(view, { x: -40, y: -15, span: 115 });
    drawView();
    return;
  }
  const lons = points.map(({lon}) => lon).sort((a, b) => a - b);
  const lats = points.map(({lat}) => lat);
  const gaps = lons.map((value, i) => (lons[i + 1] ?? lons[0] + 360) - value);
  const gap = gaps.indexOf(Math.max(...gaps));
  const west = lons[(gap + 1) % lons.length];
  const longitudeSpan = 360 - gaps[gap];
  const north = Math.max(...lats);
  const south = Math.min(...lats);
  const aspect = mapAspect();
  view.x = ((west + longitudeSpan / 2 + 540) % 360) - 180;
  view.y = -(north + south) / 2;
  view.span = Math.max(8, (longitudeSpan + 32) / Math.max(1, aspect), (north - south + 25) / Math.max(1, 1 / aspect));
  drawView();
}

function changeZoom(factor, anchorX = 0, anchorY = 0) {
  const span = Math.min(190, Math.max(3, view.span * factor));
  const shift = mapScale * (1 - span / view.span);
  view.x += anchorX * shift;
  view.y += anchorY * shift;
  view.span = span;
  drawView();
}

function selectRoute(key, scroll = false) {
  selected = selected === key ? null : key;
  for (const [routeKey, { group, button, details }] of rows) {
    const active = routeKey === selected;
    button.setAttribute("aria-expanded", String(active));
    details.hidden = !active;
    group.classList.toggle("selected", active);
    group.classList.toggle("dim", selected !== null && !active);
    if (active && scroll) {
      routeList.scrollTop += button.getBoundingClientRect().top - routeList.getBoundingClientRect().top;
      if (window.matchMedia("(max-width: 790px)").matches) button.scrollIntoView({block: "nearest"});
    }
  }
}

function renderRoute(key, route, index) {
  const {codes, entries, points, distance} = route;
  const [a, b] = codes;
  const group = graphic("g", { class: "map-route", "data-route": key });
  const path = "M" + points.map(([x, y]) => x.toFixed(3) + "," + y.toFixed(3)).join(" ");
  for (const offset of [-360, 0, 360]) {
    for (const className of ["route-line", "route-hit"]) {
      group.append(graphic("path", { d: path, transform: "translate(" + offset + ")", class: className }));
    }
  }
  byId("routes").append(group);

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
  for (const entry of entries.toSorted((left, right) => right.year - left.year)) {
    const info = [entry.year, entry.origin + " → " + entry.destination, entry.airline, entry.aircraft].filter(Boolean);
    list.append(element("li", info.join(" · ")));
  }
  details.append(list);
  item.append(button, details);
  routeList.append(item);
  rows.set(key, {group, button, details});
  button.addEventListener("click", () => selectRoute(key));
}

function renderAirports(counts) {
  airportDots = [];
  const group = byId("airports");
  group.replaceChildren();
  const codes = [...counts.keys()].sort((a, b) => counts.get(b) - counts.get(a) || a.localeCompare(b));
  for (const code of codes) {
    const {lat, lon, name} = airports[code];
    for (const offset of [-360, 0, 360]) {
      const x = lon + offset;
      const dot = graphic("circle", { cx: x, cy: -lat, class: "airport-dot", "data-airport": code });
      const title = graphic("title", {});
      title.textContent = code + " · " + name;
      dot.append(title);
      const label = graphic("text", { class: "airport-label" });
      label.textContent = code;
      group.append(dot, label);
      airportDots.push({dot, label, lon: x, lat});
    }
  }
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
  rows.clear();
  byId("routes").replaceChildren();
  routeList.replaceChildren();
  const sorted = [...routes].sort(([ka, a], [kb, b]) => b.entries.length - a.entries.length || ka.localeCompare(kb));
  sorted.forEach(([key, route], index) => renderRoute(key, route, index));
  renderAirports(counts);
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

function wireControls() {
  search.addEventListener("input", filterFlights);
  year.addEventListener("change", filterFlights);
  byId("clear").addEventListener("click", () => {
    search.value = "";
    year.value = "";
    filterFlights();
    search.focus();
  });
  byId("zoom-in").addEventListener("click", () => changeZoom(.72));
  byId("zoom-out").addEventListener("click", () => changeZoom(1 / .72));
  byId("fit").addEventListener("click", fitMap);
  svg.addEventListener("wheel", (event) => {
    const {deltaMode, deltaY} = event;
    if (event.ctrlKey || event.metaKey || !deltaY) return;
    event.preventDefault();
    const {left, top, width, height} = svg.getBoundingClientRect();
    let delta = deltaY;
    if (deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= 16;
    if (deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= height;
    changeZoom(
      Math.exp(Math.max(-120, Math.min(120, delta)) * .002),
      event.clientX - left - width / 2,
      event.clientY - top - height / 2
    );
  }, {passive: false});
  svg.addEventListener("pointerdown", (event) => {
    if (event.button === 0 && event.isPrimary) {
      pointer = { id: event.pointerId, sx: event.clientX, sy: event.clientY, x: view.x, y: view.y, moved: false };
    }
  });
  svg.addEventListener("pointermove", (event) => {
    if (pointer?.id !== event.pointerId) return;
    const dx = event.clientX - pointer.sx;
    const dy = event.clientY - pointer.sy;
    if (!pointer.moved && Math.hypot(dx, dy) < 5) return;
    if (!pointer.moved) {
      pointer.moved = true;
      svg.setPointerCapture(event.pointerId);
      svg.classList.add("dragging");
    }
    view.x = Math.max(-225, Math.min(225, pointer.x - dx * mapScale));
    view.y = Math.max(-80, Math.min(80, pointer.y - dy * mapScale));
    drawView();
  });
  for (const type of ["pointerup", "pointercancel", "pointerleave"]) {
    svg.addEventListener(type, () => {
      pointer = undefined;
      svg.classList.remove("dragging");
    });
  }
  svg.addEventListener("click", (event) => {
    const airport = event.target.closest("[data-airport]");
    const route = event.target.closest("[data-route]");
    if (airport) {
      search.value = airport.dataset.airport;
      filterFlights();
    } else if (route) {
      selectRoute(route.dataset.route, true);
    }
  });
  new ResizeObserver(drawView).observe(svg);
}

async function loadJSON(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(url + ": HTTP " + response.status);
  return response.json();
}

async function start() {
  const [data, basemap] = await Promise.all([loadJSON("/flights.json"), loadJSON("/basemap.json")]);
  airports = data.airports;
  flights = data.flights;
  const countryNames = new Intl.DisplayNames("en", {type: "region"});
  for (const flight of flights) {
    const fields = [flight.origin, flight.destination, flight.airline, flight.aircraft];
    for (const code of [flight.origin, flight.destination]) {
      const airport = airports[code];
      fields.push(airport.city, airport.name, countryNames.of(airport.country));
    }
    flight.search = fields.join(" ").toLocaleLowerCase();
  }
  byId("land").setAttribute("d", basemap.land);
  byId("borders").setAttribute("d", basemap.borders);
  const years = [...new Set(flights.map((flight) => flight.year))].sort((a, b) => b - a);
  for (const option of years) year.add(new Option(option, option));
  if (years.length) {
    byId("date-range").textContent = years.length === 1 ? years[0] : years.at(-1) + " — " + years[0];
    byId("date-range").hidden = false;
  }
  wireControls();
  filterFlights();
}

start().catch((error) => {
  byId("map-status").textContent = "The flight log could not load. Try refreshing.";
  console.error(error);
});
