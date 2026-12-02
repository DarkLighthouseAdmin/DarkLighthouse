/* Famstamp v127: Friends' trips. #/friends is where a grown-up shares the trips they pick with friends (a private,
   read-only link: only those trips, first names only, memories and passport stamps only if ticked) and where the
   trips friends shared with you are kept, so you can look through other families' trips any time.
   Nothing is shared until a link is made; a link can be turned off at any time; the link page is never indexed.
   The link page itself is #/follow/<token> (follow.js). Needs Family Sync and famstamp-plan/sql/20261202_friend_sharing.sql. */
(function () {
  "use strict";
  var KEY = "fs-friend-links";
  function A() { return window.MLTL_APP; }
  function C() { return window.FS_FOLLOW_CORE; }
  function SY() { return window.MLTL_SYNC && window.MLTL_SYNC.follow; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function notReady(e) { return /create_share_link|follow_(feed|links?)|my_follow_links|PGRST202|Could not find the function|schema cache/i.test(String((e && e.message) || e || "")); }
  var NOT_READY = "Sharing with friends isn't switched on for Famstamp yet (it needs one update on our side). The preview below is exactly what friends will see once it is.";

  // ---------- links friends sent you (kept on this phone only) ----------
  function saved() { try { var v = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(v) ? v.filter(function (x) { return x && C().validToken(x.token); }) : []; } catch (e) { return []; } }
  function keep(list) { try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, 50))); } catch (e) {} }
  function isSaved(token) { return saved().some(function (x) { return x.token === token; }); }
  function save(token, feed) {
    if (!C().validToken(token)) return false;
    var list = saved().filter(function (x) { return x.token !== token; });
    var names = feed && feed.people ? C().names(feed, feed.people.map(function (p) { return p.id; })) : "";
    list.unshift({ token: token, family: String((feed && feed.family) || "").slice(0, 60), who: String(names || "").slice(0, 80), at: new Date().toISOString() });
    keep(list); return true;
  }
  function forget(token) { keep(saved().filter(function (x) { return x.token !== token; })); }
  function niceDate(d) { var x = /^\d{4}-\d{2}-\d{2}/.test(String(d || "")) ? new Date(String(d).slice(0, 10) + "T12:00:00") : null; return x && !isNaN(x) ? x.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ""; }
  function tokenFrom(text) { var m = String(text || "").match(/#\/follow\/([A-Za-z0-9_-]{24,64})/) || String(text || "").trim().match(/^([A-Za-z0-9_-]{24,64})$/); return m ? m[1] : ""; }

  // ---------- #/friends ----------
  var st = { pick: null, label: "", memories: false, passport: false, links: null, err: "", made: null, busy: false };
  function view() {
    var app = A(), main = app.main, s = SY(), c = s && s.cfg(), on = !!(c && c.familyId);
    var acc = s ? s.access() : { unlocked: false }, grown = !c || c.role !== "kid";
    document.title = "Friends' trips · Famstamp";
    var trips = app.state.trips.filter(function (t) { return !t.planned; }).slice().sort(function (a, b) { return String(b.date || "") < String(a.date || "") ? -1 : 1; });
    if (!st.pick) st.pick = [];
    var q = (location.hash.split("?")[1] || "").match(/(?:^|&)trip=([A-Za-z0-9_-]{1,60})/);   // from a trip page: that trip comes ticked
    if (q && st.pick.indexOf(q[1]) < 0 && st.fromTrip !== q[1]) { st.pick.push(q[1]); st.fromTrip = q[1]; st.made = null; }
    st.pick = st.pick.filter(function (id) { return trips.some(function (t) { return t.id === id; }); });
    var people = app.state.kids, who = {}; trips.forEach(function (t) { if (st.pick.indexOf(t.id) >= 0) (t.kidIds || []).forEach(function (id) { who[id] = 1; }); });
    var preview = st.pick.length ? C().fromLocal(people, app.state.trips, Object.keys(who), { family: c && c.familyName, label: st.label, tripIds: st.pick, memories: st.memories, passport: st.passport, friend: true }) : null;
    var got = saved();

    var mine = '<h2>Trips friends shared with you</h2>' + (got.length
      ? '<ul class="frlist">' + got.map(function (x) {
          return '<li class="panel frrow"><a class="frlink" href="#/follow/' + esc(x.token) + '"><b>' + esc(x.family || "A friend's family") + '</b>' + (x.who ? '<span class="small muted">' + esc(x.who) + '</span>' : "") + '</a>' +
            '<button type="button" class="linkbtn small" data-frforget="' + esc(x.token) + '" aria-label="Remove ' + esc(x.family || "this family") + ' from this list">Remove</button></li>'; }).join("") + '</ul>'
      : '<div class="panel fempty"><p><b>No friends\' trips yet.</b></p><p class="small muted">When a friend sends you a Famstamp trips link, open it and tap <b>Save to Friends\' trips</b>, or paste it here.</p></div>') +
      '<div class="field frpaste"><label for="frlinkin">Got a link from a friend?</label><div class="frpasterow"><input id="frlinkin" type="url" inputmode="url" placeholder="Paste the link here"><button type="button" class="btn btn-ghost" id="fropen">Open</button></div><p class="small muted" id="frpastemsg" role="status"></p></div>';

    var form;
    if (!on) form = '<div class="panel"><h3>Turn on Family Sync first</h3><p class="small muted">Friends see your family\'s shared copy, so sharing needs Family Sync. It\'s free to turn on.</p><a class="btn btn-primary" href="#/sync">☁ Set up Family Sync</a></div>';
    else if (!grown) form = '<div class="panel"><p class="small muted">Ask a grown-up in the family to share trips with friends.</p></div>';
    else if (!acc.unlocked) form = '<div class="panel"><span class="pchip">Premium</span><h3>Part of Famstamp Premium</h3><p class="small muted">Sharing trips with friends comes with Family Keeper. The preview below shows what friends would see.</p></div>';
    else form = '<div class="panel fform"><h3>Make a private link</h3>' +
      '<div class="field"><label for="frlabel">Who\'s it for? <span class="small muted">(optional)</span></label><input id="frlabel" maxlength="40" placeholder="e.g. The Parkers" value="' + esc(st.label) + '"></div>' +
      '<label class="chk"><input type="checkbox" id="frmem"' + (st.memories ? " checked" : "") + '> Include trip memories and notes</label>' +
      '<label class="chk"><input type="checkbox" id="frpass"' + (st.passport ? " checked" : "") + '> Include our passport stamps</label>' +
      '<button type="button" class="btn btn-beacon" id="frmake"' + (st.pick.length ? "" : " disabled") + '>🔗 Make a link for ' + (st.pick.length === 1 ? "1 trip" : st.pick.length + " trips") + '</button><p class="small muted" id="frmsg" role="status">' + esc(st.err) + '</p>' +
      (st.made ? '<div class="flink"><p class="small"><b>Your link is ready.</b> Only people with it can see these trips.</p><input readonly value="' + esc(C().linkURL(location.href, st.made)) + '" aria-label="Your private link">' +
        '<div class="actions"><button type="button" class="btn btn-primary" data-frcopy="' + esc(st.made) + '">Copy link</button>' + (navigator.share ? '<button type="button" class="btn btn-ghost" data-frshare="' + esc(st.made) + '">Share…</button>' : "") + '</div></div>' : "") +
      '</div>';
    var friendLinks = (st.links || []).filter(function (l) { return l.kind === "friend"; });
    var linksHTML = friendLinks.length ? '<h3>Links you\'ve shared</h3><ul class="frlist">' + friendLinks.map(function (l) {
        var n = (l.trip_ids || []).length;
        return '<li class="panel frrow"><span><b>' + esc(l.label || "Friends") + '</b><span class="small muted">' + n + (n === 1 ? " trip" : " trips") + (l.views ? " · opened " + l.views + (l.views === 1 ? " time" : " times") : "") + '</span></span>' +
          '<span class="frbtns"><button type="button" class="btn btn-ghost btn-sm" data-frcopy="' + esc(l.token) + '">Copy</button><button type="button" class="btn btn-danger btn-sm" data-froff="' + esc(l.token) + '">Turn off</button></span></li>'; }).join("") + '</ul>' : "";

    main.innerHTML = '<a class="back" href="#/more">← More</a><h1>🤝 Friends\' trips</h1>' +
      '<p class="lede">Share the trips you pick with friends, and keep the trips friends share with you in one place.</p>' +
      mine +
      '<h2>Share our trips</h2><p class="small muted">Nothing is shared until you make a link. Friends see only the trips you tick, with first names only: no photos, no home, no routes, no birthdays. They can look but can\'t change anything, and you can turn a link off any time.</p>' +
      (trips.length ? '<fieldset class="field frtrips"><legend>Which trips?</legend>' + trips.slice(0, 50).map(function (t) {
          return '<label class="chk frtrip"><input type="checkbox" data-frtrip="' + esc(t.id) + '"' + (st.pick.indexOf(t.id) >= 0 ? " checked" : "") + '> <span><b>' + esc(t.title || t.place || "Trip") + '</b> <span class="small muted">' + esc(niceDate(t.date)) + '</span></span></label>'; }).join("") + '</fieldset>'
        : '<div class="panel fempty"><p class="small muted">Add a trip first, then you can share it.</p><a class="btn btn-beacon" href="#/stamp/trip">+ Add a trip</a></div>') +
      form + linksHTML +
      (preview ? '<h2>What friends will see</h2><div class="fpreview">' + window.FS_FOLLOW.helloHTML(preview) + window.FS_FOLLOW.updatesHTML(preview) + '</div>' : (trips.length ? '<p class="small muted">Tick a trip to see what friends will see.</p>' : ""));

    main.querySelectorAll("[data-frtrip]").forEach(function (b) { b.onchange = function () {
      st.pick = Array.prototype.filter.call(main.querySelectorAll("[data-frtrip]"), function (x) { return x.checked; }).map(function (x) { return x.dataset.frtrip; }); st.made = null; st.err = ""; view(); }; });
    var lb = document.getElementById("frlabel"); if (lb) lb.oninput = function () { st.label = lb.value; };
    var fm = document.getElementById("frmem"); if (fm) fm.onchange = function () { st.memories = fm.checked; st.made = null; view(); };
    var fp = document.getElementById("frpass"); if (fp) fp.onchange = function () { st.passport = fp.checked; st.made = null; view(); };
    var mk = document.getElementById("frmake"); if (mk) mk.onclick = function () {
      var msg = document.getElementById("frmsg"); mk.disabled = true; msg.textContent = "Making your link…";
      s.call("create_share_link", { p_family: c.familyId, p_trip_ids: st.pick.slice(0, 50), p_label: (st.label || "").trim().slice(0, 40), p_memories: !!st.memories, p_passport: !!st.passport }).then(function (l) {
        st.made = l && l.token; st.err = ""; st.links = null; view();
      }).catch(function (e) { mk.disabled = false; st.err = notReady(e) ? NOT_READY : String((e && e.message) || "That didn't work. Try again."); msg.textContent = st.err; });
    };
    main.querySelectorAll("[data-frcopy]").forEach(function (b) { b.onclick = function () { copy(C().linkURL(location.href, b.dataset.frcopy)); }; });
    main.querySelectorAll("[data-frshare]").forEach(function (b) { b.onclick = function () { navigator.share({ title: "Our trips", text: "Here are some of our trips:", url: C().linkURL(location.href, b.dataset.frshare) }).catch(function () {}); }; });
    main.querySelectorAll("[data-froff]").forEach(function (b) { b.onclick = function () {
      if (!confirm("Turn this link off? Anyone who has it won't see your trips any more.")) return;
      b.disabled = true;
      s.call("revoke_follow_link", { p_token: b.dataset.froff }).then(function () { st.links = (st.links || []).filter(function (l) { return l.token !== b.dataset.froff; }); if (st.made === b.dataset.froff) st.made = null; app.toast("Link turned off"); view(); })
        .catch(function (e) { b.disabled = false; app.toast(String((e && e.message) || "Couldn't turn it off. Try again.")); });
    }; });
    main.querySelectorAll("[data-frforget]").forEach(function (b) { b.onclick = function () { forget(b.dataset.frforget); app.toast("Removed from this phone"); view(); }; });
    var op = document.getElementById("fropen"), inp = document.getElementById("frlinkin"); if (op) op.onclick = function () {
      var t = tokenFrom(inp.value); if (!t) { document.getElementById("frpastemsg").textContent = "That doesn't look like a Famstamp link. Paste the whole link."; return; }
      location.hash = "#/follow/" + t;
    };
    if (on && grown && acc.unlocked && st.links == null && !st.busy) {
      st.busy = true;
      s.call("my_follow_links", { p_family: c.familyId }).then(function (rows) { st.links = (rows || []).filter(function (l) { return !l.revoked_at; }); })
        .catch(function (e) { st.links = []; if (notReady(e)) st.err = NOT_READY; })
        .then(function () { st.busy = false; if (/^#\/friends\/?(\?|$)/.test(location.hash)) view(); });
    }
  }
  function copy(text) {
    (navigator.clipboard && navigator.clipboard.writeText ? navigator.clipboard.writeText(text) : Promise.reject()).then(function () { A().toast("Copied! Paste it in a message to your friends."); }, function () { prompt("Copy this link:", text); });
  }
  window.FS_FRIENDS = { view: view, save: save, forget: forget, isSaved: isSaved, saved: saved, tokenFrom: tokenFrom };
})();
