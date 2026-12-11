(function () {
  "use strict";

  // MUST match camelCase of config "name": "Persistent Zone Labels"
  window.geotab = window.geotab || {};
  window.geotab.addin = window.geotab.addin || {};

  window.geotab.addin.persistentZoneLabels = function (elt, service) {
    let zonesCache = [];
    let zoneTypesMap = {};
    let badgeIds = [];
    let pollTimer = null;
    let isVisible = true;
    let showEmptyZones = true;
    let isActive = false;

    const POLL_INTERVAL_MS = 15000;

    // --- Geometry Helpers ---

    function computeCentroid(points) {
      if (!points || points.length === 0) return null;
      let sumLat = 0;
      let sumLng = 0;
      for (let i = 0; i < points.length; i++) {
        sumLat += points[i].y;
        sumLng += points[i].x;
      }
      return {
        lat: sumLat / points.length,
        lng: sumLng / points.length
      };
    }

    function computeBoundingBox(points) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < points.length; i++) {
        const p = points[i];
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      return { minX, maxX, minY, maxY };
    }

    // Ray-casting point-in-polygon (x = longitude, y = latitude)
    function isPointInZone(lat, lng, zone) {
      const bbox = zone._bbox;
      if (lng < bbox.minX || lng > bbox.maxX || lat < bbox.minY || lat > bbox.maxY) {
        return false;
      }
      const pts = zone.points;
      let inside = false;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const xi = pts[i].x, yi = pts[i].y;
        const xj = pts[j].x, yj = pts[j].y;

        const intersect =
          yi > lat !== yj > lat &&
          lng < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
        if (intersect) inside = !inside;
      }
      return inside;
    }

    // --- Canvas Rendering ---

    function clearBadges() {
      if (!service || !service.canvas) return;
      badgeIds.forEach(function (id) {
        try {
          service.canvas.remove(id);
        } catch (e) {
          // Ignore if already cleared by map reset
        }
      });
      badgeIds = [];
    }

    function createPillSvgDataUri(zoneName, count) {
      const label = count > 0 ? `${zoneName} (${count})` : zoneName;
      const escaped = label
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");

      // Estimate pill width dynamically based on character count
      const charWidth = 6.8;
      const paddingX = 20;
      const width = Math.max(64, Math.round(label.length * charWidth + paddingX));
      const height = 26;
      const bg = count > 0 ? "#111827" : "#374151";
      const border = count > 0 ? "#38bdf8" : "#6b7280";

      const svg = `
        <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
          <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12" ry="12"
                fill="${bg}" fill-opacity="0.92" stroke="${border}" stroke-width="1.5"/>
          <text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle"
                fill="#f9fafb" font-family="-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
                font-size="11.5" font-weight="600">${escaped}</text>
        </svg>`.trim();

      return {
        uri: "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg),
        width: width,
        height: height
      };
    }

    function renderBadges(occupancyCounts) {
      clearBadges();
      if (!isVisible || !service || !service.canvas) return;

      zonesCache.forEach(function (zone) {
        const count = occupancyCounts[zone.id] || 0;
        if (!showEmptyZones && count === 0) return;
        if (!zone._centroid) return;

        const pill = createPillSvgDataUri(zone.name, count);
        const elementId = "pzl-badge-" + zone.id;

        try {
          service.canvas.add({
            id: elementId,
            lat: zone._centroid.lat,
            lng: zone._centroid.lng,
            url: pill.uri,
            width: pill.width,
            height: pill.height,
            offsetX: -Math.round(pill.width / 2),
            offsetY: -Math.round(pill.height / 2),
            zIndex: count > 0 ? 500 : 100
          });
          badgeIds.push(elementId);
        } catch (err) {
          console.warn("[Persistent Zone Labels] Failed to add canvas badge:", err);
        }
      });
    }

    // --- API Data Loading & Polling ---

    function updateDrawerStats(occupiedZones, totalVehiclesInZones) {
      const zoneCountEl = document.getElementById("pzl-zone-count");
      const occCountEl = document.getElementById("pzl-occupied-count");
      const vehCountEl = document.getElementById("pzl-vehicle-count");
      const lastPollEl = document.getElementById("pzl-last-poll");

      if (zoneCountEl) zoneCountEl.textContent = String(zonesCache.length);
      if (occCountEl) occCountEl.textContent = String(occupiedZones);
      if (vehCountEl) vehCountEl.textContent = String(totalVehiclesInZones);
      if (lastPollEl) lastPollEl.textContent = new Date().toLocaleTimeString();
    }

    function pollOccupancy() {
      if (!isActive || zonesCache.length === 0) return;

      service.api.call(
        "Get",
        { typeName: "DeviceStatusInfo" },
        function (statuses) {
          const occupancyCounts = {};
          let totalVehiclesInZones = 0;

          for (let i = 0; i < statuses.length; i++) {
            const status = statuses[i];
            if (typeof status.latitude !== "number" || typeof status.longitude !== "number") {
              continue;
            }
            for (let z = 0; z < zonesCache.length; z++) {
              const zone = zonesCache[z];
              if (isPointInZone(status.latitude, status.longitude, zone)) {
                occupancyCounts[zone.id] = (occupancyCounts[zone.id] || 0) + 1;
                totalVehiclesInZones++;
              }
            }
          }

          const occupiedZones = Object.keys(occupancyCounts).length;
          updateDrawerStats(occupiedZones, totalVehiclesInZones);
          renderBadges(occupancyCounts);
        },
        function (err) {
          console.error("[Persistent Zone Labels] DeviceStatusInfo poll error:", err);
        }
      );
    }

    function loadZonesAndTypes(doneCallback) {
      service.api.multiCall(
        [
          ["Get", { typeName: "Zone" }],
          ["Get", { typeName: "ZoneType" }]
        ],
        function (results) {
          const rawZones = results[0] || [];
          const rawZoneTypes = results[1] || [];

          zoneTypesMap = {};
          rawZoneTypes.forEach(function (zt) {
            zoneTypesMap[zt.id] = zt;
          });

          zonesCache = rawZones
            .filter(function (z) {
              return z.displayed !== false && Array.isArray(z.points) && z.points.length >= 3;
            })
            .map(function (z) {
              z._centroid = computeCentroid(z.points);
              z._bbox = computeBoundingBox(z.points);
              return z;
            });

          pollOccupancy();
          if (typeof doneCallback === "function") doneCallback();
        },
        function (err) {
          console.error("[Persistent Zone Labels] Zone cache error:", err);
          if (typeof doneCallback === "function") doneCallback();
        }
      );
    }

    // --- UI Wireup ---

    function bindDrawerEvents() {
      const toggleLabels = document.getElementById("pzl-toggle-labels");
      const toggleEmpty = document.getElementById("pzl-toggle-empty");
      const refreshBtn = document.getElementById("pzl-refresh-btn");

      if (toggleLabels) {
        toggleLabels.addEventListener("change", function (e) {
          isVisible = e.target.checked;
          if (!isVisible) {
            clearBadges();
          } else {
            pollOccupancy();
          }
        });
      }

      if (toggleEmpty) {
        toggleEmpty.addEventListener("change", function (e) {
          showEmptyZones = e.target.checked;
          pollOccupancy();
        });
      }

      if (refreshBtn) {
        refreshBtn.addEventListener("click", function () {
          loadZonesAndTypes();
        });
      }
    }

    // --- MyGeotab Lifecycle Hooks ---

    return {
      initialize: function (freshApi, state, callback) {
        bindDrawerEvents();
        // Always invoke callback() immediately or after fast setup so iframe.js resolves cleanly
        callback();
      },

      focus: function (freshApi, state) {
        isActive = true;
        loadZonesAndTypes();
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(pollOccupancy, POLL_INTERVAL_MS);
      },

      blur: function (freshApi, state) {
        isActive = false;
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
        clearBadges();
      }
    };
  };
})();
