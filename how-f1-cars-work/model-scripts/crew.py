"""One stylized pit-crew figure: smooth-blended volumes -> light mesh, with skin weights for 16 bones. Meters; faces +Z, left hand at +X, origin at the hips."""

import time

import numpy as np
from numba import njit, prange
from skimage.measure import marching_cubes
from scipy.ndimage import map_coordinates
import fast_simplification as fs, scipy.sparse as sp
from geo import *

u = lambda v: np.asarray(v, float) / np.linalg.norm(v)
# ---------------------------------------------------------------- bind pose: a loose, half-bent stance so elbows and knees fold cleanly
L = dict(uarm=0.290, farm=0.262, thigh=0.430, shin=0.420)
J = dict(
    pelvis=[0, 0, 0],
    spine=[0, 0.10, 0],
    chest=[0, 0.25, 0],
    head=[0, 0.548, 0.0],
    shoulder=[0.186, 0.445, -0.005],
    hip=[0.095, -0.035, 0],
)
D = dict(
    uarm=u([0.62, -0.76, 0.20]),
    farm=u([0.30, -0.52, 0.80]),
    thigh=u([0.13, -0.86, 0.49]),
    shin=u([0.05, -0.93, -0.36]),
)
J = {k: np.array(v, float) for k, v in J.items()}
J['elbow'] = J['shoulder'] + D['uarm'] * L['uarm']
J['wrist'] = J['elbow'] + D['farm'] * L['farm']
J['knee'] = J['hip'] + D['thigh'] * L['thigh']
J['ankle'] = J['knee'] + D['shin'] * L['shin']
HF = D['farm']
HP = u(np.cross(HF, np.cross([-1.0, 0, 0], HF)))
HT = np.cross(HP, HF)  # fingers, palm normal (inwards), thumb side
if HT[1] < 0:
    HT = -HT
BONES = ['pelvis', 'spine', 'chest', 'head', 'uarm', 'farm', 'hand', 'thigh', 'shin', 'foot']
B = {k: i for i, k in enumerate(BONES)}

prims = []  # kind, bone, k, a(3), b(3), r1, r2, r3, R(9)


def cone(b, a, c, r1, r2, k=0.03):
    prims.append([0, B[b], k, *a, *c, r1, r2, 0, *np.eye(3).ravel()])


def ell(b, c, r, k=0.03, R=np.eye(3)):
    prims.append([1, B[b], k, *c, 0, 0, 0, *r, *np.asarray(R).ravel()])


def rbox(b, c, h, r, k=0.02, R=np.eye(3)):
    prims.append([2, B[b], k, *c, r, 0, 0, *h, *np.asarray(R).ravel()])


