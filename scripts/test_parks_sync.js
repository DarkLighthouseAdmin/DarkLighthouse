// Unit tests for Famstamp National Parks Log sync (v133): upsert plan, pull merge, soft delete, offline fallback.
// Uses an in-memory stand-in for Supabase; never touches the live project.
// Run: node scripts/test_parks_sync.js
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
const APP = path.join(__dirname, "..", "travel-log", "app");
const DATA = require(path.join(APP, "parks-log-data.js"));
const K = require(path.join(APP, "parks-log-sync-core.js"));

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log("FAIL:", msg); } }

const FID = "11111111-1111-4111-8111-111111111111";
const UID = "22222222-2222-4222-8222-222222222222";
const parks = DATA.UNITS.filter(u => u.type === "np").map(u => u.id);
function visit(id, parkId, extra) {
  return Object.assign({ id, parkId, visitedOn: "2026-06-01", method: "manual", note: "", photoDataUrl: "", photoName: "",
    createdAt: "2026-06-01T10:00:00.000Z", updatedAt: "2026-06-01T10:00:00.000Z", deletedAt: null }, extra || {});
}

// ---------- pure logic ----------
ok(K.TABLE === "national_park_visits" && K.CONFLICT === "family_id,client_id", "sync targets national_park_visits on (family_id, client_id)");

// Upsert plan
{
  const meta = K.emptyMeta(FID);
  const v1 = visit("pv_rivera_0001", parks[0], { method: "gps", lat: 37.8, lon: -119.5, distKm: 1.2, note: "Rivera family day", photoDataUrl: "data:image/jpeg;base64,AAAA" });
  const plan = K.planPush([v1], meta, FID, UID);
  const r = plan.rows[0];
  ok(plan.rows.length === 1, "a new local visit is planned for push");
  ok(r.family_id === FID && r.client_id === "pv_rivera_0001" && r.park_id === parks[0], "row carries family_id, client_id and park_id");
  ok(r.visited_on === "2026-06-01" && r.method === "gps" && r.lat === 37.8 && r.lon === -119.5 && r.dist_km === 1.2 && r.note === "Rivera family day", "row maps visit fields to snake_case columns");
  ok(!("photo_path" in r) && !JSON.stringify(r).includes("base64"), "row never carries the photo (photos stay local)");
  ok(r.deleted_at === null && !("created_by" in r), "row has deleted_at null and leaves created_by alone");
  K.afterPush(meta, plan, [v1]);
  ok(K.planPush([v1], meta, FID, UID).rows.length === 0, "a pushed visit is not pushed again");
  const v1b = Object.assign({}, v1, { note: "changed", updatedAt: "2026-06-02T10:00:00.000Z" });
  ok(K.planPush([v1b], meta, FID, UID).rows.length === 1, "an edited visit is pushed again");
  // edited again while the push was in flight stays dirty
  const meta2 = K.emptyMeta(FID);
  const p2 = K.planPush([v1], meta2, FID, UID);
  K.afterPush(meta2, p2, [v1b]);
  ok(K.planPush([v1b], meta2, FID, UID).rows.length === 1, "a visit edited while its push was in flight stays to push");
  ok(K.planPush([visit("pv_x", "not-a-real-park-id-check", { visitedOn: "bad" })], K.emptyMeta(FID), FID).rows.length === 0, "invalid visits are not pushed");
}

