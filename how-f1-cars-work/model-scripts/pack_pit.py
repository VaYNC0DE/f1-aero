"""Bake soft shading into the crew figure and props, squeeze them to 8/16-bit numbers and write ../assets/pit.json."""

import base64, json
from pathlib import Path

import numpy as np
from embreex import rtcore_scene as rtcs
from embreex.mesh_construction import TriangleMesh
from geo import *
import props, crew


def halton(n, b):
    r = np.zeros(n)
    for i in range(n):
        f, k = 1.0, i + 1
        while k:
            f /= b
            r[i] += f * (k % b)
            k //= b
    return r


K = 128
h1, h2 = halton(K, 2), halton(K, 3)
rng = np.random.default_rng(3)


def ao(P, N, sc, rmax):
    occ = np.zeros(len(P))
    a = np.where(np.abs(N[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]])
    T = np.cross(a, N)
    T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9
    B = np.cross(N, T)
    ph = rng.random(len(P))
    for i in range(K):
        r = np.sqrt(h1[i])
        q = 2 * PI * (h2[i] + ph)
        D = T * (r * np.cos(q))[:, None] + B * (r * np.sin(q))[:, None] + N * np.sqrt(1 - h1[i])
        h = sc.run((P + N * 0.002).astype(np.float32), D.astype(np.float32), output=1)
        occ += np.clip(1 - np.where(h['primID'] >= 0, h['tfar'], 9.0) / rmax, 0, 1) ** 0.6
    return np.clip(1 - occ / K, 0, 1)


def scene(ms):
    m = merge([Mesh(g.P, g.I) for g in ms])
    s = rtcs.EmbreeScene()
    TriangleMesh(s, m.P.astype(np.float32), m.I.astype(np.int32))
    return s


buf = bytearray()
out = []


def put(a):
    while len(buf) % 4:
        buf.append(0)
    o = len(buf)
    buf.extend(a.tobytes())
    return o


def emit(obj, mat, P, N, I, C, UV=None, skin=None):
    lo, hi = P.min(0), P.max(0)
    e = dict(
        o=obj,
        m=mat,
        v=len(P),
        i=len(I) * 3,
        lo=np.round(lo, 5).tolist(),
        hi=np.round(hi, 5).tolist(),
    )
    lo, hi = np.array(e['lo']), np.array(e['hi'])
    e['p'] = put(
        np.round(np.clip((P - lo) / np.maximum(hi - lo, 1e-9), 0, 1) * 65535).astype('<u2')
    )
    e['n'] = put(np.round(np.clip(N, -1, 1) * 127).astype(np.int8))
    e['c'] = put(np.round(np.clip(C, 0, 1) * 255).astype(np.uint8))
    e['x'] = put(I.astype('<u2').ravel())
    if UV is not None:
        e['t'] = put(np.round(np.clip(UV, 0, 1) * 65535).astype('<u2'))
    if skin is not None:
        e['b'] = put(skin[0].astype(np.uint8))
        w = np.round(skin[1] * 255).astype(int)
        w[:, 0] += 255 - w.sum(1)
        e['w'] = put(w.astype(np.uint8))
    out.append(e)


# the figure
m = crew.build()
ix, w, _ = crew.weights(m.P, m.I)
a = ao(m.P, m.N, scene([m]), 0.34)
a = 0.30 + 0.70 * a
emit('crew', 'crew', m.P, m.N, m.I, np.c_[a, a * 0], skin=(ix, w))
# props: one mesh per object and material; a wheel's tread, rim and nut share one mesh and are told apart by the second color channel
KIND = dict(tread=0.0, rim=0.5, nut=1.0)
for n, ms in props.OUT.items():
    sc = scene([g for _, g in ms])
    wheel = n.endswith('_wheel')
    G = {}
    for mat, g in ms:
        k = (
            'wsolid'
            if wheel and mat in KIND
            else 'wside' if mat == 'sidewall' else 'wcover' if mat == 'cover' else mat
        )
        G.setdefault(k, []).append((mat, g))
    for k, gs in G.items():
        P, N, I, C, T, o = [], [], [], [], [], 0
        for mat, g in gs:
            q = ao(g.P, g.N, sc, 0.5 if wheel else 0.30)
            if wheel:
                key = np.round(
                    np.c_[np.hypot(g.P[:, 1], g.P[:, 2]), g.P[:, 0], np.abs(g.N[:, 0])]
                    * [300, 300, 5]
                ).astype(int)
                _, inv = np.unique(key, axis=0, return_inverse=True)
                inv = inv.ravel()
                q = (np.bincount(inv, q) / np.bincount(inv))[inv]
            P.append(g.P)
            N.append(g.N)
            I.append(g.I + o)
            o += len(g.P)
            C.append(np.c_[q, np.full(len(q), KIND.get(mat, 0.0))])
            T.append(g.UV if g.UV is not None else np.zeros((len(g.P), 2)))
        emit(
            n,
            k,
            np.vstack(P),
            np.vstack(N),
            np.vstack(I),
            np.vstack(C),
            np.vstack(T) if k in ('wside', 'wcover') else None,
        )
J = {k: np.round(v, 5).tolist() for k, v in crew.J.items()}
Dn = {k: np.round(v, 5).tolist() for k, v in crew.D.items()}
b = base64.b64encode(bytes(buf)).decode()
rows = [b[i : i + 12000] for i in range(0, len(b), 12000)]
json.dump(
    dict(
        joints=J,
        dirs=Dn,
        hand=[np.round(v, 5).tolist() for v in (crew.HF, crew.HP)],
        len=crew.L,
        sole=round(float(crew.SOLE), 5),
        meshes=out,
        data=rows,
    ),
    open(Path(__file__).resolve().parent.parent / 'assets' / 'pit.json', 'w'),
    separators=(',', ':'),
)
print(sum(e['i'] // 3 for e in out), 'tris in', len(out), 'meshes', round(len(b) / 1e3), 'kB')
print([(e['o'], e['m'], e['i'] // 3) for e in out])