v = lambda *a: np.array(a, float)
# torso in a loose overall
ell('pelvis', v(0, -0.020, -0.006), (0.178, 0.132, 0.130), 0)
ell('pelvis', v(0.078, -0.066, -0.020), (0.100, 0.100, 0.104), 0.06)
ell('spine', v(0, 0.130, 0.002), (0.168, 0.180, 0.132), 0.07)
ell('chest', v(0, 0.315, 0.000), (0.192, 0.195, 0.142), 0.07)
cone('chest', v(0, 0.505, -0.012), v(0, 0.545, -0.010), 0.078, 0.074, 0.015)
cone('chest', v(0, 0.425, -0.012), v(0.140, 0.432, -0.010), 0.080, 0.076, 0.05)
cone('chest', v(0, 0.500, -0.018), v(0.150, 0.440, -0.010), 0.058, 0.066, 0.05)
# arm and mitt
cone('uarm', J['shoulder'], J['elbow'], 0.078, 0.062, 0.035)
cone('farm', J['elbow'], J['wrist'] - HF * 0.035, 0.063, 0.050, 0.030)
cone('farm', J['wrist'] - HF * 0.045, J['wrist'] - HF * 0.012, 0.051, 0.049, 0.006)
RH = np.stack([HP, HT, HF], 1)  # columns: palm, thumb, fingers
rbox('hand', J['wrist'] + HF * 0.046, (0.015, 0.040, 0.040), 0.014, 0.020, RH)
c, s_ = np.cos(0.62), np.sin(0.62)
F2 = HF * c + HP * s_
P2 = HP * c - HF * s_
rbox(
    'hand',
    J['wrist'] + HF * 0.100 + HP * 0.014,
    (0.011, 0.040, 0.027),
    0.013,
    0.022,
    np.stack([P2, HT, F2], 1),
)
c, s_ = np.cos(1.5), np.sin(1.5)
F3 = HF * c + HP * s_
P3 = HP * c - HF * s_
rbox(
    'hand',
    J['wrist'] + HF * 0.122 + HP * 0.048,
    (0.010, 0.038, 0.019),
    0.012,
    0.020,
    np.stack([P3, HT, F3], 1),
)
cone(
    'hand',
    J['wrist'] + HF * 0.030 + HT * 0.030,
    J['wrist'] + HF * 0.078 + HT * 0.048 + HP * 0.040,
    0.023,
    0.017,
    0.018,
)
# leg, knee pad, boot
cone('thigh', J['hip'], J['knee'], 0.108, 0.080, 0.050)
cone('shin', J['knee'], J['ankle'] - D['shin'] * 0.05, 0.076, 0.062, 0.035)
ell('shin', J['knee'] + D['shin'] * 0.14 + v(0, 0, -0.016), (0.066, 0.120, 0.070), 0.04)
kf = u(np.cross(np.cross(D['shin'], [0, 0, 1.0]), D['shin']))
kr = np.stack([u(np.cross(-D['shin'], kf)), -D['shin'], kf], 1)
ell('shin', J['knee'] + kf * 0.034 + D['shin'] * 0.012, (0.062, 0.086, 0.050), 0.010, kr)
ay = J['ankle'][1]
rbox('foot', J['ankle'] + v(0, -0.048, 0.058), (0.030, 0.020, 0.108), 0.022, 0.026)
ell('foot', J['ankle'] + v(0, -0.040, 0.118), (0.052, 0.036, 0.064), 0.025)
cone(
    'foot', J['ankle'] + v(0, 0.030, -0.004), J['ankle'] + v(0, -0.030, -0.012), 0.058, 0.052, 0.012
)
SOLE = ay - 0.085
# helmet over a balaclava
H = v(0, 0.688, 0.008)
cone('head', v(0, 0.520, -0.012), v(0, 0.610, 0.000), 0.062, 0.066, 0.020)
ell('head', H, (0.130, 0.150, 0.156), 0.010)
ell('head', H + v(0, -0.066, 0.050), (0.101, 0.076, 0.112), 0.035)
A = np.array(prims, np.float64)


@njit(fastmath=True, cache=True)
def sd(px, py, pz, q):
    if q[0] == 0:
        ax, ay, az = q[3], q[4], q[5]
        bx, by, bz = q[6] - ax, q[7] - ay, q[8] - az
        r1, r2 = q[9], q[10]
        l2 = bx * bx + by * by + bz * bz
        rr = r1 - r2
        a2 = l2 - rr * rr
        il2 = 1 / l2
        x, y, z = px - ax, py - ay, pz - az
        yy = x * bx + y * by + z * bz
        zz = yy - l2
        e0, e1, e2 = x * l2 - bx * yy, y * l2 - by * yy, z * l2 - bz * yy
        x2 = e0 * e0 + e1 * e1 + e2 * e2
        y2 = yy * yy * l2
        z2 = zz * zz * l2
        k = np.sign(rr) * rr * rr * x2
        if np.sign(zz) * a2 * z2 > k:
            return (x2 + z2) ** 0.5 * il2 - r2
        if np.sign(yy) * a2 * y2 < k:
            return (x2 + y2) ** 0.5 * il2 - r1
        return ((x2 * a2 * il2) ** 0.5 + yy * rr) * il2 - r1
    x, y, z = px - q[3], py - q[4], pz - q[5]
    R = q[12:]
    a, b, c = (
        x * R[0] + y * R[3] + z * R[6],
        x * R[1] + y * R[4] + z * R[7],
        x * R[2] + y * R[5] + z * R[8],
    )
    if q[0] == 1:
        r1, r2, r3 = q[9], q[10], q[11]
        k0 = ((a / r1) ** 2 + (b / r2) ** 2 + (c / r3) ** 2) ** 0.5
        k1 = ((a / r1**2) ** 2 + (b / r2**2) ** 2 + (c / r3**2) ** 2) ** 0.5
        return k0 * (k0 - 1) / max(k1, 1e-9)
    a, b, c = abs(a) - q[9], abs(b) - q[10], abs(c) - q[11]
    return (max(a, 0) ** 2 + max(b, 0) ** 2 + max(c, 0) ** 2) ** 0.5 + min(max(a, b, c), 0) - q[6]


