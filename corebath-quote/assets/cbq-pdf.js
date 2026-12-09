/*
 * CoreBath quotation PDFs (jsPDF + jspdf-autotable).
 *   CBQ.pdf.generate(quote, state, catalog, {mode, returnDoc})  full estimate
 *   CBQ.pdf.summary(quote, state, catalog, {mode, returnDoc})   one-page summary
 */
(function (g) {
  "use strict";
  var CBQ = (g.CBQ = g.CBQ || {});

  var C = { ink: [24, 32, 38], muted: [105, 115, 122], brand: [14, 76, 82], accent: [196, 154, 84], line: [222, 226, 229], soft: [244, 247, 247], est: [176, 98, 0], wa: [22, 128, 72] };

  function money(n) { return CBQ.engine.inr(n); }
  function qtyStr(n) { return Math.abs(n - Math.round(n)) < 1e-9 ? String(Math.round(n)) : n.toFixed(2); }

  // The PDF's built-in font covers Windows-1252 only: spell out the rupee sign and drop anything else it can't draw.
  var KEEP = "–—‘’“”•·×…€";
  function T(s) {
    if (s === null || s === undefined) return "";
    return String(s)
      .replace(/₹\s?/g, "Rs ")
      .replace(/[→➔]/g, "->").replace(/−/g, "-").replace(/≈/g, "~")
      .replace(/[   ]/g, " ")
      .replace(/[^\u0000-ÿ]/g, function (ch) { return KEEP.indexOf(ch) >= 0 ? ch : ""; });
  }

  // Indian number system in words: 3,14,100 -> "Three Lakh Fourteen Thousand One Hundred"
  function words(n) {
    n = Math.round(n);
    if (n === 0) return "Zero";
    var a = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
    var b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
    function two(x) { return x < 20 ? a[x] : b[Math.floor(x / 10)] + (x % 10 ? " " + a[x % 10] : ""); }
    function three(x) { var h = Math.floor(x / 100), r = x % 100; return (h ? a[h] + " Hundred" + (r ? " " : "") : "") + (r ? two(r) : ""); }
    var parts = [], crore = Math.floor(n / 1e7); n %= 1e7;
    var lakh = Math.floor(n / 1e5); n %= 1e5;
    var th = Math.floor(n / 1000); n %= 1000;
    if (crore) parts.push((crore > 999 ? words(crore) : three(crore)) + " Crore");
    if (lakh) parts.push(two(lakh) + " Lakh");
    if (th) parts.push(two(th) + " Thousand");
    if (n) parts.push(three(n));
    return parts.join(" ");
  }

  function addDays(iso, d) { var t = new Date(iso + "T00:00:00"); t.setDate(t.getDate() + d); return t; }
  function fmtDate(d) {
    if (typeof d === "string") d = new Date(d + "T00:00:00");
    return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  }
  function contact(co) {
    var phone = co.phone || "99450 39109";
    var wa = String(co.whatsapp || ("91" + phone)).replace(/\D/g, "");
    var site = co.website || "corebath.in";
    return { phone: phone, waUrl: "https://wa.me/" + wa, site: site, siteUrl: "https://" + site.replace(/^https?:\/\//, "") };
  }
  function bathTitle(b, n) { return /^Bathroom \d+$/.test(b.name || "") ? b.name : "Bathroom " + n + ": " + (b.name || ""); }

  function newDoc() {
    var jsPDF = (g.jspdf && g.jspdf.jsPDF) || g.jsPDF;
    if (!jsPDF) { g.alert("PDF library did not load. Check your internet connection and try again."); return null; }
    var doc = new jsPDF({ unit: "pt", format: "a4" });
    var raw = doc.text.bind(doc);
    doc.text = function (t) { // every string goes through the font-safe filter
      var args = Array.prototype.slice.call(arguments);
      args[0] = Array.isArray(t) ? t.map(T) : T(t);
      return raw.apply(doc, args);
    };
    return doc;
  }
  // Text that opens a link when tapped.
  function linkText(doc, text, x, y, url, align) {
    var w = doc.getTextWidth(T(text)), h = doc.getFontSize();
    var left = align === "right" ? x - w : x;
    doc.text(text, x, y, align ? { align: align } : undefined);
    doc.link(left, y - h * 0.8, w, h, { url: url });
  }

  function header(doc, q, st, title) {
    var S = q.settings, co = S.company, ct = contact(co);
    var W = doc.internal.pageSize.getWidth(), M = 40;
    doc.setFillColor.apply(doc, C.brand); doc.rect(0, 0, W, 92, "F");
    doc.setFillColor.apply(doc, C.accent); doc.rect(0, 92, W, 3, "F");
    doc.setTextColor(255, 255, 255);
    doc.setFont("helvetica", "normal"); doc.setFontSize(24); doc.text("Core", M, 44);
    var cw = doc.getTextWidth("Core");
    doc.setFont("helvetica", "bold"); doc.text("Bath", M + cw, 44);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    linkText(doc, ct.site, M, 62, ct.siteUrl);
    linkText(doc, "WhatsApp / Call: " + ct.phone, M, 76, ct.waUrl);
    doc.setFont("helvetica", "bold"); doc.setFontSize(16); doc.text(title, W - M, 40, { align: "right" });
    doc.setFont("helvetica", "normal"); doc.setFontSize(9);
    doc.text("No. " + st.quoteNo, W - M, 56, { align: "right" });
    doc.text("Date " + fmtDate(st.date) + "   Valid till " + fmtDate(addDays(st.date, +co.validityDays || 15)), W - M, 69, { align: "right" });
    if (q.locked) doc.text("Prices fixed for this quote", W - M, 82, { align: "right" });
  }

  function footer(doc, q, st) {
    var co = q.settings.company, ct = contact(co);
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
    var pages = doc.internal.getNumberOfPages();
    for (var i = 1; i <= pages; i++) {
      doc.setPage(i);
      doc.setDrawColor.apply(doc, C.line); doc.setLineWidth(0.5); doc.line(M, H - 32, W - M, H - 32);
      doc.setFont("helvetica", "normal"); doc.setFontSize(7.5); doc.setTextColor.apply(doc, C.muted);
      var x = M, sep = "  |  ";
      doc.text("CoreBath" + sep, x, H - 20); x += doc.getTextWidth("CoreBath" + sep);
      linkText(doc, ct.site, x, H - 20, ct.siteUrl); x += doc.getTextWidth(ct.site);
      doc.text(sep, x, H - 20); x += doc.getTextWidth(sep);
      linkText(doc, "WhatsApp " + ct.phone, x, H - 20, ct.waUrl);
      doc.text("Quote " + st.quoteNo + " | Page " + i + " of " + pages, W - M, H - 20, { align: "right" });
    }
  }

  // "Chat with us" box with both links.
  function ctaBox(doc, q, x, y, w) {
    var ct = contact(q.settings.company);
    doc.setFillColor.apply(doc, C.soft); doc.setDrawColor.apply(doc, C.wa); doc.setLineWidth(0.8);
    doc.roundedRect(x, y, w, 40, 5, 5, "FD");
    doc.setTextColor.apply(doc, C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(10);
    doc.text("Questions about this estimate? Chat with us directly.", x + 12, y + 16);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor.apply(doc, C.wa);
    linkText(doc, "WhatsApp " + ct.phone, x + 12, y + 31, ct.waUrl);
    doc.setTextColor.apply(doc, C.brand);
    linkText(doc, ct.site, x + w - 12, y + 31, ct.siteUrl, "right");
    doc.setTextColor.apply(doc, C.ink);
    return y + 40;
  }

  function save(doc, st, kind) {
    var who = (st.client.name || "client").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "");
    var fname = "CoreBath-" + kind + "-" + st.quoteNo + "-" + who + ".pdf";
    // A host page may supply its own saver (e.g. a viewer that blocks normal downloads).
    if (typeof CBQ.saveFile === "function") CBQ.saveFile(fname, doc.output("blob"), "application/pdf");
    else doc.save(fname);
  }

  // Rows for the totals box.
  function totalRows(q) {
    var baths = q.bathrooms, multi = baths.length > 1, t = q.totals, rows = [];
    if (multi) baths.forEach(function (b, i) { rows.push([bathTitle(b, i + 1), money(b.total)]); });
    else baths[0].sections.forEach(function (s) {
      if (q.mode === "package" && s.id === "P") s.lines.forEach(function (l) { rows.push([shortDesc(l), money(l.amount)]); });
      else if (s.total > 0) rows.push([s.title, money(s.total)]);
    });
    q.projectSections.forEach(function (s) { if (s.total > 0) rows.push([s.title, money(s.total)]); });
    if (t.discount) { rows.push(["Subtotal", money(t.subtotal)]); rows.push(["Discount", "-" + money(t.discount)]); }
    if (Math.abs(t.roundOff) >= 0.01) rows.push(["Round off", (t.roundOff < 0 ? "-" : "") + Math.abs(t.roundOff).toFixed(2)]);
    rows.push(["TOTAL (Rs)", money(t.grand)]);
    return rows;
  }
  function shortDesc(l) {
    if (l.kind === "package") return l.desc.split(":")[0];
    if (l.kind === "size") return "Size extra (larger than standard)";
    if (l.kind === "plumbing") return "Extra plumbing & fixing";
    if (l.kind === "upgrade") return l.desc.split(":")[0] + (l.source === "estimate" ? " *" : "");
    return l.desc;
  }

  function generate(q, st, catalog, opts) {
    opts = opts || {};
    var doc = newDoc(); if (!doc) return null;
    var E = CBQ.engine, S = q.settings, co = S.company, pkgMode = q.mode === "package";
    var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
    var y;
    header(doc, q, st, "ESTIMATE");

    // ---- client + bathroom blocks ----
    y = 116;
    var c = st.client, colW = (W - 2 * M - 16) / 2;
    function block(x, title, lines) {
      doc.setFillColor.apply(doc, C.soft); doc.roundedRect(x, y, colW, 84, 4, 4, "F");
      doc.setTextColor.apply(doc, C.brand); doc.setFont("helvetica", "bold"); doc.setFontSize(8.5);
      doc.text(title.toUpperCase(), x + 10, y + 16);
      doc.setTextColor.apply(doc, C.ink); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      var yy = y + 31;
      lines.forEach(function (l, i) {
        if (!l || yy > y + 80) return;
        if (i === 0) doc.setFont("helvetica", "bold");
        var wrapped = doc.splitTextToSize(T(l), colW - 20).slice(0, 2);
        doc.text(wrapped, x + 10, yy); yy += 11.5 * wrapped.length;
        doc.setFont("helvetica", "normal");
      });
    }
    block(M, "Prepared for", [c.name || "Client", c.phone, c.email, c.address]);
    var baths = q.bathrooms, multi = baths.length > 1;
    if (multi) block(M + colW + 16, baths.length + " bathrooms", [baths.reduce(function (t, b) { return t + b.areas.floor; }, 0) + " sq ft floor in all"]
      .concat(baths.slice(0, 4).map(function (b, i) { return bathTitle(b, i + 1) + ": " + b.room.length + " x " + b.room.width + " ft, " + b.mix; })));
    else {
      var b0 = baths[0], r0 = b0.room;
      block(M + colW + 16, "Bathroom", [
        r0.length + " ft x " + r0.width + " ft (" + b0.areas.floor + " sq ft floor), " + r0.height + " ft high",
        "Wall tiles to " + r0.tileHeight + " ft | " + b0.areas.tiled + " sq ft tiled",
        (r0.demolition ? "Renovation with demolition" : "New bathroom, no demolition") + (r0.tilesByUs ? "; tiles by CoreBath" : "; tiles by client"),
        b0.mix,
      ]);
    }
    y += 100;

    // ---- tables ----
    var anyEst = false, anyPhoto = false;
    // extra (optional): { photos: [dataURI|null per body row], photoCol: n, aliases: [...] }
    function table(id, title, total, headRow, body, colStyles, extra) {
      var ph = extra && extra.photos, PH = 58; // photo box, in points
      if (y > H - 130) { doc.addPage(); y = 50; } // keep a heading with its first rows
      doc.autoTable({
        startY: y, margin: { left: M, right: M, top: 50, bottom: 50 },
        head: [[{ content: T(id + ".  " + title), colSpan: headRow.length - 1 }, { content: total === null ? "" : money(total), styles: { halign: "right" } }]],
        body: [headRow].concat(body),
        theme: "plain",
        styles: { font: "helvetica", fontSize: 8.4, textColor: C.ink, cellPadding: { top: 4, bottom: 4, left: 4, right: 4 }, lineColor: C.line, valign: "top" },
        headStyles: { fillColor: C.brand, textColor: [255, 255, 255], fontStyle: "bold", fontSize: 9.5 },
        columnStyles: colStyles,
        didParseCell: function (d) {
          if (d.section === "body" && d.row.index === 0) {
            d.cell.styles.fillColor = C.soft; d.cell.styles.textColor = C.muted; d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = 7.5;
          }
          if (d.section === "body" && d.row.index > 0) d.cell.styles.lineWidth = { bottom: 0.5 };
          if (d.section === "body" && d.row.index > 0 && /\*$/.test(String(d.cell.raw))) d.cell.styles.textColor = C.est;
          if (ph && d.section === "body" && d.row.index > 0 && ph[d.row.index - 1]) d.cell.styles.minCellHeight = PH + 6;
        },
        willDrawCell: function (d) {
          // secondary lines (brand, SKU, reason) are drawn smaller and grey by didDrawCell
          if (d.section === "body" && d.row.index > 0 && d.column.index === 1 && d.cell.text.length > 1) { d.cell._lines = d.cell.text; d.cell.text = []; }
        },
        didDrawCell: function (d) {
          if (ph && d.section === "body" && d.row.index > 0 && d.column.index === extra.photoCol) {
            var img = ph[d.row.index - 1];
            if (img) {
              var sz = Math.min(PH, d.cell.height - 6, d.cell.width - 6);
              try { doc.addImage(img, "JPEG", d.cell.x + (d.cell.width - sz) / 2, d.cell.y + 3, sz, sz, extra.aliases[d.row.index - 1], "FAST"); } catch (e) { /* skip a bad image */ }
            }
            return;
          }
          var lines = d.cell._lines;
          if (!lines) return;
          var full = String(d.cell.raw.content || d.cell.raw);
          var firstLines = doc.splitTextToSize(full.split("\n")[0], d.cell.width - d.cell.padding("horizontal")).length;
          var yy = d.cell.y + d.cell.padding("top") + 8.4 * 0.85;
          lines.forEach(function (t, k) {
            var isSub = k >= firstLines;
            doc.setFontSize(isSub ? 7.2 : 8.4); doc.setTextColor.apply(doc, isSub ? C.muted : C.ink);
            doc.text(t, d.cell.x + d.cell.padding("left"), yy);
            yy += (isSub ? 7.2 : 8.4) * 1.15;
          });
          doc.setFontSize(8.4); doc.setTextColor.apply(doc, C.ink);
        },
      });
      y = doc.lastAutoTable.finalY + 12;
    }
    var COLS6 = { 0: { cellWidth: 36, textColor: C.muted }, 2: { cellWidth: 36, halign: "right" }, 3: { cellWidth: 36 }, 4: { cellWidth: 66, halign: "right" }, 5: { cellWidth: 74, halign: "right", fontStyle: "bold" } };
    var COLS3 = { 0: { cellWidth: 36, textColor: C.muted }, 2: { cellWidth: 90, halign: "right", fontStyle: "bold" } };
    var COLSLIST = { 0: { cellWidth: 36, textColor: C.muted }, 2: { cellWidth: 50, halign: "right" } };
    function itemised(prefix, s) {
      var body = s.lines.map(function (l, i) {
        var sub = [];
        if (l.brand) sub.push(l.brand + (l.sku ? " | " + l.sku : ""));
        if (l.reason) sub.push("For: " + l.reason);
        if (l.note && opts.mode === "admin") sub.push("Note: " + l.note);
        var rate = money(l.rate);
        if (l.source === "estimate") { rate += " *"; anyEst = true; }
        if (l.source === "included") rate = "Included";
        if (l.source === "missing" || (l.source === "custom" && !l.rate)) rate = "TBC";
        return [prefix + s.id + (i + 1), { content: T((l.item ? l.item + ": " : "") + l.desc + (sub.length ? "\n" + sub.join("\n") : "")) }, qtyStr(l.qty), l.unit || "nos", rate, money(l.amount)];
      });
      table(prefix + s.id, s.title, s.total, ["#", "Description", "Qty", "Unit", "Rate (Rs)", "Amount (Rs)"], body, COLS6);
    }
    function packageTable(prefix, s) {
      var body = s.lines.map(function (l, i) {
        var amt = money(l.amount);
        if (l.source === "estimate") { amt += " *"; anyEst = true; }
        return [prefix + s.id + (i + 1), { content: T(l.desc) }, amt];
      });
      table(prefix + s.id, s.title, s.total, ["#", "Description", "Amount (Rs)"], body, COLS3);
    }
    var COLSFIT = { 0: { cellWidth: 26, textColor: C.muted }, 1: { cellWidth: 92 }, 2: { cellWidth: 28, halign: "center" }, 4: { cellWidth: 84, fontSize: 7.6 }, 5: { cellWidth: 72 } };
    function fittingsList(prefix, b) {
      var lines = b.itemSections[0].lines.concat(b.itemSections[1].lines);
      if (!lines.length) return;
      var P = CBQ.photos, photos = [], aliases = [];
      var body = lines.map(function (l, i) {
        var img = CBQ.photoFor ? CBQ.photoFor(l.productId) : null;
        photos.push(img); aliases.push(img ? "ph-" + P.byId[l.productId] : null);
        if (img) anyPhoto = true;
        return [prefix + "L" + (i + 1), { content: T(l.item || "") }, qtyStr(l.qty), { content: T((l.brand && l.desc.toLowerCase().indexOf(l.brand.toLowerCase()) !== 0 ? l.brand + " " : "") + l.desc) }, T(l.sku || "-"), ""];
      });
      table(prefix + "L", "Fixtures & fittings in this bathroom", null, ["#", "Item", "Nos", "Model", "Code", "Photo"], body, COLSFIT,
        { photos: photos, photoCol: 5, aliases: aliases });
    }

    function bathBand(b, n) {
      if (y > H - 160) { doc.addPage(); y = 50; }
      doc.setFillColor.apply(doc, C.accent); doc.rect(M, y, W - 2 * M, 26, "F");
      doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(11);
      doc.text(bathTitle(b, n), M + 8, y + 17);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5);
      var info = b.room.length + " x " + b.room.width + " ft | " + b.areas.floor + " sq ft | " + b.mix + " | Rs " + money(b.total);
      doc.text(doc.splitTextToSize(T(info), W - 2 * M - 180)[0], W - M - 8, y + 17, { align: "right" });
      y += 34;
    }
    baths.forEach(function (b, i) {
      var prefix = multi ? String(i + 1) : "";
      if (multi) bathBand(b, i + 1);
      b.sections.forEach(function (s) {
        if (!s.lines.length) return;
        if (pkgMode && s.id === "P") packageTable(prefix, s); else itemised(prefix, s);
      });
      if (pkgMode) fittingsList(prefix, b);
    });
    q.projectSections.forEach(function (s) { if (s.lines.length) itemised("", s); });

    // ---- totals ----
    var rows = totalRows(q);
    if (y > H - 230) { doc.addPage(); y = 50; }
    doc.autoTable({
      startY: y, margin: { left: W / 2 - 40, right: M }, body: rows.map(function (r) { return [T(r[0]), r[1]]; }), theme: "plain",
      styles: { font: "helvetica", fontSize: 9, textColor: C.ink, cellPadding: 3.5 },
      columnStyles: { 1: { halign: "right", cellWidth: 90 } },
      didParseCell: function (d) {
        if (d.row.index === rows.length - 1) { d.cell.styles.fillColor = C.brand; d.cell.styles.textColor = [255, 255, 255]; d.cell.styles.fontStyle = "bold"; d.cell.styles.fontSize = 11.5; d.cell.styles.cellPadding = 7; }
        if (d.row.raw[0] === "Subtotal") { d.cell.styles.fontStyle = "bold"; d.cell.styles.lineWidth = { top: 0.6 }; d.cell.styles.lineColor = C.line; }
      },
    });
    y = doc.lastAutoTable.finalY + 14;
    doc.setFont("helvetica", "italic"); doc.setFontSize(8.5); doc.setTextColor.apply(doc, C.muted);
    doc.text(doc.splitTextToSize("Rupees " + words(q.totals.grand) + " only.", W - 2 * M), M, y);
    y += 16;
    y = ctaBox(doc, q, M, y, W - 2 * M) + 20;

    function heading(txt) {
      if (y > H - 90) { doc.addPage(); y = 50; }
      doc.setFont("helvetica", "bold"); doc.setFontSize(10); doc.setTextColor.apply(doc, C.brand);
      doc.text(txt, M, y); y += 6;
      doc.setDrawColor.apply(doc, C.accent); doc.setLineWidth(1); doc.line(M, y, M + 40, y); y += 12;
      doc.setFont("helvetica", "normal"); doc.setFontSize(8.5); doc.setTextColor.apply(doc, C.ink);
    }
    function bullets(list) {
      list.forEach(function (b) {
        var lines = doc.splitTextToSize(T(b), W - 2 * M - 12);
        if (y + lines.length * 11 > H - 50) { doc.addPage(); y = 50; }
        doc.text("•", M, y); doc.text(lines, M + 10, y); y += lines.length * 11 + 2;
      });
      y += 6;
    }

    // ---- what each package includes ----
    if (pkgMode) {
      var used = [];
      baths.forEach(function (b) { if (used.indexOf(b.basePkg) < 0) used.push(b.basePkg); });
      used.forEach(function (p) {
        var pk = (S.packages || {})[p] || {};
        if (!(pk.features || []).length) return;
        heading((E.PKG_LABEL[p] || p) + " includes");
        bullets(pk.features);
      });
    }

    // ---- recommended but not selected (one line per add-on, naming the bathrooms) ----
    var pdfOpt = st.pdf || {}, hidden = pdfOpt.hiddenRecs || {};
    if (pdfOpt.showRecs !== false) {
      var recs = {}, order = [];
      baths.forEach(function (b) {
        b.recommendations.forEach(function (rc) {
          if (rc.priority === "optional" || hidden[rc.key] || b.addonsOn.indexOf(rc.key) >= 0) return;
          if (!recs[rc.key]) { recs[rc.key] = { rc: rc, baths: [] }; order.push(rc.key); }
          recs[rc.key].baths.push(b.name);
        });
      });
      if (order.length) {
        heading(multi ? "Recommended for your bathrooms (not included above)" : "Recommended for your bathroom (not included above)");
        bullets(order.map(function (k) {
          var x = recs[k], rc = x.rc;
          var unit = rc.addon.unit === "each" ? "" : rc.addon.unit === "per_drain" ? " per drain" : " per sq ft";
          return rc.addon.name + ": Rs " + money(rc.addon.rate) + unit + ". " + rc.reason + (rc.priority === "essential" ? " (strongly advised)" : "") + (multi ? " [" + x.baths.join(", ") + "]" : "");
        }));
      }
    }

    // ---- AI advisor ----
    if (st.aiNotes && !st.aiNotes.error) {
      heading("Design advisor notes");
      var notes = [];
      if (st.aiNotes.summary) notes.push(st.aiNotes.summary);
      (st.aiNotes.recommendations || []).forEach(function (rc) { notes.push(rc.title + ": " + rc.reason); });
      (st.aiNotes.checks || []).forEach(function (ck) { notes.push(ck); });
      bullets(notes);
    }
    if (c.notes) { heading("Notes"); bullets([c.notes]); }
    if (anyPhoto) { heading("Product photos"); bullets(["Photos are for reference only. The product supplied is the model and code listed; colour and finish may look slightly different."]); }
    if (anyEst) { heading("Estimated amounts"); bullets(["Amounts marked * use estimated product prices and will be confirmed before ordering."]); }
    var pay = E.textLines(co.paymentTerms), terms = E.textLines(co.terms);
    if (pay.length) { heading("Payment schedule"); bullets(pay); }
    if (terms.length) { heading("Terms"); bullets(terms); }

    footer(doc, q, st);
    if (opts.returnDoc) return doc;
    save(doc, st, "Estimate");
    return doc;
  }

  // One page: client, each bathroom with its price, total, what's included, payment, contact.
  function summary(q, st, catalog, opts) {
    opts = opts || {};
    var E = CBQ.engine, S = q.settings, co = S.company;
    var build = function (scale) {
      var doc = newDoc(); if (!doc) return null;
      var W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), M = 40;
      var fs = function (n) { return n * scale; };
      header(doc, q, st, "ESTIMATE SUMMARY");
      var y = 116, c = st.client;
      doc.setTextColor.apply(doc, C.ink); doc.setFont("helvetica", "bold"); doc.setFontSize(fs(11));
      doc.text("Prepared for " + (c.name || "Client"), M, y);
      doc.setFont("helvetica", "normal"); doc.setFontSize(fs(9)); doc.setTextColor.apply(doc, C.muted);
      var who = [c.phone, c.email, c.address].filter(Boolean).join("  |  ");
      if (who) { y += fs(13); doc.text(doc.splitTextToSize(T(who), W - 2 * M)[0], M, y); }
      y += fs(14);

      var baths = q.bathrooms, pkgMode = q.mode === "package";
      var body = [];
      baths.forEach(function (b, i) {
        var parts = [];
        if (pkgMode && b.pkg) {
          parts.push(E.PKG_LABEL[b.basePkg] + " package Rs " + money(b.pkg.packagePrice));
          if (b.pkg.sizeExtra) parts.push("size extra Rs " + money(b.pkg.sizeExtra));
          if (b.pkg.plumbExtra) parts.push("extra plumbing Rs " + money(b.pkg.plumbExtra));
          if (b.pkg.upgrades) parts.push("upgrades Rs " + money(b.pkg.upgrades));
          if (b.pkg.addonsTotal) parts.push("add-ons Rs " + money(b.pkg.addonsTotal));
        } else {
          b.sections.forEach(function (s) { if (s.total) parts.push(s.title.replace(/ \(.*\)$/, "") + " Rs " + money(s.total)); });
        }
        var adds = b.sections.filter(function (s) { return s.id === "E"; })[0];
        var addNames = adds ? adds.lines.filter(function (l) { return l.amount > 0; }).map(function (l) { return l.desc.replace(/, installed$/, ""); }) : [];
        body.push([
          { content: T(bathTitle(b, i + 1) + "\n" + b.room.length + " x " + b.room.width + " ft, " + b.areas.floor + " sq ft") },
          { content: T(b.mix + "\n" + parts.join(" + ") + (addNames.length ? "\nAdd-ons: " + addNames.join(", ") : "")) },
          money(b.total),
        ]);
      });
      q.projectSections.forEach(function (s) {
        if (!(s.total > 0)) return;
        body.push([{ content: T(s.title) }, { content: T(s.lines.map(function (l) { return l.desc; }).join("; ")) }, money(s.total)]);
      });
      var t = q.totals;
      if (t.discount) body.push([{ content: "Discount" }, "", "-" + money(t.discount)]);
      if (Math.abs(t.roundOff) >= 0.01) body.push([{ content: "Round off" }, "", (t.roundOff < 0 ? "-" : "") + Math.abs(t.roundOff).toFixed(2)]);
      doc.autoTable({
        startY: y, margin: { left: M, right: M, top: 40, bottom: 40 },
        head: [["Bathroom", "Package & changes", "Amount (Rs)"]],
        body: body,
        foot: [[{ content: "TOTAL", colSpan: 2 }, money(t.grand)]],
        theme: "plain", showHead: "firstPage", showFoot: "lastPage",
        styles: { font: "helvetica", fontSize: fs(8.6), textColor: C.ink, cellPadding: fs(4.5), valign: "top", lineColor: C.line },
        headStyles: { fillColor: C.brand, textColor: [255, 255, 255], fontStyle: "bold", fontSize: fs(9) },
        footStyles: { fillColor: C.brand, textColor: [255, 255, 255], fontStyle: "bold", fontSize: fs(12) },
        columnStyles: { 0: { cellWidth: 130, fontStyle: "bold" }, 2: { cellWidth: 90, halign: "right", fontStyle: "bold" } },
        didParseCell: function (d) {
          if (d.section === "body") d.cell.styles.lineWidth = { bottom: 0.5 };
          if (d.section === "foot" && d.column.index === 2) d.cell.styles.halign = "right";
        },
      });
      y = doc.lastAutoTable.finalY + fs(10);
      doc.setFont("helvetica", "italic"); doc.setFontSize(fs(8.5)); doc.setTextColor.apply(doc, C.muted);
      doc.text(doc.splitTextToSize("Rupees " + words(t.grand) + " only.", W - 2 * M), M, y);
      y += fs(16);

      // what's included, two columns when several packages
      var used = [];
      baths.forEach(function (b) { if (used.indexOf(b.basePkg) < 0) used.push(b.basePkg); });
      if (pkgMode) {
        var colW = (W - 2 * M - 12 * (used.length - 1)) / used.length, tallest = y;
        used.forEach(function (p, i) {
          var pk = (S.packages || {})[p] || {}, x = M + i * (colW + 12), yy = y;
          doc.setFont("helvetica", "bold"); doc.setFontSize(fs(9)); doc.setTextColor.apply(doc, C.brand);
          doc.text((E.PKG_LABEL[p] || p) + " includes", x, yy); yy += fs(12);
          doc.setFont("helvetica", "normal"); doc.setFontSize(fs(8)); doc.setTextColor.apply(doc, C.ink);
          (pk.features || []).forEach(function (f) {
            var ls = doc.splitTextToSize(T(f), colW - 10);
            doc.text("•", x, yy); doc.text(ls, x + 8, yy); yy += ls.length * fs(10) + 1;
          });
          tallest = Math.max(tallest, yy);
        });
        y = tallest + fs(6);
      }
      var pay = E.textLines(co.paymentTerms);
      if (pay.length) {
        doc.setFont("helvetica", "bold"); doc.setFontSize(fs(9)); doc.setTextColor.apply(doc, C.brand);
        doc.text("Payment schedule", M, y); y += fs(12);
        doc.setFont("helvetica", "normal"); doc.setFontSize(fs(8)); doc.setTextColor.apply(doc, C.ink);
        var pl = doc.splitTextToSize(T(pay.join("  |  ")), W - 2 * M);
        doc.text(pl, M, y); y += pl.length * fs(10) + fs(6);
      }
      doc.setFont("helvetica", "normal"); doc.setFontSize(fs(8)); doc.setTextColor.apply(doc, C.muted);
      var note = "Valid for " + (+co.validityDays || 15) + " days. Final price is confirmed after the site visit." + (q.flags.estimated ? " Amounts marked * use estimated prices." : "");
      var nl = doc.splitTextToSize(note, W - 2 * M); doc.text(nl, M, y); y += nl.length * fs(10) + fs(8);
      if (y > H - 96) doc.addPage(); // too tall: the caller tries again smaller
      ctaBox(doc, q, M, Math.max(y, H - 96), W - 2 * M);
      footer(doc, q, st);
      return doc;
    };
    var doc = null;
    for (var scale = 1; scale >= 0.6; scale -= 0.1) { // shrink until it fits one page
      doc = build(scale);
      if (!doc || doc.internal.getNumberOfPages() === 1) break;
    }
    if (!doc) return null;
    if (opts.returnDoc) return doc;
    save(doc, st, "Summary");
    return doc;
  }

  CBQ.pdf = { generate: generate, summary: summary, words: words, clean: T };
})(typeof window !== "undefined" ? window : globalThis);
