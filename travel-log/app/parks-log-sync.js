/* Famstamp National Parks Log sync (v133): sends and fetches park visits for a signed-in family member.
   Uses the app's existing Supabase client (window.MLTL_SYNC.parks.remote) and runs inside the normal Family Sync loop.
   Local storage stays the offline cache: signed out, offline, in Kid mode or in the sample family, nothing is sent and
   the parks log works exactly as before. Photos stay on the device (photo_path is not written).
   Pull: every sync reads the family's park visits from public.national_park_visits ordered by server_at. The migration
   has no trigger that moves server_at when a row is updated, so the read starts from the beginning each time; a family's
   park visits are few, and this way an edit or delete made on another phone is never missed.
   Not affiliated with the National Park Service. */
(function () {
  "use strict";

  var running = null;

  function P() { return window.FS_PARKS_LOG; }
  function K() { return window.FS_PARKS_SYNC_CORE; }
  function S() { return window.MLTL_SYNC; }

  function isDemo() { try { return sessionStorage.getItem("fs-demo") === "1"; } catch (e) { return false; } }
  function kidMode() { return !!(window.FS_KIDLOCK && window.FS_KIDLOCK.on && window.FS_KIDLOCK.on()); }

  function metaKey(fid) { return K().META_PREFIX + fid; }
  function loadMeta(fid) {
    try { return K().cleanMeta(JSON.parse(window.localStorage.getItem(metaKey(fid)) || "null"), fid); } catch (e) { return K().emptyMeta(fid); }
  }
  function saveMeta(fid, m) { try { window.localStorage.setItem(metaKey(fid), JSON.stringify(m)); } catch (e) {} }

  /** Signed in to a family on this log, and allowed to sync right now. */
  function family() {
    var s = S();
    if (!s || !s.parks || !P() || !K()) return null;
    if (isDemo() || kidMode()) return null;
    var c = s.parks.cfg();
    return c && c.familyId ? c : null;
  }

  function redraw() {
    try {
      var h = (location.hash || "").replace(/^#\/?/, "").split("/");
      if (h[0] === "parks-log" && P() && P().render) P().render(h[1] || "checkin");
    } catch (e) {}
  }

  /** One parks sync. Resolves to { skipped } or { pushed, pulled, changed }. Never throws to the caller's sync. */
  function syncNow() {
    if (running) return running;
    var c = family();
    if (!c) return Promise.resolve({ skipped: "signed-out" });
    if (navigator.onLine === false) return Promise.resolve({ skipped: "offline" });
    var fid = c.familyId, meta = loadMeta(fid), pushed = 0, pulled = 0, changed = false;
    running = S().parks.remote().then(function (r) {
      var plan = K().planPush(P().loadVisits(), meta, fid);
      var jobs = Promise.resolve();
      K().batches(plan.rows).forEach(function (b) {
        jobs = jobs.then(function () { return r.upsert(K().TABLE, b, K().CONFLICT); });
      });
      return jobs.then(function () {
        if (plan.rows.length) {
          pushed = plan.rows.length;
          K().afterPush(meta, plan, P().loadVisits());
          saveMeta(fid, meta);
        }
        return r.pull(K().TABLE, fid, "");
      });
    }).then(function (rows) {
      rows = rows || [];
      pulled = rows.length;
      var data = window.FS_PARKS_DATA;
      var res = K().mergePull(P().loadVisits(), rows, meta, data && data.BY_ID);
      if (res.changed) { P().saveVisits(res.visits); changed = true; }
      meta.cursor = K().nextCursor("", rows);
      meta.lastSync = new Date().toISOString();
      saveMeta(fid, meta);
      if (changed) redraw();
      return { pushed: pushed, pulled: pulled, changed: changed };
    }).catch(function (e) {
      // Offline or a server error: the local log is untouched and still-dirty visits go up on the next sync.
      return { skipped: "error", error: String(e && e.message || e) };
    }).then(function (x) { running = null; return x; });
    return running;
  }

  /** Called by parks-log.js after a visit is saved or removed. */
  function changed() {
    if (!family() || navigator.onLine === false) return;
    setTimeout(syncNow, 800);
  }

  window.FS_PARKS_SYNC = { syncNow: syncNow, changed: changed, meta: function (fid) { return loadMeta(fid); } };
})();