@njit(fastmath=True, parallel=True, cache=True)
def field(xs, ys, zs, A, sole, hy):
    F = np.empty((len(zs), len(ys), len(xs)), np.float32)
    for i in prange(len(zs)):
        for j in range(len(ys)):
            for k in range(len(xs)):
                f = 9.0
                for q in A:
                    d = sd(xs[k], ys[j], zs[i], q)
                    if q[2] > 0:
                        h = max(q[2] - abs(f - d), 0.0) / q[2]
                        f = min(f, d) - h * h * q[2] * 0.25
                    else:
                        f = min(f, d)
                f = max(f, sole - ys[j])
                F[i, j, k] = f
    return F


def build(tris=2300, helmet=760, vox=0.0075):
    # the helmet is its own closed shape, so it can stay round while the overall is thinned out
    hel = (A[:, 1] == B['head']) & (A[:, 3 + 1] > 0.55) & (A[:, 0] == 1)
    H_ = A[hel].copy()
    H_[0, 2] = 0
    return merge([build1(A[~hel], tris, vox), build1(H_, helmet, vox)])


def build1(A, tris, vox):
    x = np.arange(0, 0.66, vox)
    y = np.arange(SOLE - 0.04, 0.90, vox)
    z = np.arange(-0.42, 0.46, vox)
    F = field(x, y, z, A, SOLE, 0.0)
    G = np.concatenate([F[:, :, :0:-1], F], 2)
    V, T, _, _ = marching_cubes(G, 0.0)
    V, T = fs.simplify((V * vox).astype(np.float32), T.astype(np.int32), target_count=tris, agg=7)
    P = np.c_[V[:, 2] - (len(x) - 1) * vox, V[:, 1] + y[0], V[:, 0] + z[0]].astype(float)
    keep = np.unique(T)
    mp = np.full(len(P), -1)
    mp[keep] = np.arange(len(keep))
    P, T = P[keep], mp[T]
    q = lambda d: map_coordinates(
        F,
        np.stack(
            [
                (P[:, 2] + d[2] - z[0]) / vox,
                (P[:, 1] + d[1] - y[0]) / vox,
                np.abs(P[:, 0] + d[0]) / vox,
            ]
        ),
        order=1,
        mode='nearest',
    )
    e = vox * 1.1
    N = np.stack(
        [q((e, 0, 0)) - q((-e, 0, 0)), q((0, e, 0)) - q((0, -e, 0)), q((0, 0, e)) - q((0, 0, -e))],
        -1,
    )
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    if (fn * N[T[:, 0]]).sum() < 0:
        T = T[:, ::-1]
    return Mesh(P, T, N)


NEAR = {
    'pelvis': ['spine', 'thigh'],
    'spine': ['pelvis', 'chest'],
    'chest': ['spine', 'head', 'uarm'],
    'head': ['chest'],
    'uarm': ['chest', 'farm'],
    'farm': ['uarm', 'hand'],
    'hand': ['farm'],
    'thigh': ['pelvis', 'shin'],
    'shin': ['thigh', 'foot'],
    'foot': ['shin'],
}


