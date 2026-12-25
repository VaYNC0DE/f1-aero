"""Assemble the car, bake ambient occlusion, write car.raw.glb + ground.png + rig.json."""

import json, struct, sys, time
from pathlib import Path

import cv2
import numpy as np
from geo import *
import parts, inside, surface
from surface import *

HERE = Path(__file__).resolve().parent
ASSETS = HERE.parent / 'assets'  # what the page loads
OUT = HERE / 'build'  # working files
OUT.mkdir(exist_ok=True)
BODY_FILE = OUT / 'body.npz'  # the bodywork takes longest, so it is kept between runs
t0 = time.time()
if '--body' in sys.argv or not BODY_FILE.exists():
    import body as B

    f, so = B.build()
    m = B.surface(f, so, 100000)
    np.savez_compressed(BODY_FILE, P=m.P, I=m.I, N=m.N, U=m.UV)
    del f, so
d = np.load(BODY_FILE)
BODY = Mesh(d['P'], d['I'], d['N'], np.zeros((len(d['P']), 2)))
INNER = d['U'][:, 0]
parts.build_parts()
inside.internals()
PP = [(n, m, g) for n, m, g in parts.PARTS]
PP.insert(0, ('body', 'paint', BODY))
get = lambda n, mat=None: [g for a, b, g in PP if a == n and (mat is None or b == mat)]
skin = Skin([BODY] + get('fin'))
D = lambda name, m: PP.append(('decals', 'decal_' + name, m))

# ------------------------------------------------------------------ names on the car: physicists whose laws do the work
for v, s in (('L', -1), ('R', 1)):
    D('kelvin', patch(skin, (-0.305, 0.455), 0.80, 0.150, v, 8.5 * s, 60, 18))
    D('carnot', patch(skin, (-0.690, 0.742), 0.40, 0.058, v, 14 * s, 40, 12))
    D('hooke', patch(skin, (1.140, 0.520), 0.46, 0.076, v, 2 * s, 40, 12))
    D('seven', patch(skin, (-1.690, 0.742), 0.20, 0.150, v, 6 * s, 14, 10))
    D('reynolds', patch(skin, (0.930, 0.612), 0.30, 0.034, v, 1 * s, 30, 8))
    fl = Skin(get('floor_top', 'carbon'))
    D('venturi', patch(fl, (0.505, 0.165), 0.20, 0.034, v, -14 * s, 24, 8))
    hl = Skin(get('halo'))
    D('young', patch(hl, (0.235, 0.872), 0.19, 0.020, v, -7 * s, 30, 8, off=0.0012))
    fe = Skin(get('fw_end', 'endplate'))
    D('bernoulli', patch(fe, (2.535, 0.130), 0.30, 0.036, v, 0, 24, 6))
    re = Skin(get('rw_end', 'rwend'))
    D('newton', patch(re, (-2.395, 0.505), 0.24, 0.032, v, 0, 20, 6))
D('sevenTop', patch(skin, (2.430, 0), 0.130, 0.165, 'T', 0, 20, 20))
fw = Skin(get('fw_fixed', 'paint2'))
for sx in (1, -1):
    D('bernoulli', patch(fw, (2.792, 0.500 * sx), 0.56, 0.064, 'T', 11.5 * sx, 50, 8))


def back_patch(sk, x, y, w, h, up=True):
    u, v = np.meshgrid(np.linspace(-0.5, 0.5, 60), np.linspace(-0.5, 0.5, 8))
    sg = 1 if up else -1
    O = np.stack([x + sg * u * w, y + v * h, np.full_like(u, 1.5 * sg - 2.6)], -1)
    P, N, ok = sk.cast(O.reshape(-1, 3), (0, 0, -sg))
    m = grid((P + N * 0.0009).reshape(8, 60, 3), UV=np.stack([u + 0.5, v + 0.5], -1))
    m.N = N
    m.I = m.I[ok[m.I].all(1)]
    return surface.orient_to_n(m, N.mean(0))


