/* Stress and abuse tests for the sales back end (google-sheet/Code.gs) on tools/gas-mock.cjs. Synthetic data only.
 *   node tools/stress_sales.cjs
 * Covers: awkward text (formula-like, HTML, emoji, very long), amounts in lakh/crore, retries, two people at once,
 * a year of data (3,000 leads, 20,000 activity rows, 1,500 quotes), re-saving a long quote, odd lead IDs, deleted leads. */
const assert = require("assert");
const { load } = require("./gas-mock.cjs");

const LH = ["ID", "Date Received", "Customer Name", "Phone / WhatsApp", "Email", "Quotation Amount (₹)", "Status", "Service Type", "Project Requirements", "Remark"];
const QH = ["Saved at", "Quote No", "Source", "Client", "Phone", "Email", "Site address", "Package", "Brands", "Bathroom size", "A. Fixtures", "B. Concealed", "C. Civil",
  "D. Plumbing & fixing", "E. Add-ons", "F. Additional", "G. Site & project", "Subtotal", "Discount", "GST", "Grand total", "Estimated rates", "Notes", "Quote data (JSON)", "Lead ID", "By"];
const base = () => ({
  Setup: [["CoreBath quotation data"], [""], ["Admin key", "adm123"], ["Web app URL", "x"], [], ["Team key", "team42"]],
  Products: [["Brand", "Package", "Item", "Product", "SKU", "Qty", "Price (Rs)", "Included in set", "Price basis", "Link", "Notes", "ID"]],
  "Add-ons": [["Key", "Add-on", "Rate (Rs)", "Unit", "Fixing (Rs)", "Electrical points", "Angle valves"]],
  Settings: [["Section", "Key", "Value", "Notes"]],
  Quotes: [QH],
  "Quote Lines": [["Quote No", "Section", "Item", "Description", "Brand", "SKU", "Qty", "Unit", "Rate", "Amount", "Rate source"]],
  Leads: [LH, ["Singange", "03-Nov-2026", "Odd ID", "9800000009", "", "", "New", "", "", ""], ["CS-0171", "", "Odd ID 2", "", "", "", "New", "", "", ""],
    ["BK0001-2", "", "Odd ID 3", "", "", "", "New", "", "", ""], ["B0158", "", "Last B", "", "", "", "New", "", "", ""]],
});
const T = "team42";
const ok = (r, what) => { assert.ok(r && r.ok, what + ": " + JSON.stringify(r).slice(0, 300)); return r; };
const results = [];
const step = (name, fn) => { const t = Date.now(); fn(); results.push([name, Date.now() - t]); };

