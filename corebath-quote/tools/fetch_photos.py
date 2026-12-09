import json, re, sys, os, html, hashlib, urllib.request, urllib.parse, concurrent.futures as cf
S = sys.argv[1]
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36"
v = json.load(open(S + '/photos_all.json'))['values']; h = v[0]
rows = [dict(zip(h, r + [''] * (15 - len(r)))) for r in v[1:]]
os.makedirs(S + '/pages', exist_ok=True); os.makedirs(S + '/imgs', exist_ok=True)
def get(url, binary=False):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "en-IN,en"})
    with urllib.request.urlopen(req, timeout=90) as r:
        d = r.read(); return d if binary else d.decode('utf-8', 'replace')
def key(u): return hashlib.md5(u.encode()).hexdigest()[:12]
def page(u):
    f = S + '/pages/' + key(u) + '.html'
    if os.path.exists(f): return open(f).read()
    t = get(u); open(f, 'w').write(t); return t
def meta(t, prop):
    for m in re.finditer(r'<meta\b[^>]*>', t, re.I):
        tag = m.group(0)
        if re.search(r'(property|name)\s*=\s*["\']' + prop + r'["\']', tag, re.I):
            c = re.search(r'content\s*=\s*["\']([^"\']+)', tag, re.I)
            if c: return html.unescape(c.group(1))
def pick(u, t, sku):
    host = urllib.parse.urlparse(u).netloc
    t2 = t.replace('\\/', '/').replace('\\u0026', '&')
    if 'kohler' in host:
        m = re.search(r'"image"\s*:\s*"(https://kohler\.scene7\.com/[^"]+)"', t2)
        return m and m.group(1) + '?wid=600&fmt=jpg'
    if 'grohe' in host:
        code = u.rstrip('/').split('/')[-1]
        m = re.search(r'https://cdn\.cloud\.grohe\.com/prod/[^"\s\\]*/' + re.escape(code) + r'/\d+/' + re.escape(code) + r'\.(?:jpg|png)', t2) \
            or re.search(r'https://cdn\.cloud\.grohe\.com/prod/[^"\s\\]+\.(?:jpg|png)', t2)
        return m and m.group(0)
    if 'cera-india' in host:
        imgs = re.findall(r'https://www\.cera-india\.com/sites/default/files/cera/product_images/[^"\s\']+\.(?:jpg|png|jpeg)', t2)
        imgs += ['https://www.cera-india.com' + x for x in re.findall(r'"(/sites/default/files/cera/product_images/[^"\s\']+\.(?:jpg|png|jpeg))', t2)]
        side = re.findall(r'/sites/default/files/styles/product_thum_sidebar/public/([^"\s\'?]+\.(?:jpg|png|jpeg))', t2)
        side = ['https://www.cera-india.com/sites/default/files/' + x for x in side if 'AMB' not in x.upper()]
        imgs = side + imgs
        if sku:
            for s in re.split(r'[ /,()]+', sku):
                if len(s) > 4:
                    hit = [i for i in imgs if s.upper() in i.upper()]
                    if hit: return hit[0]
        og = meta(t, 'og:image')
        if og and 'product' in og: return og
        return imgs[0] if imgs else og
    og = meta(t, 'og:image') or meta(t, 'twitter:image')
    if og and og.startswith('//'): og = 'https:' + og
    if og and og.startswith('http://'): og = 'https://' + og[7:]
    return og
uniq = {}
for r in rows:
    if r['Photo page']: uniq.setdefault(r['Photo page'], r['SKU'])
res = {}
def work(item):
    u, sku = item
    try:
        t = page(u); img = pick(u, t, sku)
        if not img: return u, None, 'no image on page'
        f = S + '/imgs/' + key(img)
        if not os.path.exists(f):
            tries = [img] + ([img.replace('TF_Web_Big', t) for t in ('TF_Mob_prod_xxl_v', 'TF_Web_Medium')] if 'TF_Web_Big' in img else [])
            for tu in tries:
                try:
                    d = get(tu, True)
                    if len(d) > 1500: open(f, 'wb').write(d); break
                except Exception: pass
        return u, img, 'ok'
    except Exception as e: return u, None, str(e)[:120]
with cf.ThreadPoolExecutor(6) as ex:
    for u, img, st in ex.map(work, uniq.items()): res[u] = {'img': img, 'status': st}
json.dump(res, open(S + '/photo_fetch.json', 'w'), indent=1)
import collections
print(len(uniq), 'pages', collections.Counter(x['status'] if x['status'] in ('ok', 'no image on page') else 'error' for x in res.values()))
for u, x in res.items():
    if x['status'] != 'ok': print(x['status'], u)
