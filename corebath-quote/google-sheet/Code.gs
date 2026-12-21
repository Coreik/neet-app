/**
 * CoreBath quotation - Google Sheet back end (Apps Script web app).
 *
 * GET  ?action=catalog        -> products, add-ons and settings as JSON (read by the quotation tool)
 * POST {action:"saveQuote"}   -> adds or updates a row in "Quotes" and its lines in "Quote Lines"
 * POST {action:"saveRates"}   -> writes prices / settings from the admin tool (needs the admin key)
 *
 * Sales tool (every call needs the team key or the admin key from the Setup tab):
 * POST {action:"salesData"}   -> leads, activity, daily logs, lists and quotes
 * POST {action:"saveLead"}    -> adds a lead (no id) or updates the fields sent (with id)
 * POST {action:"addActivity"} -> logs a call / WhatsApp / visit / note and updates the lead's status and follow-up
 * POST {action:"saveLog"}     -> adds or updates one person's daily log for one date
 * POST {action:"getQuote"}    -> a saved quote's data, to reopen it in the quotation tool
 * POST {action:"deleteLead"}  -> removes a lead (admin key only)
 *
 * Setup (once): Extensions > Apps Script, paste this file, Run > setup (allow access),
 * then Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone. Copy the /exec URL.
 */

var ITEMS = [
  ["ewc", "fixture", "EWC (wall-hung WC)"],
  ["basin", "fixture", "Wash basin"],
  ["basin_mixer", "fixture", "Tall boy basin mixer"],
  ["diverter_trim", "fixture", "Diverter (exposed trim)"],
  ["waste_coupling", "concealed", "Waste coupling"],
  ["bottle_trap", "concealed", "Bottle trap"],
  ["angle_valve", "concealed", "Angle valve"],
  ["health_faucet", "fixture", "Health faucet"],
  ["bath_spout", "fixture", "Bath spout"],
  ["diverter_body", "concealed", "Concealed diverter body"],
  ["hand_shower", "fixture", "Hand shower"],
  ["sliding_rail", "fixture", "Sliding rail"],
  ["flexi_pipe", "concealed", "Shower flexi pipe 1.5m"],
  ["braided_hose", "concealed", "Braided connection hose"],
  ["floor_grating", "fixture", "Floor drain / grating"],
  ["concealed_cistern", "concealed", "Concealed cistern + flush plate"],
  ["stop_cock", "concealed", "Concealed stop cock"]
];
var PKG = { "core essential": "essential", "core signature": "signature", "core luxe": "luxe", essential: "essential", signature: "signature", luxe: "luxe" };

var QUOTE_HEADERS = ["Saved at", "Quote No", "Source", "Client", "Phone", "Email", "Site address", "Package", "Brands",
  "Bathroom size", "A. Fixtures", "B. Concealed", "C. Civil", "D. Plumbing & fixing", "E. Add-ons", "F. Additional",
  "G. Site & project", "Subtotal", "Discount", "GST", "Grand total", "Estimated rates", "Notes", "Quote data (JSON)", "Lead ID", "By"];
var LINE_HEADERS = ["Quote No", "Section", "Item", "Description", "Brand", "SKU", "Qty", "Unit", "Rate", "Amount", "Rate source"];

// ---------- helpers ----------
function sheet_(name) {
  var sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('Tab "' + name + '" not found');
  return sh;
}
function rows_(name) {
  var values = sheet_(name).getDataRange().getValues();
  var head = values.shift().map(function (h) { return String(h).trim(); });
  return values.map(function (r, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = r[j]; });
    return o;
  });
}
function col_(name, header) {
  var head = sheet_(name).getRange(1, 1, 1, sheet_(name).getLastColumn()).getValues()[0];
  var i = head.map(function (h) { return String(h).trim(); }).indexOf(header);
  if (i < 0) throw new Error('Column "' + header + '" not found in ' + name);
  return i + 1;
}
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
function num_(v) { return v === "" || v === null || v === undefined ? null : Number(v); }
function slug_(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); }

