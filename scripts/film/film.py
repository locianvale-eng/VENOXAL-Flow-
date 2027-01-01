"""Draws one film scene. python film.py spec.json out.mp4 --seconds 4 --res 1080x1920 [--fps 30] [--jobs 4] [--frames 1,30,60 --dir folder]
Prints FRAME n for the progress. Stopped halfway: the finished parts beside out.mp4 are used again."""
import argparse, json, os, shutil, subprocess, sys, traceback
import numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import fail

def make(o, W, H, dur, still=False):
    k = o['film']
    if k == 'own':   # scenes saved with scripts/save-scene.mjs
        import importlib.util
        f = o.get('file') or os.path.join(os.path.dirname(os.path.abspath(__file__)), 'own', o['script'] + '.py'); q = importlib.util.spec_from_file_location('own_scene', f); m = importlib.util.module_from_spec(q); q.loader.exec_module(m); return m.Scene(o, W, H, dur)
    if k in ('beach', 'dig'): from beach import Beach; return Beach(o, W, H, dur)
    if k == 'count': from beach import Count; return Count(o, W, H, dur)
    if k == 'building': from building import Building; return Building(o, W, H, dur)
    if k == 'lineup': from lineup import Lineup; return Lineup(o, W, H, dur)
    if k == 'flight': from flight import Flight; return Flight(o, W, H, dur, still=still)
    fail(f'unknown film scene "{k}"')
def main():
    a = argparse.ArgumentParser(); a.add_argument('spec'); a.add_argument('out')
    for n, t, d in (('seconds', float, 4), ('fps', float, 30), ('res', str, '1080x1920'), ('jobs', int, 0), ('frames', str, ''), ('dir', str, '')): a.add_argument('--' + n, type=t, default=d)
    a = a.parse_args(); o = json.load(open(a.spec)); W, H = map(int, a.res.split('x')); n = max(2, round(a.seconds * a.fps)); S = make(o, W, H, a.seconds, bool(a.frames))
    if a.frames:
        for f in a.frames.split(','): cv2.imwrite(os.path.join(a.dir or '.', f'f{int(f):04d}.png'), np.clip(S.frame((int(f) - 1) / a.fps), 0, 255).astype(np.uint8)); print('FRAME', f, flush=True)
        return
    jobs = max(1, min(a.jobs or os.cpu_count() or 2, 8, n // 8)); tmp = a.out + '.parts'; os.makedirs(tmp, exist_ok=True); parts = [(n * i // (jobs * 2), n * (i + 1) // (jobs * 2)) for i in range(jobs * 2)]; todo = [(i, p) for i, p in enumerate(parts) if not os.path.exists(f'{tmp}/{i}-{n}.mp4')]; kids = {}
    json.dump({'total': n}, open(f'{tmp}/plan.json', 'w')); open(f'{tmp}/count', 'w').write('.' * sum(hi - lo for i, (lo, hi) in enumerate(parts) if (i, (lo, hi)) not in todo)); tally = open(f'{tmp}/count', 'a', 1)   # for the percent in status.mjs
    def part(i, lo, hi):
        f = f'{tmp}/{i}-{n}'; p = subprocess.Popen(['ffmpeg', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{W}x{H}', '-r', str(a.fps), '-i', '-', '-c:v', 'libx264', '-crf', '15', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-threads', '1', f + '.tmp.mp4'], stdin=subprocess.PIPE)
        for q in range(lo, hi): p.stdin.write(np.clip(S.frame(q / a.fps), 0, 255).astype(np.uint8).tobytes()); os.write(tally.fileno(), b'.')
        p.stdin.close()
        if p.wait(): fail('ffmpeg could not write the scene')
        os.replace(f + '.tmp.mp4', f + '.mp4')
    cv2.setNumThreads(0)   # OpenCV's own threads do not survive a fork
    while todo or kids:
        while todo and len(kids) < jobs:   # the scene is set up once and shared by the processes
            i, p = todo.pop(0); pid = os.fork()
            if not pid:
                try: part(i, *p); c = 0
                except SystemExit as e: c = e.code or 0
                except BaseException: traceback.print_exc(); c = 1
                sys.stdout.flush(); os._exit(c)
            kids[pid] = i
        pid, st = os.wait(); i = kids.pop(pid, None)
        if st:
            for k in kids: os.kill(k, 15)
            sys.exit(os.waitstatus_to_exitcode(st) or 1)
    lst = f'{tmp}/list.txt'; open(lst, 'w').write(''.join(f"file '{i}-{n}.mp4'\n" for i in range(len(parts)))); r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', '-movflags', '+faststart', a.out + '.tmp.mp4'])
    if r.returncode: fail('the parts of the scene could not be joined')
    os.replace(a.out + '.tmp.mp4', a.out); shutil.rmtree(tmp)
if __name__ == '__main__': main()
