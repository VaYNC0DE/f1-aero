"""Everything bolted to the bodywork. Units: meters. +Z forward, +Y up, +X car's left."""

from geo import *

FZ, RZ, FX, RX, WR = 1.80, -1.80, 0.8475, 0.7975, 0.360  # axle lines, tire centres, tire radius
FW, RW = 0.305, 0.405  # tire widths
PARTS = []  # (node, material, Mesh)


def add(node, mat, m, angle=38):
    PARTS.append((node, mat, shade(m, angle)))


# ------------------------------------------------------------ helpers
def element(rows, xs, n=20):
    f = table(rows)
    R = []
    for x in xs:
        z, y, c, a, t, m = f(x)
        a = np.radians(a)
        r = foil(c, t, m, n)
        d, h = r[:, 0], r[:, 1]
        R.append(
            np.c_[
                np.full(len(r), x),
                y + d * np.sin(a) + h * np.cos(a),
                z - d * np.cos(a) + h * np.sin(a),
            ]
        )
    return loft(R, True, True, strip=True)


def plate(P, t, bevel=0.5):
    """Thin curved plate from a mid-surface grid P[v][u], with softened rims."""
    P = np.asarray(P, float)
    du = np.gradient(P, axis=1)
    dv = np.gradient(P, axis=0)
    n = np.cross(du, dv)
    n /= np.linalg.norm(n, axis=2, keepdims=True) + 1e-12
    t = np.broadcast_to(np.asarray(t, float), P.shape[:2])[..., None]
    A, B = P + n * t / 2, P - n * t / 2
    nv, nu = P.shape[:2]
    a, b = grid(A), grid(B).flip()
    rim = (
        [(0, i) for i in range(nu)]
        + [(j, nu - 1) for j in range(1, nv)]
        + [(nv - 1, i) for i in range(nu - 2, -1, -1)]
        + [(j, 0) for j in range(nv - 2, 0, -1)]
    )
    rj, ri = np.array(rim).T
    out = np.zeros((len(rim), 3))
    out += (
        np.where((rj == 0)[:, None], -dv[rj, ri], 0)
        + np.where((rj == nv - 1)[:, None], dv[rj, ri], 0)
        + np.where((ri == 0)[:, None], -du[rj, ri], 0)
        + np.where((ri == nu - 1)[:, None], du[rj, ri], 0)
    )
    out /= np.linalg.norm(out, axis=1, keepdims=True) + 1e-12
    R = np.stack([A[rj, ri], P[rj, ri] + out * t[rj, ri] * bevel, B[rj, ri]])
    r = grid(R, closed_u=True)
    m = merge([a, b, r])
    c = P.reshape(-1, 3).mean(0)
    q = m.I[: len(a.I)]
    fn = np.cross(m.P[q[:, 1]] - m.P[q[:, 0]], m.P[q[:, 2]] - m.P[q[:, 0]]).sum(0)
    nn = n.reshape(-1, 3).sum(0)
    if (fn * nn).sum() < 0:
        m.flip()
    # rim winding: make it agree with the outward direction
    k = len(a.I) + len(b.I)
    qi = m.I[k:]
    fn = np.cross(m.P[qi[:, 1]] - m.P[qi[:, 0]], m.P[qi[:, 2]] - m.P[qi[:, 0]])
    ref = np.tile(np.repeat(np.arange(len(rim))[None], 2, 0).ravel(), 2)[: len(qi)]
    if (fn * out[ref % len(rim)]).sum() < 0:
        m.I[k:] = qi[:, ::-1]
    return m


def ruled(A, B, nu=14, nv=40, bulge=None):
    A, B = catmull(A, nv), catmull(B, nv)
    w = np.linspace(0, 1, nu)[None, :, None]
    P = A[:, None] * (1 - w) + B[:, None] * w
    if bulge is not None:
        P = P + bulge(np.linspace(0, 1, nv)[:, None], np.linspace(0, 1, nu)[None, :])
    return P


def extrude(poly, x, t):
    """Polygon in (z, y), extruded along x."""
    p = np.asarray(poly, float)
    n = len(p)
    a = np.c_[np.full(n, x - t / 2), p[:, 1], p[:, 0]]
    b = a + [t, 0, 0]
    return loft([a, b], True, True)


def strut(p0, p1, chord, thick, lead=(0, 0, 1), n=18, taper=1.0):
    """Streamlined suspension arm: lens section, long axis along the airflow."""
    p0, p1 = np.array(p0, float), np.array(p1, float)
    d = p1 - p0
    L = np.linalg.norm(d)
    d /= L
    e = np.array(lead, float)
    e -= d * (e @ d)
    e /= np.linalg.norm(e)
    u = np.cross(d, e)
    r = foil(1, thick / chord, 0, n, te=0.002, pos=0.4)
    r = np.c_[0.42 - r[:, 0], r[:, 1]]
    R = [
        p0 + d * L * s + (e * r[:, :1] + u * r[:, 1:]) * chord * k for s, k in ((0, 1), (1, taper))
    ]
    return loft(R, True, True, strip=True)


# ------------------------------------------------------------ front wing
def front_wing_tables():
    return [
        [
            (0, 2.938, 0.146, 0.250, 2, 0.100, 0.04),
            (0.10, 2.936, 0.144, 0.255, 2, 0.100, 0.045),
            (0.30, 2.915, 0.116, 0.272, 3, 0.095, 0.065),
            (0.50, 2.880, 0.106, 0.278, 3.5, 0.09, 0.075),
            (0.70, 2.836, 0.108, 0.268, 4, 0.09, 0.075),
            (0.85, 2.792, 0.117, 0.248, 5, 0.09, 0.07),
            (0.956, 2.750, 0.134, 0.222, 7, 0.09, 0.06),
        ],
        [
            (0.09, 2.700, 0.170, 0.150, 13, 0.095, 0.08),
            (0.30, 2.662, 0.150, 0.166, 16, 0.09, 0.09),
            (0.50, 2.622, 0.146, 0.172, 17, 0.09, 0.10),
            (0.70, 2.586, 0.150, 0.166, 17, 0.09, 0.10),
            (0.85, 2.560, 0.157, 0.150, 16, 0.09, 0.09),
            (0.956, 2.545, 0.167, 0.134, 14, 0.09, 0.08),
        ],
        [
            (0.09, 2.560, 0.226, 0.134, 24, 0.09, 0.09),
            (0.30, 2.512, 0.211, 0.141, 27, 0.09, 0.10),
            (0.50, 2.470, 0.210, 0.143, 28, 0.09, 0.10),
            (0.70, 2.440, 0.211, 0.136, 27, 0.09, 0.10),
            (0.85, 2.424, 0.211, 0.122, 24, 0.09, 0.09),
            (0.950, 2.418, 0.211, 0.110, 20, 0.09, 0.08),
        ],
        [
            (0.09, 2.446, 0.292, 0.110, 29, 0.09, 0.09),
            (0.30, 2.396, 0.288, 0.116, 34, 0.09, 0.10),
            (0.50, 2.352, 0.290, 0.116, 35, 0.09, 0.10),
            (0.70, 2.326, 0.284, 0.108, 33, 0.09, 0.10),
            (0.85, 2.316, 0.269, 0.096, 28, 0.09, 0.09),
            (0.950, 2.316, 0.252, 0.085, 22, 0.09, 0.08),
        ],
    ]


