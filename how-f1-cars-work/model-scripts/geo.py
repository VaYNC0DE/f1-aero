"""Small geometry kit: splines, lofts, tubes, lathes, auto-smoothed normals, mirroring."""

import numpy as np
from numba import njit, prange
from scipy.interpolate import PchipInterpolator, Akima1DInterpolator

PI = np.pi


# ---------- curves ----------
def bspline_closed(ctrl, n):
    """Uniform cubic B-spline through a closed control polygon, n samples."""
    c = np.asarray(ctrl, float)
    m = len(c)
    t = np.linspace(0, m, n, endpoint=False)
    i = np.floor(t).astype(int)
    f = (t - i)[:, None]
    p0, p1, p2, p3 = c[(i - 1) % m], c[i % m], c[(i + 1) % m], c[(i + 2) % m]
    return (
        (1 - f) ** 3 * p0
        + (3 * f**3 - 6 * f**2 + 4) * p1
        + (-3 * f**3 + 3 * f**2 + 3 * f + 1) * p2
        + f**3 * p3
    ) / 6


def bspline_open(ctrl, n):
    c = np.asarray(ctrl, float)
    c = np.vstack([2 * c[0] - c[1], c, 2 * c[-1] - c[-2]])
    m = len(c) - 3
    t = np.linspace(0, m, n)
    i = np.minimum(np.floor(t).astype(int), m - 1)
    f = (t - i)[:, None]
    p0, p1, p2, p3 = c[i], c[i + 1], c[i + 2], c[i + 3]
    return (
        (1 - f) ** 3 * p0
        + (3 * f**3 - 6 * f**2 + 4) * p1
        + (-3 * f**3 + 3 * f**2 + 3 * f + 1) * p2
        + f**3 * p3
    ) / 6


def catmull(pts, n):
    """Centripetal-ish Catmull-Rom through points (interpolating)."""
    p = np.asarray(pts, float)
    d = np.r_[0, np.cumsum(np.sqrt(np.linalg.norm(np.diff(p, axis=0), axis=1)) + 1e-9)]
    f = Akima1DInterpolator(d, p, axis=0) if len(p) > 2 else None
    s = np.linspace(0, d[-1], n)
    return f(s) if f is not None else p[0] + (p[1] - p[0]) * (s / d[-1])[:, None]


def table(rows):
    """rows: [(key, v1, v2, ...)] -> function(key) -> array, monotone interpolation, clamped ends."""
    r = np.array(sorted(rows, key=lambda a: a[0]), float)
    f = PchipInterpolator(r[:, 0], r[:, 1:], axis=0)
    lo, hi = r[0, 0], r[-1, 0]
    return lambda k: f(np.clip(k, lo, hi))


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


# ---------- meshes ----------
class Mesh:
    """P: points, I: triangles as triples of point numbers, N: normals, UV: position in a texture."""

    __slots__ = ('P', 'I', 'N', 'UV')

    def __init__(s, P, I, N=None, UV=None):
        s.P = np.asarray(P, np.float64).reshape(-1, 3)
        s.I = np.asarray(I, np.int64).reshape(-1, 3)
        s.N = None if N is None else np.asarray(N, np.float64)
        s.UV = None if UV is None else np.asarray(UV, np.float64)

    def copy(s):
        return Mesh(
            s.P.copy(),
            s.I.copy(),
            None if s.N is None else s.N.copy(),
            None if s.UV is None else s.UV.copy(),
        )

    def move(s, x=0, y=0, z=0):
        s.P = s.P + np.array([x, y, z], float)
        return s

    def xf(s, M):
        M = np.asarray(M, float)
        s.P = s.P @ M[:3, :3].T + (M[:3, 3] if M.shape[0] == 4 else 0)
        if s.N is not None:
            s.N = s.N @ np.linalg.inv(M[:3, :3])
            s.N /= np.linalg.norm(s.N, axis=1, keepdims=True) + 1e-12
        if np.linalg.det(M[:3, :3]) < 0:
            s.I = s.I[:, ::-1]
        return s

    def flip(s):
        s.I = s.I[:, ::-1]
        if s.N is not None:
            s.N = -s.N
        return s