// ---------- 1. awkward text ----------
step("awkward text", () => {
  const g = load(base());
  const nasty = {
    name: "=HYPERLINK(\"http://x\",\"click\")", phone: "+91 98450 12345", email: "a@b.c", area: "-ve area",
    req: "<img src=x onerror=alert(1)> 2 bathrooms 🚿", remark: "+ call after 6", budget: "2.5L", amount: "₹ 1.2 Cr", baths: "two",
  };
  let r = ok(g.post({ action: "saveLead", key: T, user: "Iliyas", lead: nasty }), "save nasty lead");
  const id = r.lead.id;
  assert.strictEqual(id, "B0159", "next ID after B0158 ignores odd IDs");
  const row = g.sheets.Leads.data.find((x) => x[0] === id), head = g.sheets.Leads.data[0];
  const cell = (h) => row[head.indexOf(h)];
  assert.ok(!row.includes("#ERROR!"), "no cell turned into a formula: " + JSON.stringify(row));
  assert.strictEqual(cell("Customer Name"), nasty.name);
  assert.strictEqual(cell("Remark"), nasty.remark);
  assert.strictEqual(cell("Budget (₹)"), 250000, "2.5L = 2,50,000");
  assert.strictEqual(cell("Quotation Amount (₹)"), 12000000, "1.2 Cr");
  assert.strictEqual(cell("Bathrooms"), "two", "non-numbers kept as typed");
  // a partial update writes the whole row back: the formula-like text must stay protected
  ok(g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: id, type: "Call", note: "-ve response, try later", next: "2026-12-30", ref: "x1" } }), "activity");
  ok(g.post({ action: "saveLead", key: T, user: "Iliyas", lead: { id, temp: "Cold" } }), "partial update");
  const row2 = g.sheets.Leads.data.find((x) => x[0] === id);
  assert.ok(!row2.includes("#ERROR!"), "row still clean after updates: " + JSON.stringify(row2));
  assert.ok(!g.sheets["Lead Activity"].data.some((x) => x.includes("#ERROR!")), "activity clean");
  const d = ok(g.post({ action: "salesData", key: T }), "read back");
  const l = d.leads.find((x) => x.id === id);
  assert.strictEqual(l.req, nasty.req, "HTML stored as plain text (the app escapes it when showing)");
  assert.strictEqual(l.remark, "-ve response, try later");
  // amount forms
  [["2,50,000", 250000], ["250000", 250000], ["2.5 lakh", 250000], ["75k", 75000], ["Rs. 90,000", 90000], ["1 crore", 1e7]].forEach(([v, want]) => {
    ok(g.post({ action: "saveLead", key: T, lead: { id, amount: v } }), "amount " + v);
    const rr = g.sheets.Leads.data.find((x) => x[0] === id);
    assert.strictEqual(rr[head.indexOf("Quotation Amount (₹)")], want, v);
  });
  // a very long remark
  const long = "x".repeat(20000);
  ok(g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: id, type: "Note", note: long, ref: "x2" } }), "long note");
});

// ---------- 2. retries and two people at once ----------
step("retries and races", () => {
  const g = load(base());
  const lead = ok(g.post({ action: "saveLead", key: T, user: "Nawaz", lead: { name: "Race", phone: "9811111111" } }), "create").lead;
  // the phone loses signal after sending: the app retries with the same ref
  for (let i = 0; i < 3; i++) ok(g.post({ action: "addActivity", key: T, user: "Nawaz", activity: { leadId: lead.id, type: "Call", note: "retry", ref: "same" } }), "retry");
  const n = g.sheets["Lead Activity"].data.filter((x) => x[5] === "retry").length;
  assert.strictEqual(n, 1, "a retried call is saved once");
  // two people add the same new customer within seconds (requests are queued by the script lock)
  const a = g.post({ action: "saveLead", key: T, user: "Iliyas", lead: { name: "Dup", phone: "98222 22222" } });
  const b = g.post({ action: "saveLead", key: T, user: "Misbah", lead: { name: "Dup", phone: "+91-9822222222" } });
  assert.ok(a.ok && !b.ok && b.duplicate && b.duplicate[0].id === a.lead.id, "second add of the same phone is stopped");
  // two people update different fields of the same lead: neither overwrites the other
  ok(g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: lead.id, type: "Call", note: "from Iliyas", next: "2026-12-28", ref: "r1" } }), "i");
  ok(g.post({ action: "saveLead", key: T, user: "Misbah", lead: { id: lead.id, area: "Jayanagar" } }), "m");
  const d = ok(g.post({ action: "salesData", key: T }), "read");
  const l = d.leads.find((x) => x.id === lead.id);
  assert.strictEqual(l.remark, "from Iliyas"); assert.strictEqual(l.next, "2026-12-28"); assert.strictEqual(l.area, "Jayanagar");
  // a lead deleted while someone else had it open
  ok(g.post({ action: "deleteLead", key: "adm123", id: lead.id }), "delete");
  const late = g.post({ action: "addActivity", key: T, user: "Nawaz", activity: { leadId: lead.id, type: "Call", note: "late", ref: "r9" } });
  assert.ok(!late.ok && /not found/.test(late.error), "late update on a deleted lead is refused, not written to another row");
  assert.ok(!g.post({ action: "deleteLead", key: T, id: a.lead.id }).ok, "team key cannot delete");
  assert.ok(!g.post({ action: "addActivity", key: "guess", activity: { leadId: a.lead.id } }).ok, "wrong key refused");
});

