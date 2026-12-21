# CoreBath quotation builder and sales tool

Tracks leads, follow-ups and the daily sales log (see "Sales tool" below) and builds a quote for a custom bathroom package and outputs it as a PDF. It runs on its own as a web page, or as a section on the corebath.in Shopify store.

1. **Pick a starting package.** Choose a brand (Jaquar, Kohler, Hindware, Cera, Parryware, Grohe) and a tier (Essential, Signature, Luxe). This loads all 9 visible fixtures from your product list.
2. **Swap any fixture.** Each fixture can come from any brand or tier, which is what makes the package custom.
3. **Concealed parts are matched for you.** Every in-wall or connection part follows the brand and series of the fixture it connects to:
   - the diverter body matches the diverter trim
   - the concealed cistern matches the wall-hung WC
   - basin mixer: 2 angle valves and 2 braided hoses
   - basin: waste coupling and bottle trap
   - health faucet: 1 angle valve
   - hand shower: flexi pipe
   - geyser: 2 more angle valves
   - main stop cock

   If two parts won't fit each other (for example a trim and body from different brands), you get a warning. You can override or untick any part.
4. **Civil work is priced from the room size.** Enter length × width × height and how high the wall tiles go. The tool then works out the areas and prices demolition, debris removal, waterproofing (floor, 1 ft up every wall, plus shower walls), floor screed, tile supply (an allowance per tier, plus wastage), adhesive and grout, and tile laying. Concealed water and drain points are counted from the fixtures you chose. Fixing labour is priced per item.
5. **Hidden charges are added automatically:** consumables (% of works), site protection, transport and handling, deep cleaning, project management (%) and an optional contingency.
6. **Add-ons are recommended from the bathroom itself.** Each one is marked essential, recommended or optional, with a reason. They're based on the selections and on the facts you enter: no geyser, no window, elderly users, children, hard water, room size, tier. Electrical points for the add-ons are added automatically.
7. **The PDF** includes:
   - your header, client and bathroom details
   - sections A–G with brand and SKU on each line
   - totals, and the amount in words (Indian numbering)
   - recommended add-ons not taken, payment schedule and terms

## Filling in missing rates and adding extra charges (admin mode)

- **Rate book** (*Rates & settings*). 142 catalogue items have no price ("Get dealer quote"). Until you enter one, the quote uses the median price of the same item in the same tier across other brands. It is marked **EST** on screen and `*` in the PDF.
- You can also type a rate straight into any line on the Fixtures tab.
- **Additional items & services** (*Add-ons & extras* tab). Add any line with its own description, quantity, unit and rate, e.g. "shift WC outlet", "window grill", "extra electrical".
- **Every rate is editable:** demolition, waterproofing, tiling, points, fixing labour per item, site charges, GST, product markup %, tile allowance per tier, add-on rates and company details.
- **Discount**, by percent or by amount.
- **Where your rates are saved.** They stay in your browser. **Download cbq-rates.js** to publish them to the Shopify store, and **Import** to load them on another computer.

Run locally: open `index.html` (admin). Add `?mode=customer` to the address to see the shopper view.

## Package pricing (default)

Each bathroom is priced like corebath.in:

| Package | Price | Fixtures |
|---|---|---|
| Core Essential | ₹1,45,000 | Cera |
| Core Signature | ₹2,20,000 | Jaquar |
| Core Luxe | ₹3,00,000 | Grohe |

These cover a standard bathroom: 8 × 5 ft (40 sq ft), tiles to 8 ft. On top of the package price:
- **Size extra:** the real extra civil cost of a larger room (demolition, waterproofing, tiles, laying), at your rates. Smaller rooms get no reduction.
- **Extra plumbing:** more points or fixtures than the package has.
- **Upgrades:** parts are compared in groups against the package's own parts (WC + cistern, basin + mixer + waste, diverter + body + shower, health faucet, valves, drains). Dearer choices add the difference; cheaper ones give no reduction.
- **Add-ons:** charged with their installation. Core Luxe already includes the vanity and glass enclosure.
- **Project charges:** consumables and project management percentages apply only to the extra work and upgrades.

There is no GST. Totals are in whole rupees.

All of this is editable under Rates & settings → Packages. "Itemised" pricing (add up every line) is still available there.

**Prices lock on the first PDF.** A quote's product prices and rates are frozen when you first download its PDF, so a sent estimate never changes when the sheet or rates change later. "Use today's prices" in the estimate box re-prices it.

**Two PDFs:**
- the full estimate (per bathroom: package & changes, fixture list, add-ons; then terms)
- a 1-page summary

Both carry clickable corebath.in and WhatsApp 99450 39109 links.

## Several bathrooms in one quote