def front_wing():
    E = front_wing_tables()
    x0 = np.r_[np.linspace(-0.956, 0.956, 61)]
    f = E[0]
    add(
        'fw_fixed',
        'paint2',
        element([(-r[0],) + tuple(r[1:]) for r in f if r[0] > 0] + f, x0, 26),
        50,
    )
    xs = np.linspace(0.09, 0.956, 30)
    add('fw_fixed', 'carbon', both(element(E[1], xs, 22)), 50)
    xs = np.linspace(0.09, 0.950, 30)
    add('fw_flap', 'carbon', both(element(E[2], xs, 20)), 50)
    add('fw_flap', 'flap', both(element(E[3], xs, 20)), 50)
    # endplate: swept, flaring outwards towards the back
    u, v = np.meshgrid(np.linspace(0, 1, 26), np.linspace(0, 1, 16))
    zf = 2.782 - 0.075 * v**1.4
    zr = 2.262 - 0.012 * v
    z = zf + (zr - zf) * u
    yb = 0.086 + 0.004 * np.sin(u * PI)
    yt = 0.172 + 0.172 * smooth(u * 1.12) ** 0.8 - 0.012 * np.clip(u - 0.85, 0, 1) / 0.15
    y = yb + (yt - yb) * v
    x = 0.953 + 0.036 * u**1.6 + 0.008 * v * u - 0.012 * (1 - v) ** 3
    P = np.stack([x, y, z], -1)
    add('fw_end', 'endplate', both(plate(P, 0.0065)), 40)
    # foot plate and dive plane
    u, v = np.meshgrid(np.linspace(0, 1, 22), np.linspace(0, 1, 6))
    P = np.stack(
        [
            0.925 + (0.070 + 0.010 * u) * v * np.clip(u * 6, 0.15, 1),
            0.088 + 0.016 * np.sin(v * PI) * (1 - 0.5 * u) - 0.004 * v,
            2.770 - 0.500 * u,
        ],
        -1,
    )
    add('fw_end', 'carbon', both(plate(P, 0.005)), 40)
    P = np.stack(
        [
            0.962 + 0.034 * v * np.clip(u * 3, 0, 1) + 0.022 * u,
            0.176 + 0.072 * u**1.5 - 0.008 * v,
            2.655 - 0.285 * u,
        ],
        -1,
    )
    add('fw_end', 'accent', both(plate(P, 0.0045)), 40)
    # slot brackets
    for x, k in ((0.36, 0), (0.62, 0), (0.83, 1)):
        f = [table(e)(x) for e in E]

        def pt(e, s, h=0):
            z, y, c, a = f[e][:4]
            a = np.radians(a)
            return (z - s * c * np.cos(a) + h * np.sin(a), y + s * c * np.sin(a) + h * np.cos(a))

        for e in (0, 1, 2):
            q = [
                pt(e, 0.80, -0.006),
                pt(e, 0.99, -0.003),
                pt(e + 1, 0.20, -0.012),
                pt(e + 1, 0.16, 0.001),
                pt(e + 1, -0.03, 0.001),
                pt(e, 0.80, 0.003),
            ]
            add('fw_fixed' if e < 1 else 'fw_flap', 'metal', both(extrude(q, x, 0.0022)), 30)
    for x in (0.105,):  # adjusters beside the nose
        pass


# ------------------------------------------------------------ rear wing, beam wing, pylon
RW_HINGE = (0.934, -2.588)


def rear_wing_tables():
    main = [
        (0, -2.250, 0.782, 0.246, 10, 0.105, 0.115),
        (0.18, -2.250, 0.786, 0.246, 10, 0.105, 0.115),
        (0.32, -2.249, 0.798, 0.243, 9.6, 0.10, 0.11),
        (0.42, -2.246, 0.814, 0.238, 9, 0.10, 0.10),
        (0.500, -2.243, 0.826, 0.234, 8.5, 0.10, 0.09),
    ]
    flap = [
        (0, -2.476, 0.854, 0.152, 38, 0.095, 0.10),
        (0.30, -2.476, 0.856, 0.152, 38, 0.095, 0.10),
        (0.428, -2.476, 0.858, 0.150, 37, 0.095, 0.09),
    ]
    return main, flap


def rear_wing():
    main, flap = rear_wing_tables()
    sy = lambda e: [(-r[0],) + tuple(r[1:]) for r in e if r[0] > 0] + e
    add('rw_fixed', 'rwmain', element(sy(main), np.linspace(-0.500, 0.500, 45), 26), 50)
    add('rw_flap', 'rwflap', element(sy(flap), np.linspace(-0.424, 0.424, 37), 24), 50)
    # rolled tip flowing into the endplate
    L = [
        (0.428, 0.858, -2.476),
        (0.456, 0.868, -2.452),
        (0.484, 0.866, -2.396),
        (0.499, 0.846, -2.318),
        (0.504, 0.806, -2.252),
        (0.503, 0.735, -2.215),
        (0.496, 0.620, -2.196),
        (0.481, 0.500, -2.182),
        (0.460, 0.390, -2.170),
        (0.446, 0.318, -2.162),
    ]
    T = [
        (0.428, 0.9495, -2.596),
        (0.458, 0.945, -2.602),
        (0.486, 0.928, -2.608),
        (0.501, 0.893, -2.613),
        (0.505, 0.835, -2.615),
        (0.503, 0.735, -2.607),
        (0.496, 0.620, -2.576),
        (0.481, 0.500, -2.520),
        (0.460, 0.390, -2.446),
        (0.446, 0.318, -2.388),
    ]
    P = ruled(
        L,
        T,
        18,
        64,
        lambda v, u: np.stack(
            [
                np.zeros_like(u * v),
                -0.020 * np.sin(u * PI) * np.clip(1 - v * 6, 0, 1),
                np.zeros_like(u * v),
            ],
            -1,
        ),
    )
    add('rw_end', 'rwend', both(plate(P, 0.0075)), 40)
    # LED strips on the endplates
    P = ruled(
        [(0.5075, 0.815, -2.6165), (0.506, 0.735, -2.6095), (0.500, 0.640, -2.584)],
        [(0.5075, 0.815, -2.6215), (0.506, 0.735, -2.6145), (0.500, 0.640, -2.589)],
        3,
        16,
    )
    add('rw_end', 'lamp', both(plate(P, 0.009)), 40)
    # beam wing
    lo = [
        (0.06, -2.168, 0.418, 0.140, 9, 0.10, 0.10),
        (0.25, -2.168, 0.412, 0.142, 11, 0.10, 0.10),
        (0.462, -2.172, 0.404, 0.138, 10, 0.10, 0.09),
    ]
    up = [
        (0.05, -2.292, 0.458, 0.108, 26, 0.10, 0.10),
        (0.25, -2.292, 0.456, 0.110, 28, 0.10, 0.10),
        (0.468, -2.294, 0.446, 0.106, 26, 0.10, 0.09),
    ]
    add(
        'rw_fixed',
        'carbon',
        both(
            merge(
                [
                    element(lo, np.linspace(0.03, 0.462, 18), 18),
                    element(up, np.linspace(0.03, 0.468, 18), 18),
                ]
            )
        ),
        50,
    )
    # swan-neck pylon
    side = catmull(
        [
            (-2.055, 0.470),
            (-2.085, 0.600),
            (-2.120, 0.720),
            (-2.170, 0.810),
            (-2.240, 0.862),
            (-2.315, 0.868),
            (-2.372, 0.842),
        ],
        40,
    )
    w = np.interp(np.linspace(0, 1, 40), [0, 0.5, 0.8, 1], [0.085, 0.070, 0.055, 0.040])
    rings = []
    tg = np.gradient(side, axis=0)
    tg /= np.linalg.norm(tg, axis=1, keepdims=True)
    no = np.c_[tg[:, 1], -tg[:, 0]]
    a = np.linspace(0, 2 * PI, 20, endpoint=False)
    for c, n, ww in zip(side, no, w):
        rings.append(
            np.c_[np.sin(a) * 0.0065, c[1] + n[1] * np.cos(a) * ww, c[0] + n[0] * np.cos(a) * ww]
        )
    add('rw_fixed', 'carbon', loft(rings, True, True), 60)
    # DRS actuator pod and link
    pod = tube(
        [
            (0, 0.872, -2.265),
            (0, 0.884, -2.30),
            (0, 0.890, -2.36),
            (0, 0.889, -2.42),
            (0, 0.886, -2.452),
        ],
        [0.004, 0.017, 0.020, 0.016, 0.008],
        [0.004, 0.015, 0.017, 0.014, 0.008],
        n=20,
    )
    add('rw_fixed', 'carbon', pod, 60)
    add('rw_fixed', 'metal', cyl((0, 0.888, -2.445), (0, 0.902, -2.500), 0.0045), 40)