// ---------- read ----------
function catalog_() {
  var byLabel = {};
  ITEMS.forEach(function (it) { byLabel[it[2].toLowerCase()] = it; byLabel[it[0]] = it; });
  var products = [], skipped = [], idSheet = sheet_("Products"), idCol = col_("Products", "ID");
  rows_("Products").forEach(function (r) {
    if (!r["Brand"] || !r["Item"]) return;
    var it = byLabel[String(r["Item"]).trim().toLowerCase()];
    var pkg = PKG[String(r["Package"]).trim().toLowerCase()];
    if (!it || !pkg) { skipped.push(r._row); return; }
    var id = String(r["ID"] || "").trim();
    if (!id) { // new row added by hand: give it a permanent ID
      id = slug_(r["Brand"]) + "-" + pkg + "-" + it[0] + "-r" + r._row;
      idSheet.getRange(r._row, idCol).setValue(id);
    }
    var included = r["Included in set"] === true || String(r["Included in set"]).toUpperCase() === "TRUE";
    var price = num_(r["Price (Rs)"]);
    products.push({
      id: id, brand: String(r["Brand"]).trim(), pkg: pkg, key: it[0], role: it[1],
      qty: Number(r["Qty"]) || 1, name: String(r["Product"] || it[2]), sku: r["SKU"] ? String(r["SKU"]) : null,
      price: included || price === null || isNaN(price) ? null : price, included: included,
      basis: r["Price basis"] ? String(r["Price basis"]) : null, link: r["Link"] ? String(r["Link"]) : null,
      notes: r["Notes"] ? String(r["Notes"]) : null
    });
  });
  var addons = rows_("Add-ons").filter(function (r) { return r["Key"] && r["Add-on"]; }).map(function (r) {
    return { key: String(r["Key"]).trim(), name: String(r["Add-on"]), rate: Number(r["Rate (Rs)"]) || 0,
      unit: String(r["Unit"] || "each"), fixing: Number(r["Fixing (Rs)"]) || 0,
      elecPoints: Number(r["Electrical points"]) || 0, angleValves: Number(r["Angle valves"]) || 0 };
  });
  var settings = {};
  rows_("Settings").forEach(function (r) {
    var sec = String(r["Section"]).trim(), key = String(r["Key"]).trim();
    if (!sec || !key || r["Value"] === "") return;
    settings[sec] = settings[sec] || {};
    var v = r["Value"];
    settings[sec][key] = typeof v === "number" || sec === "company" ? v : Number(v);
  });
  var tz = Session.getScriptTimeZone();
  return { ok: true, products: products, addons: addons, settings: settings, skippedRows: skipped,
    updatedAt: Utilities.formatDate(new Date(), tz, "d MMM yyyy, HH:mm") };
}

function doGet(e) {
  try { return json_(catalog_()); } catch (err) { return json_({ ok: false, error: String(err.message || err) }); }
}