// ---------- 3. a year of data ----------
let size = {};
step("year of data: build", () => {
  const s = base(), day = (i) => new Date(Date.UTC(2026, 0, 1 + (i % 360), 6, 30));
  for (let i = 1; i <= 3000; i++) s.Leads.push(["B" + String(i + 1000).padStart(4, "0"), day(i), "Customer " + i, String(9000000000 + i), "", i % 5 ? "" : 150000 + i, ["New", "Contacted", "Quote sent", "Won", "Lost"][i % 5], "Bathroom Renovation", "2 bathrooms", "remark " + i]);
  const A = [["Time", "Lead ID", "Customer", "By", "Type", "Note", "Status", "Next Follow-up", "Quote No", "Amount (₹)", "Ref"]];
  for (let i = 0; i < 20000; i++) A.push([day(i), "B" + String((i % 3000) + 1001).padStart(4, "0"), "Customer", ["Iliyas", "Nawaz", "Misbah"][i % 3], "Call", "called about the bathroom " + i, "Contacted", "", "", "", "ref" + i]);
  s["Lead Activity"] = A;
  for (let i = 0; i < 1500; i++) s.Quotes.push([day(i), "CB-Q" + i, "CoreBath team", "Customer " + i, String(9000000000 + i), "", "", "Signature", "Jaquar x1", "8 x 5", 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 220000, 0, "", "{}", "", ""]);
  size.g = load(s);
});
step("year of data: salesData (open the app)", () => {
  const d = ok(size.g.post({ action: "salesData", key: T }), "salesData");
  size.kb = Math.round(JSON.stringify(d).length / 1024);
  size.leads = d.leads.length; size.acts = d.activity.length; size.quotes = d.quotes.length;
});
step("year of data: log a call", () => { ok(size.g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: "B2500", type: "Call", note: "x", ref: "new1" } }), "call"); });
step("year of data: add a lead", () => { ok(size.g.post({ action: "saveLead", key: T, user: "Iliyas", lead: { name: "New", phone: "9700000001" } }), "lead"); });

// ---------- 4. re-saving a long quote ----------
step("re-save a 3-bathroom quote 5 times", () => {
  const g = load(base());
  const lines = Array.from({ length: 180 }, (_, i) => ({ section: "A", item: "Item " + i, desc: i === 0 ? "-12 mm offset" : "Fitting " + i, qty: 1, rate: 1000, amount: 1000 }));
  const q = { quoteNo: "CB-LONG", mode: "admin", client: { name: "Long", phone: "9833333333" }, totals: { grand: 650000 }, lines, state: { fixtures: {} } };
  ok(g.post({ action: "saveLead", key: T, lead: { name: "Long", phone: "9833333333" } }), "lead");
  for (let i = 0; i < 5; i++) ok(g.post({ action: "saveQuote", quote: q }), "save " + i);
  assert.strictEqual(g.sheets["Quote Lines"].data.length - 1, 180, "old lines replaced, not piled up");
  assert.ok(g.sheets["Quote Lines"].deletes <= 4, "old lines deleted in one block per save, not one call per line (" + g.sheets["Quote Lines"].deletes + ")");
  assert.ok(!g.sheets["Quote Lines"].data.some((x) => x.includes("#ERROR!")), "line text starting with - kept");
  const acts = g.sheets["Lead Activity"].data.filter((x) => x[4] === "Quote sent");
  assert.strictEqual(acts.length, 1, "saving the same quote again doesn't add more 'Quote sent' lines");
});

console.log("Stress results (in-memory sheet; real Google Sheets is roughly 10-50x slower per call):");
results.forEach(([n, ms]) => console.log("  " + n.padEnd(40) + String(ms).padStart(6) + " ms"));
console.log("  app download with a year of data: " + size.kb + " KB (" + size.leads + " leads, last " + size.acts + " activity rows, " + size.quotes + " quotes)");
console.log("Sales stress tests passed");
