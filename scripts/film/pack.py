"""Makes the small packs of the film scenes from their sources (only needed once; the packs are kept in the Drive library).
python pack.py beach clip41352.mp4 umbrellas263305.mp4 dirt.jpg out/ | building clip294023.mp4 out/ | strips folder_with_pngs out/ name=count ..."""
import glob, json, os, subprocess, sys
import cv2, numpy as np
from common import f32, ss
def smooth(H, s):   # along the time
    n = int(s * 4) * 2 + 1; k = cv2.getGaussianKernel(n, s)[:, 0]; p = np.pad(H.reshape(len(H), -1), ((n // 2, n // 2), (0, 0)), mode='edge'); return np.stack([np.convolve(p[:, i], k, 'valid') for i in range(p.shape[1])], 1).reshape(H.shape)
def read(f, crop=None, most=10 ** 6):
    c = cv2.VideoCapture(f); out = []
    while len(out) < most:
        ok, x = c.read()
        if not ok: break
        out.append(x[crop] if crop else x)
    return out
def still(F, ref, low=None, s=4):
    """for every picture the matrix onto picture `ref`: the camera stands still afterwards"""
    orb = cv2.ORB_create(5000); cl = cv2.createCLAHE(3); bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True); H = []
    def feat(f): g = cl.apply(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)); m = np.full_like(g, 255); m[(low or len(g)):] = 0; return orb.detectAndCompute(g, m)
    k0, d0 = feat(F[ref])
    for f in F:
        k, d = feat(f); m = sorted(bf.match(d, d0), key=lambda q: q.distance)[:900]; A, _ = cv2.findHomography(f32([k[q.queryIdx].pt for q in m]), f32([k0[q.trainIdx].pt for q in m]), cv2.RANSAC, 3); H.append(A / A[2, 2])
    return smooth(np.array(H), s)
def write(f, frames, crf):
    h, w = frames[0].shape[:2]; p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'bgr24', '-s', f'{w}x{h}', '-r', '30', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', str(crf), '-pix_fmt', 'yuv420p', f], stdin=subprocess.PIPE)
    for x in frames: p.stdin.write(x.tobytes())
    p.stdin.close(); assert p.wait() == 0
def beach(clip, umb, dirt, out):
    F = read(clip); R = len(F) - 40; H = still(F, R, 770); S = len(F) - 215; W2 = (2560, 1440)
    write(f'{out}/sea.mp4', [cv2.warpPerspective(F[S + q], H[S + q], W2, flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)[700:, 280:2280] for q in range(215)], 25)
    acc = np.zeros(F[0].shape, f32); T = range(-24, 25, 4)
    for q in T: acc += cv2.warpPerspective(F[R + q], H[R + q], W2, flags=cv2.INTER_LANCZOS4, borderMode=cv2.BORDER_REFLECT)
    st = acc / len(T); st = np.clip(st + (st - cv2.GaussianBlur(st, (0, 0), 1.6)), 0, 255).astype(np.uint8); cv2.imwrite(f'{out}/land.jpg', st, [cv2.IMWRITE_JPEG_QUALITY, 93])
    c = cv2.VideoCapture(umb); c.set(cv2.CAP_PROP_POS_MSEC, 7000); _, u = c.read()
    for i, (x0, y0, x1, y1) in enumerate(((487, 215, 652, 345), (490, 412, 640, 510), (487, 655, 645, 772))):
        p = cv2.resize(u[y0:y1, x0:x1], None, fx=2, fy=2, interpolation=cv2.INTER_LANCZOS4).astype(f32); p = np.clip(p + .8 * (p - cv2.GaussianBlur(p, (0, 0), 1.8)), 0, 255); cv2.imwrite(f'{out}/umb{i}.jpg', p.astype(np.uint8), [cv2.IMWRITE_JPEG_QUALITY, 92])
    cv2.imwrite(f'{out}/dirt.jpg', cv2.cvtColor(cv2.imread(dirt), cv2.COLOR_BGR2GRAY)[:1600, :1300], [cv2.IMWRITE_JPEG_QUALITY, 88])
def building(clip, out):
    F = read(clip, (slice(None), slice(700, 1900)), 150); H = still(F, 60, s=3); h, w = F[0].shape[:2]
    write(f'{out}/clip.mp4', [cv2.warpPerspective(f, A, (w, h), borderMode=cv2.BORDER_REFLECT) for f, A in zip(F, H)], 24); cv2.imwrite(f'{out}/still.jpg', F[60], [cv2.IMWRITE_JPEG_QUALITY, 90])
def strips(src, out, *names):
    info = {}
    for n in names:
        fs = sorted(glob.glob(f'{src}/{n}_*.png')); a = [cv2.imread(f, cv2.IMREAD_UNCHANGED) for f in fs]; info[n] = len(a); cv2.imwrite(f'{out}/{n}.webp', np.hstack(a), [cv2.IMWRITE_WEBP_QUALITY, 88])
    json.dump({'frames': info}, open(f'{out}/info.json', 'w'))
if __name__ == '__main__': os.makedirs(sys.argv[-1] if sys.argv[1] != 'strips' else sys.argv[3], exist_ok=True); globals()[sys.argv[1]](*sys.argv[2:])
