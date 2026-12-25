"""Light wheels, wheel gun, jacks, release light and gantry parts. Same shapes and texture layout as the show car's wheels, far fewer triangles."""

from geo import *
from parts import tyre_profile

OUT = {}  # name -> [(material, Mesh)]


def add(n, mat, m, ang=38):
    OUT.setdefault(n, []).append((mat, shade(m, ang)))


def polar(m, R0, sgn):
    r = np.hypot(m.P[:, 1], m.P[:, 2])
    a = np.arctan2(m.P[:, 1], m.P[:, 2])
    m.UV = np.c_[0.5 - 0.5 * np.cos(a) * r / R0 * sgn, 0.5 + 0.5 * np.sin(a) * r / R0]
    return m


def pick(m, cond):
    c = m.P[m.I].mean(1)
    I = m.I[cond(np.hypot(c[:, 1], c[:, 2]), c[:, 0])]
    k = np.unique(I)
    mp = np.full(len(m.P), -1)
    mp[k] = np.arange(len(k))
    return Mesh(m.P[k], mp[I], m.N[k], None if m.UV is None else m.UV[k])


for n, w in (('front', 0.305), ('rear', 0.405)):
    h = w / 2
    full = np.asarray(tyre_profile(w))

    # thin the fine profile: keep the points that carry the shape
    def rdp(p, e):
        if len(p) < 3:
            return p
        d = p[-1] - p[0]
        q = (
            np.abs(d[0] * (p - p[0])[:, 1] - d[1] * (p - p[0])[:, 0]) / (np.hypot(*d) + 1e-9)
            if np.hypot(*d) > 1e-6
            else np.hypot(*(p - p[0]).T)
        )
        i = q.argmax()
        return np.vstack([rdp(p[: i + 1], e)[:-1], rdp(p[i:], e)]) if q[i] > e else p[[0, -1]]

    tp = rdp(full, 0.0022)
    t = shade(orient(lathe(tp, 40, 'x')), 60)
    print(n, 'profile', len(full), '->', len(tp))
    OUT.setdefault(n + '_wheel', [])
    q = lambda c: pick(t, c)
    OUT[n + '_wheel'] += [
        ('tread', q(lambda r, x: r >= 0.3465)),
        ('sidewall', polar(q(lambda r, x: (r < 0.3465) & (x > 0)), 0.36, 1)),
        ('sidewall', polar(q(lambda r, x: (r < 0.3465) & (x <= 0)), 0.36, -1)),
    ]
    xs = h - 0.075
    rim = [
        (0.2375, -h + 0.030),
        (0.2255, -h + 0.052),
        (0.2120, -h + 0.085),
        (0.2120, h - 0.085),
        (0.2255, h - 0.052),
        (0.2375, h - 0.030),
    ]
    add(
        n + '_wheel',
        'rim',
        merge(
            [
                orient(lathe(rim, 32)),
                orient(
                    lathe([(0.2070, h - 0.09), (0.2070, -h + 0.085), (0.2290, -h + 0.034)], 32)
                ).flip(),
            ]
        ),
        45,
    )
    sp = []  # spokes only show from inside, so ten flat blades are enough
    for i in range(10):
        a = i * PI / 5
        sp.append(box(0, 0.125, 0, 0.014, 0.180, 0.034).xf(rot('x', a)).move(x=xs - 0.006))
    add(
        n + '_wheel',
        'rim',
        merge(
            sp
            + [
                orient(
                    lathe([(0, xs - 0.06), (0.050, xs - 0.05), (0.052, xs), (0, xs + 0.004)], 16)
                )
            ]
        ),
        40,
    )
    add(
        n + '_wheel',
        'nut',
        orient(
            lathe(
                [
                    (0.0, xs + 0.044),
                    (0.018, xs + 0.044),
                    (0.024, xs + 0.036),
                    (0.024, xs + 0.012),
                    (0.038, xs + 0.008),
                    (0.038, xs + 0.002),
                ],
                12,
            )
        ),
        35,
    )
    cx = h - 0.0345
    c = shade(
        orient(
            lathe(
                [
                    (0.0370, cx - 0.026),
                    (0.050, cx - 0.013),
                    (0.080, cx - 0.006),
                    (0.130, cx - 0.0005),
                    (0.210, cx - 0.001),
                    (0.2320, cx - 0.008),
                    (0.2300, cx - 0.013),
                ],
                40,
            )
        ),
        45,
    )
    OUT[n + '_wheel'].append(('cover', polar(c, 0.24, 1)))