The bar above the tabs lists the bathrooms in the quote. **+ Add bathroom** starts a new one with the same size and package as the one you're on, and **Copy this bathroom** duplicates it with all its fixtures and add-ons. Click a bathroom to edit it: each has its own name, size, package, brands, fixtures, concealed parts, add-ons and work-line edits.

The whole job shares:
- additional items
- site protection and transport, charged once
- deep cleaning, charged per bathroom
- consumables and project management, as a percentage of all bathrooms
- discount and GST

The PDF has a titled section per bathroom (items numbered 1A1, 2A1, ...), then the shared charges, and a total listing each bathroom.

## Mix and match brands

On the Fixtures tab every item has a row of brand buttons. Pick a brand for each fixture (for example a Kohler WC, Jaquar faucets, a Grohe diverter), then the model from that brand's list. "Set every fixture to one brand" switches them all at once and keeps each item's tier. The concealed parts behind each fixture follow that fixture's brand. The PDF and the sheet show the mix, e.g. "Custom mix (Jaquar x6, Kohler x1, Grohe x1), Core Signature base".

## Google Sheet (products, rates and saved quotes)

`google-sheet/CoreBath_Quotation_Data.xlsx` (upload to Drive, it converts to a Google Sheet) has these tabs:

| Tab | What it holds |
|---|---|
| Setup | Setup steps, admin key, web app URL |
| Products | All 306 products. Edit **Price (Rs)**; yellow cells still need a price. Add rows for new products or brands; the ID fills itself in. |
| Add-ons | Add-on names, rates, units |
| Settings | Every service rate, site charge, GST, markup, tile allowance, fixing rate, company details |
| Quotes | One row per saved quote with section totals and grand total |
| Quote Lines | Every line of every saved quote |

`google-sheet/Code.gs` is the Apps Script that connects the sheet to the tool. Paste it into the sheet (Extensions → Apps Script), run `setup`, and deploy it as a web app (Execute as: Me, Access: Anyone). Then paste the `/exec` URL into the tool (Rates & settings → Google Sheet) or into the Shopify section setting.

