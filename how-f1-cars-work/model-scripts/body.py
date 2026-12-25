"""Main bodywork: nose, monocoque, sidepods, airbox and engine cover blended as one implicit surface."""

import numpy as np, time
from numba import njit, prange
from scipy.interpolate import PchipInterpolator
from scipy.ndimage import gaussian_filter1d, map_coordinates
from skimage.measure import marching_cubes
from geo import *

H = 0.005
Z0, Z1, Y0, Y1, X1 = -2.32, 3.00, 0.02, 1.07, 0.82
zs = np.arange(Z0, Z1 + H / 2, H)
ys = np.arange(Y0, Y1 + H / 2, H)
xs = np.arange(0, X1 + H / 2, H)
K, NY, NX = len(zs), len(ys), len(xs)


@njit(parallel=True, fastmath=True, cache=True)
def poly_sdf(poly, k0, xs, ys, out):
    n = poly.shape[1]
    for k in prange(poly.shape[0]):
        for j in range(len(ys)):
            y = ys[j]
            for i in range(len(xs)):
                x = xs[i]
                dm = 1e9
                s = 1.0
                ax = poly[k, n - 1, 0]
                ay = poly[k, n - 1, 1]
                for q in range(n):
                    bx = poly[k, q, 0]
                    by = poly[k, q, 1]
                    ex = bx - ax
                    ey = by - ay
                    wx = x - ax
                    wy = y - ay
                    t = (wx * ex + wy * ey) / (ex * ex + ey * ey + 1e-12)
                    t = 0.0 if t < 0 else (1.0 if t > 1 else t)
                    dx = wx - ex * t
                    dy = wy - ey * t
                    d = dx * dx + dy * dy
                    if d < dm:
                        dm = d
                    if (ay > y) != (by > y) and x < ax + (y - ay) * ex / (
                        ey + (1e-30 if ey == 0 else 0.0)
                    ):
                        s = -s
                    ax = bx
                    ay = by
                out[k0 + k, j, i] = s * dm**0.5
    return out


@njit(parallel=True, fastmath=True, cache=True)
def smin(a, b, k):
    A = a.ravel()
    B = b.ravel()
    for i in prange(A.size):
        h = k - abs(A[i] - B[i])
        h = h / k if h > 0 else 0.0
        A[i] = min(A[i], B[i]) - h * h * k * 0.25


@njit(parallel=True, fastmath=True, cache=True)
def smax(a, b, k):
    A = a.ravel()
    B = b.ravel()
    for i in prange(A.size):
        h = k - abs(A[i] - B[i])
        h = h / k if h > 0 else 0.0
        A[i] = max(A[i], B[i]) + h * h * k * 0.25


def stations(rows, z, sig=0.045):
    """rows: {z: [(x,y),...]} half sections -> smoothly interpolated control points at each z."""
    k = np.array(sorted(rows))
    A = np.array([rows[q] for q in k], float)
    fine = np.arange(k[0] - 0.6, k[-1] + 0.6, 0.005)
    f = PchipInterpolator(k, A.reshape(len(k), -1), axis=0)
    V = f(np.clip(fine, k[0], k[-1]))
    lo, hi = fine < k[0], fine > k[-1]  # linear extension keeps the end slopes through the blur
    V[lo] = f(k[0]) + (fine[lo] - k[0])[:, None] * f(k[0], 1)
    V[hi] = f(k[-1]) + (fine[hi] - k[-1])[:, None] * f(k[-1], 1)
    V = gaussian_filter1d(V, sig / 0.005, axis=0, mode='nearest')
    out = np.stack([np.interp(z, fine, V[:, i]) for i in range(V.shape[1])], -1)
    return out.reshape(len(z), A.shape[1], 2)


def sections(rows, z, n=96, sym=True, sig=0.045):
    C = stations(rows, z, sig)
    P = []
    for c in C:
        if sym:
            c = np.vstack(
                [c, (c * [-1, 1])[-2:0:-1]]
            )  # first and last control points sit on the centerline
        P.append(bspline_closed(c, n))
    return np.array(P)


