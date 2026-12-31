// Unit tests for Famstamp National Parks Log, additive SQL migration, and draft preorder page.
// Run: node scripts/test_parks_log.js
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const DATA = require("../travel-log/app/parks-log-data.js");
const CORE = require("../travel-log/app/parks-log-core.js");
const NAV = require("../travel-log/app/nav.js");

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log("FAIL:", msg); } }

// 1. Bundled NPS units dataset
ok(DATA.NP_TOTAL === 64, "64 US National Parks bundled (got " + DATA.NP_TOTAL + ")");
ok(DATA.ALL_TOTAL >= 118, "118+ bundled NPS units (got " + DATA.ALL_TOTAL + ")");
ok(DATA.NPS_REGIONS.length === 7, "7 NPS regions");
ok(DATA.UNITS.every(u => u.id && u.full && typeof u.lat === "number" && typeof u.lon === "number" && u.radiusKm > 0 && u.states.length > 0 && DATA.NPS_REGIONS.includes(u.region)), "every NPS unit has valid id, coords, radius, states, and region");
ok(new Set(DATA.UNITS.map(u => u.id)).size === DATA.UNITS.length, "all unit IDs unique");

// 2. GPS check-in: near and far
const yose = DATA.BY_ID["yosemite"];
const nearYose = CORE.findNearbyParks(yose.lat + 0.01, yose.lon - 0.01, DATA.UNITS);
ok(nearYose.matches.length >= 1 && nearYose.matches[0].unit.id === "yosemite", "GPS near Yosemite matches Yosemite");
ok(nearYose.matches[0].distKm < 5, "GPS near Yosemite distance < 5 km");

// Middle of Atlantic Ocean -> far from all parks
const farOcean = CORE.findNearbyParks(35.0, -50.0, DATA.UNITS);
ok(farOcean.matches.length === 0, "GPS in Atlantic Ocean matches 0 parks");
ok(farOcean.nearest && farOcean.nearest.distKm > 1000, "far check returns nearest park with distance > 1000 km");

// 3. Visit normalization, progress & badges
const v1 = CORE.normalizeVisit({ parkId: "acadia", visitedOn: "2026-07-04", method: "gps", lat: 44.35, lon: -68.21, distKm: 0.6, note: "Cadillac Mountain sunrise", photoDataUrl: "data:image/jpeg;base64,AAAA" });
const v2 = CORE.normalizeVisit({ parkId: "yosemite", visitedOn: "2025-08-12", method: "manual", note: "Rivera family summer trip" });
const v3 = CORE.normalizeVisit({ parkId: "grand-canyon", visitedOn: "2024-04-10", method: "manual" });
const v4 = CORE.normalizeVisit({ parkId: "nm-devils-tower", visitedOn: "2023-06-01", method: "manual" });

const prog = CORE.computeProgress([v1, v2, v3, v4], DATA.UNITS);
ok(prog.npVisited === 3 && prog.allVisited === 4, "progress counts 3 National Parks and 4 total NPS units");
ok(prog.gpsCount === 1 && prog.photoCount === 1, "progress counts GPS check-ins and photos");
ok(prog.statesWithVisit === 4, "progress counts 4 states (ME, CA, AZ, WY)");

const badges = CORE.computeBadges(prog);
const byId = Object.fromEntries(badges.map(b => [b.id, b]));
ok(byId["first-trailhead"].earned === true, "First Trailhead earned");
ok(byId["on-the-trail"].earned === true, "On the Trail earned");
ok(byId["trail-photographer"].earned === true, "Trail Photographer earned");
ok(byId["multi-state"].earned === true, "Multi-State Roamer earned");
ok(byId["coast-to-coast"].earned === true, "Coast to Coast earned (ME + CA)");
ok(byId["five-parks"].earned === false, "Five Parks Club not yet earned");

// 4. Nav integration
ok(NAV.tabOf("#/parks-log") === "map" && NAV.tabOf("#/parks-log/badges") === "map", "parks-log routes belong to map tab");

// 5. Compliance: no trademarks, no personal surname, no payment processors, noindex preorder, additive SQL
const preorder = fs.readFileSync(path.join(ROOT, "travel-log/preorder/index.html"), "utf8");
const parksUi = fs.readFileSync(path.join(ROOT, "travel-log/app/parks-log.js"), "utf8");
const sql = fs.readFileSync(path.join(ROOT, "travel-log/migrations/20261230_national_park_visits.sql"), "utf8");
const sitemap = fs.readFileSync(path.join(ROOT, "sitemap.xml"), "utf8");

ok(/<meta name="robots" content="noindex, nofollow"/.test(preorder), "preorder page is noindex, nofollow");
ok(/\$29\.99/.test(preorder) && /refundable/i.test(preorder), "preorder page states refundable $29.99/year");
ok(!/polar\.sh|stripe\.com|checkout\.stripe/i.test(preorder), "preorder page has no Polar or Stripe links");
ok(!/preorder/i.test(sitemap), "preorder page is not in sitemap.xml");
ok(/not affiliated with.*National Park Service/i.test(preorder) && /not affiliated with.*National Park Service/i.test(parksUi), "NPS non-affiliation note present");
ok(!/Passport To Your National Parks/i.test(preorder + parksUi), "no Eastern National trademark used");
const sqlNoComments = sql.replace(/^--.*$/gm, "");
ok(!/\bDROP\b|\bDELETE\s+FROM\b|\bTRUNCATE\b|retention\.sql/i.test(sqlNoComments), "SQL migration is strictly additive");
ok(/create table if not exists public\.national_park_visits/i.test(sql), "SQL migration creates national_park_visits table");

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