def weights(P, I):
    """Four influences: nearest volume plus its neighbours in the body, blended over a few centimetres. Right-side limbs use bones 10-15."""
    X = np.c_[np.abs(P[:, 0]), P[:, 1:]]
    Dm = np.full((len(P), 10), 9.0)
    for q in A:
        if q[0] == 1 and q[1] == B['shin'] and q[2] < 0.02:
            pass
        d = np.array([sd(a, b, c, q) for a, b, c in X])
        Dm[:, int(q[1])] = np.minimum(Dm[:, int(q[1])], d)
    pr = Dm.argmin(1)
    M = np.zeros((10, 10))
    for k, n in NEAR.items():
        M[B[k], [B[k]] + [B[i] for i in n]] = 1
    # along the joint axis, so a crease sits exactly at the joint
    W = (
        np.exp(
            -(
                np.maximum(Dm - Dm.min(1, keepdims=True), 0)
                / np.where(pr < 3, 0.045, 0.017)[:, None]
            )
        )
        * M[pr]
    )
    W /= W.sum(1, keepdims=True)
    # even the weights out over the surface so stripes stay straight when the figure bends
    nb = sp.coo_matrix(
        (
            np.ones(6 * len(I)),
            (
                np.r_[I[:, 0], I[:, 1], I[:, 2], I[:, 1], I[:, 2], I[:, 0]],
                np.r_[I[:, 1], I[:, 2], I[:, 0], I[:, 0], I[:, 1], I[:, 2]],
            ),
        ),
        shape=(len(P), len(P)),
    ).tocsr()
    nb = sp.diags(1 / np.maximum(np.asarray(nb.sum(1)).ravel(), 1)) @ nb
    for _ in range(14):
        W = 0.5 * W + 0.5 * (nb @ W)
    # helmet stays rigid, and so do mitts and boots away from the wrist and ankle
    W[(P[:, 1] > 0.560)] = np.eye(10)[B['head']]
    hx = (X - J['wrist']) @ HF
    W[(hx > 0.035) & (pr == B['hand'])] = np.eye(10)[B['hand']]
    W[(X[:, 1] < J['ankle'][1] - 0.02) & (X[:, 1] < -0.6)] = np.eye(10)[B['foot']]
    W /= W.sum(1, keepdims=True)
    full = np.zeros((len(P), 16))
    mid = W[:, :4]
    limb = W[:, 4:]
    full[:, :4] = mid
    R = P[:, 0] < 0
    full[~R, 4:10] = limb[~R]
    full[R, 10:16] = limb[R]
    ix = np.argsort(-full, 1)[:, :4]
    w = np.take_along_axis(full, ix, 1)
    w /= w.sum(1, keepdims=True)
    return ix, w, pr


if __name__ == '__main__':
    t = time.time()
    m = build()
    ix, w, pr = weights(m.P, m.I)
    print(
        'figure',
        len(m.P),
        'verts',
        len(m.I),
        'tris',
        round(time.time() - t, 1),
        's',
        'height',
        m.P[:, 1].max() - m.P[:, 1].min(),
    )
    print({k: j.round(3).tolist() for k, j in J.items()}, 'sole', round(SOLE, 3))
    from preview import render
    import cv2

    m2 = Mesh(m.P + [0, -SOLE, 0], m.I, m.N)
    fn = m.P[m.I].mean(1)
    al = np.abs(fn[:, 0])
    col = np.where(fn[:, 1] > 0.575, 1, 0)
    a = Mesh(m2.P, m2.I[col == 0], m2.N)
    b = Mesh(m2.P, m2.I[col == 1], m2.N)
    M_ = [(a, (0.06, 0.065, 0.07), 0.8, 0), (b, (0.004, 0.50, 0.42), 0.2, 0)]
    ims = [
        render(M_, e, (0, 0.85, 0), fov=24, size=(430, 640), path='preview.png', ss=2)
        for e in ((0, 1.2, 5), (3.2, 1.3, 3.6), (4.6, 1.1, 0.01), (-2.8, 1.6, -3.8))
    ]
    cv2.imwrite('preview.png', np.hstack(ims)[..., ::-1])