rf = Skin(get('rw_flap'))
mf = back_patch(rf, 0, 0.902, 0.62, 0.066, True)
mb = back_patch(rf, 0, 0.902, 0.62, 0.066, False)
PP.append(('rw_flap', 'decal_newton', mf))
PP.append(('rw_flap', 'decal_newton', mb))

# ------------------------------------------------------------------ panel gaps and fasteners
L = [
    ring(skin, 1.985, 0.42),
    ring(skin, 0.845, 0.46, a0=-62, a1=62),
    side_line(
        skin,
        [
            (-0.17, 0.742),
            (-0.42, 0.690),
            (-0.80, 0.606),
            (-1.20, 0.500),
            (-1.52, 0.430),
            (-1.72, 0.420),
        ],
        120,
    ),
    side_line(
        skin, [(0.105, 0.668), (0.115, 0.600), (0.095, 0.500), (0.030, 0.400), (-0.060, 0.310)], 60
    ),
    side_line(skin, [(-1.02, 0.520), (-1.04, 0.420), (-1.00, 0.300), (-0.93, 0.190)], 60),
    top_line(skin, [(1.80, 0.0), (1.80, 0.078)], 12),
    top_line(skin, [(1.80, 0.078), (1.42, 0.100)], 24),
    top_line(skin, [(1.42, 0.0), (1.42, 0.100)], 12),
]
PP.append(('panels', 'gap', merge(L)))
PP.append(
    (
        'panels',
        'stud',
        merge(
            [
                studs(
                    skin,
                    [
                        (2.005, 0.33),
                        (2.005, 0.43),
                        (2.005, 0.51),
                        (1.965, 0.33),
                        (1.965, 0.43),
                        (1.965, 0.51),
                        (-0.20, 0.725),
                        (-0.50, 0.660),
                        (-0.80, 0.592),
                        (-1.10, 0.514),
                        (-1.40, 0.438),
                        (0.12, 0.64),
                        (0.115, 0.54),
                        (0.07, 0.43),
                        (-1.055, 0.47),
                        (-1.045, 0.37),
                        (-0.98, 0.25),
                    ],
                    'S',
                ),
                studs(
                    skin,
                    [
                        (1.78, 0.055),
                        (1.78, 0.0),
                        (1.60, 0.078),
                        (1.44, 0.080),
                        (1.44, 0.0),
                        (2.005, 0.05),
                        (1.965, 0.05),
                    ],
                    'T',
                ),
            ]
        ),
    )
)
# cooling gills
G = inside.louvres(Skin([BODY]).ray)


# ------------------------------------------------------------------ ambient occlusion
def tri(ms):
    m = merge([Mesh(g.P, g.I) for g in ms])
    s = rtcs.EmbreeScene()
    TriangleMesh(s, m.P.astype(np.float32), m.I.astype(np.int32))
    return s


rng = np.random.default_rng(4)
K = 80


def halton(n, b):
    r = np.zeros(n)
    for i in range(n):
        f, k = 1.0, i + 1
        while k:
            f /= b
            r[i] += f * (k % b)
            k //= b
    return r


h1, h2 = halton(K, 2), halton(K, 3)


def ao(P, N, sc, rmax=1.3, ground=True):
    occ = np.zeros(len(P))
    a = np.where(np.abs(N[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]])
    T = np.cross(a, N)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    B_ = np.cross(N, T)
    ph = rng.random(len(P))
    for i in range(K):
        r = np.sqrt(h1[i])
        q = 2 * PI * (h2[i] + ph)
        w = np.sqrt(1 - h1[i])
        D_ = T * (r * np.cos(q))[:, None] + B_ * (r * np.sin(q))[:, None] + N * w
        h = sc.run((P + N * 0.0015).astype(np.float32), D_.astype(np.float32), output=1)
        t = np.where(h['primID'] >= 0, h['tfar'], 9.0)
        o = np.clip(1 - t / rmax, 0, 1) ** 0.6
        if ground:
            tg = np.where(D_[:, 1] < -1e-3, -P[:, 1] / np.minimum(D_[:, 1], -1e-3), 9.0)
            g = (tg < t) & (tg < 3)
            o = np.where(g, 0.62, o)
        occ += o
    return np.clip(1 - occ / K, 0, 1)


