/* Famstamp National Parks Log: pure logic for GPS distance/check-in, visit validation,
   state/region progress, and original earned badges. Runs in browser and Node. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./parks-log-data.js"));
  else root.FS_PARKS_CORE = factory(root.FS_PARKS_DATA);
})(typeof self !== "undefined" ? self : this, function (DATA) {
  "use strict";

  var STORAGE_KEY = "fs-parks-log-v1";
  var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

  function toRad(deg) { return (deg * Math.PI) / 180; }

  /** Great-circle distance in kilometers between two WGS84 points. */
  function haversineKm(lat1, lon1, lat2, lon2) {
    var R = 6371.0088;
    var dLat = toRad(lat2 - lat1);
    var dLon = toRad(lon2 - lon1);
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function kmToMiles(km) { return km * 0.621371; }

  /** Check a GPS fix against bundled NPS units. Returns matches inside radius + closest unit overall. */
  function findNearbyParks(lat, lon, units, opts) {
    var list = units || (DATA && DATA.UNITS) || [];
    var extraKm = (opts && typeof opts.accuracyKm === "number" && opts.accuracyKm > 0) ? Math.min(opts.accuracyKm, 15) : 0;
    var scored = list.map(function (u) {
      var d = haversineKm(lat, lon, u.lat, u.lon);
      return { unit: u, distKm: Math.round(d * 100) / 100, distMi: Math.round(kmToMiles(d) * 10) / 10 };
    }).sort(function (a, b) { return a.distKm - b.distKm; });

    var matches = scored.filter(function (s) {
      var lim = (s.unit.radiusKm || 35) + extraKm;
      return s.distKm <= lim;
    });

    return {
      matches: matches,
      nearest: scored[0] || null,
      checkedAt: new Date().toISOString()
    };
  }

  function cleanText(s, max) {
    return String(s == null ? "" : s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, "").trim().slice(0, max || 500);
  }

  function makeId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return "pv_" + crypto.randomUUID();
    return "pv_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
  }

  /** Validate and normalize a park visit object. Throws on invalid parkId or date. */
  function normalizeVisit(raw, byId) {
    var map = byId || (DATA && DATA.BY_ID) || {};
    if (!raw || typeof raw !== "object") throw new Error("Visit data is missing.");
    var parkId = String(raw.parkId || "").trim();
    if (!map[parkId]) throw new Error("Please pick a valid National Park Service unit.");
    var visitedOn = String(raw.visitedOn || "").trim();
    if (!DATE_RE.test(visitedOn)) throw new Error("Please pick a valid visit date (YYYY-MM-DD).");
    var method = raw.method === "gps" ? "gps" : "manual";
    var now = new Date().toISOString();
    var out = {
      id: cleanText(raw.id, 80) || makeId(),
      parkId: parkId,
      visitedOn: visitedOn,
      method: method,
      note: cleanText(raw.note, 500),
      photoDataUrl: (typeof raw.photoDataUrl === "string" && raw.photoDataUrl.indexOf("data:image/") === 0) ? raw.photoDataUrl : "",
      photoName: cleanText(raw.photoName, 120),
      createdAt: cleanText(raw.createdAt, 40) || now,
      updatedAt: cleanText(raw.updatedAt, 40) || now,
      deletedAt: raw.deletedAt ? cleanText(raw.deletedAt, 40) : null
    };
    if (typeof raw.lat === "number" && isFinite(raw.lat) && typeof raw.lon === "number" && isFinite(raw.lon)) {
      out.lat = Math.round(raw.lat * 100000) / 100000;
      out.lon = Math.round(raw.lon * 100000) / 100000;
    }
    if (typeof raw.distKm === "number" && isFinite(raw.distKm)) {
      out.distKm = Math.round(raw.distKm * 100) / 100;
    }
    return out;
  }

  function activeVisits(visits) {
    return (visits || []).filter(function (v) { return v && !v.deletedAt; }).slice().sort(function (a, b) {
      if (a.visitedOn !== b.visitedOn) return a.visitedOn < b.visitedOn ? 1 : -1;
      return (a.createdAt || "") < (b.createdAt || "") ? 1 : -1;
    });
  }

  /** Compute overall, state-level, and NPS-region progress from visits. */
  function computeProgress(visits, units) {
    var list = units || (DATA && DATA.UNITS) || [];
    var regions = (DATA && DATA.NPS_REGIONS) || [];
    var stateNames = (DATA && DATA.STATE_NAMES) || {};
    var active = activeVisits(visits);
    var visitedMap = {};
    var gpsCount = 0;
    var photoCount = 0;
    active.forEach(function (v) {
      visitedMap[v.parkId] = true;
      if (v.method === "gps") gpsCount++;
      if (v.photoDataUrl) photoCount++;
    });

    var npUnits = list.filter(function (u) { return u.type === "np"; });
    var mmUnits = list.filter(function (u) { return u.type !== "np"; });
    var npVisited = npUnits.filter(function (u) { return visitedMap[u.id]; }).length;
    var mmVisited = mmUnits.filter(function (u) { return visitedMap[u.id]; }).length;
    var allVisited = list.filter(function (u) { return visitedMap[u.id]; }).length;

    // By NPS Region
    var byRegion = regions.map(function (reg) {
      var inReg = list.filter(function (u) { return u.region === reg; });
      var inRegNp = inReg.filter(function (u) { return u.type === "np"; });
      var vis = inReg.filter(function (u) { return visitedMap[u.id]; }).length;
      var visNp = inRegNp.filter(function (u) { return visitedMap[u.id]; }).length;
      return {
        region: reg,
        visited: vis,
        total: inReg.length,
        npVisited: visNp,
        npTotal: inRegNp.length,
        pct: inReg.length ? Math.round((vis / inReg.length) * 100) : 0
      };
    });

    // By State (parks spanning multiple states count toward each state they sit in)
    var stateBuckets = {};
    list.forEach(function (u) {
      (u.states || []).forEach(function (st) {
        if (!stateBuckets[st]) stateBuckets[st] = { code: st, name: stateNames[st] || st, visited: 0, total: 0, npVisited: 0, npTotal: 0 };
        stateBuckets[st].total++;
        if (u.type === "np") stateBuckets[st].npTotal++;
        if (visitedMap[u.id]) {
          stateBuckets[st].visited++;
          if (u.type === "np") stateBuckets[st].npVisited++;
        }
      });
    });

    var byState = Object.keys(stateBuckets).map(function (k) {
      var s = stateBuckets[k];
      s.pct = s.total ? Math.round((s.visited / s.total) * 100) : 0;
      return s;
    }).sort(function (a, b) {
      if (b.visited !== a.visited) return b.visited - a.visited;
      return a.name.localeCompare(b.name);
    });

    var statesWithVisit = byState.filter(function (s) { return s.visited > 0; }).length;

    return {
      npVisited: npVisited,
      npTotal: npUnits.length,
      npPct: npUnits.length ? Math.round((npVisited / npUnits.length) * 100) : 0,
      mmVisited: mmVisited,
      mmTotal: mmUnits.length,
      allVisited: allVisited,
      allTotal: list.length,
      allPct: list.length ? Math.round((allVisited / list.length) * 100) : 0,
      totalVisits: active.length,
      gpsCount: gpsCount,
      photoCount: photoCount,
      statesWithVisit: statesWithVisit,
      byRegion: byRegion,
      byState: byState,
      visitedMap: visitedMap
    };
  }

  /** Compute original Famstamp Parks Log earned badges. */
  function computeBadges(progress) {
    var p = progress || computeProgress([]);
    var regMap = {};
    (p.byRegion || []).forEach(function (r) { regMap[r.region] = r; });

    var hasEast = ((regMap["Northeast"] && regMap["Northeast"].visited > 0) ||
                   (regMap["Southeast"] && regMap["Southeast"].visited > 0) ||
                   (regMap["National Capital"] && regMap["National Capital"].visited > 0));
    var hasWest = ((regMap["Pacific West"] && regMap["Pacific West"].visited > 0) ||
                   (regMap["Alaska"] && regMap["Alaska"].visited > 0));
    var sweptRegion = (p.byRegion || []).some(function (r) { return r.npTotal > 0 && r.npVisited >= r.npTotal; });

    return [
      {
        id: "first-trailhead", icon: "trailhead",
        name: "First Trailhead",
        desc: "Log your family's first national park or NPS unit visit.",
        earned: p.allVisited >= 1,
        progressText: Math.min(p.allVisited, 1) + " / 1 park"
      },
      {
        id: "on-the-trail", icon: "compass",
        name: "On the Trail",
        desc: "Complete a live GPS check-in inside a park zone.",
        earned: p.gpsCount >= 1,
        progressText: Math.min(p.gpsCount, 1) + " / 1 GPS check-in"
      },
      {
        id: "trail-photographer", icon: "camera",
        name: "Trail Photographer",
        desc: "Attach a family photo to any park visit.",
        earned: p.photoCount >= 1,
        progressText: Math.min(p.photoCount, 1) + " / 1 photo"
      },
      {
        id: "five-parks", icon: "pine5",
        name: "Five Parks Club",
        desc: "Visit 5 different US National Parks.",
        earned: p.npVisited >= 5,
        progressText: Math.min(p.npVisited, 5) + " / 5 national parks"
      },
      {
        id: "ten-parks", icon: "summit10",
        name: "Ten Parks Explorer",
        desc: "Visit 10 different US National Parks.",
        earned: p.npVisited >= 10,
        progressText: Math.min(p.npVisited, 10) + " / 10 national parks"
      },
      {
        id: "quarter-century", icon: "star25",
        name: "Quarter Century",
        desc: "Visit 25 different US National Parks.",
        earned: p.npVisited >= 25,
        progressText: Math.min(p.npVisited, 25) + " / 25 national parks"
      },
      {
        id: "multi-state", icon: "map3",
        name: "Multi-State Roamer",
        desc: "Log NPS visits across at least 3 different states.",
        earned: p.statesWithVisit >= 3,
        progressText: Math.min(p.statesWithVisit, 3) + " / 3 states"
      },
      {
        id: "coast-to-coast", icon: "horizon",
        name: "Coast to Coast",
        desc: "Visit parks on both the East Coast and Pacific West or Alaska.",
        earned: !!(hasEast && hasWest),
        progressText: (hasEast ? 1 : 0) + (hasWest ? 1 : 0) + " / 2 coasts"
      },
      {
        id: "monument-keeper", icon: "arch",
        name: "History & Wonder",
        desc: "Visit 3 NPS National Monuments or Memorials.",
        earned: p.mmVisited >= 3,
        progressText: Math.min(p.mmVisited, 3) + " / 3 monuments"
      },
      {
        id: "regional-champ", icon: "crown",
        name: "Regional Champion",
        desc: "Visit every National Park in any one NPS region.",
        earned: sweptRegion,
        progressText: sweptRegion ? "Region complete!" : "0 / 1 region"
      }
    ];
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    haversineKm: haversineKm,
    kmToMiles: kmToMiles,
    findNearbyParks: findNearbyParks,
    normalizeVisit: normalizeVisit,
    activeVisits: activeVisits,
    computeProgress: computeProgress,
    computeBadges: computeBadges
  };
});
