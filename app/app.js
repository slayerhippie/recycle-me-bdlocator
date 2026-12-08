/* Recycle.me – Oregon recycling locator (no build step, no paid services). */
(() => {
  "use strict";

  const DEPOSIT_FILTERS = [
    { id: "full_service_redemption_center", label: "Full-service center", words: ["full service", "full-service", "redemption center"] },
    { id: "hand_count", label: "Hand count", words: ["hand count", "handcount", "hand-count"] },
    { id: "bottledrop_express", label: "BottleDrop Express", words: ["express"] },
    { id: "dealer_redemption_center", label: "Dealer center", words: ["dealer"] },
    { id: "self_serve_machine", label: "Self-serve machines", words: ["machine", "machines", "self serve", "self-serve"] },
    { id: "green_bag_drop", label: "Green Bag drop", words: ["green bag", "blue bag", "bag drop"] },
    { id: "bottledrop_plus", label: "BottleDrop Plus", words: ["plus"] },
    { id: "retail_exempt_limit", label: "Retailer (144/day)", words: ["144"] },
    { id: "retail_zone_limited", label: "Retailer (24 limit)", words: [] },
    { id: "retail_zone_no_returns", label: "Retailer (may refuse)", words: [] },
  ];
  const MATERIAL_FILTERS = [
    { id: "beverage_containers", label: "Bottles & cans", words: ["bottle", "bottles", "can", "cans", "deposit", "containers"] },
    { id: "electronics", label: "Electronics", words: ["electronic", "electronics", "computer", "computers", "tv", "tvs", "monitor", "e-waste", "ewaste"] },
    { id: "batteries", label: "Batteries", words: ["battery", "batteries"] },
    { id: "paint", label: "Paint", words: ["paint"] },
    { id: "household_hazardous_waste", label: "Hazardous waste", words: ["hazardous", "chemicals", "hhw"] },
    { id: "metals_scrap", label: "Scrap metal", words: ["metal", "scrap", "aluminum", "copper", "steel"] },
    { id: "glass", label: "Glass", words: ["glass"] },
    { id: "paper_cardboard", label: "Paper & cardboard", words: ["paper", "cardboard"] },
    { id: "plastics", label: "Plastics", words: ["plastic", "plastics"] },
    { id: "textiles", label: "Textiles", words: ["clothes", "clothing", "textile", "textiles"] },
    { id: "appliances", label: "Appliances", words: ["appliance", "appliances", "fridge"] },
    { id: "motor_oil", label: "Motor oil", words: ["oil"] },
    { id: "yard_debris", label: "Yard debris", words: ["yard", "green waste"] },
    { id: "styrofoam", label: "Styrofoam", words: ["styrofoam", "foam"] },
    { id: "general_recycling", label: "General recycling", words: ["recycling", "transfer station", "landfill"] },
  ];
  const DEP_LABEL = Object.fromEntries(DEPOSIT_FILTERS.map(f => [f.id, f.label]));
  const MAT_LABEL = Object.fromEntries(MATERIAL_FILTERS.map(f => [f.id, f.label]));
  const OREGON_CENTER = [44.0, -120.5];
  const MAX_LIST = 150;

  const state = {
    sites: [], dep: new Set(), mat: new Set(), text: "", origin: null, originLabel: "", activeId: null, favOnly: false, generated: "", rows: [],
    radius: 0,                       // miles; 0 = any distance
    route: null,                     // { from, to, coords, proj, cum, miles, minutes, steps, approx }
    routeEnds: { from: null, to: null }, // { latlng, label }
    detour: 2, stops: new Set(), picking: null,
  };
  const REPO = "https://github.com/slayerhippie/recycle-me-bdlocator";
  const favs = new Set(JSON.parse(localStorage.getItem("favorites") || "[]"));
  const saveFavs = () => localStorage.setItem("favorites", JSON.stringify([...favs]));
  const $ = s => document.querySelector(s);
  const listEl = $("#list"), statusEl = $("#status"), tpl = $("#item-tpl");

  // ---------- map ----------
  const map = L.map("map", { zoomControl: true }).setView(OREGON_CENTER, 7);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map);
  const markers = L.layerGroup().addTo(map);
  let originMarker = null;
  const markerById = new Map();

  function color(s) {
    const d = s.deposit_types;
    if (d.includes("full_service_redemption_center")) return "#1f7a4d";
    if (d.includes("bottledrop_express") || d.includes("dealer_redemption_center")) return "#2a9d8f";
    if (d.length) return "#8ab17d";
    if (s.materials.includes("electronics")) return "#3a6ea5";
    if (s.materials.includes("household_hazardous_waste") || s.materials.includes("paint") || s.materials.includes("batteries")) return "#c0392b";
    return "#e9a23b";
  }

  // ---------- helpers ----------
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function miles(a, b) {
    const R = 3958.8, toR = x => x * Math.PI / 180;
    const dLat = toR(b[0] - a[0]), dLng = toR(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toR(a[0])) * Math.cos(toR(b[0])) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  }
  const fmtMi = d => d < 10 ? d.toFixed(1) : String(Math.round(d));

  // ---------- route geometry (planar approximation, accurate to well under 1% across Oregon) ----------
  const MI_PER_DEG_LAT = 69.05;
  function projector(lat0) {
    const kx = MI_PER_DEG_LAT * Math.cos(lat0 * Math.PI / 180);
    return ([lat, lng]) => [lng * kx, lat * MI_PER_DEG_LAT];
  }
  function prepareRoute(coords) {
    const lat0 = coords.reduce((a, c) => a + c[0], 0) / coords.length;
    const P = projector(lat0);
    const proj = coords.map(P);
    const cum = [0];
    for (let i = 1; i < proj.length; i++) cum.push(cum[i - 1] + Math.hypot(proj[i][0] - proj[i - 1][0], proj[i][1] - proj[i - 1][1]));
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [x, y] of proj) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
    return { P, proj, cum, box: [minX, minY, maxX, maxY] };
  }
  // Distance (mi) from a point to the route, and how far along the route (mi) its closest point is.
  function locateOnRoute(r, latlng, maxOff) {
    const [px, py] = r.P(latlng);
    const [minX, minY, maxX, maxY] = r.box;
    if (px < minX - maxOff || px > maxX + maxOff || py < minY - maxOff || py > maxY + maxOff) return null;
    let best = Infinity, along = 0;
    const pr = r.proj;
    for (let i = 1; i < pr.length; i++) {
      const [ax, ay] = pr[i - 1], [bx, by] = pr[i];
      const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d < best) { best = d; along = r.cum[i - 1] + t * (r.cum[i] - r.cum[i - 1]); }
    }
    return { off: best, along };
  }

  function fullAddress(s) { return [s.address, s.city, "OR", s.zip].filter(Boolean).join(", ").replace(", OR, ", ", OR "); }
  const ll = p => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  // Google Maps trip from route start to end, through the given stops (max 9 waypoints in the URL format).
  function tripUrl(stops) {
    const { from, to } = state.routeEnds;
    const u = new URL("https://www.google.com/maps/dir/");
    u.searchParams.set("api", "1");
    u.searchParams.set("origin", ll(from.latlng));
    u.searchParams.set("destination", ll(to.latlng));
    u.searchParams.set("travelmode", "driving");
    if (stops.length) u.searchParams.set("waypoints", stops.slice(0, 9).map(s => `${s.lat},${s.lng}`).join("|"));
    return u.toString();
  }
  function directionsUrl(s) {
    if (state.route && s.lat != null) return tripUrl([s]);
    const dest = s.lat != null ? `${s.lat},${s.lng}` : fullAddress(s);
    const apple = /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent) && "ontouchend" in document;
    return apple ? `https://maps.apple.com/?daddr=${encodeURIComponent(dest)}`
                 : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(dest)}`;
  }

  // City / ZIP centroids built from the data itself, so search works offline.
  const places = new Map();
  function buildPlaces() {
    const acc = new Map();
    for (const s of state.sites) {
      if (s.lat == null) continue;
      for (const key of [s.city && s.city.toLowerCase(), s.zip]) {
        if (!key) continue;
        const a = acc.get(key) || [0, 0, 0];
        a[0] += s.lat; a[1] += s.lng; a[2]++;
        acc.set(key, a);
      }
    }
    for (const [k, [la, ln, n]] of acc) places.set(k, [la / n, ln / n]);
  }

  // ---------- query parsing (typed or spoken) ----------
  function parseQuery(raw) {
    let q = " " + raw.toLowerCase().replace(/\.(?!\d)/g, " ").replace(/[^\w\s.'-]/g, " ").replace(/\s+/g, " ") + " ";
    const dep = new Set(), mat = new Set();
    let near = null, nearLabel = "", radius = null, route = null;
    // "within 10 miles", "5 mi", "25 mile radius", "in 3 miles"
    const dist = q.match(/ (?:(?:within|in|under|inside|less than) )?(\d+(?:\.\d+)?) ?(?:miles?|mi)(?: radius)?(?: (?:of|from|around))? /);
    if (dist) { radius = parseFloat(dist[1]); q = q.replace(dist[0], " "); }
    // "from Salem to Bend" -> route search
    const ft = q.match(/ (?:(?:on|along) (?:the |my )?(?:way|route) )?from (.+?) to (.+?) $/);
    if (ft) { route = { from: ft[1].trim(), to: ft[2].trim() }; q = q.slice(0, ft.index) + " "; }
    for (const f of DEPOSIT_FILTERS) for (const w of f.words) if (q.includes(" " + w + " ")) { dep.add(f.id); q = q.replace(" " + w + " ", " "); }
    for (const f of MATERIAL_FILTERS) for (const w of f.words) if (q.includes(" " + w + " ")) { mat.add(f.id); q = q.replace(" " + w + " ", " "); }
    const zip = q.match(/\b97\d{3}\b/);
    if (zip && places.has(zip[0])) { near = places.get(zip[0]); nearLabel = zip[0]; q = q.replace(zip[0], " "); }
    if (!near) {
      // longest city name contained in the query
      let best = "";
      for (const k of places.keys()) if (isNaN(k) && k.length > best.length && q.includes(" " + k + " ")) best = k;
      if (best) { near = places.get(best); nearLabel = best.replace(/\b\w/g, c => c.toUpperCase()); q = q.replace(" " + best + " ", " "); }
    }
    const filler = /\b(find|show|within|of|from|on|along|way|route|miles?|mi|radius|me|the|a|an|nearest|near|closest|close|to|in|at|for|where|can|i|is|are|centers?|sites?|locations?|places?|drop|off|dropoff|recycle|return|returns|my|please|around|oregon|or)\b/g;
    const text = q.replace(filler, " ").replace(/\s+/g, " ").trim();
    return { dep, mat, near, nearLabel, text, radius, route };
  }

  function applyQuery(raw) {
    const p = parseQuery(raw);
    if (p.dep.size || p.mat.size) { state.dep.clear(); state.mat.clear(); p.dep.forEach(d => state.dep.add(d)); p.mat.forEach(m => state.mat.add(m)); syncChips(); }
    if (p.radius != null) setRadius(p.radius);
    state.text = p.text;
    if (p.route) {
      openRoutePanel(true);
      const tc = t => t.replace(/\b\w/g, c => c.toUpperCase());
      $("#r-from").value = tc(p.route.from); $("#r-to").value = tc(p.route.to);
      state.routeEnds.from = state.routeEnds.to = null;
      planRoute();
      return;
    }
    if (p.near) { setOrigin(p.near, p.nearLabel, false); }
    render(true);
  }

  // ---------- filtering & rendering ----------
  function matches(s) {
    if (state.favOnly && !favs.has(s.id)) return false;
    if (state.dep.size && !s.deposit_types.some(d => state.dep.has(d))) return false;
    if (state.mat.size && !s.materials.some(m => state.mat.has(m))) return false;
    if (state.text) {
      const hay = `${s.name} ${s.address} ${s.city} ${s.zip} ${s.notes}`.toLowerCase();
      if (!state.text.split(" ").every(w => hay.includes(w))) return false;
    }
    return true;
  }

  function render(fit) {
    let rows = state.sites.filter(matches);
    const r = state.route;
    if (r) {
      // Along-route mode: keep sites within the detour distance, ordered from start to end.
      const out = [];
      for (const s of rows) {
        if (s.lat == null) continue;
        const hit = locateOnRoute(r, [s.lat, s.lng], state.detour);
        if (hit && hit.off <= state.detour) { s._off = hit.off; s._along = hit.along; s._d = hit.off; out.push(s); }
      }
      out.sort((a, b) => a._along - b._along);
      rows = out;
      for (const id of [...state.stops]) if (!rows.some(s => s.id === id)) state.stops.delete(id);
    } else {
      const origin = state.origin || [map.getCenter().lat, map.getCenter().lng];
      for (const s of rows) s._d = s.lat != null ? miles(origin, [s.lat, s.lng]) : Infinity;
      if (state.radius) rows = rows.filter(s => s._d <= state.radius);
      rows.sort((a, b) => a._d - b._d);
      drawRadius(origin);
    }
    state.rows = rows;

    markers.clearLayers(); markerById.clear();
    for (const s of rows) {
      if (s.lat == null) continue;
      const m = L.circleMarker([s.lat, s.lng], { radius: s.deposit_types.includes("full_service_redemption_center") ? 9 : 6, color: "#fff", weight: 1.5, fillColor: color(s), fillOpacity: .9 });
      m.bindPopup(`<strong>${esc(s.name)}</strong><br>${esc(fullAddress(s))}<br><a href="${esc(directionsUrl(s))}" target="_blank" rel="noopener">Directions</a>`);
      m.on("click", () => highlight(s.id, true));
      m.addTo(markers); markerById.set(s.id, m);
    }

    listEl.textContent = "";
    for (const s of rows.slice(0, MAX_LIST)) listEl.appendChild(itemFor(s));
    const n = `${rows.length.toLocaleString()} site${rows.length === 1 ? "" : "s"}`;
    if (r) {
      statusEl.textContent = `${n} within ${fmtMi(state.detour)} mi of your route, in order from start` + (rows.length > MAX_LIST ? ` (showing first ${MAX_LIST})` : "");
      updateTrip();
    } else if (state.radius) {
      const where = state.originLabel ? (state.originLabel === "you" ? "you" : state.originLabel) : "the map center";
      statusEl.textContent = `${n} within ${state.radius} mi of ${where}` + (state.origin ? "" : " (tap 📍 or search a city to measure from there)") + (rows.length > MAX_LIST ? ` (showing closest ${MAX_LIST})` : "");
    } else {
      const where = state.originLabel ? ` nearest ${state.originLabel}` : "";
      statusEl.textContent = `${n}${where}` + (rows.length > MAX_LIST ? ` (showing closest ${MAX_LIST})` : "");
    }

    if (fit && r) {
      map.fitBounds(routeLine.getBounds(), { padding: [30, 30] });
    } else if (fit && state.radius && state.origin) {
      map.fitBounds(L.latLng(state.origin).toBounds(state.radius * 1609.34 * 2), { padding: [20, 20] });
    } else if (fit && state.radius) {
      // measuring from the map center: keep the view where it is
    } else if (fit) {
      const pts = rows.filter(s => s.lat != null).slice(0, state.origin ? 10 : 400).map(s => [s.lat, s.lng]);
      if (state.origin) pts.push(state.origin);
      if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
    }
  }

  function itemFor(s) {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = s.id;
    li.querySelector(".item-name").textContent = s.name;
    const distEl = li.querySelector(".item-dist");
    if (state.route) {
      distEl.textContent = `mile ${fmtMi(s._along)}`;
      distEl.title = `${fmtMi(s._off)} mi off the route (straight line)`;
      distEl.insertAdjacentHTML("beforeend", `<small>${s._off < 0.1 ? "on route" : fmtMi(s._off) + " mi off"}</small>`);
    } else {
      distEl.textContent = (state.origin || state.radius) && isFinite(s._d) ? `${fmtMi(s._d)} mi` : "";
    }
    li.querySelector(".item-addr").textContent = fullAddress(s);
    const tags = li.querySelector(".item-tags");
    for (const d of s.deposit_types) tags.insertAdjacentHTML("beforeend", `<span class="tag dep">${esc(DEP_LABEL[d] || d)}</span>`);
    for (const m of s.materials) if (m !== "beverage_containers") tags.insertAdjacentHTML("beforeend", `<span class="tag">${esc(MAT_LABEL[m] || m)}</span>`);
    li.querySelector(".item-accept").textContent = s.deposit_acceptance || "";
    li.querySelector(".item-hours").textContent = s.hours ? `Hours: ${s.hours}` : "";
    li.querySelector(".item-notes").textContent = s.notes || "";
    const dir = li.querySelector(".dir");
    dir.href = directionsUrl(s);
    if (state.route && s.lat != null) { dir.textContent = "Directions via here"; dir.title = "Directions from your start to your end, stopping here"; }
    const stop = li.querySelector(".stop");
    if (state.route && s.lat != null) {
      stop.hidden = false;
      const setStop = () => { const on = state.stops.has(s.id); stop.setAttribute("aria-pressed", on); stop.textContent = on ? "✓ Stop added" : "＋ Add stop"; };
      setStop();
      stop.addEventListener("click", () => {
        if (state.stops.has(s.id)) state.stops.delete(s.id);
        else if (state.stops.size >= 9) { statusEl.textContent = "Google Maps allows up to 9 stops in one trip."; return; }
        else state.stops.add(s.id);
        setStop(); updateTrip();
      });
    }
    const call = li.querySelector(".call");
    if (s.phone) call.href = "tel:" + s.phone.replace(/[^\d+]/g, ""), call.textContent = `Call ${s.phone}`; else call.hidden = true;
    const web = li.querySelector(".web");
    if (s.website) web.href = s.website; else web.hidden = true;
    const show = li.querySelector(".show");
    if (s.lat == null) show.hidden = true;
    show.addEventListener("click", () => highlight(s.id, false, true));
    li.querySelector(".item-src").textContent = `Source: ${s.sources.join(", ")} · checked ${s.last_verified}`;
    const fav = li.querySelector(".fav");
    const setFav = () => { fav.setAttribute("aria-pressed", favs.has(s.id)); fav.textContent = favs.has(s.id) ? "★" : "☆"; };
    setFav();
    fav.addEventListener("click", () => { favs.has(s.id) ? favs.delete(s.id) : favs.add(s.id); saveFavs(); setFav(); if (state.favOnly) render(false); });
    const body = `Site: ${s.name}\nAddress: ${fullAddress(s)}\nSite id: ${s.id}\n\nWhat's wrong (closed, wrong hours, wrong phone, doesn't accept something)?\n`;
    li.querySelector(".report").href = `${REPO}/issues/new?title=${encodeURIComponent("Site problem: " + s.name)}&body=${encodeURIComponent(body)}&labels=data-problem`;
    return li;
  }

  function highlight(id, scrollList, panMap) {
    state.activeId = id;
    listEl.querySelectorAll(".item.active").forEach(e => e.classList.remove("active"));
    const li = listEl.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (li) { li.classList.add("active"); if (scrollList) li.scrollIntoView({ behavior: "smooth", block: "nearest" }); }
    const m = markerById.get(id);
    if (m && panMap) {
      document.querySelector(".layout").classList.add("show-map"); $("#toggle-view").textContent = "Show list";
      map.setView(m.getLatLng(), 15); m.openPopup();
    }
  }

  function setOrigin(latlng, label, rerender = true) {
    state.origin = latlng; state.originLabel = label;
    if (originMarker) originMarker.remove();
    originMarker = L.marker(latlng, { title: label || "You" }).addTo(map);
    if (rerender) render(true);
  }

  // ---------- distance filter ----------
  let radiusCircle = null;
  function drawRadius(center) {
    if (radiusCircle) { radiusCircle.remove(); radiusCircle = null; }
    if (!state.radius || state.route) return;
    radiusCircle = L.circle(center, { radius: state.radius * 1609.34, color: "#1f7a4d", weight: 1.5, fillOpacity: .05, interactive: false }).addTo(map);
  }
  function setRadius(mi) {
    state.radius = mi > 0 ? mi : 0;
    const sel = $("#radius");
    if (state.radius && ![...sel.options].some(o => +o.value === state.radius)) {
      const o = new Option(`${state.radius} mi`, state.radius);
      sel.add(o);
      [...sel.options].sort((a, b) => a.value - b.value).forEach(x => sel.add(x));
    }
    sel.value = String(state.radius);
  }

  // ---------- route search ----------
  map.createPane("route").style.zIndex = 350; // under the site markers so they stay tappable
  const routeLine = L.polyline([], { pane: "route", color: "#1f6fd1", weight: 5, opacity: .75, interactive: false });
  const corridor = L.polyline([], { pane: "route", color: "#1f6fd1", opacity: .12, lineCap: "round", lineJoin: "round", interactive: false });
  const pinIcon = t => L.divIcon({ className: "route-pin", html: `<span class="pin pin-${t.toLowerCase()}">${t}</span>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  const endMarkers = { from: null, to: null };

  function nearestPlaceName(latlng) {
    let best = null, bd = Infinity;
    for (const [k, v] of places) if (isNaN(k)) { const d = miles(latlng, v); if (d < bd) { bd = d; best = k; } }
    return best ? best.replace(/\b\w/g, c => c.toUpperCase()) : "";
  }
  function pointLabel(latlng) {
    const near = nearestPlaceName(latlng);
    return near ? `Pin near ${near}` : `Pin ${latlng[0].toFixed(4)}, ${latlng[1].toFixed(4)}`;
  }

  async function fetchJson(url, ms = 12000) {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r.json();
    } finally { clearTimeout(t); }
  }

  // Address -> [lat, lng]. Uses the app's own city/ZIP list first (works offline), then Nominatim.
  const geoCache = JSON.parse(localStorage.getItem("geocodes") || "{}");
  async function geocode(text) {
    const raw = text.trim();
    const m = raw.match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (m) return { latlng: [+m[1], +m[2]], label: raw };
    const key = raw.toLowerCase().replace(/[,.]/g, " ").replace(/\b(or|oregon)\b/g, " ").replace(/\s+/g, " ").trim();
    if (places.has(key)) return { latlng: places.get(key), label: raw };
    if (geoCache[key]) return geoCache[key];
    if (!navigator.onLine) throw new Error(`"${raw}" needs a connection to look up. Offline, use a city name, a ZIP, 📍 or a map pin.`);
    const u = new URL("https://nominatim.openstreetmap.org/search");
    u.search = new URLSearchParams({ q: /\b(or|oregon)\b/i.test(raw) ? raw : `${raw}, Oregon`, format: "jsonv2", limit: "1", countrycodes: "us", viewbox: "-124.9,46.4,-116.3,41.9" });
    const res = await fetchJson(u);
    if (!res.length) throw new Error(`Couldn't find "${raw}". Try a fuller address, a city or a ZIP.`);
    const out = { latlng: [+res[0].lat, +res[0].lon], label: raw };
    geoCache[key] = out;
    localStorage.setItem("geocodes", JSON.stringify(geoCache));
    return out;
  }

  // Road route from OSRM (free public servers). Falls back to a straight line if offline or the servers fail.
  const ROUTERS = [
    "https://routing.openstreetmap.de/routed-car/route/v1/driving/",
    "https://router.project-osrm.org/route/v1/driving/",
  ];
  async function fetchRoad(a, b) {
    const path = `${a[1]},${a[0]};${b[1]},${b[0]}?overview=full&geometries=geojson&steps=true`;
    let lastErr;
    for (const base of ROUTERS) {
      try {
        const j = await fetchJson(base + path);
        if (j.code !== "Ok" || !j.routes || !j.routes.length) throw new Error(j.message || j.code || "No route");
        const rt = j.routes[0];
        return {
          coords: rt.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
          miles: rt.distance / 1609.34, minutes: rt.duration / 60,
          steps: rt.legs.flatMap(l => l.steps).map(st => ({ text: stepText(st), miles: st.distance / 1609.34 })),
          approx: false,
        };
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  }
  function straightRoute(a, b) {
    const coords = [];
    for (let i = 0; i <= 50; i++) coords.push([a[0] + (b[0] - a[0]) * i / 50, a[1] + (b[1] - a[1]) * i / 50]);
    return { coords, miles: miles(a, b), minutes: null, steps: [], approx: true };
  }
  function stepText(st) {
    const m = st.maneuver || {}, mod = m.modifier || "";
    const road = st.name && st.ref ? `${st.name} (${st.ref})` : st.name || st.ref || "";
    const onto = road ? ` onto ${road}` : "";
    switch (m.type) {
      case "depart": return `Head ${m.bearing_after != null ? compass(m.bearing_after) : "out"}${road ? " on " + road : ""}`;
      case "arrive": return "Arrive at your destination";
      case "turn": case "end of road": return mod === "uturn" ? `Make a U-turn${onto}` : mod === "straight" ? `Go straight${onto}` : `Turn ${mod}${onto}`;
      case "merge": return `Merge${mod ? " " + mod : ""}${onto}`;
      case "on ramp": return `Take the ramp${mod ? " on the " + mod.replace("slight ", "") : ""}${onto}`;
      case "off ramp": return `Take the exit${mod ? " on the " + mod.replace("slight ", "") : ""}${st.destinations ? " toward " + st.destinations : onto}`;
      case "fork": return `Keep ${mod.replace("slight ", "") || "straight"} at the fork${onto}`;
      case "roundabout": case "rotary": case "exit roundabout": case "exit rotary":
        return `At the roundabout, take exit ${m.exit || 1}${onto}`;
      case "new name": case "continue": case "notification": default:
        return `Continue${mod && mod !== "straight" ? " " + mod : ""}${onto || " ahead"}`;
    }
  }
  function compass(b) { return ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"][Math.round(b / 45) % 8]; }

  function setEnd(which, latlng, label) {
    state.routeEnds[which] = { latlng, label };
    $(which === "from" ? "#r-from" : "#r-to").value = label;
    if (endMarkers[which]) endMarkers[which].remove();
    const mk = L.marker(latlng, { icon: pinIcon(which === "from" ? "A" : "B"), draggable: true, title: which === "from" ? "Start (drag to move)" : "End (drag to move)", zIndexOffset: 1000 }).addTo(map);
    mk.on("dragend", () => {
      const p = mk.getLatLng(), at = [p.lat, p.lng];
      state.routeEnds[which] = { latlng: at, label: pointLabel(at) };
      $(which === "from" ? "#r-from" : "#r-to").value = state.routeEnds[which].label;
      if (state.routeEnds.from && state.routeEnds.to) planRoute();
    });
    endMarkers[which] = mk;
  }

  let routeSeq = 0;
  async function planRoute() {
    const seq = ++routeSeq;
    const fromText = $("#r-from").value.trim(), toText = $("#r-to").value.trim();
    try {
      for (const [w, t] of [["from", fromText], ["to", toText]]) {
        const cur = state.routeEnds[w];
        if (!t) throw new Error(`Set a ${w === "from" ? "start" : "end"} point: type a place, tap 📍, or pick it on the map.`);
        if (!cur || cur.label !== t) {
          statusEl.textContent = `Looking up "${t}"…`;
          const g = await geocode(t);
          if (seq !== routeSeq) return;
          setEnd(w, g.latlng, t);
        }
      }
      const a = state.routeEnds.from.latlng, b = state.routeEnds.to.latlng;
      statusEl.textContent = "Getting the road route…";
      let rt;
      try { rt = await fetchRoad(a, b); }
      catch { rt = straightRoute(a, b); }
      if (seq !== routeSeq) return;
      try { localStorage.setItem("lastRoute", JSON.stringify({ ends: state.routeEnds, rt, detour: state.detour })); } catch { /* storage full: route just won't be restored */ }
      showRoute(rt);
    } catch (e) {
      if (seq === routeSeq) statusEl.textContent = e.name === "AbortError" ? "Address lookup timed out. Try again, or use a city, ZIP or map pin." : e.message;
    }
  }

  function showRoute(rt) {
    state.route = Object.assign(rt, prepareRoute(rt.coords));
    state.stops.clear();
    routeLine.setLatLngs(rt.coords).addTo(map);
    corridor.setLatLngs(rt.coords).addTo(map);
    sizeCorridor();
    $("#radius-wrap").hidden = true;
    if (radiusCircle) { radiusCircle.remove(); radiusCircle = null; }
    const { from, to } = state.routeEnds;
    const time = rt.minutes != null ? ` · about ${rt.minutes >= 60 ? Math.floor(rt.minutes / 60) + " h " : ""}${Math.round(rt.minutes % 60)} min` : "";
    $("#route-summary").innerHTML = `<strong>${esc(from.label)} → ${esc(to.label)}</strong>: ${fmtMi(rt.miles)} mi${time}` +
      (rt.approx ? `<br><span class="warn">Couldn't reach the free routing service${navigator.onLine ? "" : " (you're offline)"}, so this is a straight line between your points. Sites are matched to that line; tap “Find along route” again when you're back online.</span>` : "");
    const tl = $("#turn-list");
    tl.textContent = "";
    for (const st of rt.steps) { const li = document.createElement("li"); li.textContent = st.text + (st.miles >= 0.05 ? `, then go ${fmtMi(st.miles)} mi` : ""); tl.appendChild(li); }
    $("#turns").hidden = !rt.steps.length;
    $("#route-info").hidden = false;
    $("#route-panel").classList.add("collapsed");
    render(true);
  }

  // Shaded band showing the detour distance around the route (approximate; stroke width in pixels).
  function sizeCorridor() {
    if (!state.route) return;
    const c = map.getCenter();
    const mPerPx = 40075016.686 * Math.cos(c.lat * Math.PI / 180) / Math.pow(2, map.getZoom() + 8);
    corridor.setStyle({ weight: Math.max(6, Math.min(400, 2 * state.detour * 1609.34 / mPerPx)) });
  }

  function updateTrip() {
    if (!state.route) return;
    const stops = state.rows.filter(s => state.stops.has(s.id));
    const a = $("#trip-link");
    a.href = tripUrl(stops);
    a.textContent = stops.length ? `Open trip with ${stops.length} stop${stops.length === 1 ? "" : "s"} in Google Maps` : "Open route in Google Maps";
  }

  function clearRoute() {
    routeSeq++;
    state.route = null; state.stops.clear();
    state.routeEnds = { from: null, to: null };
    routeLine.remove(); corridor.remove();
    for (const k of ["from", "to"]) if (endMarkers[k]) { endMarkers[k].remove(); endMarkers[k] = null; }
    $("#r-from").value = ""; $("#r-to").value = "";
    $("#route-info").hidden = true;
    $("#route-panel").classList.remove("collapsed");
    $("#radius-wrap").hidden = false;
    localStorage.removeItem("lastRoute");
    render(true);
  }

  function openRoutePanel(open) {
    $("#route-panel").hidden = !open;
    $("#route-btn").setAttribute("aria-pressed", open);
    map.invalidateSize();
  }

  function startPick(which) {
    state.picking = which;
    document.querySelector(".layout").classList.add("show-map"); $("#toggle-view").textContent = "Show list";
    $("#map").classList.add("picking");
    map.invalidateSize();
    statusEl.textContent = `Tap the map to set your ${which === "from" ? "start (A)" : "end (B)"}.`;
  }
  map.on("click", e => {
    if (!state.picking) return;
    const which = state.picking, at = [e.latlng.lat, e.latlng.lng];
    state.picking = null;
    $("#map").classList.remove("picking");
    setEnd(which, at, pointLabel(at));
    if (state.routeEnds.from && state.routeEnds.to) planRoute();
    else statusEl.textContent = `${which === "from" ? "Start" : "End"} set. Now set the ${which === "from" ? "end" : "start"}.`;
  });
  map.on("zoomend", sizeCorridor);

  // ---------- chips ----------
  function makeChips(container, filters, set, counts) {
    container.textContent = "";
    for (const f of filters) {
      if (!counts[f.id]) continue;
      const b = document.createElement("button");
      b.type = "button"; b.className = "chip"; b.dataset.id = f.id;
      b.setAttribute("aria-pressed", set.has(f.id));
      b.innerHTML = `${esc(f.label)}<span class="n">${counts[f.id]}</span>`;
      b.addEventListener("click", () => { set.has(f.id) ? set.delete(f.id) : set.add(f.id); syncChips(); render(true); });
      container.appendChild(b);
    }
  }
  function syncChips() {
    document.querySelectorAll("#deposit-filters .chip").forEach(b => b.setAttribute("aria-pressed", state.dep.has(b.dataset.id)));
    document.querySelectorAll("#material-filters .chip").forEach(b => b.setAttribute("aria-pressed", state.mat.has(b.dataset.id)));
  }

  // ---------- voice search (Web Speech API, free in Chrome/Edge/Safari) ----------
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = $("#mic");
  if (!SR) { mic.title = "Voice search isn't supported in this browser"; mic.disabled = true; mic.style.opacity = .4; }
  else {
    let rec = null;
    mic.addEventListener("click", () => {
      if (rec) { rec.stop(); return; }
      rec = new SR(); rec.lang = "en-US"; rec.interimResults = true; rec.maxAlternatives = 1;
      mic.classList.add("listening");
      rec.onresult = e => {
        const t = Array.from(e.results).map(r => r[0].transcript).join(" ");
        $("#q").value = t;
        if (e.results[e.results.length - 1].isFinal) applyQuery(t);
      };
      rec.onerror = e => { statusEl.textContent = e.error === "not-allowed" ? "Microphone access was blocked." : "Didn't catch that, try again."; };
      rec.onend = () => { mic.classList.remove("listening"); rec = null; };
      rec.start();
    });
  }

  // ---------- export ----------
  function exportCsv() {
    const cols = ["name", "address", "city", "zip", "phone", "website", "hours", "deposit_types", "materials", "deposit_acceptance", "lat", "lng", "miles", "last_verified"];
    if (state.route) cols.splice(cols.indexOf("miles"), 1, "route_mile", "miles_off_route");
    const cell = v => { v = Array.isArray(v) ? v.join("; ") : (v ?? ""); v = String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const lines = [cols.join(",")];
    for (const s of state.rows) lines.push(cols.map(c => cell(c === "miles" ? (isFinite(s._d) ? s._d.toFixed(1) : "") : c === "route_mile" ? s._along.toFixed(1) : c === "miles_off_route" ? s._off.toFixed(2) : s[c])).join(","));
    const blob = new Blob([lines.join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `recycle-sites-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // ---------- offline ----------
  function updateOnline() {
    $("#offline").hidden = navigator.onLine;
    $("#data-date").textContent = state.generated || "your last visit";
  }
  window.addEventListener("online", updateOnline);
  window.addEventListener("offline", updateOnline);
  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").catch(() => {}));
  }

  // ---------- events ----------
  $("#export").addEventListener("click", exportCsv);
  $("#favs").addEventListener("click", e => {
    state.favOnly = !state.favOnly;
    e.target.setAttribute("aria-pressed", state.favOnly);
    render(true);
  });
  $("#search-form").addEventListener("submit", e => { e.preventDefault(); applyQuery($("#q").value); });
  $("#q").addEventListener("input", e => { if (!e.target.value) { state.text = ""; render(false); } });
  $("#clear").addEventListener("click", () => { state.dep.clear(); state.mat.clear(); state.text = ""; setRadius(0); $("#q").value = ""; syncChips(); render(true); });
  $("#toggle-view").addEventListener("click", e => {
    const lay = document.querySelector(".layout");
    lay.classList.toggle("show-map");
    e.target.textContent = lay.classList.contains("show-map") ? "Show list" : "Show map";
    map.invalidateSize();
    if (state.route && lay.classList.contains("show-map")) map.fitBounds(routeLine.getBounds(), { padding: [30, 30] });
  });
  $("#r-edit").addEventListener("click", () => $("#route-panel").classList.remove("collapsed"));
  $("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) { statusEl.textContent = "Location isn't available in this browser."; return; }
    statusEl.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
      p => setOrigin([p.coords.latitude, p.coords.longitude], "you"),
      () => { statusEl.textContent = "Couldn't get your location. Type a city or ZIP instead."; },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
  map.on("moveend", () => { if (!state.origin && !state.route) render(false); });

  $("#radius").addEventListener("change", e => { setRadius(+e.target.value); render(true); });
  $("#route-btn").addEventListener("click", () => openRoutePanel($("#route-panel").hidden));
  $("#route-form").addEventListener("submit", e => { e.preventDefault(); planRoute(); });
  $("#r-clear").addEventListener("click", clearRoute);
  $("#r-swap").addEventListener("click", () => {
    const { from, to } = state.routeEnds;
    const ft = $("#r-from").value, tt = $("#r-to").value;
    state.routeEnds = { from: null, to: null };
    for (const k of ["from", "to"]) if (endMarkers[k]) { endMarkers[k].remove(); endMarkers[k] = null; }
    if (to) setEnd("from", to.latlng, to.label); else $("#r-from").value = tt;
    if (from) setEnd("to", from.latlng, from.label); else $("#r-to").value = ft;
    if (state.route) planRoute();
  });
  const detourEl = $("#detour");
  detourEl.addEventListener("input", () => {
    state.detour = +detourEl.value;
    $("#detour-out").textContent = `${fmtMi(state.detour)} mi`;
    sizeCorridor();
    if (state.route) render(false);
  });
  document.querySelectorAll("[data-pick]").forEach(b => b.addEventListener("click", () => startPick(b.dataset.pick)));
  document.querySelectorAll("[data-here]").forEach(b => b.addEventListener("click", () => {
    if (!navigator.geolocation) { statusEl.textContent = "Location isn't available in this browser."; return; }
    statusEl.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
      p => { setEnd(b.dataset.here, [p.coords.latitude, p.coords.longitude], "My location"); if (state.routeEnds.from && state.routeEnds.to) planRoute(); else statusEl.textContent = "Location set."; },
      () => { statusEl.textContent = "Couldn't get your location. Type a place or pick it on the map."; },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
  }));

  // ---------- load ----------
  fetch("data/locations.json")
    .then(r => r.json())
    .then(data => {
      state.sites = data.locations;
      state.generated = data.generated;
      updateOnline();
      buildPlaces();
      const dc = {}, mc = {};
      for (const s of state.sites) { s.deposit_types.forEach(d => dc[d] = (dc[d] || 0) + 1); s.materials.forEach(m => mc[m] = (mc[m] || 0) + 1); }
      makeChips($("#deposit-filters"), DEPOSIT_FILTERS, state.dep, dc);
      makeChips($("#material-filters"), MATERIAL_FILTERS, state.mat, mc);
      const params = new URLSearchParams(location.search);
      if (params.get("detour")) { detourEl.value = params.get("detour"); detourEl.dispatchEvent(new Event("input")); }
      if (params.get("from") && params.get("to")) {
        openRoutePanel(true);
        $("#r-from").value = params.get("from"); $("#r-to").value = params.get("to");
        if (params.get("q")) { $("#q").value = params.get("q"); const p = parseQuery(params.get("q")); p.dep.forEach(d => state.dep.add(d)); p.mat.forEach(m => state.mat.add(m)); syncChips(); }
        planRoute();
      } else if (params.get("q")) { $("#q").value = params.get("q"); applyQuery(params.get("q")); }
      else {
        const saved = JSON.parse(localStorage.getItem("lastRoute") || "null");
        if (saved) {
          openRoutePanel(true);
          detourEl.value = saved.detour; state.detour = saved.detour; $("#detour-out").textContent = `${fmtMi(saved.detour)} mi`;
          setEnd("from", saved.ends.from.latlng, saved.ends.from.label);
          setEnd("to", saved.ends.to.latlng, saved.ends.to.label);
          showRoute(saved.rt);
        } else render(true);
      }
    })
    .catch(err => { statusEl.textContent = "Couldn't load site data. " + err.message; });
})();