def rot(axis, a):
    c, s = np.cos(a), np.sin(a)
    return np.array(
        {
            'x': [[1, 0, 0], [0, c, -s], [0, s, c]],
            'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]],
            'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]],
        }[axis],
        float,
    )


def mirror(m):
    return m.copy().xf(np.diag([-1.0, 1.0, 1.0]))


def both(m):
    return merge([m, mirror(m)])


def merge(ms):
    P, I, N, U, o = [], [], [], [], 0
    hasN = all(m.N is not None for m in ms)
    hasU = any(m.UV is not None for m in ms)
    for m in ms:
        P.append(m.P)
        I.append(m.I + o)
        o += len(m.P)
        if hasN:
            N.append(m.N)
        if hasU:
            U.append(m.UV if m.UV is not None else np.zeros((len(m.P), 2)))
    return Mesh(
        np.vstack(P), np.vstack(I), np.vstack(N) if hasN else None, np.vstack(U) if hasU else None
    )


def grid(P, closed_u=False, closed_v=False, UV=None):
    """P[v][u] -> 3. Quad grid as triangles."""
    P = np.asarray(P, float)
    nv, nu = P.shape[:2]
    vi = np.arange(nv if closed_v else nv - 1)
    ui = np.arange(nu if closed_u else nu - 1)
    V, U = np.meshgrid(vi, ui, indexing='ij')
    V2, U2 = (V + 1) % nv, (U + 1) % nu
    a, b, c, d = V * nu + U, V * nu + U2, V2 * nu + U2, V2 * nu + U
    I = np.concatenate(
        [np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)]
    )
    if UV is None:
        uu, vv = np.meshgrid(np.linspace(0, 1, nu), np.linspace(0, 1, nv))
        UV = np.stack([uu, vv], -1)
    return Mesh(P.reshape(-1, 3), I, UV=np.asarray(UV).reshape(-1, 2))


def cap(ring, flip=False):
    r = np.asarray(ring, float)
    n = len(r)
    c = r.mean(0)
    I = [[n, i, (i + 1) % n] for i in range(n)]
    m = Mesh(np.vstack([r, c]), I, UV=np.zeros((n + 1, 2)))
    return m.flip() if flip else m


def capstrip(ring, flip=False):
    """Cap for an airfoil-like ring: zips upper to lower side, no fan center."""
    r = np.asarray(ring, float)
    n = len(r)
    I = []
    i, j = 0, n - 1
    while i + 1 < j:
        I.append([i, i + 1, j])
        if i + 1 < j - 1:
            I.append([i + 1, j - 1, j])
        i += 1
        j -= 1
    m = Mesh(r, I, UV=np.zeros((n, 2)))
    return m.flip() if flip else m


def loft(rings, cap0=False, cap1=False, strip=False, closed_v=False):
    R = np.asarray(rings, float)
    ms = [grid(R, closed_u=True, closed_v=closed_v)]
    f = capstrip if strip else cap
    if cap0:
        ms.append(f(R[0], flip=False))
    if cap1:
        ms.append(f(R[-1], flip=True))
    return orient(merge(ms))


def orient(m):
    """Make a closed-ish mesh face outward (signed volume positive)."""
    a, b, c = m.P[m.I[:, 0]], m.P[m.I[:, 1]], m.P[m.I[:, 2]]
    o = m.P.mean(0)
    if np.einsum('ij,ij->i', a - o, np.cross(b - o, c - o)).sum() < 0:
        m.flip()
    return m


