(function () {
  "use strict";

  console.log("[PersistentZoneLabels] mapscript.js loaded!");

  const CACHE_KEY_ZONES = "pzl_cached_zones_v1";
  const CACHE_KEY_PREFS = "pzl_user_prefs_v1";
  const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

  let serviceRef = null;
  let isInitialized = false;
  let eventsBound = false;

  const state = {
    enabled: true,
    minZoom: 10,
    selectedZoneType: "ALL",
    maxLabels: 250,
    pollIntervalMs: 15000,
    zones: [],
    zoneTypesMap: {},
    devicesMap: {},
    vehicleStatuses: [],
    zoneOccupancy: {},
    activeMarkers: new Map(),
    selectedZoneId: null,
    pollTimer: null,
    renderDebounceTimer: null,
    isPageFocused: true
  };

  const ui = {};

  function renderDrawerUI(elt) {
    let host = elt && typeof elt.querySelector === "function" ? elt : null;
    if (!host) {
      host = document.getElementById("pzl-host");
      if (!host && document.body) {
        host = document.createElement("div");
        host.id = "pzl-host";
        document.body.appendChild(host);
      }
    }
    if (!host) return null;

    if (!host.querySelector("#pzl-app")) {
      host.innerHTML = `
        <div id="pzl-app" style="padding:12px;display:flex;flex-direction:column;gap:10px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;color:#0f172a;background:#f8fafc;">
          <div style="display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #e2e8f0;padding-bottom:8px;">
            <div style="font-size:15px;font-weight:700;display:flex;align-items:center;gap:6px;">
              <span style="width:8px;height:8px;border-radius:50%;background:#22c55e;display:inline-block;"></span>
              Persistent Zone Labels
            </div>
            <span id="pzl-cache-status" style="font-size:11px;color:#64748b;">Ready</span>
          </div>

          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
              <div>
                <div style="font-weight:600;">Show Persistent Zone Labels</div>
                <div id="pzl-visible-count" style="font-size:11px;color:#64748b;">0 labels rendered</div>
              </div>
              <input type="checkbox" id="pzl-master-toggle" checked style="width:18px;height:18px;accent-color:#22c55e;cursor:pointer;" />
            </div>
            <div id="pzl-cap-warning" style="display:none;background:#fef3c7;color:#92400e;border:1px solid #f59e0b;border-radius:4px;padding:6px 8px;font-size:11px;margin-bottom:8px;"></div>
            <div style="display:flex;align-items:center;justify-content:space-between;">
              <span id="pzl-total-zones" style="font-size:11px;color:#64748b;">0 zones cached</span>
              <button id="pzl-refresh-zones" type="button" style="background:#f1f5f9;color:#0f172a;border:1px solid #cbd5e1;border-radius:4px;padding:5px 10px;font-size:12px;font-weight:600;cursor:pointer;">Refresh Zones</button>
            </div>
          </div>

          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px;">
            <div style="margin-bottom:10px;">
              <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
                <label for="pzl-min-zoom" style="font-weight:600;font-size:12px;">Minimum Zoom Level</label>
                <span id="pzl-min-zoom-val" style="background:#e2e8f0;font-weight:700;font-size:11px;padding:2px 6px;border-radius:4px;">Zoom 10</span>
              </div>
              <div style="display:flex;align-items:center;gap:8px;">
                <span style="font-size:11px;color:#64748b;">6</span>
                <input type="range" id="pzl-min-zoom" min="6" max="17" step="1" value="10" style="flex:1;accent-color:#2563eb;" />
                <span style="font-size:11px;color:#64748b;">17</span>
              </div>
              <div id="pzl-current-zoom-text" style="font-size:11px;color:#64748b;margin-top:4px;">Current Map Zoom: --</div>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
              <div>
                <label for="pzl-type-filter" style="font-weight:600;font-size:12px;display:block;margin-bottom:4px;">Zone Type</label>
                <select id="pzl-type-filter" style="width:100%;padding:6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;background:#fff;">
                  <option value="ALL">All Zone Types</option>
                </select>
              </div>
              <div>
                <label for="pzl-max-cap" style="font-weight:600;font-size:12px;display:block;margin-bottom:4px;">Max Labels</label>
                <select id="pzl-max-cap" style="width:100%;padding:6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;background:#fff;">
                  <option value="100">100 labels</option>
                  <option value="250" selected>250 labels</option>
                  <option value="500">500 labels</option>
                  <option value="1000">1,000 labels</option>
                </select>
              </div>
            </div>
          </div>

          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px;">
            <label for="pzl-search-input" style="font-weight:600;font-size:12px;display:block;margin-bottom:4px;">Jump to Zone (Name / Number)</label>
            <input type="text" id="pzl-search-input" placeholder="e.g. 39618 or Depot..." autocomplete="off" style="width:100%;padding:6px 8px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;" />
            <div id="pzl-search-results" style="display:none;max-height:150px;overflow-y:auto;border:1px solid #cbd5e1;border-top:none;border-radius:0 0 4px 4px;background:#fff;"></div>
          </div>

          <div id="pzl-inspector" style="display:none;background:#fff;border:1px solid #e2e8f0;border-left:3px solid #22c55e;border-radius:6px;padding:10px;">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:6px;">
              <div>
                <div id="pzl-insp-name" style="font-weight:700;font-size:13px;">Zone Name</div>
                <div id="pzl-insp-meta" style="font-size:11px;color:#64748b;">Type: Customer</div>
              </div>
              <button id="pzl-insp-close" type="button" style="background:none;border:none;font-size:16px;cursor:pointer;color:#64748b;">&times;</button>
            </div>
            <div id="pzl-insp-vehicles" style="font-size:12px;"></div>
          </div>

          <div style="background:#fff;border:1px solid #e2e8f0;border-radius:6px;padding:10px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <div>
                <div style="font-weight:600;font-size:12px;">Vehicles Inside Zones</div>
                <div id="pzl-last-poll" style="font-size:11px;color:#64748b;">Updating...</div>
              </div>
              <select id="pzl-poll-interval" style="padding:3px 6px;border:1px solid #cbd5e1;border-radius:4px;font-size:12px;background:#fff;">
                <option value="10000">10s</option>
                <option value="15000" selected>15s</option>
                <option value="30000">30s</option>
                <option value="60000">60s</option>
              </select>
            </div>
            <div id="pzl-occupancy-list" style="max-height:220px;overflow-y:auto;display:flex;flex-direction:column;gap:6px;">
              <div style="font-size:11px;color:#64748b;">Scanning telemetry...</div>
            </div>
          </div>
        </div>
      `;
    }
    return host;
  }

  function bindUI(elt) {
    const container = renderDrawerUI(elt);
    if (!container || eventsBound) return;

    ui.cacheStatus = container.querySelector("#pzl-cache-status");
    ui.masterToggle = container.querySelector("#pzl-master-toggle");
    ui.visibleCount = container.querySelector("#pzl-visible-count");
    ui.capWarning = container.querySelector("#pzl-cap-warning");
    ui.totalZones = container.querySelector("#pzl-total-zones");
    ui.refreshBtn = container.querySelector("#pzl-refresh-zones");
    ui.minZoom = container.querySelector("#pzl-min-zoom");
    ui.minZoomVal = container.querySelector("#pzl-min-zoom-val");
    ui.currentZoomText = container.querySelector("#pzl-current-zoom-text");
    ui.typeFilter = container.querySelector("#pzl-type-filter");
    ui.maxCap = container.querySelector("#pzl-max-cap");
    ui.searchInput = container.querySelector("#pzl-search-input");
    ui.searchResults = container.querySelector("#pzl-search-results");
    ui.inspector = container.querySelector("#pzl-inspector");
    ui.inspName = container.querySelector("#pzl-insp-name");
    ui.inspMeta = container.querySelector("#pzl-insp-meta");
    ui.inspVehicles = container.querySelector("#pzl-insp-vehicles");
    ui.inspClose = container.querySelector("#pzl-insp-close");
    ui.pollInterval = container.querySelector("#pzl-poll-interval");
    ui.lastPoll = container.querySelector("#pzl-last-poll");
    ui.occupancyList = container.querySelector("#pzl-occupancy-list");

    if (!ui.masterToggle) return;
    eventsBound = true;

    ui.masterToggle.addEventListener("change", (e) => {
      state.enabled = e.target.checked;
      savePrefs();
      if (!state.enabled) {
        clearAllCanvasMarkers();
        ui.visibleCount.textContent = "Labels hidden (Off)";
        ui.capWarning.style.display = "none";
      } else {
        scheduleRender();
      }
    });

    ui.minZoom.addEventListener("input", (e) => {
      state.minZoom = parseInt(e.target.value, 10);
      ui.minZoomVal.textContent = `Zoom ${state.minZoom}`;
      savePrefs();
      scheduleRender();
    });

    ui.typeFilter.addEventListener("change", (e) => {
      state.selectedZoneType = e.target.value;
      savePrefs();
      scheduleRender();
    });

    ui.maxCap.addEventListener("change", (e) => {
      state.maxLabels = parseInt(e.target.value, 10);
      savePrefs();
      scheduleRender();
    });

    ui.refreshBtn.addEventListener("click", async () => {
      await fetchAndCacheZones(true);
      evaluateVehicleOccupancy();
      scheduleRender();
    });

    ui.searchInput.addEventListener("input", (e) => handleZoneSearch(e.target.value.trim()));
    ui.inspClose.addEventListener("click", () => {
      state.selectedZoneId = null;
      ui.inspector.style.display = "none";
    });
    ui.pollInterval.addEventListener("change", (e) => {
      state.pollIntervalMs = parseInt(e.target.value, 10);
      savePrefs();
      startPolling();
    });
  }

  async function loadPrefs() {
    try {
      if (!serviceRef || !serviceRef.localStorage) return;
      const raw = await serviceRef.localStorage.get(CACHE_KEY_PREFS);
      if (raw) {
        const p = typeof raw === "string" ? JSON.parse(raw) : raw;
        if (typeof p.enabled === "boolean") state.enabled = p.enabled;
        if (p.minZoom) state.minZoom = p.minZoom;
        if (p.maxLabels) state.maxLabels = p.maxLabels;
        if (p.pollIntervalMs) state.pollIntervalMs = p.pollIntervalMs;
        if (p.selectedZoneType) state.selectedZoneType = p.selectedZoneType;
      }
    } catch (_) {}
    if (ui.masterToggle) ui.masterToggle.checked = state.enabled;
    if (ui.minZoom) ui.minZoom.value = state.minZoom;
    if (ui.minZoomVal) ui.minZoomVal.textContent = `Zoom ${state.minZoom}`;
    if (ui.maxCap) ui.maxCap.value = String(state.maxLabels);
    if (ui.pollInterval) ui.pollInterval.value = String(state.pollIntervalMs);
  }

  function savePrefs() {
    if (!serviceRef || !serviceRef.localStorage) return;
    serviceRef.localStorage.set(CACHE_KEY_PREFS, JSON.stringify({
      enabled: state.enabled,
      minZoom: state.minZoom,
      maxLabels: state.maxLabels,
      pollIntervalMs: state.pollIntervalMs,
      selectedZoneType: state.selectedZoneType
    }));
  }

  function computeZoneGeometry(points) {
    if (!Array.isArray(points) || points.length === 0) return null;
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.y < minLat) minLat = p.y;
      if (p.y > maxLat) maxLat = p.y;
      if (p.x < minLng) minLng = p.x;
      if (p.x > maxLng) maxLng = p.x;
    }
    let area = 0, cx = 0, cy = 0;
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p1 = points[i], p2 = points[(i + 1) % n];
      const cross = p1.x * p2.y - p2.x * p1.y;
      area += cross;
      cx += (p1.x + p2.x) * cross;
      cy += (p1.y + p2.y) * cross;
    }
    let lat, lng;
    if (Math.abs(area) < 1e-11 || n < 3) {
      lat = (minLat + maxLat) / 2;
      lng = (minLng + maxLng) / 2;
    } else {
      area *= 0.5;
      lng = cx / (6 * area);
      lat = cy / (6 * area);
    }
    return {
      lat: Number(lat.toFixed(6)),
      lng: Number(lng.toFixed(6)),
      bounds: { south: minLat, north: maxLat, west: minLng, east: maxLng },
      polygon: points.map((p) => [p.x, p.y])
    };
  }

  async function fetchAndCacheZones(forceRefresh = false) {
    if (!serviceRef || !serviceRef.api) return;
    if (ui.refreshBtn) ui.refreshBtn.disabled = true;
    if (ui.cacheStatus) ui.cacheStatus.textContent = "Loading zones...";
    try {
      if (!forceRefresh && serviceRef.localStorage) {
        const cachedRaw = await serviceRef.localStorage.get(CACHE_KEY_ZONES);
        if (cachedRaw) {
          const cached = typeof cachedRaw === "string" ? JSON.parse(cachedRaw) : cachedRaw;
          if (cached && Array.isArray(cached.zones) && Date.now() - cached.timestamp < CACHE_TTL_MS) {
            state.zones = cached.zones;
            state.zoneTypesMap = cached.zoneTypesMap || {};
            populateZoneTypeDropdown();
            if (ui.totalZones) ui.totalZones.textContent = `${state.zones.length.toLocaleString()} zones cached`;
            if (ui.cacheStatus) ui.cacheStatus.textContent = "Cached";
            if (ui.refreshBtn) ui.refreshBtn.disabled = false;
            return;
          }
        }
      }

      const results = await serviceRef.api.multiCall([
        ["Get", { typeName: "ZoneType" }],
        ["Get", { typeName: "Zone" }]
      ]);

      const rawZoneTypes = results[0] || [];
      const rawZones = results[1] || [];
      const typeMap = {
        ZoneTypeCustomerId: "Customer",
        ZoneTypeHomeId: "Home",
        ZoneTypeOfficeId: "Office"
      };
      rawZoneTypes.forEach((zt) => { typeMap[zt.id] = zt.name || zt.id; });

      const processedZones = [];
      for (let i = 0; i < rawZones.length; i++) {
        const z = rawZones[i];
        if (z.displayed === false) continue;
        const geom = computeZoneGeometry(z.points);
        if (!geom) continue;
        const zTypeIds = Array.isArray(z.zoneTypes)
          ? z.zoneTypes.map((t) => (typeof t === "string" ? t : t.id))
          : [];
        processedZones.push({
          id: z.id,
          name: z.name || "Unnamed Zone",
          comment: z.comment || "",
          zoneTypes: zTypeIds,
          lat: geom.lat,
          lng: geom.lng,
          bounds: geom.bounds,
          polygon: geom.polygon
        });
      }

      state.zones = processedZones;
      state.zoneTypesMap = typeMap;

      if (serviceRef.localStorage) {
        await serviceRef.localStorage.set(
          CACHE_KEY_ZONES,
          JSON.stringify({ timestamp: Date.now(), zones: processedZones, zoneTypesMap: typeMap })
        );
      }

      populateZoneTypeDropdown();
      if (ui.totalZones) ui.totalZones.textContent = `${state.zones.length.toLocaleString()} zones cached`;
      if (ui.cacheStatus) ui.cacheStatus.textContent = "Synced";
    } catch (err) {
      console.error("[PersistentZoneLabels] Zone fetch error:", err);
      if (ui.cacheStatus) ui.cacheStatus.textContent = "Sync error";
    } finally {
      if (ui.refreshBtn) ui.refreshBtn.disabled = false;
    }
  }

  function populateZoneTypeDropdown() {
    if (!ui.typeFilter) return;
    const currentVal = state.selectedZoneType;
    ui.typeFilter.innerHTML = `<option value="ALL">All Zone Types (${state.zones.length})</option>`;
    const counts = {};
    state.zones.forEach((z) => z.zoneTypes.forEach((tid) => { counts[tid] = (counts[tid] || 0) + 1; }));
    Object.keys(counts)
      .sort((a, b) => (state.zoneTypesMap[a] || a).localeCompare(state.zoneTypesMap[b] || b))
      .forEach((tid) => {
        const opt = document.createElement("option");
        opt.value = tid;
        opt.textContent = `${state.zoneTypesMap[tid] || tid} (${counts[tid]})`;
        ui.typeFilter.appendChild(opt);
      });
    if ([...ui.typeFilter.options].some((o) => o.value === currentVal)) {
      ui.typeFilter.value = currentVal;
    } else {
      state.selectedZoneType = "ALL";
      ui.typeFilter.value = "ALL";
    }
  }

  async function fetchDevices() {
    if (!serviceRef || !serviceRef.api) return;
    try {
      const devices = await serviceRef.api.call("Get", { typeName: "Device" });
      const map = {};
      (devices || []).forEach((d) => { map[d.id] = { id: d.id, name: d.name || d.serialNumber || d.id }; });
      state.devicesMap = map;
    } catch (err) {
      console.error("[PersistentZoneLabels] Device fetch error:", err);
    }
  }

  async function pollVehicleStatuses() {
    if (!state.isPageFocused || !serviceRef || !serviceRef.api) return;
    try {
      const statuses = await serviceRef.api.call("Get", { typeName: "DeviceStatusInfo" });
      state.vehicleStatuses = statuses || [];
      evaluateVehicleOccupancy();
      if (ui.lastPoll) ui.lastPoll.textContent = `Updated ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
      scheduleRender();
      if (state.selectedZoneId) openZoneInspector(state.selectedZoneId, false);
    } catch (err) {
      if (ui.lastPoll) ui.lastPoll.textContent = "Poll failed";
    }
  }

  function startPolling() {
    if (state.pollTimer) clearInterval(state.pollTimer);
    pollVehicleStatuses();
    state.pollTimer = setInterval(pollVehicleStatuses, state.pollIntervalMs);
  }

  function isPointInPolygon(lng, lat, polygon) {
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const xi = polygon[i][0], yi = polygon[i][1];
      const xj = polygon[j][0], yj = polygon[j][1];
      const intersect = yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-15) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function evaluateVehicleOccupancy() {
    const occupancy = {};
    for (let i = 0; i < state.vehicleStatuses.length; i++) {
      const st = state.vehicleStatuses[i];
      if (typeof st.latitude !== "number" || typeof st.longitude !== "number") continue;
      const deviceId = st.device && st.device.id ? st.device.id : null;
      if (!deviceId) continue;

      for (let zIdx = 0; zIdx < state.zones.length; zIdx++) {
        const z = state.zones[zIdx];
        if (st.latitude < z.bounds.south || st.latitude > z.bounds.north || st.longitude < z.bounds.west || st.longitude > z.bounds.east) continue;
        if (isPointInPolygon(st.longitude, st.latitude, z.polygon)) {
          if (!occupancy[z.id]) occupancy[z.id] = [];
          const dev = state.devicesMap[deviceId];
          occupancy[z.id].push({
            deviceId,
            name: dev ? dev.name : deviceId,
            isDriving: Boolean(st.isDriving),
            speed: Math.round(st.speed || 0)
          });
        }
      }
    }
    state.zoneOccupancy = occupancy;
    renderOccupancyList();
  }

  function renderOccupancyList() {
    if (!ui.occupancyList) return;
    const ids = Object.keys(state.zoneOccupancy);
    if (ids.length === 0) {
      ui.occupancyList.innerHTML = `<div style="font-size:11px;color:#64748b;">No vehicles currently inside zones.</div>`;
      return;
    }
    const zoneLookup = new Map(state.zones.map((z) => [z.id, z]));
    const rows = [];
    ids.forEach((zId) => {
      const z = zoneLookup.get(zId);
      if (z) state.zoneOccupancy[zId].forEach((v) => rows.push({ zone: z, vehicle: v }));
    });
    rows.sort((a, b) => (a.vehicle.isDriving !== b.vehicle.isDriving ? (a.vehicle.isDriving ? -1 : 1) : a.zone.name.localeCompare(b.zone.name)));

    const frag = document.createDocumentFragment();
    rows.slice(0, 60).forEach(({ zone, vehicle }) => {
      const item = document.createElement("div");
      item.style.cssText = "padding:6px 8px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:4px;cursor:pointer;";
      const badge = vehicle.isDriving
        ? `<span style="padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700;background:#dcfce7;color:#166534;">ACTIVE • ${vehicle.speed} km/h</span>`
        : `<span style="padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700;background:#fee2e2;color:#991b1b;">STOPPED</span>`;
      item.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;"><strong style="font-size:12px;">${escapeHtml(vehicle.name)}</strong>${badge}</div><div style="font-size:11px;color:#64748b;margin-top:2px;">In: ${escapeHtml(zone.name)}</div>`;
      item.addEventListener("click", () => { focusZoneOnMap(zone); openZoneInspector(zone.id, true); });
      frag.appendChild(item);
    });
    ui.occupancyList.innerHTML = "";
    ui.occupancyList.appendChild(frag);
  }

  function handleZoneSearch(query) {
    if (!ui.searchResults) return;
    if (!query) {
      ui.searchResults.style.display = "none";
      ui.searchResults.innerHTML = "";
      return;
    }
    const q = query.toLowerCase();
    const matches = state.zones.filter((z) => z.name.toLowerCase().includes(q) || z.comment.toLowerCase().includes(q)).slice(0, 20);
    if (matches.length === 0) {
      ui.searchResults.innerHTML = `<div style="padding:6px 8px;font-size:11px;color:#64748b;">No matching zones found</div>`;
      ui.searchResults.style.display = "block";
      return;
    }
    const frag = document.createDocumentFragment();
    matches.forEach((z) => {
      const div = document.createElement("div");
      div.style.cssText = "padding:6px 8px;cursor:pointer;border-bottom:1px solid #f1f5f9;font-size:12px;";
      const occ = (state.zoneOccupancy[z.id] || []).length;
      div.innerHTML = `<div style="display:flex;align-items:center;justify-content:space-between;"><strong>${escapeHtml(z.name)}</strong>${occ > 0 ? `<span style="padding:1px 5px;border-radius:3px;font-size:10px;font-weight:700;background:#dcfce7;color:#166534;">${occ} veh</span>` : ""}</div>`;
      div.addEventListener("click", () => {
        ui.searchResults.style.display = "none";
        ui.searchInput.value = z.name;
        focusZoneOnMap(z);
        openZoneInspector(z.id, true);
      });
      frag.appendChild(div);
    });
    ui.searchResults.innerHTML = "";
    ui.searchResults.appendChild(frag);
    ui.searchResults.style.display = "block";
  }

  async function focusZoneOnMap(zone) {
    if (!serviceRef || !serviceRef.map) return;
    try {
      if (typeof serviceRef.map.fitBounds === "function" && zone.bounds) {
        await serviceRef.map.fitBounds([
          { lat: zone.bounds.south, lng: zone.bounds.west },
          { lat: zone.bounds.north, lng: zone.bounds.east }
        ]);
      } else if (typeof serviceRef.map.setCenter === "function") {
        await serviceRef.map.setCenter({ lat: zone.lat, lng: zone.lng });
        if (typeof serviceRef.map.setZoom === "function") {
          const z = await serviceRef.map.getZoom();
          if (z < Math.max(state.minZoom, 14)) await serviceRef.map.setZoom(Math.max(state.minZoom, 14));
        }
      }
      scheduleRender();
    } catch (err) {
      console.error("[PersistentZoneLabels] Map navigation error:", err);
    }
  }

  function openZoneInspector(zoneId, scroll = true) {
    if (!ui.inspector) return;
    const zone = state.zones.find((z) => z.id === zoneId);
    if (!zone) return;
    state.selectedZoneId = zoneId;
    ui.inspName.textContent = zone.name;
    const typeNames = zone.zoneTypes.map((tid) => state.zoneTypesMap[tid] || tid).join(", ") || "Standard";
    ui.inspMeta.textContent = `Type: ${typeNames} • (${zone.lat.toFixed(4)}, ${zone.lng.toFixed(4)})`;
    const occ = state.zoneOccupancy[zoneId] || [];
    ui.inspVehicles.innerHTML = occ.length === 0
      ? `<span style="font-size:11px;color:#64748b;">No vehicles currently inside this zone.</span>`
      : `<div style="font-weight:600;margin-bottom:4px;">Vehicles Inside (${occ.length}):</div>` +
        occ.map((v) => `<div style="padding:2px 0;">• <strong>${escapeHtml(v.name)}</strong> — ${v.isDriving ? `Driving (${v.speed} km/h)` : "Stopped"}</div>`).join("");
    ui.inspector.style.display = "block";
    if (scroll) ui.inspector.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function scheduleRender() {
    if (state.renderDebounceTimer) clearTimeout(state.renderDebounceTimer);
    state.renderDebounceTimer = setTimeout(renderVisibleZoneLabels, 75);
  }

  function normalizeBounds(raw) {
    if (!raw) return null;
    if (raw.southWest && raw.northEast) return { south: raw.southWest.lat, west: raw.southWest.lng, north: raw.northEast.lat, east: raw.northEast.lng };
    if (typeof raw.south === "number" && typeof raw.north === "number") return raw;
    if (Array.isArray(raw) && raw.length === 2) {
      return {
        south: Math.min(raw[0].lat, raw[1].lat),
        north: Math.max(raw[0].lat, raw[1].lat),
        west: Math.min(raw[0].lng, raw[1].lng),
        east: Math.max(raw[0].lng, raw[1].lng)
      };
    }
    return null;
  }

  function clearAllCanvasMarkers() {
    state.activeMarkers.forEach((m) => {
      try {
        if (m && typeof m.remove === "function") m.remove();
        else if (serviceRef && serviceRef.canvas && typeof serviceRef.canvas.remove === "function") serviceRef.canvas.remove(m);
      } catch (_) {}
    });
    state.activeMarkers.clear();
  }

  function createZoneLabelElement(zone, occCount) {
    const badge = document.createElement("div");
    badge.textContent = occCount > 0 ? `${zone.name} (${occCount})` : zone.name;
    Object.assign(badge.style, {
      background: "rgba(17, 24, 39, 0.88)",
      color: "#ffffff",
      border: occCount > 0 ? "1px solid #38bdf8" : "1px solid #22c55e",
      fontSize: "11px",
      fontWeight: "600",
      fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
      borderRadius: "4px",
      padding: "2px 5px",
      pointerEvents: "auto",
      cursor: "pointer",
      whiteSpace: "nowrap",
      boxShadow: "0 2px 4px rgba(0, 0, 0, 0.35)",
      transform: "translate(-50%, -50%)",
      userSelect: "none"
    });
    badge.addEventListener("click", (e) => {
      e.stopPropagation();
      focusZoneOnMap(zone);
      openZoneInspector(zone.id, true);
    });
    return badge;
  }

  async function renderVisibleZoneLabels() {
    if (!serviceRef || !serviceRef.map || !serviceRef.canvas) return;
    let currentZoom = 10;
    try {
      currentZoom = await serviceRef.map.getZoom();
      if (ui.currentZoomText) ui.currentZoomText.textContent = `Current Map Zoom: ${Math.round(currentZoom)}`;
    } catch (_) {}

    if (!state.enabled || currentZoom < state.minZoom) {
      clearAllCanvasMarkers();
      if (ui.capWarning) ui.capWarning.style.display = "none";
      if (ui.visibleCount) ui.visibleCount.textContent = !state.enabled ? "Labels hidden (Off)" : `Zoom in to level ${state.minZoom}+ to show labels`;
      return;
    }

    let bounds = null;
    try {
      bounds = normalizeBounds(await serviceRef.map.getBounds());
    } catch (_) { return; }
    if (!bounds) return;

    const inView = [];
    for (let i = 0; i < state.zones.length; i++) {
      const z = state.zones[i];
      if (state.selectedZoneType !== "ALL" && !z.zoneTypes.includes(state.selectedZoneType)) continue;
      if (z.lat >= bounds.south && z.lat <= bounds.north && z.lng >= bounds.west && z.lng <= bounds.east) inView.push(z);
    }

    inView.sort((a, b) => (state.zoneOccupancy[b.id] || []).length - (state.zoneOccupancy[a.id] || []).length);
    const totalInView = inView.length;
    const capped = inView.slice(0, state.maxLabels);

    if (ui.capWarning) {
      if (totalInView > state.maxLabels) {
        ui.capWarning.textContent = `Showing ${state.maxLabels} of ${totalInView.toLocaleString()} zones in view. Zoom in or filter to see all.`;
        ui.capWarning.style.display = "block";
      } else {
        ui.capWarning.style.display = "none";
      }
    }

    const nextIds = new Set(capped.map((z) => z.id));
    state.activeMarkers.forEach((m, id) => {
      if (!nextIds.has(id)) {
        try { m.remove(); } catch (_) {}
        state.activeMarkers.delete(id);
      }
    });

    for (let i = 0; i < capped.length; i++) {
      const z = capped[i];
      const occCount = (state.zoneOccupancy[z.id] || []).length;
      const expectedText = occCount > 0 ? `${z.name} (${occCount})` : z.name;
      if (state.activeMarkers.has(z.id)) {
        const existing = state.activeMarkers.get(z.id);
        if (existing._domElt && existing._domElt.textContent !== expectedText) {
          existing._domElt.textContent = expectedText;
          existing._domElt.style.border = occCount > 0 ? "1px solid #38bdf8" : "1px solid #22c55e";
        }
        continue;
      }
      const domElt = createZoneLabelElement(z, occCount);
      try {
        const handle = serviceRef.canvas.add(domElt, { lat: z.lat, lng: z.lng });
        state.activeMarkers.set(z.id, {
          handle,
          _domElt: domElt,
          remove: () => {
            if (handle && typeof handle.remove === "function") handle.remove();
            else if (typeof serviceRef.canvas.remove === "function") serviceRef.canvas.remove(handle);
          }
        });
      } catch (err) {
        console.error("[PersistentZoneLabels] canvas.add failed:", err);
      }
    }
    if (ui.visibleCount) ui.visibleCount.textContent = `${capped.length} of ${totalInView} visible zones rendered`;
  }

  function escapeHtml(str) {
    return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  async function boot(arg1, arg2, arg3) {
    console.log("[PersistentZoneLabels] boot() called with:", arg1, arg2);
    let elt = null;
    let service = null;
    let callback = null;

    if (arg1 && (arg1.api || arg1.map || arg1.canvas)) {
      service = arg1;
      callback = typeof arg2 === "function" ? arg2 : null;
    } else {
      elt = arg1;
      service = arg2;
      callback = typeof arg3 === "function" ? arg3 : null;
    }

    bindUI(elt);

    if (!service) {
      if (typeof callback === "function") callback();
      return;
    }

    serviceRef = service;
    if (!isInitialized) {
      isInitialized = true;
      await loadPrefs();

      if (serviceRef.map && typeof serviceRef.map.attach === "function") {
        serviceRef.map.attach("zoom", scheduleRender);
        serviceRef.map.attach("bounds", scheduleRender);
        serviceRef.map.attach("moveend", scheduleRender);
      } else if (serviceRef.events && typeof serviceRef.events.attach === "function") {
        serviceRef.events.attach("zoom", scheduleRender);
        serviceRef.events.attach("bounds", scheduleRender);
      }

      await Promise.all([fetchAndCacheZones(false), fetchDevices()]);
    }
    state.isPageFocused = true;
    startPolling();
    scheduleRender();
    if (typeof callback === "function") callback();
  }

  const addinLifecycle = {
    initialize: function (a, b, c) { boot(a, b, c); },
    focus: function (a, b) { boot(a, b); },
    blur: function () {
      state.isPageFocused = false;
      if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; }
      clearAllCanvasMarkers();
    }
  };

  window.geotab = window.geotab || {};
  window.geotab.addin = window.geotab.addin || {};
  const factory = function (a, b, c) {
    if (a || b) boot(a, b, c);
    return addinLifecycle;
  };
  ["mapscript", "index", "geotabZoneLabels", "geotab-zone-labels", "persistentZoneLabels", "zoneLabels", "addin"].forEach((key) => {
    window.geotab.addin[key] = factory;
  });
})();
