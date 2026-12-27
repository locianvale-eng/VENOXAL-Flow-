"""Builds library/starter: a small set of real recordings from the owner's sound packs that comes with the app, so that every video has
real sounds without fetching anything. Only CC0 recordings are taken.

  python3 scripts/dev/starter-sounds.py <library folder with the full packs> <picks.json>

picks.json: {"<id in that library>": ["cut", "move:s", ...]}, the kinds of scripts/lib/sounds.mjs a recording is good for. Each one is cut to
the part that is used, brought to an even level and saved as Opus; backgrounds become loops without a seam.
"""
import json, os, re, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
import numpy as np

R, OUT = 48000, os.path.join(os.path.dirname(__file__), '../../library/starter')
KINDS = open(os.path.join(os.path.dirname(__file__), '../lib/sounds.mjs'), encoding='utf8').read()
LONGEST = {k: float(m) for k, m in re.findall(r"^  '?([\w:]+)'?: \{.*?max: ([\d.]+)", KINDS, re.M)}
db = lambda x: 20 * np.log10(max(1e-9, float(x)))


def levels(x, w):   # loudness of every window of w samples
    n = max(1, len(x) // w)
    return np.sqrt((x[:n * w].reshape(n, -1) ** 2).mean(1) + 1e-12) if len(x) >= w else np.array([np.sqrt((x ** 2).mean())])


def one_shot(x, longest):
    a = np.abs(x).max(1); on = max(0, int(np.argmax(a > a.max() * 0.08)) - int(R * 0.01)); x = x[on:on + int(R * (longest + 0.3))]
    e = levels(x, R // 50); loud = np.where(e > e.max() * 10 ** (-38 / 20))[0]; x = x[:int((loud[-1] + 1) * R // 50 + R * 0.06)].copy()
    f = min(len(x) // 3, int(R * 0.08)); x[-f:] *= np.linspace(1, 0, f)[:, None] ** 2
    return level(x, -16, levels(x, R // 5).max())


def background(x, seconds=15, fade=1.2):
    e = levels(x, R // 4); on = np.where(e > np.median(e[e > e.max() * 0.01]) * 0.3)[0]; x = x[on[0] * R // 4:(on[-1] + 1) * R // 4]   # without silence at the ends
    n = min(len(x), int(R * (seconds + fade))); e = levels(x, R // 4); k = n * 4 // R; best = min(range(0, max(1, len(e) - k + 1)), key=lambda i: e[i:i + k].std() / e[i:i + k].mean() + (e[i:i + k].min() < e.mean() * 0.2)); x = x[best * R // 4:best * R // 4 + n].copy()
    f = min(int(R * fade), len(x) // 4); t = np.linspace(0, np.pi / 2, f)[:, None]; head = x[:f] * np.sin(t) + x[-f:] * np.cos(t); x = np.concatenate([head, x[f:-f]])
    return level(x, -24, np.sqrt((x ** 2).mean()))


def level(x, goal, now):   # louder or softer, never over -2 dB peak and never more than 26 dB up (noise)
    return x * 10 ** (min(goal - db(now), -2 - db(np.abs(x).max()), 26) / 20)


def make(job):
    item, kinds, src = job
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', src, '-t', '60', '-ac', '2', '-ar', str(R), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    x = np.frombuffer(raw, np.float32).reshape(-1, 2); bed = any(k.startswith('bed:') for k in kinds)
    y = background(x) if bed else one_shot(x, max(LONGEST.get(k, 3) for k in kinds)); name = re.sub(r'^sfx-', 'real-', item['id'])[:60].strip('-')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ac', '2', '-ar', str(R), '-i', '-', '-c:a', 'libopus', '-b:a', '56k' if bed else '64k', '-map_metadata', '-1', f'{OUT}/{name}.ogg'], input=y.astype(np.float32).tobytes(), check=True)
    return {'id': name, 'type': 'audio', 'title': item['title'], 'file': f'starter/{name}.ogg', 'license': 'cc0', 'source': 'Freesound, CC0', 'source_url': item.get('source_url'), 'creator': item.get('creator'), 'tags': ['sfx', *[t for t in item['tags'] if t != 'sfx']], 'kinds': sorted(kinds), 'duration': round(len(y) / R, 2), 'risk': 'none', 'commercial_ok': True, 'attribution_required': False}


if __name__ == '__main__':
    lib, picks = sys.argv[1], json.load(open(sys.argv[2])); items = {i['id']: i for i in json.load(open(f'{lib}/index.json'))['items']}
    bad = [k for k in picks if not re.search(r'publicdomain/zero|cc-?0', items[k]['license'], re.I)]
    if bad: sys.exit(f'not CC0: {bad}')
    os.makedirs(OUT, exist_ok=True)
    for f in os.listdir(OUT):
        if f.endswith('.ogg'): os.remove(f'{OUT}/{f}')
    # a recording that is both a background and a single sound becomes two files
    jobs = []
    for k, kinds in picks.items():
        for part in ([x for x in kinds if x.startswith('bed:')], [x for x in kinds if not x.startswith('bed:')]):
            if part: jobs.append((items[k] if part[0][:4] != 'bed:' else {**items[k], 'id': f"{items[k]['id'][:50]}-bed"}, part, f"{lib}/{items[k]['file']}"))
    with ThreadPoolExecutor(4) as pool: rows = sorted(pool.map(make, jobs), key=lambda r: r['id'])
    if len({r['id'] for r in rows}) != len(rows): sys.exit('two recordings got the same name')
    with open(f'{OUT}/sounds.json', 'w', encoding='utf8') as f: f.write('{ "items": [\n' + ',\n'.join(json.dumps(r, ensure_ascii=False) for r in rows) + '\n] }\n')
    print(f'{len(rows)} recordings, {sum(os.path.getsize(f"{OUT}/{r["id"]}.ogg") for r in rows) / 1e6:.1f} MB')