def frames(path, up=(0, 1, 0)):
    p = np.asarray(path, float)
    t = np.gradient(p, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-12
    up = np.asarray(up, float)
    s = np.cross(np.broadcast_to(up, t.shape), t)
    l = np.linalg.norm(s, axis=1, keepdims=True)
    s = np.where(l > 1e-4, s / np.maximum(l, 1e-9), np.array([1.0, 0, 0]))
    u = np.cross(t, s)
    return t, s, u


def tube(path, ra, rb=None, n=20, up=(0, 1, 0), caps=True, shape=None, closed=False):
    """Sweep an ellipse (ra along side, rb along up) or a given 2D shape along a path."""
    p = np.asarray(path, float)
    m = len(p)
    _, s, u = frames(p, up)
    ra = np.broadcast_to(np.asarray(ra, float), (m,))
    rb = ra if rb is None else np.broadcast_to(np.asarray(rb, float), (m,))
    if shape is None:
        a = np.linspace(0, 2 * PI, n, endpoint=False)
        shape = np.stack([np.cos(a), np.sin(a)], -1)
    R = (
        p[:, None]
        + s[:, None] * (shape[None, :, 0, None] * ra[:, None, None])
        + u[:, None] * (shape[None, :, 1, None] * rb[:, None, None])
    )
    if closed:
        return orient(grid(R, closed_u=True, closed_v=True))
    return loft(R, caps, caps)


def lathe(prof, n=64, axis='x', closed=False, a0=0, a1=2 * PI):
    """prof: [(radius, along)]. Revolve about axis."""
    pr = np.asarray(prof, float)
    full = abs(a1 - a0 - 2 * PI) < 1e-6
    a = np.linspace(a0, a1, n, endpoint=not full)
    r, h = pr[:, 0], pr[:, 1]
    c, s = np.cos(a)[:, None], np.sin(a)[:, None]
    if axis == 'x':
        P = np.stack([np.broadcast_to(h, (n, len(h))), r * c, r * s], -1)
    elif axis == 'y':
        P = np.stack([r * s, np.broadcast_to(h, (n, len(h))), r * c], -1)
    else:
        P = np.stack([r * c, r * s, np.broadcast_to(h, (n, len(h)))], -1)
    L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))]
    L /= L[-1] + 1e-12
    uu, vv = np.meshgrid(L, np.linspace(0, 1, n))
    return grid(P, closed_u=closed, closed_v=full, UV=np.stack([vv, uu], -1))


def box(cx, cy, cz, sx, sy, sz, r=0.0, k=3):
    """Box with optional rounded edges (all three axes)."""
    if r <= 0:
        v = np.array([[x, y, z] for x in (-0.5, 0.5) for y in (-0.5, 0.5) for z in (-0.5, 0.5)]) * [
            sx,
            sy,
            sz,
        ] + [cx, cy, cz]
        q = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        return orient(
            Mesh(v, [t for a, b, c, d in q for t in ((a, b, c), (a, c, d))], UV=np.zeros((8, 2)))
        )
    a = np.linspace(0, PI / 2, k + 1)
    ring = []
    for qx, qy, s in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        for t in a + s * PI / 2:
            ring.append([qx * (sx / 2 - r) + r * np.cos(t), qy * (sy / 2 - r) + r * np.sin(t)])
    ring = np.array(ring)
    rings = []
    for sgn in (-1, 1):
        for t in (a if sgn < 0 else a[::-1]):
            q = r * (1 - np.sin(t))
            zz = sgn * (sz / 2 - r + r * np.cos(t))
            n = ring.copy()
            n[:, 0] -= np.sign(n[:, 0]) * np.minimum(q, np.abs(n[:, 0]))
            n[:, 1] -= np.sign(n[:, 1]) * np.minimum(q, np.abs(n[:, 1]))
            rings.append(np.c_[n, np.full(len(n), zz)])
    R = np.array(rings) + [cx, cy, cz]
    return loft(R, True, True)


def cyl(p0, p1, r0, r1=None, n=24, caps=True):
    p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
    d = p1 - p0
    up = (0, 1, 0) if abs(d[1]) < 0.9 * np.linalg.norm(d) else (0, 0, 1)
    return tube(
        np.array([p0, p1]), np.array([r0, r1 if r1 is not None else r0]), n=n, up=up, caps=caps
    )