isw = lambda n: n.split('_')[0] in ('front', 'rear')


def at(n, g):
    X, Z = (parts.FX, parts.FZ) if n.startswith('front') else (parts.RX, parts.RZ)
    q = Mesh(g.P, g.I).move(X, parts.WR, Z)
    return [q, mirror(q)]


ext = [
    Mesh(g.P, g.I)
    for n, m, g in PP
    if not isw(n) and n not in ('internals', 'radiator', 'decals', 'panels')
]
wh = [q for n, m, g in PP if isw(n) and not n.endswith('_nut') for q in at(n, g)]
susp = [Mesh(parts.suspension_preview().P, parts.suspension_preview().I)]
sc_ext = tri(ext + wh + susp)
sc_int = tri(
    [
        Mesh(g.P, g.I)
        for n, m, g in PP
        if n in ('internals', 'radiator', 'floor_top', 'tail', 'driver')
    ]
)
sc_w = {k: tri([Mesh(g.P, g.I) for n, m, g in PP if n.startswith(k)]) for k in ('front', 'rear')}
AO = []
for n, m, g in PP:
    if g.N is None:
        g.N = shade(g).N
    if isw(n):
        k = n.split('_')[0]
        a = ao(g.P, g.N, sc_w[k], 0.5, False)
        if n.split('_')[1] in ('tyre', 'rim', 'cover', 'nut', 'disc') and m not in ('metal',):
            key = np.round(
                np.c_[np.hypot(g.P[:, 1], g.P[:, 2]), g.P[:, 0], np.abs(g.N[:, 0])] * [400, 400, 6]
            ).astype(int)
            _, inv = np.unique(key, axis=0, return_inverse=True)
            inv = inv.ravel()
            a = (np.bincount(inv, a) / np.bincount(inv))[inv]
    elif n in ('internals', 'radiator'):
        a = ao(g.P, g.N, sc_int, 0.45, False)
    else:
        a = ao(g.P, g.N, sc_ext)
    AO.append(a)
print('ao', round(time.time() - t0, 1), 's')

# ground shadow: sky visibility under and around the car, 8.0 x 4.0 m
W_, H_ = 512, 256
X, Y = np.meshgrid(
    ((np.arange(W_) + 0.5) / W_ - 0.5) * 8.0, ((np.arange(H_) + 0.5) / H_ - 0.5) * 4.0
)
GP = np.c_[Y.ravel(), np.full(W_ * H_, 0.001), X.ravel()]
K = 160
h1, h2 = halton(K, 2), halton(K, 3)
g = ao(GP, np.tile([0, 1.0, 0], (len(GP), 1)), sc_ext, 2.2, False).reshape(H_, W_)
g = cv2.GaussianBlur(g.astype(np.float32), (0, 0), 1.1)
cv2.imwrite(str(ASSETS / 'ground.png'), (np.clip(g, 0, 1) * 255).astype(np.uint8))
print('ground', round(time.time() - t0, 1), 's')

# ------------------------------------------------------------------ write glb (one mesh per node, one primitive per material)
groups = {}
for (n, m, g), a in zip(PP, AO):
    groups.setdefault(n, {}).setdefault(m, []).append((g, a))
buf = bytearray()
views, accs, meshes, nodes, mats, midx = [], [], [], [], [], {}


def acc(arr, comp, typ, target, norm=False, mm=False):
    while len(buf) % 4:
        buf.append(0)
    b = arr.tobytes()
    views.append(dict(buffer=0, byteOffset=len(buf), byteLength=len(b), target=target))
    buf.extend(b)
    a = dict(
        bufferView=len(views) - 1,
        componentType=comp,
        count=len(arr) if arr.ndim > 1 else arr.size,
        type=typ,
    )
    if norm:
        a['normalized'] = True
    if mm:
        a['min'] = arr.min(0).tolist()
        a['max'] = arr.max(0).tolist()
    accs.append(a)
    return len(accs) - 1