// ---------- write ----------
var READ_ONLY = { salesData: 1, getQuote: 1 };
function doPost(e) {
  var lock = LockService.getScriptLock(), body;
  try {
    body = JSON.parse(e.postData.contents);
    // reads don't wait in line behind other people's saves; writes take turns so two saves never collide
    if (!(READ_ONLY[body.action] && SpreadsheetApp.getActive().getSheetByName("Sales Lists"))) lock.waitLock(20000);
    if (body.action === "saveQuote") return json_(saveQuote_(body.quote));
    if (body.action === "saveRates") return json_(saveRates_(body));
    if (SALES_ACTIONS[body.action]) {
      if (!teamOk_(body.key)) throw new Error("Wrong team key");
      return json_(SALES_ACTIONS[body.action](body));
    }
    return json_({ ok: false, error: "Unknown action" });
  } catch (err) {
    return json_({ ok: false, error: String(err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

function saveQuote_(q) {
  if (!q || !q.quoteNo) throw new Error("Missing quote number");
  var sh = sheet_("Quotes"), lines = sheet_("Quote Lines");
  var qhead = sh.getRange(1, 1, 1, QUOTE_HEADERS.length).getValues()[0];
  if (String(qhead[QUOTE_HEADERS.length - 2]).trim() !== "Lead ID") sh.getRange(1, QUOTE_HEADERS.length - 1, 1, 2).setValues([["Lead ID", "By"]]).setFontWeight("bold");
  var c = q.client || {}, t = q.totals || {}, sec = {};
  (q.sections || []).forEach(function (s) { sec[s.id] = s.total; });
  var row = [new Date(), q.quoteNo, q.mode === "admin" ? "CoreBath team" : "Website", c.name || "", "'" + (c.phone || ""), c.email || "",
    c.address || "", q.package || "", q.brands || "", q.size || "", sec.A || 0, sec.B || 0, sec.C || 0, sec.D || 0, sec.E || 0,
    sec.F || 0, sec.G || 0, t.subtotal || 0, t.discount || 0, t.gst || 0, t.grand || 0, q.estimated || 0, c.notes || "",
    JSON.stringify(q.state || {}).slice(0, 49000), q.leadId || "", q.user || ""].map(safe_);

  // same quote number saved again -> update that row and replace its lines
  var nos = sh.getLastRow() > 1 ? sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues().map(function (r) { return String(r[0]); }) : [];
  var at = nos.indexOf(String(q.quoteNo)), updated = at >= 0;
  if (updated) sh.getRange(at + 2, 1, 1, row.length).setValues([row]);
  else sh.appendRow(row);

  if (lines.getLastRow() > 1) {
    var lq = lines.getRange(2, 1, lines.getLastRow() - 1, 1).getValues();
    // delete the old lines in blocks (one call per run of rows, not one per line: much faster on a long sheet)
    for (var i = lq.length - 1; i >= 0; i--) {
      if (String(lq[i][0]) !== String(q.quoteNo)) continue;
      var end = i;
      while (i > 0 && String(lq[i - 1][0]) === String(q.quoteNo)) i--;
      lines.deleteRows(i + 2, end - i + 1);
    }
  }
  var out = (q.lines || []).map(function (l) {
    return [q.quoteNo, l.section, l.item, l.desc, l.brand, l.sku, l.qty, l.unit, l.rate, l.amount, l.source].map(safe_);
  });
  if (out.length) lines.getRange(lines.getLastRow() + 1, 1, out.length, LINE_HEADERS.length).setValues(out);
  var lead = null;
  if (q.mode === "admin") { try { lead = linkQuote_(q); } catch (e) { /* the quote is saved even if the lead can't be updated */ } }
  if (lead && !q.leadId) sh.getRange(updated ? at + 2 : sh.getLastRow(), QUOTE_HEADERS.length - 1).setValue(lead.id);
  return { ok: true, updated: updated, lines: out.length, leadId: lead ? lead.id : null };
}

function saveRates_(body) {
  if (!adminOk_(body.key)) throw new Error("Wrong admin key");
  var prices = 0, settingsCount = 0;

  var ps = sheet_("Products"), idCol = col_("Products", "ID"), priceCol = col_("Products", "Price (Rs)"), basisCol = col_("Products", "Price basis");
  var ids = ps.getRange(2, idCol, Math.max(1, ps.getLastRow() - 1), 1).getValues().map(function (r) { return String(r[0]); });
  var stamp = "Rate book " + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "d MMM yyyy");
  Object.keys(body.rates || {}).forEach(function (id) {
    var i = ids.indexOf(id), v = Number(body.rates[id]);
    if (i < 0 || isNaN(v)) return;
    ps.getRange(i + 2, priceCol).setValue(v);
    ps.getRange(i + 2, basisCol).setValue(stamp);
    prices++;
  });

  var ss = sheet_("Settings"), srows = rows_("Settings"), vCol = col_("Settings", "Value");
  (body.settings || []).forEach(function (s) {
    var r = srows.filter(function (x) { return String(x["Section"]) === s.section && String(x["Key"]) === s.key; })[0];
    if (r) ss.getRange(r._row, vCol).setValue(s.value);
    else ss.appendRow([s.section, s.key, s.value, "Added from the quotation tool"]);
    settingsCount++;
  });

  var as = sheet_("Add-ons"), arows = rows_("Add-ons"), rCol = col_("Add-ons", "Rate (Rs)");
  Object.keys(body.addonRates || {}).forEach(function (k) {
    var r = arows.filter(function (x) { return String(x["Key"]) === k; })[0];
    if (r) { as.getRange(r._row, rCol).setValue(Number(body.addonRates[k])); settingsCount++; }
  });
  return { ok: true, prices: prices, settings: settingsCount };
}

// ---------- sales tool ----------
// Field key used by the app -> column header on the Leads tab. Type: s text, d date, t date+time, n number, p phone (kept as text)
var LEAD_FIELDS = [
  ["id", "ID", "s"], ["date", "Date Received", "d"], ["name", "Customer Name", "s"], ["phone", "Phone / WhatsApp", "p"],
  ["email", "Email", "s"], ["amount", "Quotation Amount (₹)", "n"], ["status", "Status", "s"], ["service", "Service Type", "s"],
  ["req", "Project Requirements", "s"], ["remark", "Remark", "s"], ["temp", "Temperature", "s"], ["source", "Source", "s"],
  ["area", "Area / Location", "s"], ["baths", "Bathrooms", "n"], ["budget", "Budget (₹)", "n"], ["owner", "Assigned To", "s"],
  ["next", "Next Follow-up", "d"], ["last", "Last Contact", "t"], ["lostReason", "Lost Reason", "s"], ["quoteNo", "Latest Quote No", "s"],
  ["createdBy", "Created By", "s"], ["updatedAt", "Updated At", "t"], ["updatedBy", "Updated By", "s"]
];
var ACT_FIELDS = [["time", "Time", "t"], ["leadId", "Lead ID", "s"], ["customer", "Customer", "s"], ["by", "By", "s"], ["type", "Type", "s"],
  ["note", "Note", "s"], ["status", "Status", "s"], ["next", "Next Follow-up", "d"], ["quoteNo", "Quote No", "s"], ["amount", "Amount (₹)", "n"], ["ref", "Ref", "s"]];
var LOG_FIELDS = [["date", "Date", "d"], ["person", "Person", "s"], ["day", "Day", "s"], ["login", "Login time", "s"], ["logout", "Logout time", "s"],
  ["calls", "Calls made", "n"], ["newLeads", "New leads", "n"], ["followups", "Follow-ups done", "n"], ["quotes", "Quotes sent", "n"],
  ["visits", "Site visits", "n"], ["bookings", "Bookings", "n"], ["bookingValue", "Booking value (₹)", "n"], ["notes", "Notes", "s"], ["savedAt", "Saved at", "t"]];
var SALES_LISTS = {
  "Status": ["New", "Contacted", "Requirement taken", "Site visit booked", "Site visit done", "Quote sent", "Negotiation", "Won", "On hold", "Lost"],
  "Temperature": ["Hot", "Warm", "Cold"],
  "Service Type": ["Bathroom Renovation", "New Bathroom", "Bathroom Fittings", "Bathroom Tiles", "Kitchen Renovation", "Full Home Interior", "Interiors", "Construction", "Other"],
  "Source": ["Instagram ad", "Facebook ad", "Google", "Website (corebath.in)", "WhatsApp", "Referral", "Walk-in", "Offline", "Architect / Contractor", "Other"],
  "Lost Reason": ["Budget / price", "No response", "Went with someone else", "Project postponed", "Only enquiring", "Out of service area", "Not our service", "Duplicate", "Other"],
  "Team": ["Iliyas", "Nawaz", "Misbah"],
  "Activity Type": ["Call", "WhatsApp", "Site visit", "Meeting", "Note"],
  "Day": ["Working", "OFF", "Leave", "Half day"],
  "WhatsApp Templates": [
    "Intro | Hi {name}, this is {me} from CoreBath (corebath.in). Thank you for your enquiry about your bathroom. When is a good time to talk?",
    "Site visit | Hi {name}, confirming our site visit for your bathroom. Please share your location pin. - {me}, CoreBath",
    "Quote follow-up | Hi {name}, did you get a chance to look at the CoreBath estimate? Happy to explain any item or adjust it to your budget. - {me}",
    "No answer | Hi {name}, I tried calling you about your bathroom enquiry. Please let me know a good time to call. - {me}, CoreBath"
  ]
};
var EARLY_STAGES = ["", "New", "Contacted", "Requirement taken", "Site visit booked", "Site visit done"];

function tz_() { return SpreadsheetApp.getActive().getSpreadsheetTimeZone(); }
function setupValue_(label) {
  var sh = SpreadsheetApp.getActive().getSheetByName("Setup");
  if (!sh) return "";
  var v = sh.getRange(1, 1, Math.max(1, sh.getLastRow()), 2).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim().toLowerCase() === label.toLowerCase()) return String(v[i][1]).trim();
  return "";
}
function adminOk_(key) {
  var k = setupValue_("Admin key") || PropertiesService.getScriptProperties().getProperty("ADMIN_KEY");
  return !!k && String(key || "").trim() === k;
}
function teamOk_(key) {
  var t = setupValue_("Team key");
  return adminOk_(key) || (!!t && String(key || "").trim() === t);
}
function phone10_(s) { var d = String(s || "").replace(/\D/g, ""); return d.length >= 10 ? d.slice(-10) : d; }

// dates: the app works with "yyyy-MM-dd" (and "yyyy-MM-dd HH:mm"); the sheet holds real dates
var MON_ = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function iso_(v, withTime) {
  if (v === "" || v === null || v === undefined) return "";
  if (v instanceof Date) return Utilities.formatDate(v, tz_(), withTime ? "yyyy-MM-dd HH:mm" : "yyyy-MM-dd");
  var s = String(v).trim(), m;
  if ((m = s.match(/^(\d{4})-(\d{2})-(\d{2})/))) return withTime ? s.slice(0, 16) : s.slice(0, 10);
  if ((m = s.match(/^(\d{1,2})-([A-Za-z]{3})-(\d{4})/)) && MON_[m[2].toLowerCase()]) return m[3] + "-" + pad_(MON_[m[2].toLowerCase()]) + "-" + pad_(m[1]);
  if ((m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{2,4})/))) {
    var a = +m[1], b = +m[2], y = +m[3]; if (y < 100) y += 2000;
    var d = b > 12 ? b : a, mo = b > 12 ? a : b; // day first, as typed in India
    return y + "-" + pad_(mo) + "-" + pad_(d);
  }
  return s;
}
function pad_(n) { return (n < 10 ? "0" : "") + n; }
// Sheets reads text that starts with = + - @ as a formula ("-ve response" shows #ERROR!), so such text is stored with a leading '
function safe_(v) { return typeof v === "string" && /^[=+\-@]/.test(v) ? "'" + v : v; }
function money_(v) { // "2,50,000" -> 250000, "2.5L" / "2.5 lakh" -> 250000, "1.2 Cr" -> 12000000
  var s = String(v).toLowerCase().replace(/[,\s\u20b9]|rs\.?/g, ""), m = /^(-?\d*\.?\d+)(l|lac|lakh|lakhs|k|cr|crore|crores)?$/.exec(s);
  if (!m) return null;
  var mult = { l: 1e5, lac: 1e5, lakh: 1e5, lakhs: 1e5, k: 1e3, cr: 1e7, crore: 1e7, crores: 1e7 }[m[2]] || 1;
  return Math.round(Number(m[1]) * mult * 100) / 100;
}
function toCell_(type, v) {
  if (v === null || v === undefined || v === "") return "";
  if (type === "n") { var n = money_(v); return n === null ? safe_(String(v)) : n; }
  if (type === "p") return "'" + String(v).trim();
  if (type === "d" && /^\d{4}-\d{2}-\d{2}$/.test(String(v))) return Utilities.parseDate(v + " 12:00", tz_(), "yyyy-MM-dd HH:mm");
  if (type === "t" && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(String(v))) return Utilities.parseDate(v, tz_(), "yyyy-MM-dd HH:mm");
  return v;
}
function fromCell_(type, v) {
  if (type === "d") return iso_(v, false);
  if (type === "t") return iso_(v, true);
  if (type === "n") return v === "" || v === null ? "" : (typeof v === "number" ? v : String(v));
  return v === null || v === undefined ? "" : String(v).trim();
}

// creates a tab with headers (and formats) if it is missing; adds missing columns at the end
function salesTab_(name, fields) {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, fields.length).setValues([fields.map(function (f) { return f[1]; })]).setFontWeight("bold").setBackground("#0e4c52").setFontColor("#ffffff");
    sh.setFrozenRows(1);
    fields.forEach(function (f, i) {
      var col = sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1);
      if (f[2] === "p") col.setNumberFormat("@");
      if (f[2] === "d") col.setNumberFormat("dd-MMM-yyyy");
      if (f[2] === "t") col.setNumberFormat("dd-MMM-yyyy HH:mm");
    });
  }
  var head = sh.getRange(1, 1, 1, Math.max(1, sh.getLastColumn())).getValues()[0].map(function (h) { return String(h).trim(); });
  fields.forEach(function (f) {
    if (head.indexOf(f[1]) >= 0) return;
    head.push(f[1]); sh.getRange(1, head.length).setValue(f[1]).setFontWeight("bold");
    var col = sh.getRange(2, head.length, sh.getMaxRows() - 1, 1);
    if (f[2] === "p") col.setNumberFormat("@");                // phone numbers stay text
    if (f[2] === "d") col.setNumberFormat("dd-MMM-yyyy");
    if (f[2] === "t") col.setNumberFormat("dd-MMM-yyyy HH:mm");
  });
  return { sh: sh, head: head };
}
function readTab_(name, fields) {
  var t = salesTab_(name, fields), sh = t.sh, n = sh.getLastRow() - 1;
  if (n < 1) return { t: t, rows: [] };
  var v = sh.getRange(2, 1, n, t.head.length).getValues(), rows = [];
  v.forEach(function (r, i) {
    if (!r.some(function (x) { return x !== "" && x !== null; })) return;
    var o = { row: i + 2 };
    fields.forEach(function (f) { var c = t.head.indexOf(f[1]); o[f[0]] = c < 0 ? "" : fromCell_(f[2], r[c]); });
    rows.push(o);
  });
  return { t: t, rows: rows };
}
function writeRow_(t, fields, row, obj, onlyKeys) {
  // onlyKeys: write just these fields (a partial update); otherwise the whole row
  var cells = row ? t.sh.getRange(row, 1, 1, t.head.length).getValues()[0] : t.head.map(function () { return ""; });
  fields.forEach(function (f) {
    if (onlyKeys && onlyKeys.indexOf(f[0]) < 0) return;
    if (!(f[0] in obj)) return;
    cells[t.head.indexOf(f[1])] = toCell_(f[2], obj[f[0]]);
  });
  cells = cells.map(safe_); // also re-protects text read back from the row
  if (row) t.sh.getRange(row, 1, 1, cells.length).setValues([cells]);
  else { t.sh.appendRow(cells); row = t.sh.getLastRow(); }
  return row;
}
function lists_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName("Sales Lists");
  if (!sh) {
    sh = ss.insertSheet("Sales Lists");
    var names = Object.keys(SALES_LISTS), max = 0;
    names.forEach(function (k) { max = Math.max(max, SALES_LISTS[k].length); });
    var grid = [names];
    for (var i = 0; i < max; i++) grid.push(names.map(function (k) { return SALES_LISTS[k][i] || ""; }));
    sh.getRange(1, 1, grid.length, names.length).setValues(grid);
    sh.getRange(1, 1, 1, names.length).setFontWeight("bold").setBackground("#0e4c52").setFontColor("#ffffff");
    sh.setFrozenRows(1);
  }
  var v = sh.getDataRange().getValues(), out = {};
  v[0].forEach(function (h, c) {
    h = String(h).trim(); if (!h) return;
    out[h] = v.slice(1).map(function (r) { return String(r[c]).trim(); }).filter(String);
  });
  Object.keys(SALES_LISTS).forEach(function (k) { if (!out[k] || !out[k].length) out[k] = SALES_LISTS[k]; });
  return out;
}
function nowIso_() { return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd HH:mm"); }
function todayIso_() { return Utilities.formatDate(new Date(), tz_(), "yyyy-MM-dd"); }
function findLead_(L, id) { return L.rows.filter(function (r) { return String(r.id) === String(id); })[0]; }
function nextLeadId_(rows) {
  var max = 0;
  rows.forEach(function (r) { var m = String(r.id).match(/^B(\d+)$/); if (m) max = Math.max(max, +m[1]); });
  return "B" + ("0000" + (max + 1)).slice(-4);
}

function salesData_(body) {
  var L = readTab_("Leads", LEAD_FIELDS), A = readTab_("Lead Activity", ACT_FIELDS), D = readTab_("Daily Log", LOG_FIELDS);
  var quotes = [];
  var qs = SpreadsheetApp.getActive().getSheetByName("Quotes");
  if (qs && qs.getLastRow() > 1) {
    var head = qs.getRange(1, 1, 1, qs.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
    var c = function (h) { return head.indexOf(h); };
    qs.getRange(2, 1, qs.getLastRow() - 1, head.length).getValues().forEach(function (r) {
      if (!r[c("Quote No")]) return;
      quotes.push({ no: String(r[c("Quote No")]), at: iso_(r[c("Saved at")], true), client: String(r[c("Client")] || ""), phone: String(r[c("Phone")] || ""),
        total: Number(r[c("Grand total")]) || 0, pkg: String(r[c("Package")] || ""), leadId: c("Lead ID") >= 0 ? String(r[c("Lead ID")] || "") : "",
        by: c("By") >= 0 ? String(r[c("By")] || "") : "" });
    });
  }
  var since = new Date(); since.setDate(since.getDate() - (Number(body.logDays) || 120));
  var sinceIso = Utilities.formatDate(since, tz_(), "yyyy-MM-dd");
  // send only filled fields: about a third of the size, which matters on mobile data
  var slim = function (rows, keep) {
    return rows.map(function (r) {
      var o = {};
      Object.keys(r).forEach(function (k) { if (k !== "row" && r[k] !== "" && r[k] !== null && r[k] !== undefined && (!keep || keep.indexOf(k) >= 0)) o[k] = r[k]; });
      return o;
    });
  };
  quotes.forEach(function (q) { if (q.pkg.length > 90) q.pkg = q.pkg.slice(0, 87) + "..."; });
  return { ok: true, today: todayIso_(), now: nowIso_(), leads: slim(L.rows),
    activity: slim(A.rows.slice(-(Number(body.activityRows) || 4000)), ["time", "leadId", "by", "type", "note", "status", "next", "quoteNo", "amount"]),
    logs: slim(D.rows.filter(function (r) { return r.date >= sinceIso; })), quotes: slim(quotes), lists: lists_(),
    admin: adminOk_(body.key) };
}

function saveLead_(body) {
  var lead = body.lead || {}, by = String(body.user || "").trim() || "Team";
  var L = readTab_("Leads", LEAD_FIELDS), now = nowIso_();
  if (!lead.id) {
    if (!lead.name && !lead.phone) throw new Error("Enter a name or phone number");
    var p = phone10_(lead.phone);
    var dup = p.length === 10 ? L.rows.filter(function (r) { return phone10_(r.phone) === p; }) : [];
    if (dup.length && !body.allowDuplicate) return { ok: false, duplicate: dup.map(function (r) { return { id: r.id, name: r.name, status: r.status }; }) };
    lead.id = nextLeadId_(L.rows);
    lead.date = lead.date || todayIso_();
    lead.status = lead.status || "New";
    lead.createdBy = by; lead.updatedAt = now; lead.updatedBy = by;
    var row = writeRow_(L.t, LEAD_FIELDS, null, lead);
    addAct_({ leadId: lead.id, customer: lead.name, by: by, type: "Created", note: lead.remark || "New lead" + (lead.source ? " from " + lead.source : ""), status: lead.status, next: lead.next || "" });
    lead.row = row;
    return { ok: true, lead: readLeadRow_(L.t, row), created: true };
  }
  var cur = findLead_(L, lead.id);
  if (!cur) throw new Error("Lead " + lead.id + " not found (it may have been deleted)");
  var keys = Object.keys(lead).filter(function (k) { return k !== "id" && k !== "row" && k !== "createdBy"; });
  lead.updatedAt = now; lead.updatedBy = by; keys.push("updatedAt", "updatedBy");
  writeRow_(L.t, LEAD_FIELDS, cur.row, lead, keys);
  if (lead.status && lead.status !== cur.status) addAct_({ leadId: cur.id, customer: lead.name || cur.name, by: by, type: "Status change", note: (cur.status || "-") + " \u2192 " + lead.status + (lead.lostReason ? " (" + lead.lostReason + ")" : ""), status: lead.status });
  return { ok: true, lead: readLeadRow_(L.t, cur.row) };
}
function readLeadRow_(t, row) {
  var r = t.sh.getRange(row, 1, 1, t.head.length).getValues()[0], o = { row: row };
  LEAD_FIELDS.forEach(function (f) { var c = t.head.indexOf(f[1]); o[f[0]] = c < 0 ? "" : fromCell_(f[2], r[c]); });
  return o;
}
function addAct_(a) {
  var A = salesTab_("Lead Activity", ACT_FIELDS);
  a.time = a.time || nowIso_();
  writeRow_(A, ACT_FIELDS, null, a);
}

var CONTACT_TYPES = ["Call", "WhatsApp", "Site visit", "Meeting", "Quote sent"];
function addActivity_(body) {
  var a = body.activity || {}, by = String(body.user || "").trim() || "Team";
  if (!a.leadId) throw new Error("Missing lead");
  if (a.ref) { // a retry of an entry that was already saved (the phone lost signal before the answer came back)
    var At = salesTab_("Lead Activity", ACT_FIELDS), rc = At.head.indexOf("Ref") + 1, last = At.sh.getLastRow();
    if (rc > 0 && last > 1) {
      var from = Math.max(2, last - 499), refs = At.sh.getRange(from, rc, last - from + 1, 1).getValues();
      if (refs.some(function (r) { return String(r[0]) === String(a.ref); })) return { ok: true, duplicate: true };
    }
  }
  var L = readTab_("Leads", LEAD_FIELDS), cur = findLead_(L, a.leadId);
  if (!cur) throw new Error("Lead " + a.leadId + " not found");
  var now = nowIso_(), upd = { updatedAt: now, updatedBy: by }, keys = ["updatedAt", "updatedBy"];
  if (a.note) { upd.remark = a.note; keys.push("remark"); }
  if (CONTACT_TYPES.indexOf(a.type) >= 0) { upd.last = now; keys.push("last"); }
  if ("next" in a) { upd.next = a.next || ""; keys.push("next"); }
  if (a.status && a.status !== cur.status) { upd.status = a.status; keys.push("status"); }
  if (a.temp) { upd.temp = a.temp; keys.push("temp"); }
  if (a.lostReason) { upd.lostReason = a.lostReason; keys.push("lostReason"); }
  if (!cur.owner && body.claim) { upd.owner = by; keys.push("owner"); }
  writeRow_(L.t, LEAD_FIELDS, cur.row, upd, keys);
  var parts = [];
  if (a.note) parts.push(a.note);
  if (upd.status) parts.push("Status: " + (cur.status || "-") + " \u2192 " + upd.status + (a.lostReason ? " (" + a.lostReason + ")" : ""));
  if (a.temp && a.temp !== cur.temp) parts.push("Temperature: " + a.temp);
  var act = { time: now, leadId: cur.id, customer: cur.name, by: by, type: a.type || "Note", note: parts.join(" | "), status: upd.status || cur.status, next: a.next || "", ref: a.ref || "" };
  addAct_(act);
  return { ok: true, lead: readLeadRow_(L.t, cur.row), activity: act };
}

function saveLog_(body) {
  var g = body.log || {};
  g.person = String(g.person || body.user || "").trim();
  if (!g.date || !g.person) throw new Error("Pick a date and a person");
  var D = readTab_("Daily Log", LOG_FIELDS);
  var cur = D.rows.filter(function (r) { return r.date === g.date && r.person.toLowerCase() === g.person.toLowerCase(); })[0];
  g.savedAt = nowIso_();
  writeRow_(D.t, LOG_FIELDS, cur ? cur.row : null, g);
  return { ok: true, updated: !!cur };
}

function getQuote_(body) {
  var qs = sheet_("Quotes"), head = qs.getRange(1, 1, 1, qs.getLastColumn()).getValues()[0].map(function (h) { return String(h).trim(); });
  var nc = head.indexOf("Quote No"), jc = head.indexOf("Quote data (JSON)");
  var v = qs.getRange(2, 1, Math.max(1, qs.getLastRow() - 1), head.length).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][nc]) === String(body.quoteNo)) {
    try { return { ok: true, state: JSON.parse(v[i][jc]) }; } catch (e) { throw new Error("This quote is too large to reopen from the sheet"); }
  }
  throw new Error("Quote " + body.quoteNo + " not found");
}

