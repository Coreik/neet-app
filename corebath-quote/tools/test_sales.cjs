/* Tests for the sales part of google-sheet/Code.gs, run against tools/gas-mock.cjs.  node tools/test_sales.cjs */
const assert = require("assert");
const { load } = require("./gas-mock.cjs");

const LH = ["ID", "Date Received", "Customer Name", "Phone / WhatsApp", "Email", "Quotation Amount (₹)", "Status", "Service Type", "Project Requirements", "Remark"];
function seed() {
  return {
    Setup: [["CoreBath quotation data"], [""], ["Admin key", "adm123"], ["Web app URL", "x"], [], ["Team key", "team42"]],
    Products: [["Brand", "Package", "Item", "Product", "SKU", "Qty", "Price (Rs)", "Included in set", "Price basis", "Link", "Notes", "ID"],
      ["Jaquar", "Core Essential", "Wash basin", "Test basin", "", 1, 5000, "", "", "", "", "jaquar-essential-basin"]],
    "Add-ons": [["Key", "Add-on", "Rate (Rs)", "Unit", "Fixing (Rs)", "Electrical points", "Angle valves"]],
    Settings: [["Section", "Key", "Value", "Notes"]],
    Quotes: [["Saved at", "Quote No", "Source", "Client", "Phone", "Email", "Site address", "Package", "Brands", "Bathroom size", "A. Fixtures", "B. Concealed", "C. Civil",
      "D. Plumbing & fixing", "E. Add-ons", "F. Additional", "G. Site & project", "Subtotal", "Discount", "GST", "Grand total", "Estimated rates", "Notes", "Quote data (JSON)"]],
    "Quote Lines": [["Quote No", "Section", "Item", "Description", "Brand", "SKU", "Qty", "Unit", "Rate", "Amount", "Rate source"]],
    Leads: [LH,
      ["B0001", new Date(Date.UTC(2026, 10, 3, 6, 30)), "Asha Test", "9800000001", "", "", "Contacted", "Bathroom Renovation", "2 bathrooms", "call back"],
      ["B0002", "24/11/26", "Ravi Test", "98000 00002", "", 145000, "Quote sent", "Bathroom Renovation", "1 bathroom", ""]],
  };
}
const T = "team42", A = "adm123";
let g = load(seed());

// keys
assert.strictEqual(g.post({ action: "salesData", key: "nope" }).ok, false);
let d = g.post({ action: "salesData", key: T, user: "Iliyas" });
assert.ok(d.ok, JSON.stringify(d));
assert.strictEqual(d.admin, false);
assert.strictEqual(g.post({ action: "salesData", key: A }).admin, true);

// reading: dates come back as yyyy-MM-dd, extra columns are added, lists are created with defaults
assert.strictEqual(d.leads.length, 2);
assert.strictEqual(d.leads[0].date, "2026-11-03");
assert.strictEqual(d.leads[1].date, "2026-11-24", "dd/mm/yy text dates are read day-first");
assert.strictEqual(d.leads[1].amount, 145000);
assert.ok(g.sheets.Leads.data[0].indexOf("Next Follow-up") > 0, "missing columns added to Leads");
assert.ok(g.sheets["Sales Lists"], "Sales Lists tab created");
assert.ok(d.lists.Status.indexOf("Quote sent") >= 0 && d.lists.Team.length);
assert.ok(g.sheets["Lead Activity"] && g.sheets["Daily Log"]);

// new lead
let r = g.post({ action: "saveLead", key: T, user: "Nawaz", lead: { name: "New Person", phone: "+91 98000 00003", service: "Bathroom Renovation", next: "2026-12-24", source: "Instagram ad" } });
assert.ok(r.ok && r.created, JSON.stringify(r));
assert.strictEqual(r.lead.id, "B0003");
assert.strictEqual(r.lead.status, "New");
assert.strictEqual(r.lead.createdBy, "Nawaz");
assert.strictEqual(r.lead.next, "2026-12-24");
assert.strictEqual(r.lead.phone, "+91 98000 00003", "phone kept as typed text");
// duplicate phone (different formatting) is caught
r = g.post({ action: "saveLead", key: T, user: "Nawaz", lead: { name: "Ravi again", phone: "9800000002" } });
assert.strictEqual(r.ok, false); assert.strictEqual(r.duplicate[0].id, "B0002");
r = g.post({ action: "saveLead", key: T, user: "Nawaz", allowDuplicate: true, lead: { name: "Ravi again", phone: "9800000002" } });
assert.ok(r.ok && r.lead.id === "B0004");

// partial update: only the fields sent change; a status change is logged
r = g.post({ action: "saveLead", key: T, user: "Iliyas", lead: { id: "B0001", status: "Site visit booked", area: "Indiranagar" } });
assert.ok(r.ok);
assert.strictEqual(r.lead.status, "Site visit booked"); assert.strictEqual(r.lead.area, "Indiranagar");
assert.strictEqual(r.lead.name, "Asha Test"); assert.strictEqual(r.lead.remark, "call back");
assert.strictEqual(r.lead.updatedBy, "Iliyas");

