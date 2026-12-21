/*
 * CoreBath Sales - leads, follow-ups, daily log and reports, on the same Google Sheet as the quotation tool.
 * Mount: <div id="corebath-sales"></div> next to <div id="corebath-quote" data-sheet-url="..."></div>.
 * Needs: cbq-app.js (for the sheet link and "New quote for this lead"). Talks to google-sheet/Code.gs.
 */
(function (g) {
  "use strict";
  var CBQ = g.CBQ = g.CBQ || {};
  var ME_KEY = "cbs-me-v1", CACHE_KEY = "cbs-cache-v1", OUTBOX_KEY = "cbs-outbox-v1", VIEW_KEY = "cbs-shell-v1";
  var CLOSED = ["Won", "Lost"];
  var CONTACT = ["Call", "WhatsApp", "Site visit", "Meeting", "Quote sent"];
  var METRICS = [["calls", "Calls made"], ["newLeads", "New leads"], ["followups", "Follow-ups done"], ["quotes", "Quotes sent"],
    ["visits", "Site visits"], ["bookings", "Bookings"], ["bookingValue", "Booking value (\u20B9)"]];

  // ---------- helpers ----------
  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function load(k) { try { var v = g.localStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function save(k, v) { try { g.localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage blocked */ } }
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function isoOf(d) { return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()); }
  function today() { return isoOf(new Date()); }
  function addDays(iso, n) { var d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoOf(d); }
  function dayDiff(a, b) { return Math.round((new Date(a + "T12:00:00") - new Date(b + "T12:00:00")) / 864e5); }
  var MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function fmtDate(iso) { if (!iso) return ""; var p = iso.slice(0, 10).split("-"); return +p[2] + " " + MON[+p[1] - 1] + (p[0] !== today().slice(0, 4) ? " " + p[0] : ""); }
  function fmtTime(iso) { return iso && iso.length > 10 ? fmtDate(iso) + ", " + iso.slice(11, 16) : fmtDate(iso); }
  function weekday(iso) { return WD[new Date(iso + "T12:00:00").getDay()]; }
  function nowHM() { var d = new Date(); return p2(d.getHours()) + ":" + p2(d.getMinutes()); }
  function phone10(s) { var d = String(s || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : d; }
  function rs(n) { n = Number(n) || 0; return "\u20B9" + n.toLocaleString("en-IN", { maximumFractionDigits: 0 }); }
  function short(n) { n = Number(n) || 0; return n >= 1e7 ? "\u20B9" + (n / 1e7).toFixed(2).replace(/\.?0+$/, "") + " Cr" : n >= 1e5 ? "\u20B9" + (n / 1e5).toFixed(2).replace(/\.?0+$/, "") + " L" : rs(n); }
  function waLink(phone, text) {
    var d = phone10(phone);
    if (d.length !== 10) return "";
    return "https://wa.me/91" + d + (text ? "?text=" + encodeURIComponent(text) : "");
  }
  function telLink(phone) { var d = String(phone || "").replace(/[^\d+]/g, ""); return d ? "tel:" + d : ""; }
  function ref() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function slug(s) { return String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-"); }
  function nameOf(l) { return l.name || l.phone || l.id; }
  function lc(s) { return String(s || "").toLowerCase(); }
  function samePerson(a, b) { return lc(a).trim() === lc(b).trim(); }

  function Sales(root) {
    this.root = root;
    this.me = load(ME_KEY) || {};
    this.data = load(CACHE_KEY);
    this.outbox = load(OUTBOX_KEY) || [];
    this.view = "today";
    this.filter = { q: "", status: "open", owner: "all", sort: "recent", limit: 40, mine: false };
    this.logDate = today();
    this.period = "month";
    this.bind();
    this.render();
    if (this.signedIn()) this.refresh(true);
  }
  var S = Sales.prototype;

  // ---------- link to the sheet ----------
  S.quoteApp = function () { var q = document.getElementById("corebath-quote"); return q && q.__cbq; };
  S.url = function () {
    var app = this.quoteApp(), q = document.getElementById("corebath-quote");
    return (app && app.sheet && app.sheet.url) || (q && q.getAttribute("data-sheet-url")) || this.me.url || "";
  };
  S.adminKey = function () { var app = this.quoteApp(); return this.me.adminKey || (app && app.sheet && app.sheet.key) || ""; };
  S.signedIn = function () { return !!(this.me.name && this.me.key && this.url()); };
  S.api = function (action, body) {
    var url = this.url();
    if (!url) return Promise.reject(new Error("No Google Sheet link"));
    var payload = Object.assign({ action: action, key: this.me.key, user: this.me.name }, body || {});
    // text/plain keeps this a "simple" request, which Apps Script web apps accept cross-origin
    return fetch(url, { method: "POST", redirect: "follow", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(payload) })
      .then(function (r) { return r.json(); });
  };

  S.refresh = function (quiet) {
    var self = this;
    if (!this.signedIn()) return Promise.resolve();
    this.busy = "Syncing\u2026"; if (!quiet) this.render(); else this.renderStatus();
    return this.flush().then(function () { return self.api("salesData"); }).then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || "No data");
      res.loadedAt = new Date().toISOString();
      self.data = res; save(CACHE_KEY, res);
      self.error = null;
    }).catch(function (err) {
      self.error = /team key/i.test(err.message) ? "The team key is wrong. Check the Setup tab of the sheet." : "Offline or the sheet didn't answer (" + err.message + "). Showing the last saved copy.";
    }).then(function () { self.busy = null; self.render(); });
  };

  // writes go through an outbox, so a call logged with no signal is sent when the phone is back online
  S.queue = function (action, body, desc) {
    this.outbox.push({ action: action, body: body, desc: desc, ref: body.ref || ref(), at: new Date().toISOString(), local: today() + " " + nowHM() });
    save(OUTBOX_KEY, this.outbox);
    return this.flush();
  };
  S.flush = function () {
    var self = this;
    if (this.flushing) return this.flushing;
    var next = function () {
      if (!self.outbox.length) return Promise.resolve();
      var item = self.outbox[0];
      return self.api(item.action, item.body).then(function (res) {
        self.outbox.shift(); save(OUTBOX_KEY, self.outbox);
        if (res && res.ok && res.lead) self.putLead(res.lead);
        if (res && res.ok && res.activity && self.data) { (self.data.activity = self.data.activity || []).push(res.activity); save(CACHE_KEY, self.data); }
        if (!res || !res.ok) self.toast("Not saved: " + (item.desc || item.action) + " (" + ((res && res.error) || "error") + ")", true);
        return next();
      });
    };
    this.flushing = next().catch(function () { /* offline: keep the rest for later */ }).then(function () { self.flushing = null; self.renderStatus(); });
    return this.flushing;
  };
  S.putLead = function (lead) {
    if (!this.data) return;
    var ls = this.data.leads, i = ls.map(function (l) { return l.id; }).indexOf(lead.id), old = i >= 0 ? ls[i] : null;
    // the open Details form takes the sheet's new values, except fields being edited right now
    if (old && this.edit && String(this.leadId) === String(lead.id)) {
      var e = this.edit, same = function (x, y) { return String(x == null ? "" : x) === String(y == null ? "" : y); };
      Object.keys(lead).forEach(function (k) { if (same(e[k], old[k])) e[k] = lead[k]; });
    }
    if (i >= 0) ls[i] = lead; else ls.push(lead);
    save(CACHE_KEY, this.data);
  };
  S.toast = function (msg, bad) {
    var self = this;
    this.msg = { text: msg, bad: !!bad };
    clearTimeout(this.msgT);
    this.msgT = setTimeout(function () { self.msg = null; var t = self.root.querySelector(".cbs-toast"); if (t) t.remove(); }, bad ? 7000 : 3500);
    this.render();
  };

  // ---------- data helpers ----------
  S.lists = function () { return (this.data && this.data.lists) || {}; };
  S.list = function (k, fallback) { var l = this.lists()[k]; return l && l.length ? l : fallback || []; };
  S.leads = function () { return (this.data && this.data.leads) || []; };
  S.lead = function (id) { return this.leads().filter(function (l) { return String(l.id) === String(id); })[0]; };
  S.isOpen = function (l) { return CLOSED.indexOf(l.status) < 0 && l.status !== "On hold"; };
  S.dupesOf = function (l) {
    var p = phone10(l.phone);
    if (p.length !== 10) return [];
    return this.leads().filter(function (x) { return x.id !== l.id && phone10(x.phone) === p; });
  };
  S.activityFor = function (id) {
    var acts = ((this.data && this.data.activity) || []).filter(function (a) { return String(a.leadId) === String(id); });
    var pending = this.outbox.filter(function (o) { return o.action === "addActivity" && o.body.activity.leadId === id; })
      .map(function (o) { var a = o.body.activity; return { time: o.local || o.at.slice(0, 16).replace("T", " "), by: o.body.user, type: a.type, note: a.note, next: a.next, status: a.status, pending: true }; });
    return acts.concat(pending).sort(function (a, b) { return String(b.time).localeCompare(String(a.time)); });
  };
  S.quotesFor = function (l) {
    var p = phone10(l.phone);
    return ((this.data && this.data.quotes) || []).filter(function (q) {
      return String(q.leadId) === String(l.id) || (!q.leadId && p.length === 10 && phone10(q.phone) === p);
    }).sort(function (a, b) { return String(b.at).localeCompare(String(a.at)); });
  };
  S.team = function () {
    var t = this.list("Team").slice(), me = this.me.name;
    if (me && !t.some(function (x) { return samePerson(x, me); })) t.push(me);
    return t;
  };
  S.followText = function (l) {
    if (!l.next) return this.isOpen(l) ? '<span class="cbs-due none">No follow-up set</span>' : "";
    var d = dayDiff(l.next, today());
    if (d < 0) return '<span class="cbs-due late">Follow-up ' + (-d) + (d === -1 ? " day" : " days") + " overdue</span>";
    if (d === 0) return '<span class="cbs-due now">Follow-up today</span>';
    if (d === 1) return '<span class="cbs-due">Follow-up tomorrow</span>';
    return '<span class="cbs-due">Follow-up ' + fmtDate(l.next) + "</span>";
  };
  S.mineOnly = function (ls) {
    var me = this.me.name;
    return this.filter.mine ? ls.filter(function (l) { return samePerson(l.owner, me); }) : ls;
  };

  // ---------- events ----------
  S.bind = function () {
    var self = this;
    this.root.addEventListener("click", function (e) {
      if (e.target.closest("a[href]")) return; // call / WhatsApp links open normally
      var el = e.target.closest("[data-act]");
      if (!el || !self.root.contains(el)) return;
      e.preventDefault();
      self.action(el.getAttribute("data-act"), el.getAttribute("data-arg"), el);
    });
    var onField = function (e) {
      var el = e.target, f = el.getAttribute && el.getAttribute("data-f");
      if (!f) return;
      var v = el.type === "checkbox" ? el.checked : el.value;
      var parts = f.split("."), obj = self[parts[0]];
      if (!obj) obj = self[parts[0]] = {};
      obj[parts[1]] = v;
      if (f === "filter.q") { self.filter.limit = 40; clearTimeout(self.searchT); self.searchT = setTimeout(function () { self.render(); }, 180); } // redraw once typing pauses
      // re-draw only when something on screen depends on the value (not on every blur, which would swap the field being typed in)
      else if (e.type === "change" ? el.tagName === "SELECT" || el.hasAttribute("data-live") : el.hasAttribute("data-live") && el.type !== "date") self.render();
    };
    this.root.addEventListener("input", onField);
    this.root.addEventListener("change", onField);
    this.root.addEventListener("submit", function (e) { e.preventDefault(); });
  };

  S.go = function (view, arg) {
    this.view = view;
    if (view === "lead") this.openLead(arg, true);
    if (view === "new") this.newLead = { owner: this.me.name, next: addDays(today(), 1), temp: "", status: "New" };
    if (view === "log") this.logDraft = null;
    this.render();
    try { this.root.scrollIntoView({ block: "start" }); } catch (e) { /* ignore */ }
  };
  S.openLead = function (id, quiet) {
    var l = this.lead(id);
    if (!l) { this.toast("Lead " + id + " not found", true); return; }
    this.view = "lead"; this.leadId = id;
    this.edit = Object.assign({}, l);
    this.act = { type: "Call", note: "", next: "", status: "", lostReason: "" };
    this.armed = null;
    if (!quiet) { this.render(); try { this.root.scrollIntoView({ block: "start" }); } catch (e) { /* ignore */ } }
  };

  S.action = function (act, arg) {
    var self = this, l = this.lead(this.leadId);
    if (act === "go") return this.go(arg);
    if (act === "open") { CBQ.shell && CBQ.shell.show("sales"); return this.openLead(arg); }
    if (act === "refresh") return this.refresh();
    if (act === "signin") return this.signIn();
    if (act === "signout") { this.me = { url: this.me.url }; save(ME_KEY, this.me); this.data = null; save(CACHE_KEY, null); return this.render(); }
    if (act === "fstatus") { this.filter.status = arg; this.filter.limit = 40; return this.render(); }
    if (act === "mine") { this.filter.mine = !this.filter.mine; return this.render(); }
    if (act === "more") { this.filter.limit += 60; return this.render(); }
    if (act === "period") { this.period = arg; return this.render(); }
    // lead page
    if (act === "act-type") { this.act.type = arg; return this.render(); }
    if (act === "act-next") { this.act.next = arg === "none" ? "" : addDays(today(), +arg); this.act.nextSet = true; return this.render(); }
    if (act === "act-save") return this.saveActivity();
    if (act === "set-status") {
      if (arg === "Lost") { this.act.status = "Lost"; return this.render(); }
      return this.saveActivity({ type: "Note", note: "", status: arg, quick: true });
    }
    if (act === "lost-confirm") return this.saveActivity({ type: "Note", note: this.act.note || "", status: "Lost", lostReason: this.act.lostReason || "Other", quick: true });
    if (act === "lost-cancel") { this.act.status = ""; return this.render(); }
    if (act === "set-temp") return this.saveActivity({ type: "Note", note: "", temp: arg, quick: true });
    if (act === "save-details") return this.saveDetails();
    if (act === "claim") return this.saveDetails({ owner: this.me.name });
    if (act === "new-quote") return this.newQuote(l);
    if (act === "open-quote") return this.openQuote(arg);
    if (act === "delete") {
      if (this.armed !== "delete") { this.armed = "delete"; return this.render(); }
      this.armed = null;
      return this.api("deleteLead", { id: l.id, adminKey: this.adminKey() }).then(function (res) {
        if (!res.ok) throw new Error(res.error);
        self.data.leads = self.data.leads.filter(function (x) { return x.id !== l.id; }); save(CACHE_KEY, self.data);
        self.toast("Lead " + l.id + " deleted"); self.go("leads");
      }).catch(function (err) { self.toast("Not deleted: " + err.message, true); });
    }
    // new lead
    if (act === "nl-temp") { this.newLead.temp = this.newLead.temp === arg ? "" : arg; return this.render(); }
    if (act === "nl-save") return this.saveNewLead(false);
    if (act === "nl-save-anyway") return this.saveNewLead(true);
    // daily log
    if (act === "log-now") { this.logEdit()[arg] = nowHM(); return this.render(); }
    if (act === "log-day") { this.logEdit().day = arg; return this.render(); }
    if (act === "log-fill") {
      var auto = this.autoMetrics(this.logPerson(), this.logDate), d = this.logEdit();
      METRICS.forEach(function (m) { d[m[0]] = auto[m[0]]; });
      return this.render();
    }
    if (act === "log-save") return this.saveLog();
    if (act === "log-shift") { this.logDate = addDays(this.logDate, +arg); this.logDraft = null; return this.render(); }
  };

  S.signIn = function () {
    var self = this, f = this.login || {};
    var name = String(f.name || "").trim(), key = String(f.key || "").trim(), url = String(f.url || this.url() || "").trim();
    if (!name || !key) { this.loginMsg = "Enter your name and the team key."; return this.render(); }
    if (!url) { this.loginMsg = "Paste the Google Sheet web app link (the URL ending in /exec)."; return this.render(); }
    this.me = { name: name, key: key, url: url };
    this.loginMsg = "Checking\u2026"; this.render();
    this.api("salesData").then(function (res) {
      if (!res || !res.ok) throw new Error((res && res.error) || "No answer");
      res.loadedAt = new Date().toISOString();
      self.data = res; save(CACHE_KEY, res); save(ME_KEY, self.me);
      self.loginMsg = null; self.go("today");
    }).catch(function (err) {
      self.me = { url: url };
      self.loginMsg = /team key/i.test(err.message) ? "That team key is not right. It is on the Setup tab of the Google Sheet." : "Could not reach the sheet: " + err.message;
      self.render();
    });
  };

  S.saveActivity = function (opt) {
    var l = this.lead(this.leadId), a = this.act, self = this;
    if (!l) return;
    opt = opt || {};
    var entry = { leadId: l.id, type: opt.type || a.type, note: opt.quick ? opt.note : String(a.note || "").trim(), ref: ref() };
    if (!opt.quick) {
      if (!entry.note && !a.nextSet) { this.toast("Write what happened, or set the next follow-up.", true); return; }
      if (a.nextSet || a.next) entry.next = a.next || "";
    }
    if (opt.status) entry.status = opt.status;
    if (opt.lostReason) entry.lostReason = opt.lostReason;
    if (opt.temp) entry.temp = opt.temp;
    if (opt.status === "Lost" || opt.status === "Won") entry.next = "";
    // show it at once
    var upd = { updatedBy: this.me.name };
    if (entry.note) upd.remark = entry.note;
    if (CONTACT.indexOf(entry.type) >= 0) upd.last = today() + " " + nowHM();
    if ("next" in entry) upd.next = entry.next;
    if (entry.status) upd.status = entry.status;
    if (entry.temp) upd.temp = entry.temp;
    if (entry.lostReason) upd.lostReason = entry.lostReason;
    Object.assign(l, upd); Object.assign(this.edit || {}, upd); save(CACHE_KEY, this.data);
    this.act = { type: a.type, note: "", next: "", status: "", lostReason: "" };
    var desc = (entry.status ? "status " + entry.status : entry.temp ? entry.temp : entry.type) + " for " + nameOf(l);
    this.toast(entry.status ? "Status: " + entry.status : entry.temp ? "Marked " + entry.temp : "Saved: " + entry.type + (entry.next ? ", follow-up " + fmtDate(entry.next) : ""));
    this.queue("addActivity", { activity: entry, claim: true, ref: entry.ref }, desc).then(function () { self.render(); });
  };

  S.saveDetails = function (only) {
    var l = this.lead(this.leadId), self = this;
    if (!l) return;
    var e = only || this.edit, changes = { id: l.id }, n = 0;
    Object.keys(e).forEach(function (k) {
      if (k === "row" || k === "id") return;
      if (String(e[k] === undefined || e[k] === null ? "" : e[k]) !== String(l[k] === undefined || l[k] === null ? "" : l[k])) { changes[k] = e[k]; n++; }
    });
    if (!n) { this.toast("Nothing changed"); return; }
    Object.assign(l, changes); save(CACHE_KEY, this.data);
    this.edit = Object.assign({}, l);
    this.toast("Saved " + n + " change" + (n > 1 ? "s" : ""));
    this.queue("saveLead", { lead: changes }, "details of " + nameOf(l)).then(function () { self.render(); });
  };

  S.saveNewLead = function (anyway) {
    var self = this, f = Object.assign({}, this.newLead || {});
    Object.keys(f).forEach(function (k) { if (typeof f[k] === "string") f[k] = f[k].trim(); });
    if (!f.name && !f.phone) { this.toast("Enter a name or a phone number", true); return; }
    this.saving = true; this.render();
    this.api("saveLead", { lead: f, allowDuplicate: !!anyway }).then(function (res) {
      self.saving = false;
      if (res && res.duplicate) { self.newDup = res.duplicate; return self.render(); }
      if (!res || !res.ok) throw new Error((res && res.error) || "not saved");
      self.newDup = null;
      self.putLead(res.lead);
      self.toast("Lead " + res.lead.id + " added");
      self.refresh(true);
      self.openLead(res.lead.id);
    }).catch(function (err) { self.saving = false; self.toast("Lead not saved (needs internet): " + err.message, true); });
  };

  S.newQuote = function (l) {
    var app = this.quoteApp();
    if (!app || !app.startForLead) { this.toast("The quote maker is not on this page", true); return; }
    app.startForLead({ id: l.id, name: l.name, phone: l.phone, email: l.email, address: l.area });
    CBQ.shell && CBQ.shell.show("quote");
  };
  S.openQuote = function (no) {
    var self = this, app = this.quoteApp();
    if (!app || !app.openQuoteState) return;
    this.toast("Opening quote " + no + "\u2026");
    this.api("getQuote", { quoteNo: no }).then(function (res) {
      if (!res.ok) throw new Error(res.error);
      app.openQuoteState(res.state, self.leadId);
      CBQ.shell && CBQ.shell.show("quote");
    }).catch(function (err) { self.toast("Could not open " + no + ": " + err.message, true); });
  };

  // ---------- daily log ----------
  S.logPerson = function () { return this.logWho || this.me.name; };
  S.logRow = function (person, date) {
    return ((this.data && this.data.logs) || []).filter(function (r) { return r.date === date && samePerson(r.person, person); })[0];
  };
  S.logEdit = function () {
    if (!this.logDraft) {
      var cur = this.logRow(this.logPerson(), this.logDate);
      this.logDraft = cur ? Object.assign({}, cur) : { date: this.logDate, person: this.logPerson(), day: "Working", login: this.logDate === today() ? nowHM() : "" };
      if (!cur) { var auto = this.autoMetrics(this.logPerson(), this.logDate); METRICS.forEach(function (m) { if (auto[m[0]]) this.logDraft[m[0]] = auto[m[0]]; }, this); }
    }
    return this.logDraft;
  };
  // what the app itself saw that day for that person (from the activity log)
  S.autoMetrics = function (person, date) {
    var acts = ((this.data && this.data.activity) || []).filter(function (a) { return samePerson(a.by, person) && String(a.time).slice(0, 10) === date; });
    var leadsTouched = {}, quotes = {}, won = {};
    var out = { calls: 0, newLeads: 0, followups: 0, quotes: 0, visits: 0, bookings: 0, bookingValue: 0 };
    acts.forEach(function (a) {
      if (a.type === "Call" || a.type === "WhatsApp") out.calls++;
      if (a.type === "Site visit") out.visits++;
      if (CONTACT.indexOf(a.type) >= 0 || a.type === "Note") leadsTouched[a.leadId] = 1;
      if (a.type === "Quote sent") quotes[a.quoteNo || a.note] = 1;
      if (/\u2192 Won\b/.test(a.note || "") || (a.type === "Status change" && a.status === "Won")) won[a.leadId] = 1;
    });
    var self = this;
    out.newLeads = this.leads().filter(function (l) { return l.date === date && samePerson(l.createdBy, person); }).length;
    out.followups = Object.keys(leadsTouched).length;
    out.quotes = Object.keys(quotes).length;
    out.bookings = Object.keys(won).length;
    out.bookingValue = Object.keys(won).reduce(function (t, id) { var l = self.lead(id); return t + (l ? Number(l.amount) || 0 : 0); }, 0);
    return out;
  };
  S.saveLog = function () {
    var d = Object.assign({}, this.logEdit()), self = this;
    d.date = this.logDate; d.person = this.logPerson();
    METRICS.forEach(function (m) { if (d[m[0]] === "" || d[m[0]] === undefined) delete d[m[0]]; });
    delete d.row; delete d.savedAt;
    var logs = this.data.logs = this.data.logs || [], cur = this.logRow(d.person, d.date);
    if (cur) Object.assign(cur, d); else logs.push(d);
    save(CACHE_KEY, this.data);
    this.toast("Daily log saved for " + fmtDate(d.date));
    this.queue("saveLog", { log: d }, "daily log " + d.date).then(function () { self.render(); });
  };

  // ---------- render ----------
  S.render = function () {
    // replacing the page blurs the field being typed in, which can fire a change and ask for another render
    if (this.rendering) { this.again = true; return; }
    this.rendering = true;
    try { this.draw(); } finally { this.rendering = false; }
    if (this.again) { var self = this; this.again = false; setTimeout(function () { self.render(); }, 0); }
  };
  S.draw = function () {
    var act = document.activeElement, focusKey = act && this.root.contains(act) ? act.getAttribute("data-f") : null;
    var selStart = null, selEnd = null;
    try { if (focusKey && act.selectionStart !== undefined) { selStart = act.selectionStart; selEnd = act.selectionEnd; } } catch (e) { /* not a text field */ }
    var body;
    if (!this.signedIn()) body = this.v_login();
    else if (!this.data) body = '<div class="cbq-card"><p class="cbq-hint">' + esc(this.error || "Loading leads\u2026") + "</p></div>";
    else body = this["v_" + this.view]();
    this.root.innerHTML = '<div class="cbq cbs">' + this.header() + body + (this.msg ? '<div class="cbs-toast' + (this.msg.bad ? " bad" : "") + '" role="status">' + esc(this.msg.text) + "</div>" : "") + "</div>";
    [].forEach.call(this.root.querySelectorAll(".cbs-tablewrap.end"), function (w) { w.scrollLeft = w.scrollWidth; });
    if (focusKey) {
      var el = this.root.querySelector('[data-f="' + focusKey + '"]');
      if (el) try { el.focus(); if (selStart !== null) el.setSelectionRange(selStart, selEnd); } catch (e) { /* ignore */ }
    }
  };
  S.renderStatus = function () { var s = this.root.querySelector(".cbs-status"); if (s) s.innerHTML = this.statusText(); };
  S.statusText = function () {
    var t = this.busy || "";
    if (!t && this.data && this.data.loadedAt) {
      var m = Math.round((Date.now() - new Date(this.data.loadedAt)) / 60000);
      t = "Synced " + (m < 1 ? "just now" : m < 60 ? m + " min ago" : fmtTime(this.data.loadedAt.slice(0, 16).replace("T", " ")));
    }
    if (this.outbox.length) t += ' \u00B7 <b class="cbs-wait">' + this.outbox.length + " waiting to send</b>";
    return t;
  };
  S.header = function () {
    var signed = this.signedIn(), self = this;
    var due = signed && this.data ? this.mineOnly(this.leads()).filter(function (l) { return self.isOpen(l) && l.next && l.next <= today(); }).length : 0;
    var nav = signed && this.data ? '<nav class="cbq-tabs cbs-tabs">' + [["today", "Today" + (due ? ' <span class="cbs-count">' + due + "</span>" : "")], ["leads", "Leads"], ["new", "+ New lead"], ["log", "Daily log"], ["reports", "Reports"]].map(function (t) {
      var on = self.view === t[0] || (t[0] === "leads" && self.view === "lead");
      return '<button type="button" data-act="go" data-arg="' + t[0] + '" class="' + (on ? "on" : "") + '"' + (on ? ' aria-current="page"' : "") + ">" + t[1] + "</button>";
    }).join("") + "</nav>" : "";
    return '<header class="cbq-head"><div><div class="cbq-logo">Core<b>Bath</b> <span class="cbs-tag">Sales</span></div>' +
      '<div class="cbq-sub">' + (signed ? "Hi " + esc(this.me.name) + ' \u00B7 <span class="cbs-status">' + this.statusText() + "</span>" : "Leads, follow-ups and daily log") + "</div></div>" +
      (signed ? '<div class="cbs-headbtns"><button type="button" class="cbq-btn ghost" data-act="refresh">Refresh</button><button type="button" class="cbq-btn link" data-act="signout">Switch user</button></div>' : "") +
      "</header>" + (this.error ? '<div class="cbs-banner">' + esc(this.error) + "</div>" : "") + nav;
  };

  function fld(label, f, val, o) {
    o = o || {};
    var t = o.type || "text";
    return '<label class="cbq-field' + (o.wide ? " wide" : "") + '"><span>' + label + '</span><input type="' + t + '" data-f="' + f + '" value="' + esc(val) + '"' +
      (o.ph ? ' placeholder="' + esc(o.ph) + '"' : "") + (o.list ? ' list="' + o.list + '"' : "") + (o.live ? " data-live" : "") +
      (t === "tel" ? ' inputmode="tel" autocomplete="off"' : "") + (o.mode ? ' inputmode="' + o.mode + '"' : "") + "></label>";
  }
  function sel(label, f, val, opts, o) {
    o = o || {};
    var has = opts.some(function (x) { return String(x) === String(val || ""); });
    return '<label class="cbq-field' + (o.wide ? " wide" : "") + '"><span>' + label + '</span><select data-f="' + f + '">' +
      '<option value="">' + esc(o.blank || "\u2014") + "</option>" + (!has && val ? '<option selected value="' + esc(val) + '">' + esc(val) + "</option>" : "") +
      opts.map(function (x) { return '<option value="' + esc(x) + '"' + (String(x) === String(val || "") ? " selected" : "") + ">" + esc(x) + "</option>"; }).join("") + "</select></label>";
  }
  function txt(label, f, val, rows, ph) {
    return '<label class="cbq-field wide"><span>' + label + '</span><textarea rows="' + (rows || 3) + '" data-f="' + f + '"' + (ph ? ' placeholder="' + esc(ph) + '"' : "") + ">" + esc(val) + "</textarea></label>";
  }
  function pill(text, cls) { return text ? '<span class="cbs-pill ' + cls + '">' + esc(text) + "</span>" : ""; }
  function statusPill(s) { return pill(s || "New", "st-" + slug(s || "New")); }
  function tempPill(t) { return pill(t, "t-" + slug(t)); }

  S.v_login = function () {
    var f = this.login = this.login || { name: this.me.name || "", key: "", url: this.url() };
    var team = (this.data && this.data.lists && this.data.lists.Team) || [];
    return '<div class="cbq-card cbs-login"><h3>Sign in</h3><p class="cbq-hint">Use the <b>team key</b> from the Setup tab of the CoreBath Google Sheet. You only do this once on each phone.</p>' +
      '<div class="cbq-grid">' + fld("Your name", "login.name", f.name, { list: "cbs-team", ph: "e.g. Iliyas" }) + fld("Team key", "login.key", f.key, { type: "password" }) +
      (this.url() && !this.me.url ? "" : fld("Google Sheet web app link", "login.url", f.url, { wide: true, ph: "https://script.google.com/macros/s/\u2026/exec" })) + "</div>" +
      '<datalist id="cbs-team">' + team.map(function (t) { return '<option value="' + esc(t) + '">'; }).join("") + "</datalist>" +
      (this.loginMsg ? '<p class="cbs-note">' + esc(this.loginMsg) + "</p>" : "") +
      '<button type="button" class="cbq-btn big" data-act="signin">Start</button></div>';
  };

  S.leadCard = function (l) {
    var tel = telLink(l.phone), wa = waLink(l.phone), dup = this.dupesOf(l).length;
    var sub = [l.service, l.req].filter(Boolean).join(" \u00B7 ");
    return '<div class="cbs-lead" data-act="open" data-arg="' + esc(l.id) + '" role="button" tabindex="0">' +
      '<div class="cbs-l1"><b>' + esc(nameOf(l)) + '</b><span class="cbs-id">' + esc(l.id) + "</span>" + tempPill(l.temp) + statusPill(l.status) + (dup ? pill("same phone \u00D7" + (dup + 1), "dup") : "") + "</div>" +
      (sub ? '<div class="cbs-l2">' + esc(sub) + (l.amount ? " \u00B7 <b>" + short(l.amount) + "</b>" : "") + "</div>" : l.amount ? '<div class="cbs-l2"><b>' + short(l.amount) + "</b></div>" : "") +
      '<div class="cbs-l3">' + (this.isOpen(l) ? this.followText(l) : "") + (l.remark ? '<span class="cbs-remark">' + esc(l.remark) + "</span>" : "") +
      (l.owner ? '<span class="cbs-owner">' + esc(l.owner) + "</span>" : "") + "</div>" +
      '<div class="cbs-acts">' + (tel ? '<a class="cbs-btn" href="' + tel + '">Call</a>' : "") + (wa ? '<a class="cbs-btn wa" href="' + wa + '" target="_blank" rel="noopener">WhatsApp</a>' : "") + "</div></div>";
  };
  S.section = function (title, list, empty, max) {
    if (!list.length && !empty) return "";
    var more = max && list.length > max ? '<p class="cbq-small">+ ' + (list.length - max) + ' more in <button type="button" class="cbq-btn link" data-act="go" data-arg="leads">Leads</button></p>' : "";
    return '<section class="cbs-sec"><h3>' + title + ' <small>' + list.length + "</small></h3>" +
      (list.length ? (max ? list.slice(0, max) : list).map(this.leadCard, this).join("") + more : '<p class="cbq-hint">' + empty + "</p>") + "</section>";
  };

  S.v_today = function () {
    var self = this, t = today(), open = this.mineOnly(this.leads()).filter(function (l) { return self.isOpen(l); });
    var byNext = function (a, b) { return String(a.next).localeCompare(String(b.next)); };
    var overdue = open.filter(function (l) { return l.next && l.next < t; }).sort(byNext);
    var due = open.filter(function (l) { return l.next === t; });
    var fresh = open.filter(function (l) { return (l.status || "New") === "New" && !l.next; }).sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); });
    var hot = open.filter(function (l) { return l.temp === "Hot" && !l.next; });
    var soon = open.filter(function (l) { return l.next > t && l.next <= addDays(t, 3); }).sort(byNext);
    var myLog = this.logRow(this.me.name, t);
    var stat = function (n, label, cls) { return '<div class="cbs-stat ' + (cls || "") + '"><b>' + n + "</b><span>" + label + "</span></div>"; };
    return '<div class="cbs-todayhead"><div><h2>' + weekday(t) + ", " + fmtDate(t) + "</h2></div>" +
      '<button type="button" class="cbq-chip' + (this.filter.mine ? " on" : "") + '" data-act="mine" aria-pressed="' + this.filter.mine + '">Only my leads</button></div>' +
      '<div class="cbs-stats">' + stat(overdue.length, "Overdue", overdue.length ? "late" : "") + stat(due.length, "Due today", due.length ? "now" : "") + stat(fresh.length, "New, not called") + stat(hot.length, "Hot, no follow-up") + "</div>" +
      (myLog ? "" : '<div class="cbs-banner soft">Today\u2019s daily log is not filled yet. <button type="button" class="cbq-btn link" data-act="go" data-arg="log">Fill it now</button></div>') +
      this.section("Overdue follow-ups", overdue, null, 25) + this.section("Today\u2019s follow-ups", due, "No follow-ups due today.") +
      this.section("New leads \u2014 call them first", fresh, null, 15) + this.section("Hot leads with no follow-up date", hot, null, 15) +
      this.section("Coming up (next 3 days)", soon, null, 10);
  };

  S.filtered = function () {
    var f = this.filter, q = lc(f.q).trim(), qd = q.replace(/\D/g, ""), self = this, t = today();
    var ls = this.leads().filter(function (l) {
      if (f.owner === "none" ? l.owner : f.owner !== "all" && !samePerson(l.owner, f.owner)) return false;
      var st = l.status || "New";
      if (f.status === "open" && !self.isOpen(l)) return false;
      if (f.status === "due" && !(self.isOpen(l) && l.next && l.next <= t)) return false;
      if (f.status === "hot" && !(l.temp === "Hot" && self.isOpen(l))) return false;
      if (["New", "Quote sent", "Won", "Lost", "On hold"].indexOf(f.status) >= 0 && st !== f.status) return false;
      if (q) {
        var hay = lc([l.id, l.name, l.phone, l.email, l.area, l.service, l.req, l.remark, l.owner].join(" "));
        if (hay.indexOf(q) < 0 && !(qd.length >= 4 && String(l.phone).replace(/\D/g, "").indexOf(qd) >= 0)) return false;
      }
      return true;
    });
    var key = { recent: function (l) { return String(l.date || "") + String(l.id); }, updated: function (l) { return String(l.updatedAt || l.last || l.date || ""); }, next: function (l) { return l.next || "9999"; }, amount: function (l) { return Number(l.amount) || 0; } }[f.sort];
    ls.sort(function (a, b) {
      var x = key(a), y = key(b);
      if (f.sort === "next") return String(x).localeCompare(String(y));
      return typeof x === "number" ? y - x : String(y).localeCompare(String(x));
    });
    return ls;
  };
  S.v_leads = function () {
    var f = this.filter, ls = this.filtered(), self = this;
    var chips = [["open", "Open"], ["due", "Follow-up due"], ["New", "New"], ["hot", "Hot"], ["Quote sent", "Quote sent"], ["Won", "Won"], ["Lost", "Lost"], ["On hold", "On hold"], ["all", "All"]];
    var owners = [["all", "Everyone"], ["none", "Not assigned"]].concat(this.team().map(function (t) { return [t, t]; }));
    var value = ls.reduce(function (t, l) { return t + (Number(l.amount) || 0); }, 0);
    return '<div class="cbq-card cbs-filters">' +
      '<input class="cbs-search" type="search" data-f="filter.q" value="' + esc(f.q) + '" placeholder="Search name, phone, ID, area, requirement\u2026" aria-label="Search leads">' +
      '<div class="cbq-chips" role="group" aria-label="Filter by status">' + chips.map(function (c) {
        return '<button type="button" class="cbq-chip' + (f.status === c[0] ? " on" : "") + '" data-act="fstatus" data-arg="' + esc(c[0]) + '" aria-pressed="' + (f.status === c[0]) + '">' + c[1] + "</button>";
      }).join("") + "</div>" +
      '<div class="cbs-row"><label class="cbq-field"><span>Assigned to</span><select data-f="filter.owner">' + owners.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (f.owner === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>" +
      '<label class="cbq-field"><span>Sort</span><select data-f="filter.sort">' + [["recent", "Newest first"], ["next", "Follow-up date"], ["updated", "Recently updated"], ["amount", "Quote amount"]].map(function (o) { return '<option value="' + o[0] + '"' + (f.sort === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></label></div>" +
      '<div class="cbq-small">' + ls.length + " lead" + (ls.length === 1 ? "" : "s") + (value ? " \u00B7 quotes " + short(value) : "") + "</div></div>" +
      (ls.length ? ls.slice(0, f.limit).map(this.leadCard, this).join("") + (ls.length > f.limit ? '<button type="button" class="cbq-btn ghost big" data-act="more">Show more (' + (ls.length - f.limit) + ")</button>" : "")
        : '<p class="cbq-hint">No leads match. <button type="button" class="cbq-btn link" data-act="go" data-arg="new">Add a new lead</button></p>');
  };

  S.v_lead = function () {
    var l = this.lead(this.leadId), self = this;
    if (!l) return '<div class="cbq-card"><p>This lead is no longer in the sheet.</p><button type="button" class="cbq-btn" data-act="go" data-arg="leads">Back to leads</button></div>';
    var e = this.edit = this.edit || Object.assign({}, l), a = this.act = this.act || { type: "Call" };
    var tel = telLink(l.phone), lists = this.lists(), me = this.me.name;
    var fill = function (s) { return String(s).replace(/\{name\}/g, (l.name || "").split(" ")[0] || "there").replace(/\{me\}/g, me); };
    var tpls = this.list("WhatsApp Templates").map(function (t) { var i = t.indexOf("|"); return i > 0 ? [t.slice(0, i).trim(), t.slice(i + 1).trim()] : [t.slice(0, 24), t]; });
    var dups = this.dupesOf(l);
    var head = '<div class="cbs-back"><button type="button" class="cbq-btn link" data-act="go" data-arg="leads">\u2190 All leads</button></div>' +
      '<div class="cbq-card cbs-leadhead"><div class="cbs-l1"><h2>' + esc(nameOf(l)) + '</h2><span class="cbs-id">' + esc(l.id) + "</span>" + tempPill(l.temp) + statusPill(l.status) + "</div>" +
      '<div class="cbq-small">' + (l.phone ? esc(l.phone) + " \u00B7 " : "") + "Received " + esc(fmtDate(l.date) || "\u2014") + (l.source ? " from " + esc(l.source) : "") +
      " \u00B7 " + (l.owner ? "Assigned to <b>" + esc(l.owner) + "</b>" : 'Not assigned <button type="button" class="cbq-btn link" data-act="claim">Assign to me</button>') + "</div>" +
      (this.isOpen(l) ? '<div class="cbq-small">' + this.followText(l) + (l.last ? " \u00B7 last contact " + esc(fmtTime(l.last)) : "") + "</div>" : "") +
      (dups.length ? '<div class="cbs-banner soft">Same phone number as ' + dups.map(function (d) { return '<button type="button" class="cbq-btn link" data-act="open" data-arg="' + esc(d.id) + '">' + esc(d.id + " " + (d.name || "")) + " (" + esc(d.status || "New") + ")</button>"; }).join(", ") + "</div>" : "") +
      '<div class="cbs-acts big">' + (tel ? '<a class="cbs-btn" href="' + tel + '">Call</a>' : "") +
      (waLink(l.phone) ? '<a class="cbs-btn wa" href="' + waLink(l.phone) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") + "</div>" +
      (waLink(l.phone) && tpls.length ? '<details class="cbs-tpl"><summary>WhatsApp messages</summary>' + tpls.map(function (t) {
        return '<a href="' + waLink(l.phone, fill(t[1])) + '" target="_blank" rel="noopener"><b>' + esc(t[0]) + "</b><span>" + esc(fill(t[1])) + "</span></a>";
      }).join("") + "</details>" : "") + "</div>";

    var statuses = this.list("Status", ["New", "Contacted", "Quote sent", "Won", "Lost"]);
    var status = '<div class="cbq-card"><h3>Status</h3><div class="cbq-chips" role="group" aria-label="Status">' + statuses.map(function (s) {
      var on = (l.status || "New") === s;
      return '<button type="button" class="cbq-chip st' + (on ? " on" : "") + '" data-act="set-status" data-arg="' + esc(s) + '" aria-pressed="' + on + '">' + esc(s) + "</button>";
    }).join("") + "</div>" +
      (a.status === "Lost" ? '<div class="cbs-lost">' + sel("Why was it lost?", "act.lostReason", a.lostReason, this.list("Lost Reason")) +
        '<div class="cbs-row"><button type="button" class="cbq-btn" data-act="lost-confirm">Mark as lost</button><button type="button" class="cbq-btn link" data-act="lost-cancel">Cancel</button></div></div>' : "") +
      (l.status === "Lost" && l.lostReason ? '<p class="cbq-small">Lost reason: ' + esc(l.lostReason) + "</p>" : "") +
      '<h4>Temperature</h4><div class="cbq-chips" role="group" aria-label="Temperature">' + this.list("Temperature", ["Hot", "Warm", "Cold"]).map(function (t) {
        var on = l.temp === t;
        return '<button type="button" class="cbq-chip t-' + slug(t) + (on ? " on" : "") + '" data-act="set-temp" data-arg="' + esc(t) + '" aria-pressed="' + on + '">' + esc(t) + "</button>";
      }).join("") + "</div></div>";

    var types = this.list("Activity Type", ["Call", "WhatsApp", "Site visit", "Meeting", "Note"]);
    var nextLabel = a.nextSet || a.next ? (a.next ? fmtDate(a.next) + " (" + weekday(a.next) + ")" : "no follow-up") : "unchanged";
    var log = '<div class="cbq-card cbs-log"><h3>Log a call or follow-up</h3><div class="cbq-chips" role="group" aria-label="Type">' + types.map(function (t) {
      return '<button type="button" class="cbq-chip' + (a.type === t ? " on" : "") + '" data-act="act-type" data-arg="' + esc(t) + '" aria-pressed="' + (a.type === t) + '">' + esc(t) + "</button>";
    }).join("") + "</div>" +
      txt("What happened? (remark)", "act.note", a.note, 3, "e.g. Spoke to him, wants 2 bathrooms in Jaquar, site visit Saturday") +
      '<div class="cbq-field wide"><span>Next follow-up: <b>' + esc(nextLabel) + '</b></span><div class="cbq-chips">' +
      [["0", "Today"], ["1", "Tomorrow"], ["2", "In 2 days"], ["3", "In 3 days"], ["7", "In a week"], ["none", "No follow-up"]].map(function (c) {
        return '<button type="button" class="cbq-chip" data-act="act-next" data-arg="' + c[0] + '">' + c[1] + "</button>";
      }).join("") + '<input type="date" data-f="act.next" value="' + esc(a.next || "") + '" aria-label="Pick a follow-up date" data-live></div></div>' +
      '<button type="button" class="cbq-btn big" data-act="act-save">Save to timeline</button></div>';

    var qs = this.quotesFor(l);
    var quotes = '<div class="cbq-card"><h3>Quotes <small>' + qs.length + "</small></h3>" + (qs.length ? '<div class="cbs-quotes">' + qs.map(function (q) {
      return '<div class="cbs-q"><div><b>' + esc(q.no) + "</b> \u00B7 " + rs(q.total) + '<div class="cbq-small">' + esc(fmtTime(q.at)) + (q.by ? " \u00B7 " + esc(q.by) : "") + (q.pkg ? " \u00B7 " + esc(q.pkg) : "") + "</div></div>" +
        '<button type="button" class="cbq-btn ghost" data-act="open-quote" data-arg="' + esc(q.no) + '">Open</button></div>';
    }).join("") + "</div>" : '<p class="cbq-hint">No quote yet.</p>') +
      '<button type="button" class="cbq-btn big" data-act="new-quote">+ New quote for ' + esc((l.name || "this lead").split(" ")[0]) + "</button></div>";

    var dirty = Object.keys(e).some(function (k) { return k !== "row" && String(e[k] == null ? "" : e[k]) !== String(l[k] == null ? "" : l[k]); });
    var details = '<div class="cbq-card"><h3>Details</h3><div class="cbq-grid">' +
      fld("Name", "edit.name", e.name) + fld("Phone / WhatsApp", "edit.phone", e.phone, { type: "tel" }) + fld("Email", "edit.email", e.email, { type: "email" }) +
      fld("Area / location", "edit.area", e.area) + sel("Service type", "edit.service", e.service, this.list("Service Type")) +
      fld("Bathrooms", "edit.baths", e.baths, { mode: "numeric" }) + fld("Budget (\u20B9)", "edit.budget", e.budget, { mode: "numeric" }) +
      sel("Source", "edit.source", e.source, this.list("Source")) + sel("Assigned to", "edit.owner", e.owner, this.team(), { blank: "Not assigned" }) +
      fld("Quotation amount (\u20B9)", "edit.amount", e.amount, { mode: "numeric" }) + fld("Received on", "edit.date", e.date, { type: "date" }) +
      txt("Project requirements", "edit.req", e.req, 2) + "</div>" +
      '<button type="button" class="cbq-btn' + (dirty ? "" : " ghost") + '" data-act="save-details"' + (dirty ? "" : " disabled") + ">" + (dirty ? "Save changes" : "No changes") + "</button></div>";

    var acts = this.activityFor(l.id);
    var timeline = '<div class="cbq-card"><h3>Timeline <small>' + acts.length + '</small></h3><ol class="cbs-tl">' + acts.map(function (x) {
      return '<li class="' + slug(x.type) + (x.pending ? " pending" : "") + '"><div class="cbs-tlh"><b>' + esc(x.type) + "</b> \u00B7 " + esc(fmtTime(x.time)) + (x.by ? " \u00B7 " + esc(x.by) : "") + (x.pending ? " \u00B7 <i>waiting to send</i>" : "") + "</div>" +
        (x.note ? "<div>" + esc(x.note) + "</div>" : "") + (x.next ? '<div class="cbq-small">Next follow-up ' + esc(fmtDate(x.next)) + "</div>" : "") + "</li>";
    }).join("") + (acts.length ? "" : '<li class="cbq-hint">Nothing logged yet.</li>') + "</ol></div>";

    var admin = this.adminKey() || (this.data && this.data.admin);
    var del = admin ? '<div class="cbs-danger"><button type="button" class="cbq-btn link" data-act="delete">' + (this.armed === "delete" ? "Click again to delete " + esc(l.id) + " for good" : "Delete this lead") + "</button></div>" : "";
    return head + '<div class="cbs-cols"><div>' + log + status + quotes + "</div><div>" + timeline + details + "</div></div>" + del;
  };

  S.v_new = function () {
    var f = this.newLead = this.newLead || { owner: this.me.name, next: addDays(today(), 1) }, self = this;
    var p = phone10(f.phone), dup = p.length === 10 ? this.leads().filter(function (l) { return phone10(l.phone) === p; }) : [];
    var dupHtml = dup.length ? '<div class="cbs-banner">This number is already in the sheet: ' + dup.map(function (d) {
      return '<button type="button" class="cbq-btn link" data-act="open" data-arg="' + esc(d.id) + '">' + esc(d.id + " " + (d.name || "") + " (" + (d.status || "New") + ")") + "</button>";
    }).join(", ") + ". Open it instead of adding it again.</div>" : "";
    var srvDup = this.newDup ? '<div class="cbs-banner">Someone already added this number (' + this.newDup.map(function (d) { return esc(d.id + " " + (d.name || "")); }).join(", ") +
      ').<div class="cbs-row"><button type="button" class="cbq-btn" data-act="open" data-arg="' + esc(this.newDup[0].id) + '">Open ' + esc(this.newDup[0].id) + '</button><button type="button" class="cbq-btn ghost" data-act="nl-save-anyway">Add it anyway</button></div></div>' : "";
    return '<div class="cbq-card"><h3>New lead</h3><div class="cbq-grid">' +
      fld("Customer name", "newLead.name", f.name) + fld("Phone / WhatsApp", "newLead.phone", f.phone, { type: "tel", live: true }) +
      fld("Email", "newLead.email", f.email, { type: "email" }) + fld("Area / location", "newLead.area", f.area) +
      sel("Service type", "newLead.service", f.service, this.list("Service Type")) + fld("Bathrooms", "newLead.baths", f.baths, { mode: "numeric" }) +
      fld("Budget (\u20B9)", "newLead.budget", f.budget, { mode: "numeric" }) + sel("Source", "newLead.source", f.source, this.list("Source")) +
      sel("Assigned to", "newLead.owner", f.owner, this.team(), { blank: "Not assigned" }) + fld("First follow-up", "newLead.next", f.next, { type: "date" }) +
      txt("Project requirements", "newLead.req", f.req, 2, "e.g. 2 bathrooms, full renovation, Jaquar fittings") +
      txt("Remark", "newLead.remark", f.remark, 2, "e.g. Called, asked to call back after 6 pm") + "</div>" +
      '<h4>Temperature</h4><div class="cbq-chips">' + this.list("Temperature", ["Hot", "Warm", "Cold"]).map(function (t) {
        return '<button type="button" class="cbq-chip t-' + slug(t) + (f.temp === t ? " on" : "") + '" data-act="nl-temp" data-arg="' + esc(t) + '" aria-pressed="' + (f.temp === t) + '">' + esc(t) + "</button>";
      }).join("") + "</div>" + dupHtml + srvDup +
      '<button type="button" class="cbq-btn big" data-act="nl-save"' + (this.saving ? " disabled" : "") + ">" + (this.saving ? "Saving\u2026" : "Save lead") + "</button></div>";
  };

  S.v_log = function () {
    var self = this, d = this.logEdit(), person = this.logPerson(), date = this.logDate, auto = this.autoMetrics(person, date);
    var mine = samePerson(person, this.me.name), team = this.team();
    var dayOpts = this.list("Day", ["Working", "OFF", "Leave", "Half day"]);
    var off = d.day && d.day !== "Working" && d.day !== "Half day";
    var form = '<div class="cbq-card"><div class="cbs-loghead"><h3>Daily log</h3><div class="cbs-row">' +
      '<button type="button" class="cbq-btn ghost" data-act="log-shift" data-arg="-1" aria-label="Previous day">\u2039</button>' +
      '<input type="date" data-f="logDate" value="' + esc(date) + '" aria-label="Date" data-live>' +
      '<button type="button" class="cbq-btn ghost" data-act="log-shift" data-arg="1" aria-label="Next day"' + (date >= today() ? " disabled" : "") + ">\u203A</button>" +
      '<select data-f="logWho" aria-label="Person" data-live>' + team.map(function (t) { return '<option' + (samePerson(t, person) ? " selected" : "") + ">" + esc(t) + "</option>"; }).join("") + "</select></div></div>" +
      (mine ? "" : '<p class="cbs-note">You are viewing ' + esc(person) + "\u2019s log.</p>") +
      '<div class="cbq-chips" role="group" aria-label="Day">' + dayOpts.map(function (o) {
        return '<button type="button" class="cbq-chip' + ((d.day || "Working") === o ? " on" : "") + '" data-act="log-day" data-arg="' + esc(o) + '">' + esc(o) + "</button>";
      }).join("") + "</div>" +
      (off ? "" : '<div class="cbq-grid cbs-times">' +
        '<label class="cbq-field"><span>Login time</span><div class="cbs-row"><input type="time" data-f="logDraft.login" value="' + esc(d.login || "") + '"><button type="button" class="cbq-btn ghost" data-act="log-now" data-arg="login">Now</button></div></label>' +
        '<label class="cbq-field"><span>Logout time</span><div class="cbs-row"><input type="time" data-f="logDraft.logout" value="' + esc(d.logout || "") + '"><button type="button" class="cbq-btn ghost" data-act="log-now" data-arg="logout">Now</button></div></label></div>' +
        '<div class="cbq-grid cbs-metrics">' + METRICS.map(function (m) {
          return '<label class="cbq-field"><span>' + m[1] + '</span><input type="number" min="0" inputmode="numeric" data-f="logDraft.' + m[0] + '" value="' + esc(d[m[0]] === undefined ? "" : d[m[0]]) + '">' +
            '<small>From the app: ' + (m[0] === "bookingValue" ? short(auto[m[0]]) : auto[m[0]]) + "</small></label>";
        }).join("") + "</div>" +
        '<button type="button" class="cbq-btn link" data-act="log-fill">Fill every number from today\u2019s activity in the app</button>') +
      txt("Notes", "logDraft.notes", d.notes, 2, "Anything to report: meetings, issues, leave") +
      '<button type="button" class="cbq-btn big" data-act="log-save">Save daily log</button></div>';

    // the week grid, like the paper sheet: one column per day
    var days = []; for (var i = 6; i >= 0; i--) days.push(addDays(date, -i));
    var rowsDef = [["day", "Day"], ["login", "Login time"], ["logout", "Logout time"]].concat(METRICS);
    var cell = function (r, k) {
      if (!r) return '<td class="empty">\u2013</td>';
      if (r.day && r.day !== "Working" && r.day !== "Half day" && k !== "day") return '<td class="off">' + esc(r.day) + "</td>";
      var v = r[k];
      if (k === "bookingValue" && v) v = short(v);
      return "<td>" + esc(v === undefined || v === "" ? "\u2013" : v) + "</td>";
    };
    var weekRows = days.map(function (x) { return self.logRow(person, x); });
    var tot = function (k) { return weekRows.reduce(function (t, r) { return t + (r && Number(r[k]) || 0); }, 0); };
    var week = '<div class="cbq-card"><h3>Week of ' + esc(person) + ' <small>' + fmtDate(days[0]) + " \u2013 " + fmtDate(days[6]) + '</small></h3><div class="cbs-tablewrap end"><table class="cbs-week"><thead><tr><th></th>' +
      days.map(function (x) { return '<th class="' + (x === date ? "sel" : "") + '">' + weekday(x) + "<br><small>" + fmtDate(x) + "</small></th>"; }).join("") + "<th>Total</th></tr></thead><tbody>" +
      rowsDef.map(function (rd) {
        var isNum = METRICS.some(function (m) { return m[0] === rd[0]; });
        return "<tr><th>" + rd[1] + "</th>" + weekRows.map(function (r) { return cell(r, rd[0]); }).join("") +
          '<td class="tot">' + (isNum ? (rd[0] === "bookingValue" ? short(tot(rd[0])) : tot(rd[0])) : "") + "</td></tr>";
      }).join("") + "</tbody></table></div></div>";

    // everyone on the chosen date
    var teamRows = team.map(function (p) { return [p, self.logRow(p, date)]; });
    var teamTbl = '<div class="cbq-card"><h3>Team on ' + fmtDate(date) + '</h3><div class="cbs-tablewrap"><table class="cbs-week"><thead><tr><th>Person</th><th>Day</th><th>Login</th><th>Logout</th>' +
      METRICS.map(function (m) { return "<th>" + m[1].replace(" (\u20B9)", "") + "</th>"; }).join("") + "</tr></thead><tbody>" +
      teamRows.map(function (tr) {
        var r = tr[1];
        if (!r) return "<tr><th>" + esc(tr[0]) + '</th><td class="empty" colspan="' + (3 + METRICS.length) + '">Not filled</td></tr>';
        return "<tr><th>" + esc(tr[0]) + "</th>" + cell(r, "day") + cell(r, "login") + cell(r, "logout") + METRICS.map(function (m) { return cell(r, m[0]); }).join("") + "</tr>";
      }).join("") + "</tbody></table></div></div>";
    return form + week + teamTbl;
  };

  S.v_reports = function () {
    var self = this, t = today(), P = this.period;
    var from = P === "week" ? addDays(t, -6) : P === "month" ? t.slice(0, 8) + "01" : P === "30" ? addDays(t, -29) : "0000";
    var inP = function (iso) { return iso && String(iso).slice(0, 10) >= from && String(iso).slice(0, 10) <= t; };
    var leads = this.leads(), acts = (this.data.activity || []).filter(function (a) { return inP(a.time); });
    var newL = leads.filter(function (l) { return inP(l.date); });
    var wonActs = acts.filter(function (a) { return /\u2192 Won\b/.test(a.note || "") || (a.type === "Status change" && a.status === "Won"); });
    var wonIds = {}; wonActs.forEach(function (a) { wonIds[a.leadId] = 1; });
    var wonValue = Object.keys(wonIds).reduce(function (s, id) { var l = self.lead(id); return s + (l ? Number(l.amount) || 0 : 0); }, 0);
    var qActs = acts.filter(function (a) { return a.type === "Quote sent"; });
    var qNos = {}; qActs.forEach(function (a) { qNos[a.quoteNo || a.note] = Number(a.amount) || 0; });
    var qValue = Object.keys(qNos).reduce(function (s, k) { return s + qNos[k]; }, 0);
    var calls = acts.filter(function (a) { return a.type === "Call" || a.type === "WhatsApp"; }).length;
    var visits = acts.filter(function (a) { return a.type === "Site visit"; }).length;
    var kpi = function (v, label, sub) { return '<div class="cbs-stat"><b>' + v + "</b><span>" + label + "</span>" + (sub ? "<small>" + sub + "</small>" : "") + "</div>"; };
    var bars = function (title, rows, money) {
      if (rows.length > 8) { // fold the long tail into one row
        var rest = rows.slice(7).reduce(function (t, r) { return [t[0], t[1] + r[1], t[2] + (r[2] || 0)]; }, ["Others (" + (rows.length - 7) + ")", 0, 0]);
        rows = rows.slice(0, 7).concat([rest]);
      }
      var max = Math.max.apply(null, rows.map(function (r) { return r[1]; }).concat([1]));
      return '<div class="cbq-card"><h3>' + title + '</h3><div class="cbs-bars">' + (rows.length ? rows.map(function (r) {
        return '<div class="cbs-bar"><span class="lab">' + esc(r[0]) + '</span><span class="track"><span style="width:' + Math.max(2, Math.round(r[1] / max * 100)) + '%"></span></span><span class="val">' + r[1] + (money && r[2] ? " \u00B7 " + short(r[2]) : "") + "</span></div>";
      }).join("") : '<p class="cbq-hint">Nothing yet.</p>') + "</div></div>";
    };
    var group = function (ls, f) {
      var m = {}; ls.forEach(function (l) { var k = f(l) || "Not set"; m[k] = m[k] || [k, 0, 0]; m[k][1]++; m[k][2] += Number(l.amount) || 0; });
      return Object.keys(m).map(function (k) { return m[k]; }).sort(function (a, b) { return b[1] - a[1]; });
    };
    var statusOrder = this.list("Status");
    var open = leads.filter(function (l) { return self.isOpen(l); });
    var pipeline = group(open, function (l) { return l.status || "New"; }).sort(function (a, b) { return statusOrder.indexOf(a[0]) - statusOrder.indexOf(b[0]); });
    var people = {}; this.team().forEach(function (p) { people[lc(p)] = p; });
    acts.forEach(function (a) { if (a.by && a.by !== "Imported" && !people[lc(a.by)]) people[lc(a.by)] = a.by; });
    var logs = (this.data.logs || []).filter(function (r) { return inP(r.date); });
    var teamRows = Object.keys(people).map(function (k) {
      var p = people[k], mine = acts.filter(function (a) { return samePerson(a.by, p); });
      var lg = logs.filter(function (r) { return samePerson(r.person, p); });
      return [p, newL.filter(function (l) { return samePerson(l.createdBy, p); }).length,
        mine.filter(function (a) { return a.type === "Call" || a.type === "WhatsApp"; }).length,
        mine.filter(function (a) { return a.type === "Site visit"; }).length,
        mine.filter(function (a) { return a.type === "Quote sent"; }).length,
        mine.filter(function (a) { return wonActs.indexOf(a) >= 0; }).length,
        lg.filter(function (r) { return !r.day || r.day === "Working" || r.day === "Half day"; }).length,
        lg.reduce(function (s, r) { return s + (Number(r.calls) || 0); }, 0)];
    });
    var noFollow = open.filter(function (l) { return !l.next; }).length;
    var overdue = open.filter(function (l) { return l.next && l.next < t; }).length;
    var dupPhones = {}; leads.forEach(function (l) { var p = phone10(l.phone); if (p.length === 10) dupPhones[p] = (dupPhones[p] || 0) + 1; });
    var dupCount = Object.keys(dupPhones).filter(function (k) { return dupPhones[k] > 1; }).length;
    return '<div class="cbq-chips cbs-period" role="group" aria-label="Period">' + [["week", "Last 7 days"], ["month", "This month"], ["30", "Last 30 days"], ["all", "All time"]].map(function (c) {
      return '<button type="button" class="cbq-chip' + (P === c[0] ? " on" : "") + '" data-act="period" data-arg="' + c[0] + '" aria-pressed="' + (P === c[0]) + '">' + c[1] + "</button>";
    }).join("") + "</div>" +
      '<div class="cbs-stats">' + kpi(newL.length, "New leads") + kpi(calls, "Calls & WhatsApps") + kpi(visits, "Site visits") + kpi(Object.keys(qNos).length, "Quotes sent", qValue ? short(qValue) : "") +
      kpi(Object.keys(wonIds).length, "Won", wonValue ? short(wonValue) : "") + kpi(newL.length ? Math.round(Object.keys(wonIds).length / newL.length * 100) + "%" : "\u2013", "Won \u00F7 new leads") + "</div>" +
      '<div class="cbs-cols"><div>' + bars("Open pipeline now (count \u00B7 quoted value)", pipeline, true) + bars("New leads by source", group(newL, function (l) { return l.source; })) + "</div><div>" +
      bars("New leads by service", group(newL, function (l) { return l.service; })) +
      bars("Lost reasons (all lost leads)", group(leads.filter(function (l) { return l.status === "Lost"; }), function (l) { return l.lostReason; })) + "</div></div>" +
      '<div class="cbq-card"><h3>Team</h3><div class="cbs-tablewrap"><table class="cbs-week"><thead><tr><th>Person</th><th>Leads added</th><th>Calls & WhatsApps</th><th>Site visits</th><th>Quotes</th><th>Won</th><th>Days logged</th><th>Calls in daily log</th></tr></thead><tbody>' +
      teamRows.map(function (r) { return "<tr><th>" + esc(r[0]) + "</th>" + r.slice(1).map(function (v) { return "<td>" + v + "</td>"; }).join("") + "</tr>"; }).join("") + "</tbody></table></div></div>" +
      '<div class="cbq-card"><h3>Needs attention</h3><ul class="cbs-attn">' +
      "<li><b>" + overdue + '</b> open leads with an overdue follow-up <button type="button" class="cbq-btn link" data-act="fstatus-go" data-arg="due">see</button></li>' +
      "<li><b>" + noFollow + "</b> open leads with no follow-up date</li>" +
      "<li><b>" + dupCount + "</b> phone numbers entered on more than one lead</li>" +
      "<li><b>" + leads.filter(function (l) { return !l.name; }).length + "</b> leads without a name</li></ul></div>";
  };

  // shared "go to Leads with a filter" from reports
  var baseAction = S.action;
  S.action = function (act, arg, el) {
    if (act === "fstatus-go") { this.filter.status = arg; this.filter.limit = 40; return this.go("leads"); }
    return baseAction.call(this, act, arg, el);
  };

  // ---------- page shell: switch between Sales and the quote maker ----------
  CBQ.shell = {
    show: function (which) {
      var s = document.getElementById("corebath-sales"), q = document.getElementById("corebath-quote");
      if (!s || !q) return;
      which = which === "quote" ? "quote" : "sales";
      s.hidden = which !== "sales"; q.hidden = which !== "quote";
      save(VIEW_KEY, which);
      var bar = document.getElementById("cbq-switch");
      if (bar) [].forEach.call(bar.querySelectorAll("button"), function (b) { var on = b.getAttribute("data-view") === which; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); });
      if (which === "sales" && CBQ.sales) CBQ.sales.render();
      try { g.scrollTo(0, 0); } catch (e) { /* ignore */ }
    },
    init: function () {
      var s = document.getElementById("corebath-sales"), q = document.getElementById("corebath-quote");
      if (!s || !q || document.getElementById("cbq-switch")) return;
      var bar = document.createElement("div");
      bar.id = "cbq-switch"; bar.className = "cbq-switch";
      bar.innerHTML = '<button type="button" data-view="sales">Sales</button><button type="button" data-view="quote">Quote maker</button>';
      bar.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) CBQ.shell.show(b.getAttribute("data-view")); });
      s.parentNode.insertBefore(bar, s);
      CBQ.shell.show(load(VIEW_KEY) || "sales");
    },
  };

  CBQ.mountSales = function (el) {
    el = typeof el === "string" ? document.querySelector(el) : el;
    if (!el || el.__cbs) return el && el.__cbs;
    return (CBQ.sales = el.__cbs = new Sales(el));
  };
  function boot() {
    var el = document.getElementById("corebath-sales");
    if (!el) return;
    CBQ.mountSales(el);
    CBQ.shell.init();
    g.addEventListener("online", function () { if (CBQ.sales) CBQ.sales.flush().then(function () { CBQ.sales.render(); }); });
    // anything still waiting (weak signal, no "online" event) is retried every minute
    setInterval(function () { var s = CBQ.sales; if (s && s.outbox.length && s.signedIn()) s.flush(); }, 60000);
  }
  // after the quote maker, which owns the sheet link
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(boot, 0); }); else setTimeout(boot, 0);
})(window);