def field(rows, z0, z1, cap0=None, cap1=None, **kw):
    """Signed distance of a lofted section between z0 and z1. caps: (fn(y)->z limit, blend)."""
    f = np.full((K, NY, NX), 1.0, np.float32)
    a, b = max(0, np.searchsorted(zs, z0 - 0.001)), min(K, np.searchsorted(zs, z1 + 0.001))
    poly_sdf(sections(rows, zs[a:b], **kw), a, xs, ys, f)
    Y = ys[None, :, None]
    Z = zs[:, None, None]
    for c, sg in ((cap0, -1), (cap1, 1)):
        if c is None:
            continue
        lim, k = c
        d = np.broadcast_to(sg * (Z - lim(Y)), f.shape).astype(np.float32)
        smax(f, np.ascontiguousarray(d), k)
    return f


# ------------------------------------------------------------------ section tables (meters, left half)
# Nose and monocoque: bottom center, bottom corner, flank, shoulder, top corner, top center
def tub(yb, yt, wb, wm, wt, ym=None, cr=0.012):
    ym = yb + (yt - yb) * 0.55 if ym is None else ym
    return [
        (0, yb - 0.004),
        (wb * 0.7, yb - 0.002),
        (wb * 1.08, yb + 0.016),
        (wm * 1.03, ym - (ym - yb) * 0.35),
        (wm * 1.05, ym + (yt - ym) * 0.35),
        (wt * 1.10, yt - 0.004),
        (wt * 0.72, yt + 0.010),
        (0, yt + cr),
    ]