// Pull merge
{
  const meta = K.emptyMeta(FID);
  const remote = [{ family_id: FID, client_id: "pv_other_phone_1", park_id: parks[1], visited_on: "2026-05-04", method: "manual", note: "from another phone",
    lat: null, lon: null, dist_km: null, photo_path: null, created_at: "2026-05-04T12:00:00+00:00", updated_at: "2026-05-04T12:00:00+00:00", deleted_at: null, server_at: "2026-05-04T12:00:01+00:00" }];
  const local = [visit("pv_rivera_0002", parks[2], { photoDataUrl: "data:image/jpeg;base64,LOCAL" })];
  const m = K.mergePull(local, remote, meta, DATA.BY_ID);
  const got = m.visits.find(v => v.id === "pv_other_phone_1");
  ok(m.changed && got && got.parkId === parks[1] && got.visitedOn === "2026-05-04" && got.note === "from another phone", "pull adds a visit logged on another phone");
  ok(m.visits.find(v => v.id === "pv_rivera_0002").photoDataUrl === "data:image/jpeg;base64,LOCAL", "pull keeps local visits and their photos");
  ok(meta.shadow["pv_other_phone_1"], "pulled visit is recorded as agreed with the cloud");
  ok(K.planPush(m.visits, meta, FID, UID).rows.map(r => r.client_id).join() === "pv_rivera_0002", "after pull, only the local-only visit is still to push");
  const again = K.mergePull(m.visits, remote, meta, DATA.BY_ID);
  ok(!again.changed && again.visits.length === 2, "pulling the same rows again changes nothing");

  // remote edit of a clean visit
  const edited = [Object.assign({}, remote[0], { note: "edited elsewhere", updated_at: "2026-05-06T12:00:00+00:00" })];
  const m2 = K.mergePull(again.visits, edited, meta, DATA.BY_ID);
  ok(m2.changed && m2.visits.find(v => v.id === "pv_other_phone_1").note === "edited elsewhere", "a newer cloud edit replaces a clean local copy");

  // local dirty and newer than cloud: local wins
  const dirtyLocal = m2.visits.map(v => v.id === "pv_other_phone_1" ? Object.assign({}, v, { note: "local newer", updatedAt: "2026-05-07T12:00:00.000Z" }) : v);
  const m3 = K.mergePull(dirtyLocal, edited, meta, DATA.BY_ID);
  ok(m3.visits.find(v => v.id === "pv_other_phone_1").note === "local newer", "an unsynced local edit newer than the cloud copy is kept");
  // local dirty but older than cloud: cloud wins, photo kept
  const dirtyOld = m2.visits.map(v => v.id === "pv_other_phone_1" ? Object.assign({}, v, { note: "local older", updatedAt: "2026-05-05T12:00:00.000Z", photoDataUrl: "data:image/jpeg;base64,KEEP" }) : v);
  const m4 = K.mergePull(dirtyOld, [Object.assign({}, remote[0], { note: "cloud newer", updated_at: "2026-05-08T12:00:00+00:00" })], meta, DATA.BY_ID);
  const w = m4.visits.find(v => v.id === "pv_other_phone_1");
  ok(w.note === "cloud newer" && w.photoDataUrl === "data:image/jpeg;base64,KEEP", "a newer cloud copy wins over an older unsynced edit, and the local photo is kept");

  // unknown park skipped
  const m5 = K.mergePull([], [Object.assign({}, remote[0], { client_id: "pv_unknown_park", park_id: "no-such-park" })], K.emptyMeta(FID), DATA.BY_ID);
  ok(m5.visits.length === 0, "a pulled visit for an unknown park is skipped");
}

// Soft delete
{
  const meta = K.emptyMeta(FID);
  const v = visit("pv_rivera_del_1", parks[3]);
  K.afterPush(meta, K.planPush([v], meta, FID, UID), [v]);
  const del = Object.assign({}, v, { deletedAt: "2026-06-03T10:00:00.000Z", updatedAt: "2026-06-03T10:00:00.000Z" });
  const plan = K.planPush([del], meta, FID, UID);
  ok(plan.rows.length === 1 && plan.rows[0].deleted_at === "2026-06-03T10:00:00.000Z", "a local delete is pushed as deleted_at (soft delete), not a row delete");

  // delete made on another phone arrives
  const meta2 = K.emptyMeta(FID);
  const row = { client_id: "pv_rivera_del_2", park_id: parks[4], visited_on: "2026-06-01", method: "manual", note: "", created_at: "2026-06-01T10:00:00Z", updated_at: "2026-06-01T10:00:00Z", deleted_at: null };
  const m = K.mergePull([], [row], meta2, DATA.BY_ID);
  const m2 = K.mergePull(m.visits, [Object.assign({}, row, { deleted_at: "2026-06-04T10:00:00Z", updated_at: "2026-06-04T10:00:00Z" })], meta2, DATA.BY_ID);
  const d = m2.visits.find(x => x.id === "pv_rivera_del_2");
  ok(m2.changed && d && d.deletedAt === "2026-06-04T10:00:00.000Z", "a delete made on another phone marks the local visit deleted");
  const CORE = require(path.join(APP, "parks-log-core.js"));
  ok(CORE.activeVisits(m2.visits).length === 0, "a soft-deleted visit is hidden from the log");
  // tombstone for a visit this phone never had
  const m3 = K.mergePull([], [Object.assign({}, row, { client_id: "pv_rivera_del_3", deleted_at: "2026-06-04T10:00:00Z", updated_at: "2026-06-04T10:00:00Z" })], K.emptyMeta(FID), DATA.BY_ID);
  ok(m3.visits.length === 1 && m3.visits[0].deletedAt && CORE.activeVisits(m3.visits).length === 0, "a tombstone for an unseen visit stays deleted");
  // local delete not yet pushed is not undone by the older cloud copy
  const meta4 = K.emptyMeta(FID);
  const v4 = visit("pv_rivera_del_4", parks[5]);
  K.afterPush(meta4, K.planPush([v4], meta4, FID, UID), [v4]);
  const del4 = Object.assign({}, v4, { deletedAt: "2026-06-05T10:00:00.000Z", updatedAt: "2026-06-05T10:00:00.000Z" });
  const m4 = K.mergePull([del4], [Object.assign({}, row, { client_id: "pv_rivera_del_4", park_id: parks[5] })], meta4, DATA.BY_ID);
  ok(m4.visits[0].deletedAt, "an unsynced local delete is not undone by the older cloud copy");
}