# ---------------------------------------------------------------- wheel gun: socket face at the origin, body along +X (away from the car)
G = lambda m, g, a=38: add('gun', m, g, a)
G(
    'gsock',
    orient(
        lathe(
            [
                (0.030, 0.000),
                (0.044, 0.000),
                (0.046, 0.006),
                (0.046, 0.052),
                (0.036, 0.062),
                (0.024, 0.066),
                (0.024, 0.030),
                (0.030, 0.026),
            ],
            18,
        )
    ),
    35,
)
G(
    'gring',
    orient(lathe([(0.041, 0.064), (0.0465, 0.066), (0.0465, 0.080), (0.041, 0.082)], 20)),
    60,
)
G(
    'gbody',
    orient(
        lathe(
            [
                (0.038, 0.080),
                (0.047, 0.090),
                (0.052, 0.120),
                (0.052, 0.235),
                (0.046, 0.262),
                (0.026, 0.280),
                (0.0, 0.282),
            ],
            20,
        )
    ),
    40,
)
G(
    'gbody',
    merge(
        [
            box(0, 0, 0, 0.046, 0.150, 0.038, 0.012, 2).xf(rot('z', -0.20)).move(x=0.190, y=-0.105),
            box(0.128, 0.060, 0, 0.085, 0.030, 0.034, 0.010, 2),
        ]
    ),
    40,
)
G(
    'gacc',
    orient(lathe([(0.0525, 0.172), (0.0540, 0.174), (0.0540, 0.188), (0.0525, 0.190)], 20)),
    60,
)
G('gsock', cyl([0.176, -0.172, 0], [0.170, -0.212, 0], 0.014, n=10))
# ---------------------------------------------------------------- jacks. Origin on the ground under the wheels, +Z away from the car.
PY = 0.055


def jack(n, high):
    J = lambda mat, m, a=38: add(n, mat, m, a)
    for s in (-1, 1):
        J('jblack', cyl([s * 0.150, PY, 0], [s * 0.186, PY, 0], 0.055, n=20))
        J('jacc', cyl([s * 0.1865, PY, 0], [s * 0.189, PY, 0], 0.030, n=16))
    J('jmetal', cyl([-0.160, PY, 0], [0.160, PY, 0], 0.014, n=12))
    J(
        'jsil',
        merge(
            [
                tube(
                    catmull(
                        [
                            [s * 0.055, 0.040, -0.40],
                            [s * 0.062, 0.046, -0.20],
                            [s * 0.078, PY + 0.008, 0],
                        ],
                        8,
                    ),
                    0.016,
                    0.018,
                    n=8,
                )
                for s in (-1, 1)
            ]
            + [
                box(0, 0.044, -0.30, 0.124, 0.022, 0.030, 0.006, 1),
                box(0, PY + 0.006, 0, 0.160, 0.034, 0.040, 0.008, 1),
            ]
        ),
        60,
    )
    if high:  # the rear jack reaches up to the crash structure
        J(
            'jsil',
            merge(
                [
                    tube(
                        catmull(
                            [
                                [s * 0.055, 0.040, -0.38],
                                [s * 0.060, 0.16, -0.40],
                                [s * 0.045, 0.275, -0.42],
                            ],
                            7,
                        ),
                        0.014,
                        0.018,
                        n=8,
                    )
                    for s in (-1, 1)
                ]
                + [box(0, 0.16, -0.40, 0.120, 0.020, 0.024, 0.005, 1)]
            ),
            60,
        )
        J(
            'jpad',
            merge(
                [
                    box(0, 0.292, -0.42, 0.250, 0.018, 0.075, 0.006, 2),
                    box(0.121, 0.312, -0.42, 0.012, 0.050, 0.070, 0.004, 1),
                    box(-0.121, 0.312, -0.42, 0.012, 0.050, 0.070, 0.004, 1),
                ]
            ),
        )
    else:
        J('jpad', box(0, 0.058, -0.42, 0.200, 0.018, 0.070, 0.006, 2))


