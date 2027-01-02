"""The fall through a straight tunnel between two places, worked out with the density of the Earth at every depth (PREM, Dziewonski and Anderson 1981).
Without heat, air and friction and without the turning of the Earth; both mouths lie at the same height. Plain Python, no Blender:
    python3 scripts/blender/gravity.py 77.21,28.61 -74.01,40.71"""
import math, sys
from bisect import bisect_right

KM = 6371
PREM = ((1221.5, (13.0885, 0, -8.8381, 0)), (3480.0, (12.5815, -1.2638, -3.6426, -5.5281)), (5701.0, (7.9565, -6.4761, 5.5283, -3.0807)), (5771.0, (5.3197, -1.4836, 0, 0)), (5971.0, (11.2494, -8.0298, 0, 0)), (6151.0, (7.1089, -3.8045, 0, 0)), (6346.6, (2.691, .6924, 0, 0)), (6356.0, (2.9, 0, 0, 0)), (6371.0, (2.6, 0, 0, 0)))


def unit(ll): a, b = math.radians(ll[0]), math.radians(ll[1]); return (math.cos(b) * math.cos(a), math.cos(b) * math.sin(a), math.sin(b))
def half_angle(a, b): return math.acos(max(-1, min(1, sum(p * q for p, q in zip(unit(a), unit(b)))))) / 2


class Fall:
    """from one mouth to the other and back again, for ever. half = half the angle between the two places as seen from the middle of the Earth"""
    def __init__(self, half, dt=.25):
        self.half = half; self.L = KM * math.sin(half); self.d = KM * math.cos(half); mass, self.g = 0.0, [0.0]
        for i in range(KM):
            m = i + .5; c = next(c for top, c in PREM if m <= top); mass += 4 * math.pi * (m * 1e3) ** 2 * sum(k * (m / KM) ** q for q, k in enumerate(c)) * 1e6; self.g.append(6.674e-11 * mass / ((i + 1) * 1e3) ** 2)
        s, v, t = self.L, 0.0, 0.0; self.T, self.S, self.V = [0.0], [s], [0.0]      # s = km to the middle of the tunnel
        while s > 0: R = math.hypot(s, self.d); v += self.gravity(R) * s / R / 1000 * dt; s -= v * dt; t += dt; self.T.append(t / 60); self.S.append(s); self.V.append(v)
        self.to_middle, self.top_speed = self.T[-1], self.V[-1]

    def gravity(self, r): i = min(KM - 1, int(r)); return self.g[i] + (self.g[i + 1] - self.g[i]) * min(1, r - i)

    def at(self, minute):
        """-> (place along the tunnel: -1 first mouth, 1 second mouth; km/s; km deep; way: 1 there, -1 back)"""
        h = self.to_middle; q = minute % (4 * h); way = 1 if q < 2 * h else -1; q %= 2 * h; first = q <= h; u = q if first else 2 * h - q; i = min(len(self.T) - 2, max(0, bisect_right(self.T, u) - 1)); k = (u - self.T[i]) / (self.T[i + 1] - self.T[i]); s = max(0.0, self.S[i] + (self.S[i + 1] - self.S[i]) * k)
        return (-s if first else s) / self.L * way, self.V[i] + (self.V[i + 1] - self.V[i]) * k, max(0.0, KM - math.hypot(s, self.d)), way


if __name__ == '__main__':
    a, b = [[float(q) for q in x.split(',')] for x in sys.argv[1:3]]; f = Fall(half_angle(a, b))
    print(f'straight {2 * f.L:,.0f} km, over the ground {2 * f.half * KM:,.0f} km, deepest {KM - f.d:,.0f} km, slope at the mouth {math.degrees(f.half):.0f} degrees, after 1 minute {f.at(1)[1] * 1000:.0f} m/s, middle after {f.to_middle:.1f} min at {f.top_speed:.1f} km/s, other side after {2 * f.to_middle:.1f} min')