function deleteLead_(body) {
  if (!adminOk_(body.adminKey || body.key)) throw new Error("Only the admin key can delete leads");
  var L = readTab_("Leads", LEAD_FIELDS), cur = findLead_(L, body.id);
  if (!cur) return { ok: true, missing: true };
  L.t.sh.deleteRow(cur.row);
  addAct_({ leadId: cur.id, customer: cur.name, by: String(body.user || "Admin"), type: "Deleted", note: "Lead deleted (" + (cur.name || cur.phone) + ")" });
  return { ok: true };
}

// a quote saved from the team tool updates its lead: found by lead ID, else by phone number
function linkQuote_(q) {
  var L = readTab_("Leads", LEAD_FIELDS), c = q.client || {}, cur = q.leadId ? findLead_(L, q.leadId) : null;
  if (!cur) {
    var p = phone10_(c.phone);
    if (p.length !== 10) return null;
    var hits = L.rows.filter(function (r) { return phone10_(r.phone) === p; });
    cur = hits.sort(function (a, b) { return String(b.date).localeCompare(String(a.date)); })[0];
  }
  if (!cur) return null;
  var total = Math.round((q.totals || {}).grand || 0), by = String(q.user || "").trim() || "Team";
  if (String(cur.quoteNo) === String(q.quoteNo) && Number(cur.amount) === total) return cur; // already recorded
  var upd = { amount: total, quoteNo: q.quoteNo, last: nowIso_(), updatedAt: nowIso_(), updatedBy: by }, keys = ["amount", "quoteNo", "last", "updatedAt", "updatedBy"];
  if (EARLY_STAGES.indexOf(String(cur.status || "")) >= 0) { upd.status = "Quote sent"; keys.push("status"); }
  if (!cur.name && c.name) { upd.name = c.name; keys.push("name"); }
  writeRow_(L.t, LEAD_FIELDS, cur.row, upd, keys);
  addAct_({ leadId: cur.id, customer: cur.name || c.name, by: by, type: "Quote sent", note: "Quote " + q.quoteNo + " \u20B9" + total.toLocaleString("en-IN") + (q.package ? " (" + String(q.package).slice(0, 120) + ")" : ""),
    status: upd.status || cur.status, quoteNo: q.quoteNo, amount: total });
  return cur;
}