# ------------------------------------------------------------ floor with venturi tunnels
ROOF = table(
    [
        (0.95, 0.300),
        (0.80, 0.285),
        (0.60, 0.238),
        (0.35, 0.165),
        (0.10, 0.112),
        (-0.20, 0.088),
        (-0.55, 0.080),
        (-0.85, 0.084),
        (-1.10, 0.100),
        (-1.35, 0.134),
        (-1.60, 0.186),
        (-1.85, 0.246),
        (-2.05, 0.300),
        (-2.16, 0.328),
    ]
)
EDGE = table(
    [
        (0.95, 0.700),
        (0.70, 0.765),
        (0.45, 0.800),
        (0.20, 0.800),
        (-0.60, 0.800),
        (-0.95, 0.785),
        (-1.20, 0.735),
        (-1.34, 0.660),
        (-1.42, 0.585),
        (-1.50, 0.556),
        (-1.70, 0.550),
        (-2.16, 0.545),
    ]
)
LIPY = table(
    [
        (0.95, 0.120),
        (0.70, 0.085),
        (0.45, 0.062),
        (0.10, 0.056),
        (-0.60, 0.054),
        (-1.0, 0.058),
        (-1.30, 0.066),
        (-1.45, 0.060),
        (-2.16, 0.060),
    ]
)
KEEL = table([(0.95, 0.150), (-1.20, 0.150), (-1.50, 0.120), (-1.80, 0.085), (-2.16, 0.060)])


def under(x, z):
    """Height of the floor's underside: plank, tunnel wall, roof, outer edge."""
    x = np.abs(x)
    r = ROOF(z)[..., 0]
    e = EDGE(z)[..., 0]
    l = LIPY(z)[..., 0]
    k = KEEL(z)[..., 0]
    inn = smooth((x - k) / 0.075)
    wid = np.where(z < -1.36, 0.030, 0.17)
    out = smooth((e - x) / wid)
    base = 0.045 + (l - 0.045) * smooth((x - k) / np.maximum(e - k, 0.01))
    return base + (r - base) * inn * out


def lead(x):
    return 0.930 - 0.30 * smooth((np.abs(x) - 0.22) / 0.56)


def floor():
    nv, nu = 150, 72
    v = np.linspace(0, 1, nv)[:, None]
    s = np.linspace(0, 1, nu)[None, :]
    s = s * 0.55 + 0.45 * smooth(s)
    zz = np.zeros((nv, nu))
    xx = np.zeros((nv, nu))
    for _ in range(3):
        xx = s * EDGE(zz)[..., 0] if _ else s * 0.8
        zz = lead(xx) + (-2.16 - lead(xx)) * v
    xx = s * EDGE(zz)[..., 0]
    U = np.stack([xx, under(xx, zz), zz], -1)
    add('floor_under', 'tunnel', both(orient_to(grid(U), (0, -1, 0))), 60)
    T = U.copy()
    T[..., 1] += 0.012 + 0.004 * smooth((0.9 - zz) / 0.3)
    add('floor_top', 'carbon', both(orient_to(grid(T), (0, 1, 0))), 60)

    def rim(a, b, out):  # rounded lips joining the two skins
        k = np.linspace(0, PI, 7)[None, :, None]
        m = (a + b) / 2
        h = (b - a) / 2
        P = m[:, None] - h[:, None] * np.cos(k) + np.asarray(out)[None, None] * np.sin(k) * 0.008
        return orient_to(grid(P), out)

    add(
        'floor_top',
        'carbon',
        both(
            merge(
                [
                    rim(U[0], T[0], (0, 0, 1.0)),
                    rim(U[:, -1], T[:, -1], (1.0, 0, 0)),
                    rim(U[-1], T[-1], (0, 0, -1.0)),
                ]
            )
        ),
        60,
    )
    # inlet fences
    for k, (x0, x1, z1, yb) in enumerate(
        (
            (0.300, 0.245, 0.40, 0.060),
            (0.420, 0.420, 0.33, 0.058),
            (0.540, 0.620, 0.30, 0.058),
            (0.655, 0.775, 0.30, 0.056),
        )
    ):
        u, w = np.meshgrid(np.linspace(0, 1, 20), np.linspace(0, 1, 8))
        x = x0 + (x1 - x0) * u**1.7
        zf = lead(np.array(x0)) + 0.015
        z = zf + (z1 - zf) * u
        top = under(x, z) + 0.004
        z = z - (0.11 * (1 - w) ** 1.5) * (1 - u) ** 2
        y = yb + 0.045 * np.clip(0.30 - u, 0, 1) / 0.30
        y = y + (top - y) * w
        add('fences', 'fence', both(plate(np.stack([x, y, z], -1), 0.0045)), 40)
    # edge wing with its little stays
    u, w = np.meshgrid(np.linspace(0, 1, 40), np.linspace(0, 1, 7))
    z = 0.30 - 1.24 * u
    e = EDGE(z)[..., 0]
    P = np.stack(
        [
            e - 0.012 + 0.034 * w * np.clip(np.minimum(u, 1 - u) * 9, 0.1, 1),
            0.086 + 0.020 * w**2 + 0.012 * np.sin(u * PI) - 0.010 * u,
            z,
        ],
        -1,
    )
    add('floor_top', 'accent2', both(plate(P, 0.004)), 40)
    for z in np.linspace(0.18, -0.82, 7):
        add(
            'floor_top',
            'metal',
            both(
                extrude(
                    [(z + 0.02, 0.064), (z - 0.02, 0.064), (z - 0.014, 0.096), (z + 0.014, 0.096)],
                    float(EDGE(z)[0]) - 0.008,
                    0.003,
                )
            ),
            30,
        )
    # rear-corner fin and plank
    u, w = np.meshgrid(np.linspace(0, 1, 14), np.linspace(0, 1, 6))
    P = np.stack(
        [0.700 - 0.10 * u**2, 0.074 + (0.05 + 0.04 * u) * w, -1.02 - 0.36 * u - 0.03 * w], -1
    )
    add('floor_top', 'carbon', both(plate(P, 0.004)), 40)
    add('plank', 'wood', box(0, 0.040, -0.27, 0.298, 0.010, 2.06, 0.0045, 2), 40)
    for z in (0.62, -0.35, -1.12):
        add('plank', 'metal', both(box(0.07, 0.0362, z, 0.05, 0.005, 0.11, 0.002, 2)), 40)