// activity: updates remark, last contact, follow-up and status; a retry with the same ref is ignored
r = g.post({ action: "addActivity", key: T, user: "Iliyas", claim: true, activity: { leadId: "B0002", type: "Call", note: "Asked for a discount", next: "2026-12-26", status: "Negotiation", temp: "Hot", ref: "r1" } });
assert.ok(r.ok, JSON.stringify(r));
assert.strictEqual(r.lead.remark, "Asked for a discount"); assert.strictEqual(r.lead.next, "2026-12-26");
assert.strictEqual(r.lead.status, "Negotiation"); assert.strictEqual(r.lead.temp, "Hot");
assert.strictEqual(r.lead.owner, "Iliyas", "claim assigns an unassigned lead");
assert.ok(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(r.lead.last));
const actCount = () => g.post({ action: "salesData", key: T }).activity.length;
let n = actCount();
assert.ok(g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: "B0002", type: "Call", note: "dup", ref: "r1" } }).duplicate);
assert.strictEqual(actCount(), n);
// a note doesn't count as contact; clearing the follow-up works
r = g.post({ action: "addActivity", key: T, user: "Misbah", activity: { leadId: "B0002", type: "Note", note: "internal", next: "" } });
assert.strictEqual(r.lead.next, ""); assert.strictEqual(r.lead.owner, "Iliyas");

// daily log: one row per person per date
assert.ok(g.post({ action: "saveLog", key: T, user: "Iliyas", log: { date: "2026-12-21", day: "Working", login: "09:03", calls: 12, quotes: 2 } }).ok);
r = g.post({ action: "saveLog", key: T, user: "Iliyas", log: { date: "2026-12-21", day: "Working", login: "09:03", logout: "18:30", calls: 14, quotes: 2 } });
assert.ok(r.updated);
assert.ok(g.post({ action: "saveLog", key: T, user: "Nawaz", log: { date: "2026-12-21", day: "OFF" } }).ok);
d = g.post({ action: "salesData", key: T });
const logs = d.logs.filter((x) => x.date === "2026-12-21");
assert.strictEqual(logs.length, 2);
assert.strictEqual(logs.filter((x) => x.person === "Iliyas")[0].calls, 14);

// quote saved from the team tool updates its lead, once
const quote = (extra) => Object.assign({ action: "saveQuote", quote: { quoteNo: "CB-TEST-1", mode: "admin", client: { name: "Asha Test", phone: "9800000001" },
  totals: { grand: 220000 }, sections: [], lines: [], package: "Core Signature", state: { client: { name: "Asha Test" } }, leadId: "B0001", user: "Iliyas" } }, extra || {});
r = g.post(quote());
assert.ok(r.ok && r.leadId === "B0001", JSON.stringify(r));
d = g.post({ action: "salesData", key: T });
let l1 = d.leads.filter((x) => x.id === "B0001")[0];
assert.strictEqual(l1.amount, 220000); assert.strictEqual(l1.quoteNo, "CB-TEST-1"); assert.strictEqual(l1.status, "Quote sent");
assert.strictEqual(d.quotes[0].leadId, "B0001"); assert.strictEqual(d.quotes[0].by, "Iliyas");
n = d.activity.length;
g.post(quote()); // downloading the PDF again
assert.strictEqual(actCount(), n, "same quote, same amount: no new activity");
// by phone, without a lead id; a later stage is not moved back
g.post({ action: "addActivity", key: T, user: "Iliyas", activity: { leadId: "B0003", type: "Call", status: "Won" } });
r = g.post({ action: "saveQuote", quote: { quoteNo: "CB-TEST-2", mode: "admin", client: { name: "", phone: "98000-00003" }, totals: { grand: 300000 }, sections: [], lines: [], state: {} } });
assert.strictEqual(r.leadId, "B0003");
d = g.post({ action: "salesData", key: T });
let l3 = d.leads.filter((x) => x.id === "B0003")[0];
assert.strictEqual(l3.status, "Won"); assert.strictEqual(l3.amount, 300000);
assert.strictEqual(d.quotes.filter((q) => q.no === "CB-TEST-2")[0].leadId, "B0003", "Lead ID written on the quote row");
// website quotes never touch leads
r = g.post({ action: "saveQuote", quote: { quoteNo: "CB-WEB-1", mode: "customer", client: { phone: "9800000001" }, totals: { grand: 1 }, sections: [], lines: [], state: {} } });
assert.strictEqual(r.leadId, null);

// reopen a saved quote
r = g.post({ action: "getQuote", key: T, quoteNo: "CB-TEST-1" });
assert.strictEqual(r.state.client.name, "Asha Test");

// delete: admin key only
assert.strictEqual(g.post({ action: "deleteLead", key: T, id: "B0004" }).ok, false);
assert.ok(g.post({ action: "deleteLead", key: T, adminKey: A, user: "Iliyas", id: "B0004" }).ok);
assert.ok(!g.post({ action: "salesData", key: T }).leads.some((x) => x.id === "B0004"));

// the admin key is read from the Setup tab, so changing B3 changes it
g.sheets.Setup.data[2][1] = "newkey";
assert.strictEqual(g.post({ action: "saveRates", key: "adm123", rates: {} }).ok, false);
assert.ok(g.post({ action: "saveRates", key: "newkey", rates: {} }).ok);

// the catalog still loads
assert.strictEqual(g.get().products.length, 1);

// setup() on a sheet without the sales tabs creates them and a team key
const s2 = seed(); delete s2.Leads; s2.Setup.pop(); s2.Setup.pop();
g = load(s2); g.ctx.setup();
assert.ok(g.sheets.Leads && g.sheets["Lead Activity"] && g.sheets["Daily Log"] && g.sheets["Sales Lists"]);
const tk = g.sheets.Setup.data.filter((r) => r[0] === "Team key")[0];
assert.ok(tk && tk[1].length === 6);
assert.ok(g.post({ action: "salesData", key: tk[1] }).ok);

console.log("Sales back-end tests passed");
