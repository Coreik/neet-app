#!/usr/bin/env python3
"""Build ONE self-contained HTML file of the quotation tool (styles, scripts, PDF maker, icon inside).

    python3 tools/build_single.py "https://script.google.com/macros/s/.../exec" out/CoreBath-Quote.html

Works offline except the Google Sheet link. Open it from a phone's files, or upload this one file
to any static host (Cloudflare, Netlify, GitHub Pages) and share the link.
"""
import base64, re, sys
from pathlib import Path

root = Path(__file__).resolve().parent.parent
url = sys.argv[1].strip() if len(sys.argv) > 1 else ""
out = Path(sys.argv[2]) if len(sys.argv) > 2 else root / "dist" / "CoreBath-Quote.html"
if url:
    assert url.startswith("https://script.google.com/") and url.endswith("/exec"), "Expected the Apps Script /exec link"

def js(path):
    text = (root / path).read_text(encoding="utf-8")
    assert "</script" not in text.lower(), path
    return "<script>\n" + text + "\n</script>"

css = (root / "assets/cbq.css").read_text(encoding="utf-8")
icon = ""
try:
    from io import BytesIO
    from PIL import Image, ImageDraw, ImageFont
    im = Image.new("RGB", (180, 180), "#0e4c52"); d = ImageDraw.Draw(im)
    d.rectangle([0, 140, 180, 144], fill="#c49a54")
    try:
        f = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 76)
    except OSError:
        f = ImageFont.load_default()
    d.text((90, 76), "CB", fill="white", font=f, anchor="mm")
    buf = BytesIO(); im.save(buf, "PNG"); icon = "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()
except ImportError:
    pass

html = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>CoreBath Sales & Quotes</title>
<meta name="theme-color" content="#0e4c52">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="CoreBath">
<meta name="robots" content="noindex, nofollow">
""" + (f'<link rel="icon" href="{icon}">\n<link rel="apple-touch-icon" href="{icon}">\n' if icon else "") + """<style>
html, body { margin: 0; background: #fff; }
@media (prefers-color-scheme: dark) { html, body { background: #12191c; } }
body { padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px); }
""" + css + """
</style>
</head>
<body>
<div id="corebath-sales"></div>
<div id="corebath-quote" data-mode="admin" data-brand="Jaquar" data-package="signature\"""" + (f' data-sheet-url="{url}"' if url else "") + """></div>
<!-- jsPDF 2.5.1 and jspdf-autotable 3.8.2, MIT licence (see vendor/ in the source) -->
""" + "\n".join([
    js("vendor/jspdf-2.5.1.umd.min.js"),
    js("vendor/jspdf-autotable-3.8.2.min.js"),
    js("assets/cbq-catalog.js"), js("assets/cbq-photos.js"), js("assets/cbq-config.js"), js("assets/cbq-rates.js"),
    js("assets/cbq-engine.js"), js("assets/cbq-pdf.js"), js("assets/cbq-app.js"), js("assets/cbq-sales.js"),
]) + "\n</body>\n</html>\n"
out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding="utf-8")
print("Built", out, round(len(html.encode()) / 1024), "KB")