NOSE = {
    2.960: tub(0.182, 0.236, 0.060, 0.080, 0.060, cr=0.004),
    2.900: tub(0.168, 0.258, 0.072, 0.096, 0.074, cr=0.006),
    2.780: tub(0.170, 0.302, 0.080, 0.108, 0.084, cr=0.008),
    2.600: tub(0.186, 0.358, 0.088, 0.120, 0.092),
    2.400: tub(0.214, 0.414, 0.096, 0.134, 0.102),
    2.150: tub(0.252, 0.480, 0.104, 0.152, 0.116),
    1.900: tub(0.284, 0.546, 0.112, 0.172, 0.134),
    1.600: tub(0.300, 0.608, 0.124, 0.194, 0.152),
    1.300: tub(0.290, 0.650, 0.140, 0.222, 0.176),
    1.000: tub(0.236, 0.678, 0.168, 0.262, 0.214),
    0.7500: tub(0.166, 0.692, 0.206, 0.302, 0.258),
    0.5000: tub(0.110, 0.700, 0.240, 0.334, 0.292),
    0.2000: tub(0.080, 0.712, 0.262, 0.352, 0.306),
    -0.100: tub(0.070, 0.722, 0.272, 0.358, 0.300),
    -0.400: tub(0.070, 0.610, 0.272, 0.340, 0.200),
}
# Sidepod: inner top, top, shoulder, flank, lower lip, undercut, foot, inner bottom
POD = {
    0.560: [
        (0.22, 0.668),
        (0.36, 0.664),
        (0.61, 0.655),
        (0.748, 0.640),
        (0.770, 0.565),
        (0.735, 0.488),
        (0.52, 0.462),
        (0.34, 0.458),
        (0.22, 0.458),
    ],
    0.400: [
        (0.22, 0.674),
        (0.36, 0.670),
        (0.62, 0.660),
        (0.762, 0.644),
        (0.786, 0.560),
        (0.748, 0.470),
        (0.54, 0.434),
        (0.36, 0.420),
        (0.22, 0.410),
    ],
    0.200: [
        (0.22, 0.684),
        (0.36, 0.676),
        (0.63, 0.656),
        (0.774, 0.632),
        (0.798, 0.538),
        (0.758, 0.430),
        (0.54, 0.372),
        (0.42, 0.330),
        (0.22, 0.300),
    ],
    -0.10: [
        (0.22, 0.690),
        (0.36, 0.676),
        (0.63, 0.636),
        (0.778, 0.600),
        (0.804, 0.498),
        (0.766, 0.378),
        (0.58, 0.270),
        (0.50, 0.180),
        (0.22, 0.120),
    ],
    -0.40: [
        (0.22, 0.672),
        (0.34, 0.652),
        (0.61, 0.596),
        (0.764, 0.550),
        (0.790, 0.446),
        (0.752, 0.322),
        (0.61, 0.196),
        (0.575, 0.095),
        (0.22, 0.060),
    ],
    -0.70: [
        (0.21, 0.636),
        (0.32, 0.606),
        (0.57, 0.536),
        (0.722, 0.480),
        (0.752, 0.380),
        (0.722, 0.262),
        (0.63, 0.150),
        (0.615, 0.068),
        (0.22, 0.050),
    ],
    -1.00: [
        (0.19, 0.586),
        (0.28, 0.542),
        (0.48, 0.448),
        (0.612, 0.378),
        (0.648, 0.290),
        (0.626, 0.196),
        (0.572, 0.116),
        (0.566, 0.058),
        (0.20, 0.046),
    ],
    -1.30: [
        (0.16, 0.526),
        (0.22, 0.472),
        (0.34, 0.352),
        (0.440, 0.282),
        (0.472, 0.212),
        (0.458, 0.150),
        (0.424, 0.100),
        (0.420, 0.054),
        (0.18, 0.046),
    ],
    -1.52: [
        (0.13, 0.476),
        (0.17, 0.414),
        (0.23, 0.290),
        (0.282, 0.226),
        (0.300, 0.176),
        (0.294, 0.136),
        (0.274, 0.104),
        (0.270, 0.060),
        (0.14, 0.048),
    ],
    -1.72: [
        (0.09, 0.420),
        (0.11, 0.350),
        (0.13, 0.260),
        (0.150, 0.216),
        (0.158, 0.180),
        (0.156, 0.150),
        (0.146, 0.120),
        (0.140, 0.090),
        (0.08, 0.080),
    ],
}
# Engine cover: ridge, crown, shoulder, flank, hip, skirt, bottom
COVER = {
    -0.080: [
        (0, 1.020),
        (0.082, 1.014),
        (0.142, 0.960),
        (0.146, 0.850),
        (0.180, 0.765),
        (0.290, 0.720),
        (0.350, 0.580),
        (0.350, 0.300),
        (0.330, 0.100),
        (0, 0.090),
    ],
    -0.300: [
        (0, 1.018),
        (0.074, 1.008),
        (0.126, 0.942),
        (0.142, 0.842),
        (0.198, 0.752),
        (0.300, 0.690),
        (0.350, 0.540),
        (0.350, 0.300),
        (0.330, 0.100),
        (0, 0.090),
    ],
    -0.600: [
        (0, 0.984),
        (0.058, 0.970),
        (0.102, 0.890),
        (0.146, 0.780),
        (0.214, 0.690),
        (0.300, 0.606),
        (0.334, 0.460),
        (0.336, 0.260),
        (0.320, 0.090),
        (0, 0.080),
    ],
    -1.00: [
        (0, 0.892),
        (0.052, 0.876),
        (0.094, 0.800),
        (0.142, 0.700),
        (0.200, 0.596),
        (0.262, 0.490),
        (0.292, 0.360),
        (0.296, 0.220),
        (0.286, 0.080),
        (0, 0.072),
    ],
    -1.40: [
        (0, 0.776),
        (0.048, 0.762),
        (0.090, 0.696),
        (0.132, 0.600),
        (0.170, 0.500),
        (0.196, 0.402),
        (0.208, 0.310),
        (0.206, 0.220),
        (0.190, 0.140),
        (0, 0.130),
    ],
    -1.75: [
        (0, 0.668),
        (0.048, 0.655),
        (0.088, 0.598),
        (0.118, 0.524),
        (0.138, 0.452),
        (0.146, 0.396),
        (0.142, 0.346),
        (0.126, 0.306),
        (0.090, 0.280),
        (0, 0.274),
    ],
    -2.12: [
        (0, 0.572),
        (0.044, 0.563),
        (0.080, 0.530),
        (0.098, 0.490),
        (0.102, 0.460),
        (0.100, 0.430),
        (0.090, 0.402),
        (0.070, 0.382),
        (0.040, 0.374),
        (0, 0.372),
    ],
}
COCKPIT = [
    (0.760, 0.0),
    (0.745, 0.075),
    (0.700, 0.128),
    (0.620, 0.176),
    (0.500, 0.216),
    (0.340, 0.246),
    (0.160, 0.262),
    (0.000, 0.262),
    (-0.075, 0.240),
    (-0.112, 0.160),
    (-0.120, 0.0),
]


