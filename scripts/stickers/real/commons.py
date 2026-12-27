#!/usr/bin/env python3
"""Looks for free pictures (public domain or CC0 only) on Wikimedia Commons: python3 -I commons.py OUT_DIR N "name=search words" ...
Writes OUT_DIR/name/0.jpg ... and list.json with title, author, licence, page. "name=File:Exact title.jpg" fetches one large picture."""
import json, os, re, sys, time, urllib.parse, urllib.request
UA = {'User-Agent': 'sticker-builder/1.0 (generic client)'}; API = 'https://commons.wikimedia.org/w/api.php?'
def get(u):
    for i in range(5):
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
        except Exception as e:
            if i == 4: raise
            time.sleep(max(5 * (i + 1), int(getattr(e, 'headers', None) and e.headers.get('Retry-After') or 0)))
FREE = re.compile(r'^(public domain|pd|cc0|cc-zero|no restrictions)', re.I)
def info(q, width, n):
    p = {'action': 'query', 'format': 'json', 'prop': 'imageinfo', 'iiprop': 'url|extmetadata|size|mime', 'iiurlwidth': width}
    p.update({'titles': q} if q.startswith('File:') else {'generator': 'search', 'gsrnamespace': 6, 'gsrlimit': 24, 'gsrsearch': q + ' haslicense:unrestricted filetype:bitmap'})
    d = {}
    for i in range(8):
        d = json.loads(get(API + urllib.parse.urlencode(p)))
        if 'error' not in d: break
        time.sleep(15 + 10 * i)
    r = d.get('query', {}).get('pages', {}); out = []
    if not r: print('  nothing:', str(d)[:200])
    for x in sorted(r.values(), key=lambda x: x.get('index', 0)):
        i = (x.get('imageinfo') or [None])[0]
        if not i or i['mime'] not in ('image/jpeg', 'image/png') or min(i['width'], i['height']) < 500: continue
        m = i['extmetadata']; lic = m.get('LicenseShortName', {}).get('value', '')
        if not FREE.match(lic): continue
        out.append({'title': x['title'], 'by': re.sub('<[^>]+>', '', m.get('Artist', {}).get('value', '')).strip()[:90], 'licence': lic, 'page': i['descriptionurl'], 'url': i.get('thumburl') or i['url'], 'size': [i['width'], i['height']]})
    return out[:n]
out, n = sys.argv[1], int(sys.argv[2])
for a in sys.argv[3:]:
    time.sleep(1.5); name, q = a.split('=', 1); d = os.path.join(out, name); os.makedirs(d, exist_ok=True); one = q.startswith('File:'); r = info(q, 1280 if one else 330, n)
    for k, x in enumerate(r): open(os.path.join(d, f'{k}.jpg'), 'wb').write(get(x['url'])); time.sleep(0.7)
    json.dump(r, open(os.path.join(d, 'list.json'), 'w'), indent=1); print(name, len(r), flush=True)
