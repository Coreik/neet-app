/*
 * A small in-memory stand-in for the Apps Script services Code.gs uses (SpreadsheetApp, Utilities, ...),
 * so the sheet back end can be tested locally:  const gas = require("./gas-mock.cjs").load(seed)
 * seed: { "Tab name": [[header...], [row...], ...] }   Dates may be Date objects.
 * Also runnable as a local web app for UI tests:  node tools/gas-mock.cjs <port> [seed.json]
 */
const fs = require("fs"), path = require("path"), vm = require("vm"), crypto = require("crypto");
const TZ = "Asia/Kolkata", TZ_MS = 5.5 * 3600 * 1000;

function a1(ref) { // "B3" -> [row, col]
  const m = /^([A-Z]+)(\d+)$/.exec(ref); let c = 0;
  for (const ch of m[1]) c = c * 26 + ch.charCodeAt(0) - 64;
  return [+m[2], c];
}
function parts(d) { // wall-clock parts in IST
  const t = new Date(d.getTime() + TZ_MS);
  return { y: t.getUTCFullYear(), M: t.getUTCMonth() + 1, d: t.getUTCDate(), H: t.getUTCHours(), m: t.getUTCMinutes(), s: t.getUTCSeconds() };
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const p2 = (n) => String(n).padStart(2, "0");
function formatDate(d, tz, fmt) {
  const p = parts(d);
  return fmt.replace(/yyyy|MMM|MM|dd|d|HH|mm|ss/g, (k) => ({ yyyy: p.y, MMM: MON[p.M - 1], MM: p2(p.M), dd: p2(p.d), d: p.d, HH: p2(p.H), mm: p2(p.m), ss: p2(p.s) }[k]));
}
function parseDate(s, tz, fmt) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(s);
  if (!m || fmt !== "yyyy-MM-dd HH:mm") throw new Error("mock parseDate: unsupported " + s + " / " + fmt);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - TZ_MS);
}

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() {
    const out = [];
    for (let i = 0; i < this.nr; i++) {
      const row = this.sh.data[this.r - 1 + i] || [];
      out.push(Array.from({ length: this.nc }, (_, j) => { const v = row[this.c - 1 + j]; return v === undefined || v === null ? "" : v; }));
    }
    return out;
  }
  setValues(v) {
    v.forEach((row, i) => row.forEach((x, j) => this.sh.put(this.r + i, this.c + j, x)));
    return this;
  }
  setValue(x) { this.sh.put(this.r, this.c, x); return this; }
  setNumberFormat() { return this; } setFontWeight() { return this; } setBackground() { return this; } setFontColor() { return this; }
}
class Sheet {
  constructor(name, data) { this.name = name; this.data = (data || []).map((r) => r.slice()); }
  getName() { return this.name; }
  put(r, c, x) {
    if (typeof x === "string" && x[0] === "'") x = x.slice(1); // like Sheets: a leading apostrophe keeps text
    else if (typeof x === "string" && /^[=+\-@]/.test(x)) x = "#ERROR!"; // like Sheets: unprotected text that looks like a formula breaks
    while (this.data.length < r) this.data.push([]);
    const row = this.data[r - 1]; while (row.length < c) row.push("");
    row[c - 1] = x;
  }
  getLastRow() { for (let i = this.data.length; i > 0; i--) if (this.data[i - 1].some((x) => x !== "" && x !== null && x !== undefined)) return i; return 0; }
  getLastColumn() { let m = 0; this.data.forEach((r) => r.forEach((x, j) => { if (x !== "" && x !== null && x !== undefined) m = Math.max(m, j + 1); })); return m; }
  getMaxRows() { return Math.max(1000, this.data.length); }
  getRange(r, c, nr, nc) { if (typeof r === "string") { const [rr, cc] = a1(r); return new Range(this, rr, cc, 1, 1); } return new Range(this, r, c, nr || 1, nc || 1); }
  getDataRange() { return new Range(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
  appendRow(v) { const r = this.getLastRow() + 1; v.forEach((x, j) => this.put(r, j + 1, x)); return this; }
  deleteRow(r) { this.data.splice(r - 1, 1); this.deletes = (this.deletes || 0) + 1; }
  deleteRows(r, n) { this.data.splice(r - 1, n); this.deletes = (this.deletes || 0) + 1; }
  setFrozenRows() { return this; }
}
function load(seed, opts) {
  opts = opts || {};
  const sheets = {};
  Object.keys(seed || {}).forEach((k) => { sheets[k] = new Sheet(k, seed[k]); });
  const props = {};
  const ss = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => (sheets[n] = new Sheet(n, [])),
    getSpreadsheetTimeZone: () => TZ,
    toast: () => {},
  };
  const ctx = {
    SpreadsheetApp: { getActive: () => ss },
    Utilities: { formatDate, parseDate, getUuid: () => crypto.randomUUID() },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null, setProperty: (k, v) => { props[k] = v; } }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    ContentService: { MimeType: { JSON: "json" }, createTextOutput: (s) => ({ s, setMimeType() { return this; }, getContent() { return s; } }) },
    Session: { getScriptTimeZone: () => TZ },
    console, Date, JSON, Math, Number, String, Object, Array, RegExp, Error, isNaN,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(opts.code || path.join(__dirname, "..", "google-sheet", "Code.gs"), "utf8"), ctx);
  return {
    ctx, sheets, props,
    post: (body) => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) } }).getContent()),
    get: () => JSON.parse(ctx.doGet({ parameter: {} }).getContent()),
  };
}
module.exports = { load, formatDate, parseDate };

if (require.main === module) { // local web app for UI tests
  const http = require("http"), port = +process.argv[2] || 8787;
  const seed = process.argv[3] ? JSON.parse(fs.readFileSync(process.argv[3], "utf8"), (k, v) => (typeof v === "string" && /^@date:/.test(v) ? new Date(v.slice(6)) : v)) : {};
  const gas = load(seed);
  http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      const h = { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" };
      try {
        const out = req.method === "POST" ? gas.ctx.doPost({ postData: { contents: body } }).getContent() : gas.ctx.doGet({ parameter: {} }).getContent();
        res.writeHead(200, h); res.end(out);
      } catch (e) { res.writeHead(500, h); res.end(JSON.stringify({ ok: false, error: String(e) })); }
    });
  }).listen(port, () => console.log("mock Apps Script on http://localhost:" + port));
}