def orient_to(m, d):
    a, b, c = m.P[m.I[:, 0]], m.P[m.I[:, 1]], m.P[m.I[:, 2]]
    if (np.cross(b - a, c - a) @ np.asarray(d, float)).sum() < 0:
        m.flip()
    return m


# ------------------------------------------------------------ halo
HOOP = [
    (0.292, 0.700, -0.150),
    (0.306, 0.752, -0.070),
    (0.312, 0.812, 0.060),
    (0.306, 0.862, 0.210),
    (0.282, 0.888, 0.360),
    (0.232, 0.892, 0.500),
    (0.146, 0.884, 0.610),
    (0.060, 0.877, 0.660),
    (0, 0.875, 0.672),
]


def halo():
    h = np.array(HOOP)
    p = catmull(np.vstack([h, (h * [-1, 1, 1])[-2::-1]]), 121)
    k = np.abs(np.linspace(-1, 1, 121))
    r = 0.0235 + 0.004 * smooth((k - 0.75) / 0.25)
    add('halo', 'halo', tube(p, r, r * 0.92, n=24, up=(0, 1, 0)), 60)
    # slim fairing wing on top of the hoop
    q = p[14:-14]
    t, s, u = frames(q)
    kk = np.linspace(-1, 1, len(q))
    w = 0.012 * np.clip((1 - np.abs(kk)) * 6, 0, 1)
    sg = np.sign((np.cross(t, u) * [1, 0, 1]) @ np.array([0, 0, 1.0]) + 1e-9)[:, None]
    # central pillar: thin, deep section
    c = catmull(
        [
            (0, 0.868, 0.690),
            (0, 0.832, 0.726),
            (0, 0.775, 0.786),
            (0, 0.700, 0.862),
            (0, 0.672, 0.892),
        ],
        24,
    )
    a = np.linspace(0, 2 * PI, 24, endpoint=False)
    R = []
    dp = np.interp(np.linspace(0, 1, 24), [0, 0.2, 0.7, 1], [0.052, 0.046, 0.058, 0.085])
    wd = np.interp(np.linspace(0, 1, 24), [0, 0.15, 0.8, 1], [0.021, 0.0095, 0.0105, 0.020])
    for m, d, x in zip(c, dp, wd):
        R.append(np.c_[np.cos(a) * x, np.full(24, m[1]), m[2] + np.sin(a) * d])
    add('halo', 'halo', loft(R, True, True), 60)
    add(
        'halo',
        'halo',
        both(
            merge(
                [
                    tube(
                        [(0.292, 0.712, -0.13), (0.290, 0.690, -0.165), (0.284, 0.668, -0.20)],
                        [0.030, 0.036, 0.038],
                        [0.026, 0.028, 0.024],
                        n=20,
                    )
                ]
            )
        ),
        60,
    )