tot = 0
for n, ms in groups.items():
    pr = []
    for m, gs in ms.items():
        P, I, N, U, A, o = [], [], [], [], [], 0
        for g, a in gs:
            P.append(g.P)
            I.append(g.I + o)
            o += len(g.P)
            N.append(g.N)
            U.append(g.UV if g.UV is not None else np.zeros((len(g.P), 2)))
            A.append(a)
        P, I, N, U, A = (
            np.vstack(P).astype(np.float32),
            np.vstack(I).astype(np.uint32),
            np.vstack(N).astype(np.float32),
            np.vstack(U).astype(np.float32),
            np.concatenate(A),
        )
        tot += len(I)
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
        G_ = INNER if n == 'body' else np.zeros(len(A))
        C = np.c_[A, G_, G_ * 0, np.ones(len(A))]
        C = np.round(np.clip(C, 0, 1) * 255).astype(np.uint8)
        if m not in midx:
            midx[m] = len(mats)
            mats.append(dict(name=m))
        at_ = dict(
            POSITION=acc(P, 5126, 'VEC3', 34962, mm=True),
            NORMAL=acc(N, 5126, 'VEC3', 34962),
            COLOR_0=acc(C, 5121, 'VEC4', 34962, True),
        )
        if np.ptp(U, 0).max() > 0 and (
            m.startswith('decal')
            or m in ('sidewall', 'cover', 'disc', 'fins', 'dash', 'glass', 'tread', 'helmet')
        ):
            at_['TEXCOORD_0'] = acc(U, 5126, 'VEC2', 34962)
        pr.append(
            dict(attributes=at_, indices=acc(I.ravel(), 5125, 'SCALAR', 34963), material=midx[m])
        )
    meshes.append(dict(name=n, primitives=pr))
    nodes.append(dict(name=n, mesh=len(meshes) - 1))
js = json.dumps(
    dict(
        asset=dict(version='2.0', generator='procedural'),
        scene=0,
        scenes=[dict(nodes=list(range(len(nodes))))],
        nodes=nodes,
        meshes=meshes,
        materials=mats,
        accessors=accs,
        bufferViews=views,
        buffers=[dict(byteLength=len(buf))],
    )
).encode()
js += b' ' * (-len(js) % 4)
buf += b'\0' * (-len(buf) % 4)
open(OUT / 'car.raw.glb', 'wb').write(
    struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(buf))
    + struct.pack('<II', len(js), 0x4E4F534A)
    + js
    + struct.pack('<II', len(buf), 0x004E4942)
    + bytes(buf)
)


def camber(row, n=9, pos=0.42):
    z, y, c, a, th, m = row
    a = np.radians(a)
    t = (1 - np.cos(np.linspace(0, PI, n))) / 2
    h = (
        -np.where(
            t < pos,
            m / pos**2 * (2 * pos * t - t**2),
            m / (1 - pos) ** 2 * (1 - 2 * pos + 2 * pos * t - t**2),
        )
        * c
    )
    d = t * c
    return [
        [round(float(q), 5) for q in p_]
        for p_ in np.c_[z - d * np.cos(a) + h * np.sin(a), y + d * np.sin(a) + h * np.cos(a)]
    ]


FW_ = parts.front_wing_tables()
RW_ = parts.rear_wing_tables()
XS = [0.20, 0.36, 0.52, 0.68, 0.82, 0.92]
wings = dict(
    fw=dict(x=XS, els=[[camber(table(e)(x)) for e in FW_] for x in XS], hinge=[0.213, 2.492]),
    rw=dict(x=[0.25], els=[[camber(table(e)(0.25)) for e in RW_]], hinge=list(parts.RW_HINGE)),
)
json.dump(
    dict(
        wings=wings,
        axle=dict(front=[parts.FX, parts.WR, parts.FZ], rear=[parts.RX, parts.WR, parts.RZ]),
        arms={k: dict(hub=v['hub'], arms=v['arms']) for k, v in parts.SUSP.items()},
        hinge=list(parts.RW_HINGE),
        gills=G,
    ),
    open(ASSETS / 'rig.json', 'w'),
)
print('tris', tot, 'raw MB', round(len(buf) / 1e6, 1), round(time.time() - t0, 1), 's')
print({k: sum(len(g.I) for gs in v.values() for g, _ in gs) for k, v in groups.items()})
