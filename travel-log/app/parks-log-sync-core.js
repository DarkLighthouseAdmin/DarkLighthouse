/* Famstamp National Parks Log sync (v133): pure merge logic with no browser or network parts, so it runs in Node tests.
   Local-first: the parks log in localStorage (fs-parks-log-v1) stays the offline cache and the only copy when signed out.
   For a signed-in family member, each visit maps to one row in public.national_park_visits keyed by (family_id, client_id),
   where client_id is the visit's own id. A "shadow" remembers the updatedAt this phone last agreed with the cloud for each
   visit, so we can tell local edits still to push from cloud changes to pull. Conflicts are last-write-wins by updatedAt.
   Deletes are soft (deleted_at), because the table has no delete policy.
   Photos stay on the device: photo_path is never written, and a pulled row never replaces a local photo. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.FS_PARKS_SYNC_CORE = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var TABLE = "national_park_visits";
  var CONFLICT = "family_id,client_id";
  var META_PREFIX = "fs-parks-sync-v1:";
  var PUSH_BATCH = 200;

  function ms(t) { var v = t ? Date.parse(t) : NaN; return isNaN(v) ? 0 : v; }
  function isoOrNull(t) { var v = ms(t); return v ? new Date(v).toISOString() : null; }
  function num(v) { if (v === null || v === undefined || v === "") return null; var n = Number(v); return isFinite(n) ? n : null; }
  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function emptyMeta(familyId) { return { familyId: familyId || null, shadow: {}, cursor: "", fullAt: 0, lastSync: "" }; }
  function cleanMeta(m, familyId) {
    var out = emptyMeta(familyId);
    if (m && typeof m === "object") {
      if (m.shadow && typeof m.shadow === "object") Object.keys(m.shadow).forEach(function (k) { if (typeof m.shadow[k] === "string") out.shadow[k] = m.shadow[k]; });
      if (typeof m.cursor === "string") out.cursor = m.cursor;
      if (typeof m.fullAt === "number") out.fullAt = m.fullAt;
      if (typeof m.lastSync === "string") out.lastSync = m.lastSync;
    }
    return out;
  }

  /** A local visit still to push: never agreed with the cloud, or edited (or deleted) since. */
  function isDirty(v, shadow) {
    if (!v || !v.id) return false;
    var s = shadow && shadow[v.id];
    return !s || s !== (v.updatedAt || "");
  }

  /** Local visit -> national_park_visits row. photo_path is left out on purpose (photos stay local). */
  function toRow(v, familyId, userId) {
    var row = {
      family_id: familyId,
      client_id: String(v.id).slice(0, 80),
      park_id: String(v.parkId || "").slice(0, 80),
      visited_on: v.visitedOn,
      method: v.method === "gps" ? "gps" : "manual",
      lat: num(v.lat),
      lon: num(v.lon),
      dist_km: num(v.distKm),
      note: String(v.note || "").slice(0, 500),
      created_at: isoOrNull(v.createdAt) || new Date().toISOString(),
      updated_at: isoOrNull(v.updatedAt) || new Date().toISOString(),
      deleted_at: v.deletedAt ? isoOrNull(v.deletedAt) : null
    };
    // created_by is left to the database default / unchanged, so a later edit never rewrites who first logged the visit.
    return row;
  }

  /** Rows to upsert for this family, plus what to record in the shadow once the upsert succeeds. */
  function planPush(visits, meta, familyId, userId) {
    var shadow = (meta && meta.shadow) || {};
    var rows = [], marks = [], seen = {};
    (visits || []).forEach(function (v) {
      if (!v || !v.id || seen[v.id]) return;
      var cid = String(v.id);
      if (cid.length < 4 || cid.length > 80) return;
      if (!v.parkId || !/^\d{4}-\d{2}-\d{2}$/.test(String(v.visitedOn || ""))) return;
      seen[v.id] = true;
      if (!isDirty(v, shadow)) return;
      rows.push(toRow(v, familyId, userId));
      marks.push({ id: v.id, updatedAt: v.updatedAt || "" });
    });
    return { rows: rows, marks: marks };
  }

  /** Record a successful push. A visit edited again while the push was in flight stays dirty. */
  function afterPush(meta, plan, visitsNow) {
    var now = {};
    (visitsNow || []).forEach(function (v) { if (v && v.id) now[v.id] = v.updatedAt || ""; });
    (plan && plan.marks || []).forEach(function (m) {
      if (visitsNow && now[m.id] !== undefined && now[m.id] !== m.updatedAt) return;
      meta.shadow[m.id] = m.updatedAt;
    });
    return meta;
  }

  /** Cloud row -> local visit (camelCase). Photos are not part of the row. */
  function fromRow(r) {
    var v = {
      id: String(r.client_id),
      parkId: String(r.park_id || ""),
      visitedOn: String(r.visited_on || "").slice(0, 10),
      method: r.method === "gps" ? "gps" : "manual",
      note: String(r.note || "").slice(0, 500),
      photoDataUrl: "",
      photoName: "",
      createdAt: isoOrNull(r.created_at) || new Date().toISOString(),
      updatedAt: isoOrNull(r.updated_at) || isoOrNull(r.created_at) || new Date().toISOString(),
      deletedAt: r.deleted_at ? isoOrNull(r.deleted_at) : null
    };
    var lat = num(r.lat), lon = num(r.lon), d = num(r.dist_km);
    if (lat !== null && lon !== null) { v.lat = lat; v.lon = lon; }
    if (d !== null) v.distKm = d;
    return v;
  }

  function sameContent(a, b) {
    var keys = ["parkId", "visitedOn", "method", "note", "lat", "lon", "distKm"];
    for (var i = 0; i < keys.length; i++) {
      var x = a[keys[i]], y = b[keys[i]];
      if (x === undefined) x = null; if (y === undefined) y = null;
      if (x !== y) return false;
    }
    return (a.deletedAt ? ms(a.deletedAt) : 0) === (b.deletedAt ? ms(b.deletedAt) : 0);
  }

  /** Merge pulled rows into the local visits. Returns { visits, changed, applied, kept }.
      - unknown client_id: add it (a tombstone is kept too, so it can't come back)
      - local clean (matches the shadow): take the cloud copy
      - local dirty: keep local if it is at least as new as the cloud copy, otherwise the cloud copy wins
      - local photos are always kept */
  function mergePull(visits, rows, meta, byId) {
    var out = (visits || []).map(clone);
    var shadow = (meta && meta.shadow) || {};
    var index = {};
    out.forEach(function (v, i) { if (v && v.id) index[v.id] = i; });
    var changed = false, applied = 0, kept = 0;
    (rows || []).forEach(function (r) {
      if (!r || !r.client_id) return;
      var rv = fromRow(r);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(rv.visitedOn)) return;
      if (byId && !byId[rv.parkId]) return;   // a park this app version doesn't know: leave it for later
      var i = index[rv.id];
      if (i === undefined) {
        index[rv.id] = out.length;
        out.push(rv);
        shadow[rv.id] = rv.updatedAt;
        applied++; changed = true;
        return;
      }
      var lv = out[i];
      var dirty = isDirty(lv, shadow);
      var takeRemote;
      if (!dirty) takeRemote = shadow[lv.id] !== rv.updatedAt;
      else takeRemote = ms(rv.updatedAt) > ms(lv.updatedAt);
      if (!takeRemote) {
        // Same version as the cloud (e.g. pushed by this phone): agree, unless it was edited meanwhile.
        if (dirty && (lv.updatedAt || "") === rv.updatedAt) shadow[lv.id] = rv.updatedAt;
        kept++;
        return;
      }
      rv.photoDataUrl = lv.photoDataUrl || "";
      rv.photoName = lv.photoName || "";
      shadow[rv.id] = rv.updatedAt;
      if (!sameContent(lv, rv) || (lv.updatedAt || "") !== rv.updatedAt) {
        out[i] = rv;
        changed = true;
      }
      applied++;
    });
    return { visits: out, changed: changed, applied: applied, kept: kept };
  }

  /** Newest server_at seen, minus a 10 s overlap (same as the app's other tables). */
  function nextCursor(prev, rows) {
    var max = ms(prev);
    (rows || []).forEach(function (r) { if (r && ms(r.server_at) > max) max = ms(r.server_at); });
    return max ? new Date(Math.max(0, max - 10000)).toISOString() : (prev || "");
  }

  function batches(rows, size) {
    var out = [], n = size || PUSH_BATCH;
    for (var i = 0; i < (rows || []).length; i += n) out.push(rows.slice(i, i + n));
    return out;
  }

  return {
    TABLE: TABLE, CONFLICT: CONFLICT, META_PREFIX: META_PREFIX, PUSH_BATCH: PUSH_BATCH,
    ms: ms, emptyMeta: emptyMeta, cleanMeta: cleanMeta, isDirty: isDirty, toRow: toRow, fromRow: fromRow,
    planPush: planPush, afterPush: afterPush, mergePull: mergePull, nextCursor: nextCursor, batches: batches
  };
});