# ------------------------------------------------------------ cockpit, driver, small bits
def cockpit():
    # headrest: horseshoe pad round the helmet
    pts = [
        (0.205, 0.690, 0.330),
        (0.222, 0.706, 0.220),
        (0.226, 0.718, 0.080),
        (0.214, 0.728, -0.030),
        (0.150, 0.742, -0.092),
        (0, 0.748, -0.112),
    ]
    p = np.array(pts)
    p = catmull(np.vstack([p, (p * [-1, 1, 1])[-2::-1]]), 61)
    k = np.abs(np.linspace(-1, 1, 61))
    add(
        'cockpit',
        'pad',
        tube(
            p,
            0.040 - 0.014 * smooth((k - 0.7) / 0.3),
            0.046 - 0.016 * smooth((k - 0.7) / 0.3),
            n=20,
        ),
        60,
    )
    add(
        'cockpit',
        'dark',
        orient_to(
            grid(np.array([[(-0.27, 0.36, z), (0.27, 0.36, z)] for z in (0.72, -0.12)])), (0, 1, 0)
        ),
        30,
    )
    # seat and torso
    t = catmull([(0, 0.40, 0.30), (0, 0.47, 0.20), (0, 0.555, 0.10), (0, 0.612, 0.055)], 16)
    add(
        'driver',
        'suit',
        tube(
            t,
            [
                0.15,
                0.165,
                0.175,
                0.180,
                0.185,
                0.19,
                0.195,
                0.198,
                0.20,
                0.20,
                0.20,
                0.195,
                0.185,
                0.165,
                0.12,
                0.07,
            ],
            [
                0.09,
                0.095,
                0.10,
                0.105,
                0.108,
                0.11,
                0.11,
                0.11,
                0.11,
                0.108,
                0.10,
                0.095,
                0.085,
                0.07,
                0.055,
                0.04,
            ],
            n=28,
            up=(0, 0, 1),
        ),
        60,
    )
    for sx in (1, -1):
        a = catmull(
            [
                (sx * 0.170, 0.588, 0.070),
                (sx * 0.215, 0.555, 0.180),
                (sx * 0.205, 0.545, 0.300),
                (sx * 0.150, 0.580, 0.405),
                (sx * 0.118, 0.606, 0.455),
            ],
            24,
        )
        add('driver', 'suit', tube(a, np.linspace(0.058, 0.036, 24), n=16), 60)
        g = catmull(
            [
                (sx * 0.121, 0.604, 0.450),
                (sx * 0.118, 0.612, 0.476),
                (sx * 0.122, 0.620, 0.500),
                (sx * 0.118, 0.606, 0.520),
            ],
            10,
        )
        add(
            'driver',
            'glove',
            tube(g, [0.036, 0.038, 0.040, 0.040, 0.038, 0.036, 0.034, 0.030, 0.024, 0.012], n=16),
            60,
        )
        s = catmull(
            [
                (sx * 0.072, 0.660, 0.055),
                (sx * 0.085, 0.630, 0.125),
                (sx * 0.078, 0.560, 0.190),
                (sx * 0.060, 0.480, 0.245),
            ],
            20,
        )
        add('driver', 'belt', tube(s, 0.024, 0.004, n=10, up=(0, 0.5, 1)), 40)
    # HANS collar
    c = catmull(
        [
            (0.110, 0.632, 0.120),
            (0.120, 0.660, 0.060),
            (0.085, 0.672, 0.000),
            (0, 0.676, -0.020),
            (-0.085, 0.672, 0),
            (-0.120, 0.660, 0.060),
            (-0.110, 0.632, 0.120),
        ],
        40,
    )
    add('driver', 'carbon', tube(c, 0.024, 0.010, n=14), 60)
    # helmet: slightly egg-shaped shell, visor opening, rear spoiler
    C = np.array([0, 0.752, 0.118])
    th = np.linspace(0, PI, 48)
    ph = np.linspace(0, 2 * PI, 72, endpoint=False)
    T, Ph = np.meshgrid(th, ph, indexing='ij')
    d = np.stack([np.sin(T) * np.sin(Ph), np.cos(T), np.sin(T) * np.cos(Ph)], -1)
    R = np.array([0.114, 0.127, 0.136])
    q = d * R
    fr = np.clip(d[..., 2], 0, 1)
    chin = np.clip(-d[..., 1], 0, 1)
    q[..., 2] += 0.020 * fr**2 * chin + 0.006 * np.exp(-(((d[..., 1] + 0.30) / 0.10) ** 2)) * fr**2
    q[..., 2] -= 0.012 * np.clip(-d[..., 2], 0, 1) ** 2 * np.clip(d[..., 1] + 0.2, 0, 1)
    q[..., 1] = np.where(q[..., 1] < -0.095, -0.095 + (q[..., 1] + 0.095) * 0.35, q[..., 1])
    vis = np.exp(-(((d[..., 1] - 0.13) / 0.20) ** 6)) * smooth((d[..., 2] - 0.10) / 0.10)
    q *= (1 - 0.030 * vis)[..., None]
    add('driver', 'helmet', orient(grid(q + C, closed_u=True)), 60)
    th = np.linspace(np.arccos(0.315), np.arccos(-0.045), 14)
    ph = np.linspace(-1.36, 1.36, 40)
    T, Ph = np.meshgrid(th, ph, indexing='ij')
    d = np.stack([np.sin(T) * np.sin(Ph), np.cos(T), np.sin(T) * np.cos(Ph)], -1)
    q = d * (R + [0.0005, 0, 0.001]) * 0.995
    add('driver', 'visor', orient_to(grid(q + C), (0, 0.2, 1)), 60)
    u, w = np.meshgrid(np.linspace(-1, 1, 21), np.linspace(0, 1, 6))
    P = np.stack([u * 0.072, 0.868 - 0.030 * w - 0.030 * u**2, 0.058 - 0.115 * w + 0.02 * u**2], -1)
    add('driver', 'helmet', plate(P, 0.004), 40)
    # steering wheel, turned to face the driver
    M = np.eye(4)
    M[:3, :3] = rot('x', np.radians(24))
    M[:3, 3] = (0, 0.628, 0.497)
    body = box(0, 0, 0, 0.190, 0.105, 0.030, 0.012, 4).xf(M)
    add('cockpit', 'carbon', body, 40)
    for sx in (1, -1):
        add(
            'cockpit',
            'grip',
            tube(
                catmull(
                    [
                        (sx * 0.096, 0.050, 0),
                        (sx * 0.128, 0.046, -0.002),
                        (sx * 0.138, 0.006, -0.004),
                        (sx * 0.128, -0.044, -0.002),
                        (sx * 0.098, -0.048, 0),
                    ],
                    24,
                ),
                0.0145,
                n=14,
                up=(0, 0, 1),
            ).xf(M),
            60,
        )
    s = grid(
        np.array(
            [
                [(-0.050, 0.036, -0.0156), (0.050, 0.036, -0.0156)],
                [(-0.050, -0.018, -0.0156), (0.050, -0.018, -0.0156)],
            ]
        )
    )
    add('cockpit', 'dash', orient_to(s, (0, 0, -1)).xf(M), 30)
    cols = ['red', 'yellow', 'blue', 'green', 'white', 'red', 'yellow', 'blue']
    for i, (bx, by) in enumerate(
        [
            (-0.078, 0.034),
            (0.078, 0.034),
            (-0.082, 0.008),
            (0.082, 0.008),
            (-0.070, -0.034),
            (0.070, -0.034),
            (-0.024, -0.036),
            (0.024, -0.036),
        ]
    ):
        add(
            'cockpit',
            'btn_' + cols[i],
            cyl((bx, by, -0.014), (bx, by, -0.020), 0.0068, n=16).xf(M),
            40,
        )
    add('cockpit', 'dark', cyl((0, 0.640, 0.52), (0, 0.600, 0.70), 0.022), 40)


def mirrors():
    # pod, two stalks, glass
    c = np.array([0.622, 0.748, 0.610])
    a = np.linspace(0, 2 * PI, 28, endpoint=False)
    R = []
    for z, s in (
        (0.052, 0.25),
        (0.044, 0.62),
        (0.025, 0.88),
        (0, 0.99),
        (-0.030, 1.0),
        (-0.036, 0.985),
    ):
        q = (
            np.stack(
                [
                    np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.55 * 0.098,
                    np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.55 * 0.031,
                ],
                -1,
            )
            * s
        )
        R.append(np.c_[q + c[:2], np.full(28, c[2] + z)])
    add('mirrors', 'mirror', both(loft(R, True, True)), 50)
    g = np.array(
        [
            [
                (c[0] - 0.088, c[1] + 0.024, c[2] - 0.0368),
                (c[0] + 0.088, c[1] + 0.024, c[2] - 0.0368),
            ],
            [
                (c[0] - 0.088, c[1] - 0.024, c[2] - 0.0368),
                (c[0] + 0.088, c[1] - 0.024, c[2] - 0.0368),
            ],
        ]
    )
    add('mirrors', 'glass', both(orient_to(grid(g), (0, 0, -1))), 30)
    add(
        'mirrors',
        'carbon',
        both(
            merge(
                [
                    strut((0.300, 0.672, 0.610), (0.548, 0.738, 0.612), 0.052, 0.008),
                    strut(
                        (0.640, 0.652, 0.395), (0.640, 0.724, 0.600), 0.040, 0.008, lead=(0, 0.3, 1)
                    ),
                ]
            )
        ),
        50,
    )