jack('jackF', False)
jack('jackR', True)
H = lambda mat, m, a=60: add('jackH', mat, m, a)
H(
    'jblack',
    orient(
        lathe([(0.0, 0.070), (0.040, 0.070), (0.040, 0.112), (0.028, 0.122), (0.0, 0.122)], 16, 'y')
    ),
    38,
)
H(
    'jsil',
    merge(
        [
            tube(
                catmull(
                    [
                        [s * 0.022, 0.100, 0.02],
                        [s * 0.040, 0.150, 0.12],
                        [s * 0.050, 0.34, 0.38],
                        [s * 0.034, 0.66, 0.70],
                    ],
                    14,
                ),
                0.015,
                0.019,
                n=8,
            )
            for s in (-1, 1)
        ]
        + [box(0, 0.34, 0.38, 0.100, 0.022, 0.022, 0.005, 1)]
    ),
)
H(
    'jblack',
    merge(
        [
            cyl([-0.180, 0.800, 0.815], [0.180, 0.800, 0.815], 0.017, n=12),
            tube(catmull([[0, 0.640, 0.685], [0, 0.72, 0.75], [0, 0.800, 0.815]], 6), 0.019, n=10),
        ]
    ),
)
H(
    'jacc',
    merge(
        [cyl([s * 0.140, 0.800, 0.815], [s * 0.184, 0.800, 0.815], 0.0195, n=12) for s in (-1, 1)]
    ),
)
# bare axle end the wheel slides over: outboard is +X, origin at the wheel center plane of a front wheel's outer face
add(
    'spindle',
    'jmetal',
    merge(
        [
            orient(
                lathe(
                    [
                        (0.0, -0.010),
                        (0.016, -0.010),
                        (0.024, -0.022),
                        (0.024, -0.075),
                        (0.040, -0.082),
                        (0.046, -0.140),
                        (0.0, -0.140),
                    ],
                    20,
                )
            )
        ]
        + [
            cyl(
                [-0.125, 0.066 * np.sin(a), 0.066 * np.cos(a)],
                [-0.088, 0.066 * np.sin(a), 0.066 * np.cos(a)],
                0.0085,
                n=8,
            )
            for a in np.arange(6) * PI / 3
        ]
        + [orient(lathe([(0.0, -0.128), (0.080, -0.128), (0.080, -0.140), (0.0, -0.140)], 24))]
    ),
    40,
)
# ---------------------------------------------------------------- release light: two lamps on each face, hung from the gantry
R = lambda mat, m, a=38: add('light', mat, m, a)
R('gmetal', box(0, 0, 0, 0.520, 0.250, 0.085, 0.028, 3), 45)
for f in (1, -1):
    for x in (0.122, -0.122):
        ring = orient(
            lathe(
                [(0.080, 0.040), (0.098, 0.040), (0.098, 0.062), (0.090, 0.066), (0.080, 0.058)],
                32,
                'z',
            )
        ).move(x=x)
        hood = orient(
            lathe(
                [(0.092, 0.050), (0.104, 0.050), (0.104, 0.084), (0.098, 0.084)],
                20,
                'z',
                a0=PI * 0.16,
                a1=PI * 0.84,
            )
        ).move(x=x)
        g = merge([ring, hood])
        g = g if f > 0 else g.xf(np.diag([1.0, 1, -1]))
        R('gmetal', g, 40)
        q = np.linspace(PI / 2, 0, 7)
        d = orient(lathe(np.c_[0.081 * np.sin(q), 0.046 + 0.052 * np.cos(q)], 28, 'z')).move(
            x=x
        )  # domed lens, readable from the side
        d = d if f > 0 else d.xf(np.diag([1.0, 1, -1]))
        R('lampR' if x > 0 else 'lampG', d)
R(
    'gmetal',
    merge(
        [
            cyl([0, 0.11, 0], [0, 0.80, 0], 0.026, n=12),
            box(0, 0.135, 0, 0.150, 0.050, 0.060, 0.012, 2),
        ]
    ),
    45,
)
# ---------------------------------------------------------------- gantry: slim spine, two arms, one mast on the garage side
Y = 3.05
K = lambda mat, m, a=40: add('gantry', mat, m, a)
K(
    'gmetal',
    merge(
        [
            box(0, Y, 0.95, 0.150, 0.110, 7.1, 0.022, 2),
            box(-2.20, Y + 0.13, 0, 4.4, 0.110, 0.150, 0.022, 2),
            box(-4.42, 1.62, 0, 0.200, 3.24, 0.200, 0.030, 2),
            box(-4.42, 0.015, 0, 0.420, 0.030, 0.420, 0.010, 1),
        ]
    ),
    40,
)
for z in (1.8, -1.8):
    K(
        'gmetal',
        merge(
            [
                loft(
                    [
                        np.c_[
                            np.full(4, x),
                            Y + np.array([-h, h, h, -h]) - 0.004,
                            z + np.array([-w, -w, w, w]),
                        ]
                        for x, h, w in (
                            (-2.12, 0.022, 0.030),
                            (-0.4, 0.044, 0.055),
                            (0.4, 0.044, 0.055),
                            (2.12, 0.022, 0.030),
                        )
                    ],
                    True,
                    True,
                )
            ]
            + [
                orient(
                    lathe(
                        [
                            (0.0, 0.0),
                            (0.030, 0.0),
                            (0.052, -0.03),
                            (0.052, -0.13),
                            (0.030, -0.16),
                            (0.0, -0.16),
                        ],
                        18,
                        'y',
                    )
                ).move(x=s * 2.02, y=Y - 0.02, z=z)
                for s in (-1, 1)
            ]
        ),
    )
    K(
        'jacc',
        merge(
            [
                orient(
                    lathe(
                        [(0.0525, -0.070), (0.0545, -0.072), (0.0545, -0.088), (0.0525, -0.090)],
                        20,
                        'y',
                    )
                ).move(x=s * 2.02, y=Y - 0.02, z=z)
                for s in (-1, 1)
            ]
        ),
    )