def sphere(c, r, nu=32, nv=18, s=(1, 1, 1)):
    v = np.linspace(0, PI, nv)
    prof = np.c_[np.sin(v), np.cos(v)] * r
    m = lathe(prof, nu, 'y')
    m.P = m.P * np.array(s) + np.array(c)
    return orient(m)


# ---------- auto smooth ----------
@njit(cache=True)
def _autosmooth(I, FN, FA, vs, vf, cosT):
    nf = len(I)
    CN = np.zeros((nf, 3, 3))
    for f in range(nf):
        for c in range(3):
            v = I[f, c]
            ax = FN[f, 0]
            ay = FN[f, 1]
            az = FN[f, 2]
            sx = sy = sz = 0.0
            for k in range(vs[v], vs[v + 1]):
                g = vf[k]
                d = ax * FN[g, 0] + ay * FN[g, 1] + az * FN[g, 2]
                if d > cosT:
                    w = FA[g]
                    sx += w * FN[g, 0]
                    sy += w * FN[g, 1]
                    sz += w * FN[g, 2]
            l = (sx * sx + sy * sy + sz * sz) ** 0.5 + 1e-30
            CN[f, c, 0] = sx / l
            CN[f, c, 1] = sy / l
            CN[f, c, 2] = sz / l
    return CN


def shade(m, angle=38, weld=1e-6):
    """Split-vertex smooth normals: smooth where faces meet under `angle` degrees."""
    q = np.round(m.P / weld).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.ravel()
    W = inv[m.I]
    ok = (W[:, 0] != W[:, 1]) & (W[:, 1] != W[:, 2]) & (W[:, 2] != W[:, 0])
    I = m.I[ok]
    W = W[ok]
    a, b, c = m.P[I[:, 0]], m.P[I[:, 1]], m.P[I[:, 2]]
    n = np.cross(b - a, c - a)
    A = np.linalg.norm(n, axis=1)
    ok = A > 1e-14
    I, W, n, A = I[ok], W[ok], n[ok], A[ok]
    FN = n / A[:, None]
    nv = W.max() + 1
    order = np.argsort(W.ravel(), kind='stable')
    vf = (order // 3).astype(np.int64)
    vs = np.r_[0, np.cumsum(np.bincount(W.ravel(), minlength=nv))].astype(np.int64)
    CN = _autosmooth(W.astype(np.int64), FN, A, vs, vf, np.cos(np.radians(angle)))
    P = m.P[I].reshape(-1, 3)
    N = CN.reshape(-1, 3)
    U = (m.UV if m.UV is not None else np.zeros((len(m.P), 2)))[I].reshape(-1, 2)
    key = np.c_[np.round(P / weld), np.round(N * 512), np.round(U * 16384)].astype(np.int64)
    _, idx, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    return Mesh(P[idx], inv.reshape(-1, 3), N[idx], U[idx])


# ---------- airfoils ----------
def foil(chord, thick=0.10, camber=0.10, n=22, te=0.0016, pos=0.42):
    """Closed ring (z back from LE, y up), inverted wing section: camber bulges DOWN. Starts at TE upper, runs over top to LE, back underneath."""
    t = (1 - np.cos(np.linspace(0, PI, n))) / 2
    yt = (
        5
        * thick
        * (0.2969 * np.sqrt(t) - 0.1260 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1036 * t**4)
    )
    yc = -np.where(
        t < pos,
        camber / pos**2 * (2 * pos * t - t**2),
        camber / (1 - pos) ** 2 * (1 - 2 * pos + 2 * pos * t - t**2),
    )
    up = np.c_[t * chord, (yc + yt) * chord + te / 2 * t]
    lo = np.c_[t * chord, (yc - yt) * chord - te / 2 * t]
    return np.vstack([up[::-1], lo[1:]])