def details():
    # shark fin
    top = catmull(
        [
            (-0.78, 0.925),
            (-1.05, 0.905),
            (-1.35, 0.872),
            (-1.65, 0.836),
            (-1.92, 0.800),
            (-2.10, 0.772),
        ],
        40,
    )
    bot = catmull(
        [
            (-0.78, 0.900),
            (-1.05, 0.850),
            (-1.35, 0.765),
            (-1.65, 0.672),
            (-1.92, 0.592),
            (-2.10, 0.545),
        ],
        40,
    )
    u = np.linspace(0, 1, 40)[:, None]
    w = np.linspace(0, 1, 8)[None, :]
    P = np.zeros((40, 8, 3))
    P[..., 1] = bot[:, 1:2] + (top[:, 1:2] - bot[:, 1:2]) * w
    P[..., 2] = bot[:, :1] - 0.035 * w * u**8
    add('fin', 'paint', plate(P, 0.0055 + 0.004 * (1 - w)), 40)
    # roll-hoop camera
    a = np.linspace(0, 2 * PI, 24, endpoint=False)
    R = [
        np.c_[
            np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.6 * 0.046 * s,
            1.054 + np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.6 * 0.0185 * s,
            np.full(24, -0.150 + z),
        ]
        for z, s in (
            (0.062, 0.55),
            (0.057, 0.82),
            (0.044, 0.97),
            (0, 1),
            (-0.050, 0.94),
            (-0.080, 0.70),
            (-0.092, 0.35),
        )
    ]
    add('details', 'cam', loft(R, True, True), 50)
    add('details', 'carbon', strut((0, 1.005, -0.165), (0, 1.044, -0.158), 0.070, 0.016), 50)
    # nose cameras, pitot tube, antennas
    for sx in (1, -1):
        add(
            'details',
            'dark',
            tube(
                [
                    (sx * 0.172, 0.392, 2.285),
                    (sx * 0.172, 0.394, 2.265),
                    (sx * 0.172, 0.397, 2.20),
                    (sx * 0.172, 0.399, 2.150),
                ],
                [0.004, 0.014, 0.016, 0.008],
                [0.004, 0.020, 0.022, 0.012],
                n=16,
            ),
            60,
        )
        add(
            'details',
            'carbon',
            strut((sx * 0.120, 0.388, 2.215), (sx * 0.166, 0.396, 2.215), 0.055, 0.008),
            50,
        )
    add(
        'details',
        'metal',
        merge(
            [
                cyl((0, 0.606, 1.62), (0, 0.690, 1.60), 0.0045, 0.0035, 12),
                cyl((0, 0.688, 1.585), (0, 0.690, 1.690), 0.0032, 0.0022, 12),
            ]
        ),
        40,
    )
    add(
        'details',
        'dark',
        merge(
            [
                cyl((0.028, 0.635, 1.43), (0.028, 0.700, 1.415), 0.0028, 0.0014, 10),
                cyl((-0.028, 0.640, 1.36), (-0.028, 0.702, 1.345), 0.0028, 0.0014, 10),
                cyl((0, 1.012, -0.40), (0, 1.072, -0.415), 0.003, 0.0015, 10),
            ]
        ),
        40,
    )
    # gearbox casing, crash structure, tail light, exhaust
    R = []
    a = np.linspace(0, 2 * PI, 28, endpoint=False)
    sq = lambda e: (
        np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e,
        np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e,
    )
    for z, w, y0, y1 in (
        (-1.70, 0.095, 0.120, 0.430),
        (-1.95, 0.080, 0.180, 0.420),
        (-2.12, 0.062, 0.270, 0.420),
        (-2.30, 0.048, 0.318, 0.405),
        (-2.48, 0.038, 0.340, 0.398),
        (-2.555, 0.034, 0.346, 0.394),
    ):
        cx, sy = sq(0.55)
        R.append(np.c_[cx * w, (y0 + y1) / 2 + sy * (y1 - y0) / 2, np.full(28, z)])
    add('tail', 'carbon', loft(R, True, True), 50)
    R = [
        np.c_[sq(0.5)[0] * 0.026 * s, 0.370 + sq(0.5)[1] * 0.017 * s, np.full(28, z)]
        for z, s in ((-2.553, 1), (-2.566, 1), (-2.570, 0.92))
    ]
    add('tail', 'lamp', loft(R, True, True), 40)
    p = catmull([(0, 0.455, -1.75), (0, 0.476, -1.90), (0, 0.492, -2.02), (0, 0.500, -2.130)], 20)
    o = tube(p, 0.047, n=32, caps=False)
    i = tube(p, 0.0435, n=32, caps=False).flip()
    k = tube([(0, 0.500, -2.1295), (0, 0.5003, -2.1335)], [0.047, 0.0435], n=32, caps=False)
    add('tail', 'exhaust', merge([o, i, k]), 50)
    add(
        'tail',
        'black',
        cap(
            tube(p[8:9].repeat(2, 0) + [[0, 0, 0], [0, 0, -0.001]], 0.0434, n=32, caps=False).P[:32]
        ),
        40,
    )


# ------------------------------------------------------------ wheels (left side, outboard = +X, hub at origin)
def tyre_profile(w, n=9):
    h = w / 2
    half = [
        (0.2330, h - 0.040),
        (0.2400, h - 0.022),
        (0.2560, h - 0.0085),
        (0.2800, h - 0.001),
        (0.3040, h + 0.0005),
        (0.3240, h - 0.004),
        (0.3400, h - 0.0125),
        (0.3500, h - 0.0235),
        (0.3562, h - 0.040),
        (0.3590, h - 0.062),
        (0.3600, h * 0.45),
        (0.3604, 0),
    ]
    half = np.array(half)
    full = np.vstack([half, (half * [1, -1])[-2::-1]])
    return catmull(full[:, ::-1] * [1, 1], 84)[:, ::-1]


