#!/usr/bin/env python3
"""Portraits of kings and famous people out of old paintings: ~/.venoxal/bpyenv/bin/python scripts/stickers/real/people.py [name ...]
people.txt: name | other names | file on Wikimedia Commons | painter | year | face x, face y, width of the cut (parts of the picture).
Every file is checked again on its own page: only "Public domain" and CC0 are taken. Writes public/people/*.webp and src/engine/scenes/people.json."""
import io, json, os, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..', '..', '..'); out = os.path.join(root, 'public/people'); os.makedirs(out, exist_ok=True); UA = {'User-Agent': 'sticker-builder/1.0 (generic client)'}
def get(u):
    for i in range(8):
        try: return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 503): raise
            time.sleep(max(10 * (i + 1), int(e.headers.get('Retry-After') or 0)))
    raise SystemExit('Wikimedia asks to come back later')
rows = [[c.strip() for c in l.split('|')] for l in open(os.path.join(here, 'people.txt'), encoding='utf8') if l.strip() and not l.startswith('#')]; info = {}
ident = lambda n: re.sub('[^a-z0-9]', '', unicodedata.normalize('NFD', n).lower())
todo = [r for r in rows if (r[0] in sys.argv[1:] if sys.argv[1:] else not os.path.exists(f'{out}/{ident(r[0])}.webp'))]
for i in range(0, len(todo), 40):
    q = json.loads(get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode({'action': 'query', 'format': 'json', 'prop': 'imageinfo', 'iiprop': 'url|extmetadata', 'iiurlwidth': 960, 'iiextmetadatafilter': 'LicenseShortName', 'titles': '|'.join('File:' + r[2] for r in todo[i:i + 40])})))['query']['pages']
    for x in q.values():
        if 'imageinfo' in x: info[x['title'][5:]] = x['imageinfo'][0]
for r in todo:
    x = info.get(r[2].replace('_', ' ')); lic = x and x['extmetadata'].get('LicenseShortName', {}).get('value', '')
    if not x or not re.match(r'(public domain|cc0)', lic, re.I): print('NOT TAKEN', r[0], lic); continue
    im = Image.open(io.BytesIO(get(x.get('thumburl') or x['url']))).convert('RGB'); W, H = im.size; cx, cy, w = map(float, r[5].split(',')); cw = w * W; ch = cw * 1.25
    if ch > H: ch = H; cw = ch / 1.25
    a, b = min(max(0, cx * W - cw / 2), W - cw), min(max(0, cy * H - ch * 0.42), H - ch); im = im.crop((round(a), round(b), round(a + cw), round(b + ch))); im = im.resize((416, 520), Image.LANCZOS) if im.width < 260 else (im.thumbnail((416, 520), Image.LANCZOS), im)[1]; im.save(f'{out}/{ident(r[0])}.webp', quality=82, method=6); print('ok', r[0]); time.sleep(1)
L = [{'id': ident(r[0]), 'name': r[0], **({'also': [a.strip() for a in r[1].split(',')]} if r[1] else {}), **({'by': r[3]} if r[3] else {}), **({'year': r[4]} if r[4] else {}), 'page': 'commons.wikimedia.org/wiki/File:' + r[2].replace(' ', '_')} for r in rows if os.path.exists(f'{out}/{ident(r[0])}.webp')]
json.dump(L, open(os.path.join(root, 'src/engine/scenes/people.json'), 'w', encoding='utf8'), ensure_ascii=False, indent=0); print(len(L), 'people')
