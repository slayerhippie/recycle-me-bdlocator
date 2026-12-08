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

  const state = { sites: [], dep: new Set(), mat: new Set(), text: "", origin: null, originLabel: "", activeId: null, favOnly: false, generated: "", rows: [] };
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
  function fullAddress(s) { return [s.address, s.city, "OR", s.zip].filter(Boolean).join(", ").replace(", OR, ", ", OR "); }
  function directionsUrl(s) {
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
    let q = " " + raw.toLowerCase().replace(/[^\w\s'-]/g, " ").replace(/\s+/g, " ") + " ";
    const dep = new Set(), mat = new Set();
    let near = null, nearLabel = "";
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
    const filler = /\b(find|show|me|the|a|an|nearest|near|closest|close|to|in|at|for|where|can|i|is|are|centers?|sites?|locations?|places?|drop|off|dropoff|recycle|return|returns|my|please|around|oregon|or)\b/g;
    const text = q.replace(filler, " ").replace(/\s+/g, " ").trim();
    return { dep, mat, near, nearLabel, text };
  }

  function applyQuery(raw) {
    const p = parseQuery(raw);
    if (p.dep.size || p.mat.size) { state.dep.clear(); state.mat.clear(); p.dep.forEach(d => state.dep.add(d)); p.mat.forEach(m => state.mat.add(m)); syncChips(); }
    if (p.near) { setOrigin(p.near, p.nearLabel, false); }
    state.text = p.text;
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
    const origin = state.origin || (map.getCenter() && [map.getCenter().lat, map.getCenter().lng]);
    let rows = state.sites.filter(matches);
    for (const s of rows) s._d = s.lat != null ? miles(origin, [s.lat, s.lng]) : Infinity;
    rows.sort((a, b) => a._d - b._d);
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
    const where = state.originLabel ? ` nearest ${state.originLabel}` : "";
    statusEl.textContent = `${rows.length.toLocaleString()} site${rows.length === 1 ? "" : "s"}${where}` + (rows.length > MAX_LIST ? ` (showing closest ${MAX_LIST})` : "");

    if (fit) {
      const pts = rows.filter(s => s.lat != null).slice(0, state.origin ? 10 : 400).map(s => [s.lat, s.lng]);
      if (state.origin) pts.push(state.origin);
      if (pts.length) map.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
    }
  }

  function itemFor(s) {
    const li = tpl.content.firstElementChild.cloneNode(true);
    li.dataset.id = s.id;
    li.querySelector(".item-name").textContent = s.name;
    li.querySelector(".item-dist").textContent = state.origin && isFinite(s._d) ? `${s._d < 10 ? s._d.toFixed(1) : Math.round(s._d)} mi` : "";
    li.querySelector(".item-addr").textContent = fullAddress(s);
    const tags = li.querySelector(".item-tags");
    for (const d of s.deposit_types) tags.insertAdjacentHTML("beforeend", `<span class="tag dep">${esc(DEP_LABEL[d] || d)}</span>`);
    for (const m of s.materials) if (m !== "beverage_containers") tags.insertAdjacentHTML("beforeend", `<span class="tag">${esc(MAT_LABEL[m] || m)}</span>`);
    li.querySelector(".item-accept").textContent = s.deposit_acceptance || "";
    li.querySelector(".item-hours").textContent = s.hours ? `Hours: ${s.hours}` : "";
    li.querySelector(".item-notes").textContent = s.notes || "";
    li.querySelector(".dir").href = directionsUrl(s);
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
    const cell = v => { v = Array.isArray(v) ? v.join("; ") : (v ?? ""); v = String(v); return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
    const lines = [cols.join(",")];
    for (const s of state.rows) lines.push(cols.map(c => cell(c === "miles" ? (isFinite(s._d) ? s._d.toFixed(1) : "") : s[c])).join(","));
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
  $("#clear").addEventListener("click", () => { state.dep.clear(); state.mat.clear(); state.text = ""; $("#q").value = ""; syncChips(); render(true); });
  $("#toggle-view").addEventListener("click", e => {
    const lay = document.querySelector(".layout");
    lay.classList.toggle("show-map");
    e.target.textContent = lay.classList.contains("show-map") ? "Show list" : "Show map";
    map.invalidateSize();
  });
  $("#locate").addEventListener("click", () => {
    if (!navigator.geolocation) { statusEl.textContent = "Location isn't available in this browser."; return; }
    statusEl.textContent = "Finding your location…";
    navigator.geolocation.getCurrentPosition(
      p => setOrigin([p.coords.latitude, p.coords.longitude], "you"),
      () => { statusEl.textContent = "Couldn't get your location. Type a city or ZIP instead."; },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  });
  map.on("moveend", () => { if (!state.origin) render(false); });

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
      if (params.get("q")) { $("#q").value = params.get("q"); applyQuery(params.get("q")); } else render(true);
    })
    .catch(err => { statusEl.textContent = "Couldn't load site data. " + err.message; });
})();