// ---------- browser glue with a fake Supabase ----------
function makeStore() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, _m: m };
}
function fakeServer() {
  const rows = new Map();
  const calls = [];
  let fail = false, tick = 0;
  return {
    rows, calls, setFail(f) { fail = f; },
    upsert(table, batch, onConflict) {
      calls.push({ op: "upsert", table, onConflict, batch: JSON.parse(JSON.stringify(batch)) });
      if (fail) return Promise.reject(new Error("offline"));
      batch.forEach(r => { tick++; rows.set(r.family_id + "|" + r.client_id, Object.assign({}, rows.get(r.family_id + "|" + r.client_id) || {}, r, { server_at: new Date(Date.UTC(2026, 6, 1, 0, 0, tick)).toISOString() })); });
      return Promise.resolve(null);
    },
    pull(table, fid, since) {
      calls.push({ op: "pull", table, fid, since });
      if (fail) return Promise.reject(new Error("offline"));
      return Promise.resolve(Array.from(rows.values()).filter(r => r.family_id === fid && (!since || r.server_at > since)).sort((a, b) => a.server_at < b.server_at ? -1 : 1));
    }
  };
}
function loadGlue(opts) {
  const localStorage = opts.localStorage || makeStore();
  const server = opts.server;
  const win = {
    localStorage,
    FS_PARKS_DATA: DATA,
    FS_PARKS_LOG: opts.log,
    MLTL_SYNC: { parks: { cfg: () => opts.cfg, remote: () => Promise.resolve(server) } },
    FS_KIDLOCK: { on: () => !!opts.kid }
  };
  const ctx = { window: win, navigator: { onLine: opts.onLine !== false }, sessionStorage: { getItem: () => (opts.demo ? "1" : null) },
    location: { hash: "#/" }, setTimeout, console };
  ctx.self = win;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(APP, "parks-log-sync-core.js"), "utf8"), ctx);
  vm.runInContext(fs.readFileSync(path.join(APP, "parks-log-sync.js"), "utf8"), ctx);
  return { sync: win.FS_PARKS_SYNC, localStorage };
}
function memLog(initial) {
  let visits = JSON.parse(JSON.stringify(initial || []));
  return { loadVisits: () => JSON.parse(JSON.stringify(visits)), saveVisits: v => { visits = JSON.parse(JSON.stringify(v)); return true; }, render: () => {}, _get: () => visits };
}