var SALES_ACTIONS = { salesData: salesData_, saveLead: saveLead_, addActivity: addActivity_, saveLog: saveLog_, getQuote: getQuote_, deleteLead: deleteLead_ };

// ---------- one-time setup ----------
function setup() {
  var props = PropertiesService.getScriptProperties();
  var key = setupValue_("Admin key") || props.getProperty("ADMIN_KEY");
  if (!key) {
    key = Utilities.getUuid().slice(0, 8);
    props.setProperty("ADMIN_KEY", key);
  }
  var setupTab = SpreadsheetApp.getActive().getSheetByName("Setup");
  if (setupTab) setupTab.getRange("B3").setValue(key);
  if (!setupValue_("Team key") && setupTab) {
    var r = setupTab.getLastRow() + 2;
    setupTab.getRange(r, 1, 1, 2).setValues([["Team key", Utilities.getUuid().slice(0, 6)]]);
  }
  salesTab_("Leads", LEAD_FIELDS); salesTab_("Lead Activity", ACT_FIELDS); salesTab_("Daily Log", LOG_FIELDS); lists_();
  catalog_(); // fills IDs for any new rows and checks the tabs
  SpreadsheetApp.getActive().toast("Admin key: " + key + " (also written on the Setup tab)", "CoreBath", 10);
}