def shrink(rows, t):
    """Inset a section table by roughly t (used for duct cavities)."""
    out = {}
    for z, s in rows.items():
        s = np.array(s)
        c = np.array([s[:, 0].mean(), (s[:, 1].max() + s[:, 1].min()) / 2])
        d = s - c
        out[z] = [tuple(p) for p in c + d * (1 - t / (np.abs(d).max(0) + 1e-6))]
    return out


def build(verbose=True):
    t = time.time()
    f = field(
        NOSE,
        -0.40,
        2.952,
        cap0=(lambda y: -0.36 + 0 * y, 0.02),
        cap1=(lambda y: 2.945 - 4.0 * (y - 0.212) ** 2, 0.034),
        sig=0.05,
    )
    # swept sidepod mouth: lower lip leads the upper lip
    lip = lambda y: 0.372 + np.clip(0.665 - y, -0.02, 0.22) * 0.72
    s = field(POD, -1.74, 0.60, cap0=(lambda y: -1.72 + 0 * y, 0.03), sym=False, sig=0.06)
    duct = s + 0.015  # 15 mm skin around the sidepod duct, open at the mouth
    smax(
        s,
        np.ascontiguousarray(
            np.broadcast_to(zs[:, None, None] - lip(ys[None, :, None]), s.shape).astype(np.float32)
        ),
        0.016,
    )
    smin(f, s, 0.060)
    e = field(
        COVER,
        -2.12,
        -0.03,
        cap1=(lambda y: -0.085 - (1.0 - y) * 0.10, 0.014),
        cap0=(lambda y: -2.085 + 0 * y, 0.012),
        sig=0.05,
    )
    smin(f, e, 0.070)
    solid = f.copy()  # before the cavities, to tell inside skin from outside
    X = xs[None, None, :]
    Y = ys[None, :, None]
    Z = zs[:, None, None]
    # ---- cavities
    smax(duct, np.ascontiguousarray((0.372 - np.broadcast_to(X, f.shape)).astype(np.float32)), 0.03)
    smax(duct, np.ascontiguousarray((-0.10 - np.broadcast_to(Z, f.shape)).astype(np.float32)), 0.05)
    smax(
        duct,
        np.ascontiguousarray(
            (0.455 - 0.35 * np.clip(0.45 - Z, 0, 1) - np.broadcast_to(Y, f.shape)).astype(
                np.float32
            )
        ),
        0.03,
    )
    smax(f, -duct, 0.010)
    del duct, s
    # airbox mouth
    hw = 0.104 - 0.30 * np.clip(Y - 0.90, 0, 0.2)
    ab = (
        (np.broadcast_to(X / hw, f.shape)) ** 2.6
        + np.abs((np.broadcast_to(Y, f.shape) - 0.912) / 0.080) ** 2.6
    ).astype(np.float32) ** (1 / 2.6)
    ab = (ab - 1) * 0.080
    smax(ab, np.ascontiguousarray((-0.42 - np.broadcast_to(Z, f.shape)).astype(np.float32)), 0.03)
    smax(ab, np.ascontiguousarray((np.broadcast_to(Z, f.shape) - 0.10).astype(np.float32)), 0.01)
    smax(f, -ab, 0.010)
    del ab
    # cockpit opening
    pc = bspline_open(np.array(COCKPIT), 160)
    pc = np.vstack([pc, (pc * [1, -1])[::-1]])
    cz = np.empty((1, len(zs), len(xs)), np.float32)
    poly_sdf(pc[None, ::, ::-1], 0, xs, zs, cz)
    c = np.broadcast_to(cz[0][:, None, :], f.shape).astype(np.float32).copy()
    smax(c, np.ascontiguousarray(np.broadcast_to(0.330 - Y, f.shape).astype(np.float32)), 0.06)
    smax(f, -c, 0.020)
    del c
    # hot-air exit at the tail
    r = e + 0.014
    smax(r, np.ascontiguousarray(np.broadcast_to(Z + 1.84, f.shape).astype(np.float32)), 0.05)
    smax(f, -r, 0.008)
    del r, e
    from parts import under, lead

    xx, zz = np.meshgrid(xs, zs)
    fl = under(xx, zz) + 0.007
    fl = np.where(zz < lead(xx) - 0.004, fl, 0.0).astype(np.float32)
    smax(
        f,
        np.ascontiguousarray((fl[:, None, :] - Y.astype(np.float32)).astype(np.float32) * 0.8),
        0.004,
    )
    if verbose:
        print('field', round(time.time() - t, 1), 's')
    return f, solid