Once connected:
- the tool loads products, prices, add-ons and rates from the sheet when it opens (and keeps a copy in case the sheet can't be reached)
- every PDF download, "Send to CoreBath" and "Save quote to Google Sheet" writes the quote to the Quotes and Quote Lines tabs; saving the same quote again updates it
- in admin mode, "Send my rates & settings to sheet" writes the rates you typed in the tool back into the sheet (needs the admin key from the Setup tab)

To rebuild the .xlsx from the catalogue: `node tools/build_sheet.cjs > /tmp/cbq.json && python3 tools/build_sheet.py /tmp/cbq.json`.

## Sales tool (leads, follow-ups, daily log, reports)

The same page has a **Sales | Quote maker** switch at the top. Sales runs on the same Google Sheet and Apps Script as the quotes,
with four extra tabs that `setup()` creates: **Leads** (the first 10 columns match the old lead sheet), **Lead Activity**
(every call, WhatsApp, visit, note and status change), **Daily Log** (one row per person per day) and **Sales Lists**
(statuses, temperatures, sources, team names, lost reasons, WhatsApp message templates: edit them there).

- **Sign in** once per phone with your name and the **Team key** from the Setup tab (the admin key works too; only the admin key can delete a lead).
- **Today:** overdue follow-ups, today's follow-ups, new leads nobody has called yet, hot leads with no follow-up date. Every lead has Call and WhatsApp buttons.
- **Leads:** search by name, phone, ID or requirement; filter by status and person; sort by date, follow-up or amount.
- **Lead page:** log a call or WhatsApp with a remark and the next follow-up (Today, Tomorrow, in 2/3/7 days or a date); change the
  status and temperature in one tap (Lost asks for the reason); WhatsApp message templates with the customer's name filled in; edit details;
  the full timeline; every quote made for that lead (matched by lead ID, or by phone for older quotes) with **Open**, and **+ New quote for this lead**,
  which opens the quote maker with the customer filled in. When that quote is saved or downloaded, the lead gets the quote number and amount, a
  "Quote sent" entry, and moves to Quote sent if it was at an earlier stage.
- **Daily log:** Working / OFF / Leave / Half day, login and logout time, calls, new leads, follow-ups, quotes, site visits, bookings and booking
  value. Each number shows what the app itself counted that day ("From the app") and one tap fills them in. Below it, the week grid
  (metrics down the side, days across, like the paper sheet) and the whole team for that day.
- **Reports:** for the last 7 days, this month, 30 days or all time: new leads, calls, visits, quotes and value, won and value, the open pipeline
  by stage with quoted value, leads by source and service, lost reasons, a team table, and a "needs attention" list.
- Works with a weak signal: anything saved offline waits on the phone ("waiting to send") and goes to the sheet when the connection is back.
  A new phone number is checked against every lead before it is added.

Back-end actions in `google-sheet/Code.gs`: `salesData`, `saveLead`, `addActivity`, `saveLog`, `getQuote`, `deleteLead`, all checked with the team key.

## Product photos in the quote

The full estimate PDF lists every fixture and fitting in a table with item, quantity, model, code and a **photo**
(like a standard fittings list), and the Fixtures tab shows the same photo next to each product.
Photos are built into `assets/cbq-photos.js` (small JPEG thumbnails, about 0.8 MB), so they work offline and the PDF needs no internet.
Products without a usable photo (the floor-mounted WCs, a few items with no product page) are left empty.

The photos come from the **Photo page** links in the Drive sheet "CoreBath Package Product List (with photos)".
To refresh them after changing links in that sheet:

1. Export the sheet's *All Products* tab as JSON values to `data/photo-sheet-all-products.json` (columns Brand … Photo page).
2. Copy that file to `<workdir>/photos_all.json` and `data/photo-map.json` (product id → photo page) to `<workdir>/photo_map.json`,
   then run `python3 -I tools/fetch_photos.py <workdir>`. It downloads each product page and its main photo; the network must allow the brand sites.
3. `python3 -I tools/build_photos.py <workdir> assets` writes `assets/cbq-photos.js`. Photos that don't show the product clearly
   are listed in `DROP` at the top of that script; `SUBST` reuses another product's photo.
4. Rebuild the single file (`tools/build_single.py`) and upload it again.

## Put it on Shopify

1. In Shopify admin, go to **Online Store → Themes → … → Edit code**.
2. Under **Assets**, upload every file in `assets/`: `cbq.css`, `cbq-catalog.js`, `cbq-photos.js`, `cbq-config.js`, `cbq-rates.js`, `cbq-engine.js`, `cbq-pdf.js`, `cbq-app.js`.
3. Under **Sections**, add `corebath-quote.liquid` from `shopify/sections/`.
4. Create a page (for example *Get a quote*). In the theme editor, add the **CoreBath quotation** section to it.
5. Shoppers get the customer view: they choose fixtures and add-ons, then download the PDF. **Send to CoreBath** posts the full quote to your store's contact form, so it arrives in your Shopify inbox.
6. To get admin mode on the live site, tag your own customer account `corebath-admin` and log in.
7. To publish rates for shoppers: in admin mode, click **Download cbq-rates.js** and replace that file in the theme assets.

## Update prices from the Excel

```bash
pip install openpyxl
python3 tools/import_catalog.py data/CoreBath_Package_Product_List.xlsx
```

This rewrites `assets/cbq-catalog.js`. Re-upload that file to Shopify.

## Optional: Claude AI design advisor

`ai/worker.js` is a Cloudflare Worker. It sends the priced quote to Claude (`claude-opus-5-5`, with automatic fallback if a request is declined) and gets back a summary, extra recommendations and compatibility checks. These appear on screen and in the PDF.

The built-in rules work without it.

```bash
cd ai && npm install
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler deploy
```

Put the worker URL in the section setting **AI advisor URL** (or `data-ai-endpoint` in `index.html`), and list your domains in `ALLOWED_ORIGINS` in `wrangler.toml`. The API key stays on the worker and is never in the theme.

## Tests

```bash
node tools/test_engine.cjs
node tools/test_sales.cjs   # runs the real Code.gs against tools/gas-mock.cjs (an in-memory Google Sheet)
node tools/stress_sales.cjs # awkward text, lakh/crore amounts, retries, two people at once, a year of data
```

`node tools/gas-mock.cjs 8787 seed.json` serves the same mock as a local web app for trying the page without the real sheet.

The tests cover:
- every brand × tier
- concealed matching and angle-valve counts
- rate book vs estimate
- markup, discount, GST and rounding
- recommendations
- amount in words

## Default rates to check

These are starting points (₹, excluding GST). Set your own in *Rates & settings*.

| Item | Rate |
|---|---|
| Demolition | 35/sqft |
| Waterproofing | 70/sqft |
| Screed | 45/sqft |
| Floor laying | 55/sqft |
| Wall laying | 60/sqft |
| Adhesive + grout | 25/sqft |
| Tile allowance | 85 / 140 / 240 per sqft (Essential / Signature / Luxe) |
| Water point | 1,800 |
| Drain point | 1,500 |
| Project management | 8% |
| Consumables | 4% |
| Cleaning | 2,500 |
| Site protection | 1,500 |
| Transport | 2,500 |
| GST | 18% |