(async function () {
  // Phone A pushes, phone B pulls
  const server = fakeServer();
  const a = memLog([visit("pv_rivera_a_001", parks[6], { photoDataUrl: "data:image/jpeg;base64,PHONEA" })]);
  const A = loadGlue({ server, log: a, cfg: { familyId: FID, userId: UID } });
  const ra = await A.sync.syncNow();
  const up = server.calls.find(c => c.op === "upsert");
  ok(ra.pushed === 1 && up && up.table === "national_park_visits" && up.onConflict === "family_id,client_id", "signed-in sync upserts new visits into national_park_visits on (family_id, client_id)");
  ok(server.calls.some(c => c.op === "pull" && c.table === "national_park_visits" && c.since === ""), "sync pulls the family's park visits by server_at");
  ok(!JSON.stringify(up.batch).includes("PHONEA"), "the photo is not uploaded");

  const b = memLog([]);
  const B = loadGlue({ server, log: b, cfg: { familyId: FID, userId: UID } });
  const rb = await B.sync.syncNow();
  ok(rb.changed && b._get().length === 1 && b._get()[0].id === "pv_rivera_a_001", "another phone pulls the visit");
  ok(!b._get()[0].photoDataUrl, "the other phone gets the visit without the photo");

  // nothing to push the second time
  server.calls.length = 0;
  await A.sync.syncNow();
  ok(!server.calls.some(c => c.op === "upsert"), "a second sync with no changes pushes nothing");

  // soft delete from A reaches B
  const delA = a._get().map(v => Object.assign({}, v, { deletedAt: "2026-07-02T10:00:00.000Z", updatedAt: "2026-07-02T10:00:00.000Z" }));
  a.saveVisits(delA);
  await A.sync.syncNow();
  await B.sync.syncNow();
  ok(b._get()[0].deletedAt === "2026-07-02T10:00:00.000Z", "a delete on phone A reaches phone B as a soft delete");
  ok(Array.from(server.rows.values()).length === 1, "soft delete keeps the row");

  // offline fallback: push fails, local kept, retried later
  const off = memLog([visit("pv_rivera_off_01", parks[7])]);
  const O = loadGlue({ server, log: off, cfg: { familyId: FID, userId: UID } });
  server.setFail(true);
  const ro = await O.sync.syncNow();
  ok(ro.skipped === "error" && off._get().length === 1 && off._get()[0].id === "pv_rivera_off_01", "a failed sync leaves the local log untouched");
  server.setFail(false);
  const ro2 = await O.sync.syncNow();
  ok(ro2.pushed === 1 && server.rows.has(FID + "|pv_rivera_off_01"), "the visit made while offline is pushed on the next sync");

  // navigator offline: no requests
  server.calls.length = 0;
  const N = loadGlue({ server, log: memLog([visit("pv_rivera_nav_01", parks[8])]), cfg: { familyId: FID, userId: UID }, onLine: false });
  const rn = await N.sync.syncNow();
  ok(rn.skipped === "offline" && server.calls.length === 0, "offline: nothing is sent, local log still works");

  // signed out: no requests
  const SO = loadGlue({ server, log: memLog([visit("pv_rivera_so_001", parks[9])]), cfg: null });
  const rs = await SO.sync.syncNow();
  ok(rs.skipped === "signed-out" && server.calls.length === 0, "signed out: nothing is sent");

  // kid mode and sample family: no requests
  const KM = loadGlue({ server, log: memLog([visit("pv_rivera_kid_01", parks[10])]), cfg: { familyId: FID, userId: UID }, kid: true });
  const DM = loadGlue({ server, log: memLog([visit("pv_rivera_demo_1", parks[11])]), cfg: { familyId: FID, userId: UID }, demo: true });
  ok((await KM.sync.syncNow()).skipped === "signed-out" && (await DM.sync.syncNow()).skipped === "signed-out" && server.calls.length === 0, "Kid mode and the sample family send nothing");

  // wiring checks
  const syncJs = fs.readFileSync(path.join(APP, "sync.js"), "utf8");
  const idx = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  const parksJs = fs.readFileSync(path.join(APP, "parks-log.js"), "utf8");
  ok(/window\.FS_PARKS_SYNC\.syncNow\(\)/.test(syncJs), "Family Sync loop runs the parks sync");
  ok(/table === "national_park_visits" \? "family_id,client_id"/.test(syncJs), "upsert uses family_id,client_id for national_park_visits");
  ok(idx.indexOf('src="parks-log.js"') < idx.indexOf('src="parks-log-sync-core.js"') && idx.indexOf('src="parks-log-sync-core.js"') < idx.indexOf('src="parks-log-sync.js"'), "parks sync scripts load after the parks log in the bundle");
  ok(/localStorage\.getItem\(storageKey\(\)\)/.test(parksJs) && /fs-parks-log-v1|STORAGE_KEY/.test(parksJs), "parks log still uses local storage as its cache");
  const mig = fs.readdirSync(path.join(__dirname, "..", "travel-log", "migrations"));
  ok(mig.length === 1, "no new migration added (got " + mig.join(", ") + ")");
  const all = ["parks-log-sync.js", "parks-log-sync-core.js", "parks-log.js"].map(f => fs.readFileSync(path.join(APP, f), "utf8")).join("\n");
  ok(!/\bHill\b|\bMatt\b|oraclinical|mhillORA/.test(all), "no owner name or work account in the parks code");

  console.log(pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