def wheel(node, w, disc_r=0.164, rear=False):
    h = w / 2
    tp = tyre_profile(w)
    r = np.hypot(tp[:, 0], 0)
    t = lathe(tp, 128, 'x', closed=False)
    t = orient(t)
    # split tread and outer sidewalls so the sidewall can carry lettering
    P = t.P[t.I].mean(1)
    rad = np.hypot(P[:, 1], P[:, 2])
    side = rad < 0.3465

    def sub(m, k):
        q = Mesh(m.P, m.I[k], UV=m.UV)
        return q

    def polar(m, sgn):
        R_ = np.hypot(m.P[:, 1], m.P[:, 2])
        an = np.arctan2(m.P[:, 1], m.P[:, 2])
        m.UV = np.c_[0.5 + 0.5 * np.cos(an) * R_ / 0.36 * -sgn, 0.5 + 0.5 * np.sin(an) * R_ / 0.36]
        return m

    full = shade(t, 60)

    def pick(cond):
        c = full.P[full.I].mean(1)
        k = cond(np.hypot(c[:, 1], c[:, 2]), c[:, 0])
        I = full.I[k]
        u = np.unique(I)
        mp = np.full(len(full.P), -1)
        mp[u] = np.arange(len(u))
        return Mesh(full.P[u], mp[I], full.N[u], full.UV[u])

    PARTS.append((node + '_tyre', 'tread', pick(lambda q, x: q >= 0.3465)))
    PARTS.append((node + '_tyre', 'sidewall', polar(pick(lambda q, x: (q < 0.3465) & (x > 0)), 1)))
    PARTS.append(
        (node + '_tyre', 'sidewall', polar(pick(lambda q, x: (q < 0.3465) & (x <= 0)), -1))
    )
    # rim: barrel with lips, twin spokes, hub
    rim = [
        (0.2290, -h + 0.034),
        (0.2375, -h + 0.030),
        (0.2375, -h + 0.040),
        (0.2255, -h + 0.052),
        (0.2140, -h + 0.080),
        (0.2120, 0),
        (0.2140, h - 0.080),
        (0.2255, h - 0.052),
        (0.2375, h - 0.040),
        (0.2375, h - 0.030),
        (0.2290, h - 0.034),
        (0.2215, h - 0.056),
        (0.2085, h - 0.084),
        (0.2070, 0),
        (0.2085, -h + 0.084),
        (0.2215, -h + 0.056),
        (0.2290, -h + 0.034),
    ]
    add(node + '_rim', 'rim', orient(lathe(rim, 96)), 45)
    xs = h - 0.075
    sp = []
    for i in range(10):
        for dlt in (-0.115, 0.115):
            a0, a1 = i * PI / 5, i * PI / 5 + dlt
            c = lambda r, a, x: (x, r * np.sin(a), r * np.cos(a))
            sp.append(
                tube(
                    [
                        c(0.045, a0, xs - 0.012),
                        c(0.10, a0 + (a1 - a0) * 0.45, xs),
                        c(0.165, a0 + (a1 - a0) * 0.85, xs + 0.006),
                        c(0.213, a1, xs - 0.002),
                    ],
                    [0.0125, 0.0095, 0.0085, 0.012],
                    [0.013, 0.011, 0.010, 0.012],
                    n=10,
                    up=(1, 0, 0),
                )
            )
    add(node + '_rim', 'rim', merge(sp), 60)
    add(
        node + '_rim',
        'rim',
        orient(
            lathe(
                [
                    (0, xs - 0.06),
                    (0.040, xs - 0.06),
                    (0.052, xs - 0.035),
                    (0.052, xs - 0.004),
                    (0.044, xs + 0.004),
                    (0, xs + 0.004),
                ],
                48,
            )
        ),
        40,
    )
    add(
        node + '_nut',
        'nut',
        orient(
            lathe(
                [
                    (0.0, xs + 0.044),
                    (0.017, xs + 0.044),
                    (0.021, xs + 0.040),
                    (0.024, xs + 0.012),
                    (0.036, xs + 0.010),
                    (0.038, xs + 0.002),
                    (0.0, xs + 0.002),
                ],
                6 * 6,
            )
        ),
        35,
    )
    # flush cover used from 2022
    cx = h - 0.0345
    cv = [
        (0.0365, cx - 0.030),
        (0.0390, cx - 0.022),
        (0.050, cx - 0.013),
        (0.080, cx - 0.006),
        (0.130, cx - 0.0005),
        (0.180, cx + 0.0008),
        (0.210, cx - 0.001),
        (0.2285, cx - 0.004),
        (0.2320, cx - 0.008),
        (0.2300, cx - 0.013),
        (0.150, cx - 0.006),
        (0.050, cx - 0.020),
        (0.0365, cx - 0.030),
    ]
    c = shade(orient(lathe(cv, 96)), 45)
    R_ = np.hypot(c.P[:, 1], c.P[:, 2])
    an = np.arctan2(c.P[:, 1], c.P[:, 2])
    c.UV = np.c_[0.5 - 0.5 * np.cos(an) * R_ / 0.24, 0.5 + 0.5 * np.sin(an) * R_ / 0.24]
    PARTS.append((node + '_cover', 'cover', c))
    # brake disc (turns with the wheel), bell with drive bobbins
    d0 = -0.012 if not rear else -0.03
    th = 0.016 if not rear else 0.0145
    D = [
        (0.098, d0 - th),
        (disc_r - 0.002, d0 - th),
        (disc_r, d0 - th + 0.002),
        (disc_r, d0 + th - 0.002),
        (disc_r - 0.002, d0 + th),
        (0.098, d0 + th),
        (0.098, d0 - th),
    ]
    m = shade(orient(lathe(D, 128)), 35)
    R_ = np.hypot(m.P[:, 1], m.P[:, 2])
    an = np.arctan2(m.P[:, 1], m.P[:, 2]) / (2 * PI) + 0.5
    m.UV = np.c_[an, (m.P[:, 0] - d0) / th * 0.5 + 0.5]
    PARTS.append((node + '_disc', 'disc', m))
    add(
        node + '_disc',
        'metal',
        orient(
            lathe(
                [
                    (0.094, d0 - 0.010),
                    (0.097, d0 - 0.010),
                    (0.097, d0 + 0.010),
                    (0.094, d0 + 0.010),
                    (0.070, d0 + 0.035),
                    (0.050, xs - 0.055),
                    (0.044, xs - 0.055),
                    (0.066, d0 + 0.030),
                    (0.090, d0 + 0.004),
                    (0.094, d0 - 0.010),
                ],
                64,
            )
        ),
        40,
    )
    add(
        node + '_disc',
        'metal',
        merge(
            [
                box(0, 0, 0, 0.020, 0.012, 0.016, 0.003, 2)
                .move(y=0.098)
                .xf(rot('x', i * PI / 6))
                .move(x=d0)
                for i in range(12)
            ]
        ),
        40,
    )


