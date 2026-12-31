/* Famstamp National Parks Log UI: GPS check-in, past-trip picker, family photo attach,
   original SVG badges, state/region progress, and local-storage fallback.
   Not affiliated with the National Park Service. */
(function () {
  "use strict";

  function A() { return window.MLTL_APP; }
  function D() { return window.FS_PARKS_DATA; }
  function C() { return window.FS_PARKS_CORE; }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function todayISO() {
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  function niceDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || "";
    var p = iso.split("-");
    var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return months[+p[1] - 1] + " " + (+p[2]) + ", " + p[0];
  }

  // ---------- Local-storage fallback store ----------
  /** v133: the default log keeps fs-parks-log-v1. Other family logs on this phone, and the sample family, get their own
      copy, so one family's park visits never show up in, or sync to, another family's log. */
  function storageKey() {
    var base = C().STORAGE_KEY;
    try {
      if (sessionStorage.getItem("fs-demo") === "1") return base + ":mltl-demo";
      var db = window.MLTL_APP && window.MLTL_APP.dbName;
      if (db && db !== "mltl" && /^[\w-]{1,64}$/.test(db)) return base + ":" + db;
    } catch (e) {}
    return base;
  }

  function loadVisits() {
    try {
      var raw = localStorage.getItem(storageKey());
      if (!raw) return [];
      var parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.visits)) return parsed.visits;
      if (Array.isArray(parsed)) return parsed;
    } catch (e) {}
    return [];
  }

  function saveVisits(visits) {
    var payload = JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), visits: visits });
    try {
      localStorage.setItem(storageKey(), payload);
      return true;
    } catch (e) {
      return false;
    }
  }

  function addVisit(raw) {
    var visit = C().normalizeVisit(raw, D().BY_ID);
    var visits = loadVisits();
    visits.unshift(visit);
    if (!saveVisits(visits)) {
      // If localStorage is full because of a large photo, retry without photo and inform user
      if (visit.photoDataUrl) {
        visit.photoDataUrl = "";
        if (saveVisits(visits)) throw new Error("Saved visit, but your browser storage was too full for the photo.");
      }
      throw new Error("Could not save to device storage. Check that storage is enabled.");
    }
    if (window.FS_PARKS_SYNC && window.FS_PARKS_SYNC.changed) window.FS_PARKS_SYNC.changed();
    return visit;
  }

  function deleteVisit(id) {
    var visits = loadVisits();
    var now = new Date().toISOString();
    var changed = false;
    visits.forEach(function (v) {
      if (v.id === id && !v.deletedAt) { v.deletedAt = now; v.updatedAt = now; changed = true; }
    });
    if (changed) {
      saveVisits(visits);
      if (window.FS_PARKS_SYNC && window.FS_PARKS_SYNC.changed) window.FS_PARKS_SYNC.changed();
    }
    return changed;
  }

  /** Compact canvas resize so attached family photos fit comfortably in localStorage. */
  function readAndShrinkPhoto(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !file.type || file.type.indexOf("image/") !== 0) {
        reject(new Error("Please pick an image file (JPG, PNG, or WebP)."));
        return;
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error("Could not read that photo.")); };
      reader.onload = function () {
        var dataUrl = String(reader.result || "");
        var img = new Image();
        img.onerror = function () { resolve(dataUrl); };
        img.onload = function () {
          try {
            var maxSide = 720;
            var w = img.naturalWidth || img.width || 400;
            var h = img.naturalHeight || img.height || 300;
            if (w > maxSide || h > maxSide) {
              var ratio = Math.min(maxSide / w, maxSide / h);
              w = Math.max(1, Math.round(w * ratio));
              h = Math.max(1, Math.round(h * ratio));
            }
            var c = document.createElement("canvas");
            c.width = w; c.height = h;
            var ctx = c.getContext("2d");
            ctx.drawImage(img, 0, 0, w, h);
            resolve(c.toDataURL("image/jpeg", 0.72));
          } catch (err) {
            resolve(dataUrl);
          }
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    });
  }

  // ---------- Original SVG Badge Art (100% original geometric ink-stamp emblems) ----------
  function badgeSVG(icon, earned) {
    var ring = earned ? "#3f5f4c" : "#8b98a0";
    var fill = earned ? "#fffaf0" : "#f2f0ea";
    var accent = earned ? "#e8a54b" : "#b8c0c4";
    var ink = earned ? "#16283a" : "#7c8890";
    var inner = "";
    if (icon === "trailhead") {
      inner = '<path d="M18 50 L34 24 L46 42 L52 33 L62 50 Z" fill="' + ring + '" opacity=".85"/>' +
              '<path d="M36 50 Q40 43 44 50" fill="none" stroke="' + accent + '" stroke-width="2.6" stroke-linecap="round"/>' +
              '<circle cx="53" cy="24" r="4.5" fill="' + accent + '"/>';
    } else if (icon === "compass") {
      inner = '<circle cx="40" cy="40" r="16" fill="none" stroke="' + ink + '" stroke-width="2"/>' +
              '<polygon points="40,21 44,40 40,36 36,40" fill="' + accent + '"/>' +
              '<polygon points="40,59 44,40 40,44 36,40" fill="' + ring + '"/>' +
              '<circle cx="40" cy="40" r="2.5" fill="' + ink + '"/>';
    } else if (icon === "camera") {
      inner = '<rect x="22" y="30" width="36" height="24" rx="4" fill="' + ink + '" opacity=".9"/>' +
              '<path d="M31 30 L34 24 H46 L49 30 Z" fill="' + ink + '"/>' +
              '<circle cx="40" cy="42" r="7.5" fill="' + fill + '" stroke="' + accent + '" stroke-width="2.5"/>' +
              '<circle cx="40" cy="42" r="3" fill="' + ring + '"/>';
    } else if (icon === "pine5") {
      inner = '<polygon points="28,49 35,31 42,49" fill="' + ring + '"/>' +
              '<polygon points="38,49 46,26 54,49" fill="' + ink + '" opacity=".88"/>' +
              '<text x="40" y="61" text-anchor="middle" font-size="11" font-weight="700" fill="' + accent + '">5</text>';
    } else if (icon === "summit10") {
      inner = '<path d="M18 50 L33 23 L43 38 L50 28 L62 50 Z" fill="' + ink + '" opacity=".9"/>' +
              '<polygon points="33,23 28,32 33,30 37,33" fill="' + fill + '"/>' +
              '<text x="40" y="61" text-anchor="middle" font-size="10.5" font-weight="700" fill="' + accent + '">10</text>';
    } else if (icon === "star25") {
      inner = '<polygon points="40,18 45,32 59,32 48,41 52,55 40,46 28,55 32,41 21,32 35,32" fill="' + accent + '" stroke="' + ink + '" stroke-width="1.6"/>' +
              '<text x="40" y="42" text-anchor="middle" font-size="10" font-weight="800" fill="' + ink + '">25</text>';
    } else if (icon === "map3") {
      inner = '<path d="M22 27 L34 23 L46 27 L58 23 V53 L46 57 L34 53 L22 57 Z" fill="none" stroke="' + ink + '" stroke-width="2.2" stroke-linejoin="round"/>' +
              '<line x1="34" y1="23" x2="34" y2="53" stroke="' + ring + '" stroke-width="1.6"/>' +
              '<line x1="46" y1="27" x2="46" y2="57" stroke="' + ring + '" stroke-width="1.6"/>' +
              '<circle cx="28" cy="39" r="3" fill="' + accent + '"/><circle cx="40" cy="35" r="3" fill="' + accent + '"/><circle cx="52" cy="43" r="3" fill="' + accent + '"/>';
    } else if (icon === "horizon") {
      inner = '<circle cx="40" cy="35" r="9" fill="' + accent + '"/>' +
              '<path d="M18 44 Q29 38 40 44 T62 44" fill="none" stroke="' + ring + '" stroke-width="2.6" stroke-linecap="round"/>' +
              '<path d="M18 51 Q29 45 40 51 T62 51" fill="none" stroke="' + ink + '" stroke-width="2.2" stroke-linecap="round"/>';
    } else if (icon === "arch") {
      inner = '<path d="M22 52 V34 Q22 22 40 22 Q58 22 58 34 V52 H49 V37 Q49 31 40 31 Q31 31 31 37 V52 Z" fill="' + ring + '"/>' +
              '<line x1="18" y1="53" x2="62" y2="53" stroke="' + ink + '" stroke-width="2.4" stroke-linecap="round"/>';
    } else {
      inner = '<path d="M24 46 L28 28 L40 36 L52 28 L56 46 Z" fill="' + accent + '" stroke="' + ink + '" stroke-width="1.8" stroke-linejoin="round"/>' +
              '<rect x="24" y="48" width="32" height="5" rx="2" fill="' + ring + '"/>';
    }
    return '<svg class="pl-badge-svg" viewBox="0 0 80 80" width="68" height="68" aria-hidden="true">' +
      '<circle cx="40" cy="40" r="36" fill="' + fill + '" stroke="' + ring + '" stroke-width="3" stroke-dasharray="14 3 26 2.5"/>' +
      '<circle cx="40" cy="40" r="31" fill="none" stroke="' + accent + '" stroke-width="1.2" opacity=".8"/>' +
      inner + '</svg>';
  }

  // ---------- View state (ephemeral UI state) ----------
  var ui = {
    tab: "checkin",        // "checkin" | "visits" | "badges"
    gpsStatus: "idle",     // "idle" | "locating" | "near" | "far" | "error"
    gpsResult: null,
    gpsError: "",
    gpsSelectedPark: "",
    gpsPhotoDataUrl: "",
    gpsPhotoName: "",
    manualFilter: "all",   // "all" | "np" | "mm"
    manualSearch: "",
    manualPark: "",
    manualDate: "",
    manualNote: "",
    gpsNote: "",
    manualPhotoDataUrl: "",
    manualPhotoName: "",
    showAllStates: false
  };

  function filteredUnits(filter, query) {
    var q = String(query || "").trim().toLowerCase();
    return D().UNITS.filter(function (u) {
      if (filter === "np" && u.type !== "np") return false;
      if (filter === "mm" && u.type === "np") return false;
      if (!q) return true;
      var stNames = u.states.map(function (s) { return D().STATE_NAMES[s] || s; }).join(" ");
      return (u.full + " " + u.states.join(" ") + " " + stNames + " " + u.region).toLowerCase().indexOf(q) >= 0;
    });
  }

  function renderSubTabs(activeTab, visitCount, earnedCount, totalBadges) {
    function item(id, href, label) {
      return '<a href="' + href + '"' + (activeTab === id ? ' class="on" aria-current="page"' : '') + '>' + label + '</a>';
    }
    return '<nav class="seg pl-subtabs" aria-label="National Parks Log sections">' +
      item("checkin", "#/parks-log", "📍 Check in &amp; Log") +
      item("visits", "#/parks-log/visits", "🗂️ Visits (" + visitCount + ")") +
      item("badges", "#/parks-log/badges", "🏅 Badges (" + earnedCount + "/" + totalBadges + ")") +
      '</nav>';
  }

  function renderCheckinTab(progress) {
    var gpsHTML = "";
    if (ui.gpsStatus === "idle") {
      gpsHTML = '<p class="small muted">Standing at a park visitor center or trailhead? Tap below to match your location against all ' + D().ALL_TOTAL + ' bundled NPS units.</p>' +
        '<div class="actions"><button type="button" class="btn btn-primary" id="pl-gps-btn">📍 Check in with GPS</button></div>';
    } else if (ui.gpsStatus === "locating") {
      gpsHTML = '<p class="small">Checking your GPS location…</p>';
    } else if (ui.gpsStatus === "error") {
      gpsHTML = '<div class="pl-alert pl-alert-warn"><b>Location unavailable:</b> ' + esc(ui.gpsError) + '</div>' +
        '<div class="actions"><button type="button" class="btn btn-primary" id="pl-gps-btn">Try GPS again</button>' +
        '<a class="btn btn-ghost" href="#pl-manual-card">Log a past trip instead</a></div>';
    } else if (ui.gpsStatus === "near" && ui.gpsResult && ui.gpsResult.matches.length) {
      var matches = ui.gpsResult.matches;
      var selId = ui.gpsSelectedPark || matches[0].unit.id;
      var opts = matches.map(function (m) {
        return '<option value="' + esc(m.unit.id) + '"' + (m.unit.id === selId ? " selected" : "") + '>' +
          esc(m.unit.full) + ' (' + m.distMi + ' mi away)</option>';
      }).join("");
      var top = matches.filter(function (m) { return m.unit.id === selId; })[0] || matches[0];
      gpsHTML = '<div class="pl-alert pl-alert-ok" id="pl-gps-match">' +
        '<b>You\'re at ' + esc(top.unit.full) + '!</b>' +
        '<span class="small"> ' + top.distMi + ' mi from park center · ' + esc(top.unit.states.join(", ")) + ' · ' + esc(top.unit.region) + ' Region</span>' +
        '</div>' +
        '<form id="pl-gps-form" class="pl-form">' +
        (matches.length > 1 ? '<div class="field"><label for="pl-gps-park">Nearby NPS units</label><select id="pl-gps-park">' + opts + '</select></div>' : '<input type="hidden" id="pl-gps-park" value="' + esc(top.unit.id) + '" />') +
        '<div class="field"><label for="pl-gps-photo">Attach a family photo (optional)</label>' +
        '<input type="file" id="pl-gps-photo" accept="image/*" />' +
        (ui.gpsPhotoDataUrl ? '<div class="pl-photo-prev"><img src="' + ui.gpsPhotoDataUrl + '" alt="Attached park visit photo preview" /><button type="button" class="btn btn-ghost btn-sm" id="pl-gps-photo-clear">Remove photo</button></div>' : '') +
        '</div>' +
        '<div class="field"><label for="pl-gps-note">Memory note (optional)</label>' +
        '<textarea id="pl-gps-note" rows="2" maxlength="500" placeholder="Favorite trail, wildlife spotted, or weather…">' + esc(ui.gpsNote) + '</textarea></div>' +
        '<div class="actions"><button type="submit" class="btn btn-beacon">✓ Save GPS check-in</button>' +
        '<button type="button" class="btn btn-ghost" id="pl-gps-btn">Re-check GPS</button></div>' +
        '</form>';
    } else if (ui.gpsStatus === "far" && ui.gpsResult) {
      var near = ui.gpsResult.nearest;
      gpsHTML = '<div class="pl-alert pl-alert-info" id="pl-gps-far">' +
        '<b>Not inside a park check-in zone right now.</b>' +
        (near ? '<p class="small">Nearest bundled NPS unit: <b>' + esc(near.unit.full) + '</b> (' + near.distMi + ' mi away, ' + esc(near.unit.states.join(", ")) + ').</p>' : '') +
        '<p class="small">Logging a trip you already took? Use the past-trip picker below.</p>' +
        '</div>' +
        '<div class="actions"><button type="button" class="btn btn-ghost" id="pl-gps-btn">Re-check GPS</button>' +
        '<button type="button" class="btn btn-primary" id="pl-jump-manual">Pick a past park visit ↓</button></div>';
    }

    var list = filteredUnits(ui.manualFilter, ui.manualSearch);
    var parkOpts = list.length
      ? list.map(function (u) {
          var mark = progress.visitedMap[u.id] ? " ✓" : "";
          return '<option value="' + esc(u.id) + '"' + (ui.manualPark === u.id ? " selected" : "") + '>' + esc(u.full) + ' (' + esc(u.states.join(", ")) + ')' + mark + '</option>';
        }).join("")
      : '<option value="">No parks match your search</option>';

    return '<section class="panel pl-card" aria-labelledby="pl-gps-h">' +
      '<div class="pl-card-head"><h2 id="pl-gps-h">GPS Park Check-in</h2><span class="pl-pill">Live location</span></div>' +
      gpsHTML +
      '</section>' +
      '<section class="panel pl-card" id="pl-manual-card" aria-labelledby="pl-manual-h">' +
      '<div class="pl-card-head"><h2 id="pl-manual-h">Log a Past Park Visit</h2><span class="pl-pill">Manual picker</span></div>' +
      '<p class="small muted">Add past family trips by picking any National Park or NPS Monument/Memorial, visit date, and a favorite photo.</p>' +
      '<form id="pl-manual-form" class="pl-form">' +
      '<div class="pl-filter-row">' +
      '<div class="seg pl-filter-seg" role="group" aria-label="Filter NPS unit type">' +
      '<button type="button" data-pl-filter="all" aria-pressed="' + (ui.manualFilter === "all") + '">All (' + D().ALL_TOTAL + ')</button>' +
      '<button type="button" data-pl-filter="np" aria-pressed="' + (ui.manualFilter === "np") + '">64 Parks</button>' +
      '<button type="button" data-pl-filter="mm" aria-pressed="' + (ui.manualFilter === "mm") + '">Monuments</button>' +
      '</div>' +
      '<input type="search" id="pl-manual-search" value="' + esc(ui.manualSearch) + '" placeholder="Search park, state, or region…" aria-label="Search NPS units" />' +
      '</div>' +
      '<div class="field"><label for="pl-manual-park">National Park or NPS unit</label>' +
      '<select id="pl-manual-park" required>' + parkOpts + '</select></div>' +
      '<div class="field"><label for="pl-manual-date">Visit date</label>' +
      '<input type="date" id="pl-manual-date" value="' + esc(ui.manualDate || todayISO()) + '" max="' + todayISO() + '" required /></div>' +
      '<div class="field"><label for="pl-manual-photo">Family photo (optional)</label>' +
      '<input type="file" id="pl-manual-photo" accept="image/*" />' +
      (ui.manualPhotoDataUrl ? '<div class="pl-photo-prev"><img src="' + ui.manualPhotoDataUrl + '" alt="Attached past visit photo preview" /><button type="button" class="btn btn-ghost btn-sm" id="pl-manual-photo-clear">Remove photo</button></div>' : '') +
      '</div>' +
      '<div class="field"><label for="pl-manual-note">Memory note (optional)</label>' +
      '<textarea id="pl-manual-note" rows="2" maxlength="500" placeholder="Who came along, best overlook, camp spot…">' + esc(ui.manualNote) + '</textarea></div>' +
      '<div class="actions"><button type="submit" class="btn btn-primary">Save past visit</button></div>' +
      '</form>' +
      '</section>';
  }

  function renderVisitsTab(visits) {
    if (!visits.length) {
      return '<section class="panel empty pl-card">' +
        '<h2>No park visits logged yet</h2>' +
        '<p class="small muted">Check in with GPS at a park or use the manual picker to log past family visits (like the Rivera family\'s summer trip to Yellowstone).</p>' +
        '<div class="actions"><a class="btn btn-primary" href="#/parks-log">Log your first park visit</a></div>' +
        '</section>';
    }
    return '<section class="pl-visits-list" aria-label="Logged park visits">' +
      visits.map(function (v) {
        var u = D().BY_ID[v.parkId];
        var title = u ? u.full : v.parkId;
        var meta = u ? (u.states.join(", ") + " · " + u.region + " Region") : "";
        return '<article class="panel pl-visit-card" data-visit-id="' + esc(v.id) + '">' +
          (v.photoDataUrl ? '<div class="pl-visit-photo"><img src="' + v.photoDataUrl + '" alt="Family photo from ' + esc(title) + '" /></div>' : '') +
          '<div class="pl-visit-body">' +
          '<div class="pl-visit-top"><h3>' + esc(title) + '</h3>' +
          '<span class="pl-method ' + (v.method === "gps" ? "is-gps" : "is-manual") + '">' +
          (v.method === "gps" ? "📍 GPS check-in" : "🗓️ Past trip") + '</span></div>' +
          '<p class="small muted">' + esc(niceDate(v.visitedOn)) + (meta ? " · " + esc(meta) : "") +
          (v.method === "gps" && typeof v.distKm === "number" ? " · " + Math.round(C().kmToMiles(v.distKm) * 10) / 10 + " mi from center" : "") + '</p>' +
          (v.note ? '<p class="pl-visit-note">' + esc(v.note) + '</p>' : '') +
          '<div class="pl-visit-actions"><button type="button" class="btn btn-ghost btn-sm" data-pl-del="' + esc(v.id) + '">Delete visit</button></div>' +
          '</div></article>';
      }).join("") +
      '</section>';
  }

  function renderBadgesTab(progress, badges) {
    var earned = badges.filter(function (b) { return b.earned; }).length;
    var statesList = ui.showAllStates
      ? progress.byState
      : progress.byState.filter(function (s) { return s.visited > 0; });
    if (!statesList.length) statesList = progress.byState.slice(0, 12);

    return '<section class="panel pl-card pl-summary-card">' +
      '<h2>Overall Progress</h2>' +
      '<div class="pl-stat-grid">' +
      '<div class="pl-stat"><span class="pl-stat-n">' + progress.npVisited + '<small>/' + progress.npTotal + '</small></span><span class="pl-stat-l">US National Parks</span>' +
      '<div class="pl-bar"><span style="width:' + progress.npPct + '%"></span></div></div>' +
      '<div class="pl-stat"><span class="pl-stat-n">' + progress.allVisited + '<small>/' + progress.allTotal + '</small></span><span class="pl-stat-l">All Bundled NPS Units</span>' +
      '<div class="pl-bar"><span style="width:' + progress.allPct + '%"></span></div></div>' +
      '<div class="pl-stat"><span class="pl-stat-n">' + progress.statesWithVisit + '</span><span class="pl-stat-l">States Visited</span></div>' +
      '<div class="pl-stat"><span class="pl-stat-n">' + progress.gpsCount + '</span><span class="pl-stat-l">GPS Check-ins</span></div>' +
      '</div></section>' +

      '<section class="panel pl-card">' +
      '<div class="pl-card-head"><h2>Earned Badges (' + earned + ' / ' + badges.length + ')</h2><span class="pl-pill">Original Famstamp art</span></div>' +
      '<div class="pl-badge-grid">' +
      badges.map(function (b) {
        return '<div class="pl-badge' + (b.earned ? " is-earned" : " is-locked") + '" data-badge-id="' + esc(b.id) + '">' +
          badgeSVG(b.icon, b.earned) +
          '<h3>' + esc(b.name) + '</h3>' +
          '<p class="small muted">' + esc(b.desc) + '</p>' +
          '<span class="pl-badge-prog">' + (b.earned ? "✓ Earned" : esc(b.progressText)) + '</span>' +
          '</div>';
      }).join("") +
      '</div></section>' +

      '<section class="panel pl-card">' +
      '<h2>Progress by NPS Region</h2>' +
      '<div class="pl-reg-list">' +
      progress.byRegion.map(function (r) {
        return '<div class="pl-reg-row">' +
          '<div class="pl-reg-top"><b>' + esc(r.region) + '</b><span class="small muted">' +
          r.visited + '/' + r.total + ' units' + (r.npTotal ? ' (' + r.npVisited + '/' + r.npTotal + ' National Parks)' : '') + '</span></div>' +
          '<div class="pl-bar"><span style="width:' + r.pct + '%"></span></div>' +
          '</div>';
      }).join("") +
      '</div></section>' +

      '<section class="panel pl-card">' +
      '<div class="pl-card-head"><h2>Progress by State</h2>' +
      '<button type="button" class="btn btn-ghost btn-sm" id="pl-toggle-states">' +
      (ui.showAllStates ? "Show visited states" : "Show all " + progress.byState.length + " states") + '</button></div>' +
      '<div class="pl-state-grid">' +
      statesList.map(function (s) {
        return '<div class="pl-state-chip' + (s.visited > 0 ? " has-visit" : "") + '">' +
          '<b>' + esc(s.name) + ' <small>(' + esc(s.code) + ')</small></b>' +
          '<span>' + s.visited + '/' + s.total + '</span>' +
          '</div>';
      }).join("") +
      '</div></section>';
  }

  function render(sub) {
    var a = A();
    if (!a || !a.main) return;
    if (sub === "visits" || sub === "badges" || sub === "checkin") ui.tab = sub;
    else if (!sub) ui.tab = "checkin";

    var visits = C().activeVisits(loadVisits());
    var progress = C().computeProgress(visits, D().UNITS);
    var badges = C().computeBadges(progress);
    var earnedCount = badges.filter(function (b) { return b.earned; }).length;

    var body = "";
    if (ui.tab === "visits") body = renderVisitsTab(visits);
    else if (ui.tab === "badges") body = renderBadgesTab(progress, badges);
    else body = renderCheckinTab(progress);

    a.main.innerHTML =
      '<div class="pl-wrap">' +
      '<header class="pl-hero">' +
      '<div><h1>National Parks Log</h1>' +
      '<p class="lede">Check in by GPS at US national parks, attach your family\'s own photo, log past trips, and track state &amp; region badges.</p></div>' +
      '<div class="pl-hero-pill" title="Visits are stored locally on this device">' +
      '<b>' + progress.npVisited + '/' + progress.npTotal + '</b> National Parks · Saved on device' +
      '</div></header>' +
      renderSubTabs(ui.tab, visits.length, earnedCount, badges.length) +
      body +
      '<p class="pl-disclaimer small muted" role="note">' +
      'Famstamp is an independent family travel log and is <b>not affiliated with, endorsed by, or sponsored by the National Park Service (NPS)</b>. ' +
      'Park coordinates are built from public NPS data. Visits save automatically on this device.' +
      '</p></div>';

    document.title = "National Parks Log · Famstamp";
    bindEvents();
  }

  function bindEvents() {
    var a = A();
    var root = a && a.main;
    if (!root) return;

    var gpsBtn = root.querySelector("#pl-gps-btn");
    if (gpsBtn) {
      gpsBtn.addEventListener("click", function () {
        if (!navigator.geolocation) {
          ui.gpsStatus = "error";
          ui.gpsError = "This browser does not support GPS geolocation.";
          render("checkin");
          return;
        }
        ui.gpsStatus = "locating";
        ui.gpsError = "";
        render("checkin");
        navigator.geolocation.getCurrentPosition(
          function (pos) {
            var lat = pos.coords.latitude;
            var lon = pos.coords.longitude;
            var accKm = pos.coords.accuracy ? pos.coords.accuracy / 1000 : 0;
            var res = C().findNearbyParks(lat, lon, D().UNITS, { accuracyKm: accKm });
            res.lat = lat;
            res.lon = lon;
            ui.gpsResult = res;
            if (res.matches.length) {
              ui.gpsStatus = "near";
              ui.gpsSelectedPark = res.matches[0].unit.id;
            } else {
              ui.gpsStatus = "far";
              ui.gpsSelectedPark = "";
            }
            render("checkin");
          },
          function (err) {
            ui.gpsStatus = "error";
            ui.gpsError = (err && err.message) ? err.message : "Could not read your location.";
            render("checkin");
          },
          { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
        );
      });
    }

    var jumpManual = root.querySelector("#pl-jump-manual");
    if (jumpManual) {
      jumpManual.addEventListener("click", function () {
        var el = root.querySelector("#pl-manual-park");
        if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.focus(); }
      });
    }

    var gpsParkSel = root.querySelector("#pl-gps-park");
    if (gpsParkSel && gpsParkSel.tagName === "SELECT") {
      gpsParkSel.addEventListener("change", function () {
        ui.gpsSelectedPark = gpsParkSel.value;
        render("checkin");
      });
    }

    var gpsPhoto = root.querySelector("#pl-gps-photo");
    if (gpsPhoto) {
      gpsPhoto.addEventListener("change", function () {
        var f = gpsPhoto.files && gpsPhoto.files[0];
        if (!f) return;
        var gn = root.querySelector("#pl-gps-note"); if (gn) ui.gpsNote = gn.value;
        readAndShrinkPhoto(f).then(function (url) {
          ui.gpsPhotoDataUrl = url;
          ui.gpsPhotoName = f.name || "photo.jpg";
          render("checkin");
        }).catch(function (err) {
          if (a.toast) a.toast(err.message || "Could not attach photo");
        });
      });
    }

    var gpsPhotoClear = root.querySelector("#pl-gps-photo-clear");
    if (gpsPhotoClear) {
      gpsPhotoClear.addEventListener("click", function () {
        ui.gpsPhotoDataUrl = ""; ui.gpsPhotoName = "";
        render("checkin");
      });
    }

    var gpsForm = root.querySelector("#pl-gps-form");
    if (gpsForm) {
      gpsForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var pid = (root.querySelector("#pl-gps-park") || {}).value;
        var note = (root.querySelector("#pl-gps-note") || {}).value || "";
        var match = ui.gpsResult && ui.gpsResult.matches.filter(function (m) { return m.unit.id === pid; })[0];
        try {
          addVisit({
            parkId: pid,
            visitedOn: todayISO(),
            method: "gps",
            lat: ui.gpsResult && ui.gpsResult.lat,
            lon: ui.gpsResult && ui.gpsResult.lon,
            distKm: match ? match.distKm : undefined,
            note: note,
            photoDataUrl: ui.gpsPhotoDataUrl,
            photoName: ui.gpsPhotoName
          });
          ui.gpsPhotoDataUrl = ""; ui.gpsPhotoName = ""; ui.gpsNote = "";
          if (a.toast) a.toast("GPS check-in saved!");
          location.hash = "#/parks-log/visits";
        } catch (err) {
          if (a.toast) a.toast(err.message || "Could not save check-in");
        }
      });
    }

    // Manual filter & search
    root.querySelectorAll("[data-pl-filter]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        ui.manualFilter = btn.dataset.plFilter || "all";
        render("checkin");
      });
    });

    var searchEl = root.querySelector("#pl-manual-search");
    if (searchEl) {
      searchEl.addEventListener("input", function () {
        ui.manualSearch = searchEl.value;
        var sel = root.querySelector("#pl-manual-park");
        if (!sel) return;
        var progress = C().computeProgress(loadVisits(), D().UNITS);
        var list = filteredUnits(ui.manualFilter, ui.manualSearch);
        sel.innerHTML = list.length
          ? list.map(function (u) {
              var mark = progress.visitedMap[u.id] ? " ✓" : "";
              return '<option value="' + esc(u.id) + '">' + esc(u.full) + ' (' + esc(u.states.join(", ")) + ')' + mark + '</option>';
            }).join("")
          : '<option value="">No parks match your search</option>';
      });
    }

    var manualPhoto = root.querySelector("#pl-manual-photo");
    if (manualPhoto) {
      manualPhoto.addEventListener("change", function () {
        var f = manualPhoto.files && manualPhoto.files[0];
        if (!f) return;
        var mp = root.querySelector("#pl-manual-park"); if (mp) ui.manualPark = mp.value;
        var md = root.querySelector("#pl-manual-date"); if (md) ui.manualDate = md.value;
        var mn = root.querySelector("#pl-manual-note"); if (mn) ui.manualNote = mn.value;
        readAndShrinkPhoto(f).then(function (url) {
          ui.manualPhotoDataUrl = url;
          ui.manualPhotoName = f.name || "photo.jpg";
          render("checkin");
        }).catch(function (err) {
          if (a.toast) a.toast(err.message || "Could not attach photo");
        });
      });
    }

    var manualPhotoClear = root.querySelector("#pl-manual-photo-clear");
    if (manualPhotoClear) {
      manualPhotoClear.addEventListener("click", function () {
        ui.manualPhotoDataUrl = ""; ui.manualPhotoName = "";
        render("checkin");
      });
    }

    var manualForm = root.querySelector("#pl-manual-form");
    if (manualForm) {
      manualForm.addEventListener("submit", function (e) {
        e.preventDefault();
        var pid = (root.querySelector("#pl-manual-park") || {}).value;
        var dt = (root.querySelector("#pl-manual-date") || {}).value;
        var note = (root.querySelector("#pl-manual-note") || {}).value || "";
        try {
          addVisit({
            parkId: pid,
            visitedOn: dt,
            method: "manual",
            note: note,
            photoDataUrl: ui.manualPhotoDataUrl,
            photoName: ui.manualPhotoName
          });
          ui.manualPhotoDataUrl = ""; ui.manualPhotoName = ""; ui.manualPark = ""; ui.manualDate = ""; ui.manualNote = "";
          if (a.toast) a.toast("Park visit saved!");
          location.hash = "#/parks-log/visits";
        } catch (err) {
          if (a.toast) a.toast(err.message || "Could not save visit");
        }
      });
    }

    root.querySelectorAll("[data-pl-del]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var id = btn.dataset.plDel;
        if (deleteVisit(id)) {
          if (a.toast) a.toast("Visit removed");
          render("visits");
        }
      });
    });

    var toggleStates = root.querySelector("#pl-toggle-states");
    if (toggleStates) {
      toggleStates.addEventListener("click", function () {
        ui.showAllStates = !ui.showAllStates;
        render("badges");
      });
    }
  }

  // Register route handler with Famstamp's router
  (window.FS_ROUTES = window.FS_ROUTES || []).push(function (h) {
    if (h[0] === "parks-log") {
      render(h[1] || "checkin");
      return true;
    }
    return false;
  });

  window.FS_PARKS_LOG = {
    render: render,
    loadVisits: loadVisits,
    saveVisits: saveVisits,
    storageKey: storageKey,
    addVisit: addVisit,
    deleteVisit: deleteVisit
  };
})();