def surface(f, solid, tris=90000):
    import fast_simplification as fs

    t = time.time()
    g = np.concatenate([f[:, :, :0:-1], f], 2)  # mirror to the full width
    V, F, _, _ = marching_cubes(g, 0.0, allow_degenerate=False)
    del g
    print('mc', len(F), round(time.time() - t, 1))
    V = V.astype(np.float32)
    F = F.astype(np.int32)
    # keep the big shell only
    import scipy.sparse as sp, scipy.sparse.csgraph as cg

    n = len(V)
    A = sp.coo_matrix(
        (np.ones(len(F) * 2), (np.r_[F[:, 0], F[:, 1]], np.r_[F[:, 1], F[:, 2]])), shape=(n, n)
    )
    _, lab = cg.connected_components(A, directed=False)
    big = np.bincount(lab).argmax()
    F = F[lab[F[:, 0]] == big]
    used = np.unique(F)
    mp = np.full(n, -1)
    mp[used] = np.arange(len(used))
    V, F = V[used], mp[F].astype(np.int32)
    Vs, Fs = fs.simplify(V * H, F, target_count=tris, agg=3)
    P = np.c_[Vs[:, 2] - (NX - 1) * H, Vs[:, 1] + Y0, Vs[:, 0] + Z0].astype(float)
    # normals from the field gradient
    ax = np.abs(P[:, 0])
    q = np.stack([(P[:, 2] - Z0) / H, (P[:, 1] - Y0) / H, ax / H])

    def smp(dz, dy, dx):
        r = q + np.array([[dz], [dy], [dx]])
        r[2] = np.abs(r[2])
        return map_coordinates(f, r, order=1, mode='nearest')

    e = 1.2
    N = np.stack(
        [smp(0, 0, e) - smp(0, 0, -e), smp(0, e, 0) - smp(0, -e, 0), smp(e, 0, 0) - smp(-e, 0, 0)],
        -1,
    )
    N[:, 0] *= np.where(P[:, 0] < 0, -1, 1)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    dep = map_coordinates(solid, q, order=1, mode='nearest')
    inner = np.clip((-dep - 0.0045) / 0.005, 0, 1)
    inner[P[:, 1] < 0.30] *= np.where(np.abs(P[P[:, 1] < 0.30][:, 0]) > 0.30, 1, 0)
    m = Mesh(P, Fs, N, np.c_[inner, inner])
    fn = np.cross(P[Fs[:, 1]] - P[Fs[:, 0]], P[Fs[:, 2]] - P[Fs[:, 0]])
    if np.einsum('ij,ij->i', fn, N[Fs[:, 0]]).sum() < 0:
        m.I = m.I[:, ::-1]
    print('body', len(P), 'verts', len(Fs), 'tris', round(time.time() - t, 1), 's')
    return m


if __name__ == '__main__':
    f, so = build()
    m = surface(f, so)
    np.savez_compressed('body.npz', P=m.P, I=m.I, N=m.N, U=m.UV)