K('gled', merge([box(s * 0.062, Y - 0.057, 0.95, 0.010, 0.006, 6.7) for s in (-1, 1)]))
K(
    'gwork',
    merge([box(s * 1.05, Y - 0.046, z, 0.52, 0.008, 0.030) for s in (-1, 1) for z in (1.8, -1.8)]),
)
if __name__ == '__main__':
    for n, ms in OUT.items():
        print(
            n,
            sum(len(m.I) for _, m in ms),
            {a: 0 for a, _ in ms}.keys(),
            np.vstack([m.P for _, m in ms]).min(0).round(3),
            np.vstack([m.P for _, m in ms]).max(0).round(3),
        )
    from preview import render
    import cv2

    C = dict(
        tread=((0.03,) * 3, 0.8, 0),
        sidewall=((0.035,) * 3, 0.6, 0),
        rim=((0.05,) * 3, 0.3, 0.8),
        nut=((0.0, 0.5, 0.42), 0.3, 0.5),
        cover=((0.03, 0.03, 0.035), 0.3, 0.2),
        gsock=((0.35,) * 3, 0.3, 0.9),
        gring=((0.0, 0.8, 0.7), 0.3, 0),
        gbody=((0.02, 0.022, 0.025), 0.4, 0),
        gacc=((0.0, 0.5, 0.42), 0.4, 0),
        jblack=((0.02,) * 3, 0.5, 0),
        jacc=((0.0, 0.5, 0.42), 0.4, 0),
        jmetal=((0.5,) * 3, 0.3, 0.9),
        jsil=((0.42, 0.46, 0.5), 0.35, 0.6),
        jpad=((0.03,) * 3, 0.7, 0),
    )
    f = lambda n, d=(0, 0, 0): [(Mesh(m.P + np.array(d), m.I, m.N), *C[a]) for a, m in OUT[n]]
    ims = [
        render(
            f('rear_wheel', (0, 0.36, 0)),
            (1.6, 0.8, 1.2),
            (0, 0.36, 0),
            fov=30,
            size=(480, 420),
            path='preview.png',
        ),
        render(
            f('rear_wheel', (0, 0.36, 0)),
            (-1.6, 0.8, 1.2),
            (0, 0.36, 0),
            fov=30,
            size=(480, 420),
            path='preview.png',
        ),
        render(
            f('gun', (0, 0.3, 0)),
            (0.5, 0.55, 0.75),
            (0.14, 0.24, 0),
            fov=26,
            size=(480, 420),
            path='preview.png',
        ),
        render(
            f('jackR') + f('jackH'),
            (2.2, 1.3, 2.4),
            (0, 0.36, 0.3),
            fov=30,
            size=(480, 420),
            path='preview.png',
        ),
    ]
    C.update(
        gmetal=((0.03, 0.032, 0.036), 0.4, 0.3),
        lampR=((0.6, 0.02, 0.02), 0.3, 0),
        lampG=((0.02, 0.6, 0.2), 0.3, 0),
        gled=((0, 0.8, 0.7), 0.3, 0),
        gwork=((0.9, 0.9, 0.9), 0.3, 0),
    )
    ims += [
        render(
            f('light', (0, 1, 0)),
            (0.9, 1.2, 1.6),
            (0, 1.2, 0),
            fov=34,
            size=(480, 420),
            path='preview.png',
        ),
        render(f('gantry'), (7, 3.0, 9), (-1, 1.9, 0), fov=44, size=(480, 420), path='preview.png'),
    ]
    cv2.imwrite('preview.png', np.vstack([np.hstack(ims[:3]), np.hstack(ims[3:6])])[..., ::-1])