def corner(node, w, rear=False):
    """Non-rotating corner: caliper, drum, scoop, upright, (front) wake deflector. Same frame as the wheel."""
    h = w / 2
    d0 = -0.012 if not rear else -0.03
    a = np.linspace(-0.62, 0.62, 26)
    R = []
    q = np.array(
        [
            (0.104, -0.040),
            (0.112, -0.047),
            (0.165, -0.047),
            (0.186, -0.040),
            (0.190, -0.030),
            (0.190, 0.030),
            (0.186, 0.040),
            (0.165, 0.047),
            (0.112, 0.047),
            (0.104, 0.040),
            (0.104, 0.021),
            (0.170, 0.021),
            (0.172, 0.018),
            (0.172, -0.018),
            (0.170, -0.021),
            (0.104, -0.021),
        ]
    )
    for t in a:
        s = 1 - 0.0 * abs(t)
        R.append(np.c_[q[:, 1] + d0, np.sin(t) * q[:, 0], np.cos(t) * q[:, 0]])
    M = rot('x', np.radians(8 if not rear else 172))
    m = loft(R, True, True).xf(M)
    add(node + '_caliper', 'caliper', m, 32)
    pis = merge(
        [
            cyl(
                (sx * 0.040 + d0, 0.140 * np.sin(t), 0.140 * np.cos(t)),
                (sx * 0.052 + d0, 0.140 * np.sin(t), 0.140 * np.cos(t)),
                0.0165 - 0.001 * i,
                n=20,
            )
            for i, t in enumerate((-0.40, 0, 0.40))
            for sx in (-1, 1)
        ]
    ).xf(M)
    add(node + '_caliper', 'caliper', pis, 32)
    add(
        node + '_caliper',
        'pads',
        merge(
            [
                loft(
                    [
                        np.c_[
                            np.array([-0.019, -0.0165, -0.0165, -0.019]) * sx + d0,
                            np.sin(t) * np.array([0.108, 0.108, 0.162, 0.162]),
                            np.cos(t) * np.array([0.108, 0.108, 0.162, 0.162]),
                        ]
                        for t in np.linspace(-0.52, 0.52, 14)
                    ],
                    True,
                    True,
                )
                for sx in (-1, 1)
            ]
        ).xf(M),
        32,
    )
    # drum: shroud around the disc, open on the outboard side
    r0 = 0.1985
    dr = [
        (r0, -h + 0.075),
        (r0, h - 0.100),
        (r0 - 0.004, h - 0.096),
        (r0 - 0.004, -h + 0.080),
        (0.060, -h + 0.072),
        (0.060, -h + 0.066),
        (r0 - 0.006, -h + 0.068),
        (r0, -h + 0.075),
    ]
    add(node + '_drum', 'drum', orient(lathe(dr, 72)), 40)
    # inner face with scoop
    ix = -h + 0.035
    sc = lambda z, x0, x1, y0, y1: np.array([(x0, y0, z), (x0, y1, z), (x1, y1, z), (x1, y0, z)])

    def ringr(z, cx_, cy_, w_, h_, e=0.45):
        t = np.linspace(0, 2 * PI, 28, endpoint=False)
        return np.c_[
            cx_ + np.sign(np.cos(t)) * np.abs(np.cos(t)) ** e * w_,
            cy_ + np.sign(np.sin(t)) * np.abs(np.sin(t)) ** e * h_,
            np.full(28, z),
        ]

    f = (
        (0.185, ix - 0.022, 0.020, 0.040, 0.098),
        (0.150, ix - 0.020, 0.018, 0.041, 0.108),
        (0.090, ix - 0.012, 0.010, 0.046, 0.128),
        (0.020, ix + 0.004, 0, 0.034, 0.140),
        (-0.060, ix + 0.014, -0.004, 0.020, 0.120),
    )
    outer = grid(np.array([ringr(z, x, y, a_, b_) for z, x, y, a_, b_ in f]), closed_u=True)
    inner = grid(
        np.array([ringr(z, x, y, a_ - 0.005, b_ - 0.005) for z, x, y, a_, b_ in f[:4]]),
        closed_u=True,
    )
    lip = grid(
        np.array(
            [
                ringr(f[0][0], f[0][1], f[0][2], f[0][3], f[0][4]),
                ringr(f[0][0] + 0.003, f[0][1], f[0][2], f[0][3] - 0.0025, f[0][4] - 0.0025),
                ringr(f[0][0], f[0][1], f[0][2], f[0][3] - 0.005, f[0][4] - 0.005),
            ]
        ),
        closed_u=True,
    )
    o = merge([outer, cap(ringr(*f[-1]))])
    o = orient(o)
    add(node + '_duct', 'carbon', o, 50)
    add(node + '_duct', 'black', orient(inner).flip(), 50)
    add(node + '_duct', 'carbon', orient_to(lip, (0, 0, 1)), 50)
    add(
        node + '_duct',
        'black',
        orient_to(cap(ringr(0.022, ix + 0.003, 0, 0.029, 0.135)), (0, 0, 1)),
        50,
    )
    add(
        node + '_duct',
        'carbon',
        orient(
            lathe(
                [
                    (0, ix + 0.030),
                    (0.150, ix + 0.028),
                    (0.196, ix + 0.034),
                    (0.196, ix + 0.040),
                    (0, ix + 0.044),
                ],
                64,
            )
        ),
        40,
    )
    add(
        node + '_upright',
        'metal',
        merge(
            [
                box(-h + 0.100, 0, 0, 0.050, 0.300, 0.070, 0.012, 3),
                cyl((-h + 0.06, 0, 0), (h - 0.13, 0, 0), 0.040, n=28),
            ]
        ),
        40,
    )
    if not rear:
        # wake deflector over the tire's inner shoulder
        u, v = np.meshgrid(np.linspace(0, 1, 34), np.linspace(0, 1, 9))
        th = np.radians(38 + 104 * u)
        wd = 0.090 * np.sin(np.clip(u * 1.04 + 0.02, 0, 1) * PI) ** 0.5
        rr = 0.392 + 0.012 * u + 0.006 * (v - 0.5) ** 2 * 4
        P = np.stack([-h + 0.012 + wd * v, rr * np.sin(th), rr * np.cos(th)], -1)
        add(node + '_deflector', 'carbon', plate(P, 0.0045), 40)
        u, v = np.meshgrid(np.linspace(0, 1, 20), np.linspace(0, 1, 6))
        th = np.radians(62 + 50 * u)
        rr = 0.190 + (0.396 - 0.190) * v
        P = np.stack(
            [np.full_like(u, -h + 0.010) - 0.020 * (1 - v) ** 2, rr * np.sin(th), rr * np.cos(th)],
            -1,
        )
        add(node + '_deflector', 'carbon', plate(P, 0.004), 40)
    else:
        for k in range(4):
            u, v = np.meshgrid(np.linspace(0, 1, 14), np.linspace(0, 1, 6))
            P = np.stack(
                [
                    -h + 0.020 - 0.068 * v * np.clip(np.minimum(u * 5, (1 - u) * 5), 0.1, 1),
                    -0.13 + 0.085 * k + 0.050 * u**1.6 + 0.006 * v,
                    0.17 - 0.30 * u - 0.02 * v,
                ],
                -1,
            )
            add(node + '_deflector', 'carbon', plate(P, 0.004), 40)


# suspension hard points, left side: outboard point, inboard point, chord, thickness, moves-with-wheel
SUSP = {
    'front': dict(
        hub=(FX, WR, FZ),
        arms=[
            ('upper front', (0.668, 0.520, 1.812), (0.128, 0.468, 2.060), 0.060, 0.014),
            ('upper rear', (0.668, 0.520, 1.786), (0.205, 0.500, 1.340), 0.060, 0.014),
            ('lower front', (0.672, 0.232, 1.815), (0.110, 0.318, 2.050), 0.060, 0.014),
            ('lower rear', (0.672, 0.232, 1.782), (0.150, 0.318, 1.330), 0.060, 0.014),
            ('push rod', (0.650, 0.262, 1.792), (0.150, 0.548, 1.770), 0.046, 0.018),
            ('track rod', (0.664, 0.300, 1.925), (0.130, 0.356, 2.010), 0.040, 0.013),
        ],
    ),
    'rear': dict(
        hub=(RX, WR, RZ),
        arms=[
            ('upper front', (0.568, 0.512, -1.775), (0.150, 0.500, -1.360), 0.060, 0.014),
            ('upper rear', (0.568, 0.512, -1.810), (0.085, 0.424, -2.030), 0.060, 0.014),
            ('lower front', (0.572, 0.222, -1.775), (0.150, 0.262, -1.330), 0.058, 0.014),
            ('lower rear', (0.572, 0.222, -1.825), (0.080, 0.262, -2.090), 0.058, 0.014),
            ('push rod', (0.556, 0.252, -1.795), (0.120, 0.486, -1.560), 0.044, 0.016),
            ('toe link', (0.566, 0.300, -1.930), (0.080, 0.312, -2.060), 0.036, 0.012),
            ('driveshaft', (0.600, 0.360, -1.800), (0.090, 0.330, -1.800), 0.052, 0.040),
        ],
    ),
}


def suspension_preview():
    ms = []
    for k in SUSP.values():
        for n, o, i, c, t in k['arms']:
            ms.append(strut(i, o, c, t))
    return shade(both(merge(ms)), 50)


def build_parts():
    PARTS.clear()
    front_wing()
    rear_wing()
    floor()
    halo()
    cockpit()
    mirrors()
    details()
    wheel('front', FW)
    wheel('rear', RW, 0.140, True)
    corner('front', FW)
    corner('rear', RW, True)
    return PARTS
