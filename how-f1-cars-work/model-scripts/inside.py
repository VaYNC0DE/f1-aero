"""What the bodywork hides: hybrid V6, turbo, radiators, battery, fuel cell, plumbing."""

from parts import *
import parts

RAD_F, RAD_R = np.array([0.592, 0.150]), np.array(
    [0.262, -0.430]
)  # (y, z) of the radiator's front-top and rear-bottom edges


def rbox(c, s, r=0.01, k=3, M=None):
    m = box(0, 0, 0, *s, r, k)
    if M is not None:
        m.xf(M)
    return m.move(*c)


def internals():
    A = lambda mat, m, a=40: add('internals', mat, m, a)
    # ---- power unit: 90 degree V6, crank low, split turbo through the vee
    A('alloy', rbox((0, 0.165, -0.83), (0.215, 0.125, 0.44), 0.018))
    A('alloy', rbox((0, 0.102, -0.83), (0.170, 0.030, 0.40), 0.008))
    for i in range(7):
        A('alloy', rbox((0, 0.150, -0.65 - 0.06 * i), (0.226, 0.085, 0.010), 0.004, 2))
    for sx in (1, -1):
        M = rot('z', -sx * PI / 4)
        ax = np.array([sx * np.sin(PI / 4), np.cos(PI / 4), 0])
        A(
            'alloy',
            rbox(ax * 0.135 + [0, 0.165, -0.83 + sx * 0.012], (0.118, 0.170, 0.37), 0.012, M=M),
        )
        A(
            'alloy2',
            rbox(ax * 0.245 + [0, 0.165, -0.83 + sx * 0.012], (0.140, 0.060, 0.385), 0.012, M=M),
        )
        A(
            'camcover',
            rbox(ax * 0.290 + [0, 0.165, -0.83 + sx * 0.012], (0.128, 0.040, 0.375), 0.016, 4, M=M),
        )
        for i in range(8):
            A(
                'camcover',
                rbox(
                    ax * 0.311 + [0, 0.165, -0.665 - 0.047 * i + sx * 0.012],
                    (0.108, 0.008, 0.006),
                    0.002,
                    1,
                    M=M,
                ),
            )
        for i in range(3):
            z = -0.72 - 0.110 * i + sx * 0.012
            A('dark', cyl(ax * 0.30 + [0, 0.165, z], ax * 0.332 + [0, 0.165, z], 0.013, n=18))
            # intake runners and exhaust primaries
            h = ax * 0.250 + [0, 0.165, z]
            A(
                'carbon',
                tube(
                    catmull(
                        [
                            (sx * 0.045, 0.455, z),
                            (sx * 0.080, 0.425, z),
                            (sx * 0.118, 0.385, z),
                            (sx * 0.150, 0.355, z),
                        ],
                        14,
                    ),
                    0.0225,
                    n=18,
                ),
                60,
            )
            e = catmull(
                [
                    (sx * 0.232, 0.295, z),
                    (sx * 0.268, 0.262, z - 0.010),
                    (sx * 0.270, 0.258, z - 0.055),
                    (sx * 0.225, 0.285, -1.060 - 0.008 * i),
                    (sx * 0.130, 0.330, -1.115),
                    (sx * 0.060, 0.356, -1.150),
                ],
                34,
            )
            A('hotpipe', tube(e, 0.0185, n=16), 60)
            A('steel', cyl((sx * 0.224, 0.300, z), (sx * 0.236, 0.290, z), 0.027, n=20))
        A(
            'hose',
            tube(
                catmull(
                    [
                        (sx * 0.195, 0.420, -0.640),
                        (sx * 0.235, 0.470, -0.560),
                        (sx * 0.330, 0.520, -0.360),
                        (sx * 0.400, 0.560, -0.100),
                        (sx * 0.432, 0.588, 0.128),
                    ],
                    44,
                ),
                0.0185,
                n=16,
            ),
            60,
        )
        A(
            'hosecold',
            tube(
                catmull(
                    [
                        (sx * 0.110, 0.130, -0.600),
                        (sx * 0.200, 0.140, -0.540),
                        (sx * 0.330, 0.200, -0.480),
                        (sx * 0.420, 0.250, -0.440),
                    ],
                    34,
                ),
                0.0185,
                n=16,
            ),
            60,
        )
        for q in ((0.400, 0.560, -0.100), (0.235, 0.470, -0.560)):
            A(
                'steel',
                cyl((sx * q[0], q[1], q[2] + 0.010), (sx * q[0], q[1], q[2] - 0.010), 0.0215, n=20),
            )
    A('carbon', rbox((0, 0.482, -0.835), (0.150, 0.085, 0.360), 0.030, 5))
    A(
        'carbon',
        tube(
            catmull(
                [
                    (0, 0.905, -0.36),
                    (0, 0.870, -0.44),
                    (0, 0.745, -0.505),
                    (0, 0.580, -0.515),
                    (0, 0.470, -0.500),
                    (0, 0.420, -0.478),
                ],
                40,
            ),
            np.interp(np.linspace(0, 1, 40), [0, 0.35, 1], [0.088, 0.070, 0.056]),
            n=28,
        ),
        60,
    )

    def volute(z, r, w, mat, sg):
        a = np.linspace(0, 2 * PI * 0.97, 48)
        t = np.linspace(0.55, 1.0, 48)
        P = np.stack([sg * np.cos(a) * r, 0.385 + np.sin(a) * r, np.full(48, z)], -1)
        A(mat, tube(P, w * t, n=18, up=(0, 0, 1)), 60)
        A(
            mat,
            orient(
                lathe(
                    [
                        (0, z - w * 0.8),
                        (r * 0.98, z - w * 0.7),
                        (r * 1.02, z),
                        (r * 0.98, z + w * 0.7),
                        (0, z + w * 0.8),
                    ],
                    40,
                    'z',
                ).move(y=0.385)
            ),
            40,
        )

    volute(-0.560, 0.070, 0.032, 'alloy2', 1)
    volute(-1.165, 0.062, 0.032, 'hotpipe', -1)
    A('steel', cyl((0, 0.385, -0.58), (0, 0.385, -1.15), 0.026, n=28))
    A('alloy2', cyl((0, 0.385, -0.66), (0, 0.385, -0.80), 0.045, n=32))
    A(
        'hotpipe',
        tube(
            catmull(
                [
                    (0, 0.385, -1.190),
                    (0, 0.390, -1.260),
                    (0, 0.410, -1.400),
                    (0, 0.435, -1.580),
                    (0, 0.455, -1.750),
                ],
                40,
            ),
            [0.040] + [0.046] * 39,
            n=30,
            caps=False,
        ),
        60,
    )
    for sx in (1, -1):
        A(
            'hotpipe',
            tube(
                catmull(
                    [
                        (sx * 0.055, 0.420, -1.150),
                        (sx * 0.075, 0.470, -1.260),
                        (sx * 0.062, 0.500, -1.450),
                        (sx * 0.058, 0.515, -1.700),
                    ],
                    30,
                ),
                0.0145,
                n=14,
            ),
            60,
        )
    A('alloy2', cyl((0.155, 0.135, -0.62), (0.155, 0.135, -0.78), 0.046, n=32))
    A('orange', cyl((0.155, 0.135, -0.612), (0.155, 0.135, -0.622), 0.040, n=32))
    # ---- gearbox
    R = []
    a = np.linspace(0, 2 * PI, 32, endpoint=False)
    sg = lambda e: (
        np.sign(np.cos(a)) * np.abs(np.cos(a)) ** e,
        np.sign(np.sin(a)) * np.abs(np.sin(a)) ** e,
    )
    cx, sy = sg(0.5)
    for z, w, y0, y1 in (
        (-1.06, 0.150, 0.085, 0.340),
        (-1.20, 0.140, 0.085, 0.360),
        (-1.40, 0.120, 0.095, 0.400),
        (-1.60, 0.102, 0.110, 0.425),
        (-1.71, 0.095, 0.120, 0.430),
    ):
        R.append(np.c_[cx * w, (y0 + y1) / 2 + sy * (y1 - y0) / 2, np.full(32, z)])
    A('gearcase', loft(R, True, True), 50)
    for i in range(6):
        z = -1.14 - 0.09 * i
        w = np.interp(-z, [1.06, 1.71], [0.150, 0.095])
        A('gearcase', rbox((0, 0.245, z), (w * 2.06, 0.22, 0.008), 0.003, 1))
    # ---- battery and fuel cell
    A('battery', rbox((0, 0.160, -0.085), (0.420, 0.150, 0.420), 0.016))
    for i in range(6):
        A('steel', rbox((0, 0.160, 0.085 - 0.068 * i), (0.428, 0.158, 0.010), 0.003, 1))
    for sx in (0.10, 0.13):
        A(
            'orange',
            tube(
                catmull(
                    [
                        (sx, 0.215, -0.29),
                        (sx + 0.02, 0.235, -0.36),
                        (sx + 0.05, 0.200, -0.50),
                        (0.155, 0.165, -0.60),
                    ],
                    26,
                ),
                0.0095,
                n=12,
            ),
            60,
        )
    A('bladder', rbox((0, 0.420, -0.250), (0.470, 0.350, 0.250), 0.060, 6))
    # ---- side radiators: header tanks, fin pack, frame
    d = RAD_R - RAD_F
    L = np.linalg.norm(d)
    u = d / L
    n = np.array([u[1], -u[0]]) * -1  # n points up and back
    if n[0] < 0:
        n = -n
    for sx in (1, -1):

        def corner(s, w, h):
            return np.array(
                [
                    sx * np.interp(s, [0, 1], [0.545, 0.515]) + w,
                    RAD_F[0] + d[0] * s + n[0] * h,
                    RAD_F[1] + d[1] * s + n[1] * h,
                ]
            )

        hw = lambda s: np.interp(s, [0, 1], [0.155, 0.145])
        G = lambda h: np.array(
            [[corner(s, w * hw(s), h) for w in np.linspace(-1, 1, 5)] for s in np.linspace(0, 1, 9)]
        )
        uv = np.stack(np.meshgrid(np.linspace(0, 1, 5), np.linspace(0, 1, 9)), -1)
        f = grid(G(0.026), UV=uv)
        b = grid(G(-0.026), UV=uv)
        add('radiator', 'fins', orient_to(f, (0, n[0], n[1])), 30)
        add('radiator', 'fins', orient_to(b, (0, -n[0], -n[1])), 30)
        for s in (0, 1):
            add(
                'radiator',
                'alloy2',
                tube(
                    [corner(s, -hw(s) - 0.012, 0), corner(s, 0, 0), corner(s, hw(s) + 0.012, 0)],
                    0.034,
                    n=22,
                ),
                60,
            )
        for w in (-1, 1):
            add(
                'radiator',
                'alloy',
                loft(
                    [
                        [
                            corner(s, w * hw(s) - 0.006, -0.031),
                            corner(s, w * hw(s) + 0.006, -0.031),
                            corner(s, w * hw(s) + 0.006, 0.031),
                            corner(s, w * hw(s) - 0.006, 0.031),
                        ]
                        for s in np.linspace(0, 1, 9)
                    ],
                    True,
                    True,
                ),
                30,
            )
    # chassis bulkheads and pedals ahead of the driver, seen through the nose
    A('dark', tube([(0, 0.47, 1.22), (0, 0.47, 1.24)], 0.150, 0.120, n=28))
    for sx in (-0.045, 0.045):
        A('steel', rbox((sx, 0.455, 1.300), (0.055, 0.095, 0.012), 0.005, 2))
        A('steel', cyl((sx, 0.430, 1.31), (sx, 0.430, 1.47), 0.011, n=16))
    A('alloy2', rbox((0, 0.430, 1.52), (0.170, 0.070, 0.10), 0.014))


def louvres(ray):
    """Positions for the cooling gills on top of each sidepod. ray(o, d) -> hit point, normal."""
    out = []
    for i in range(8):
        z = -0.300 - 0.056 * i
        x = 0.505 - 0.020 * i
        p, n = ray((x, 1.2, z), (0, -1, 0))
        out.append((p.tolist(), n.tolist(), 0.175 - 0.008 * i))
    return out
