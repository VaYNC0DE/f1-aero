"""Things that lie on the bodywork: decal patches, panel gaps, fasteners."""

import numpy as np
from embreex import rtcore_scene as rtcs
from embreex.mesh_construction import TriangleMesh
from geo import *


class Skin:
    def __init__(s, meshes):
        m = merge([Mesh(q.P, q.I, q.N) for q in meshes])
        s.m = m
        s.sc = rtcs.EmbreeScene()
        TriangleMesh(s.sc, m.P.astype(np.float32), m.I.astype(np.int32))

    def cast(s, O, D):
        O = np.asarray(O, np.float32).reshape(-1, 3)
        D = np.broadcast_to(np.asarray(D, np.float32), O.shape).copy()
        q = s.sc.run(O, D, output=1)
        ok = q['primID'] >= 0
        i = s.m.I[np.maximum(q['primID'], 0)]
        u, v = q['u'][:, None], q['v'][:, None]
        N = s.m.N[i[:, 0]] * (1 - u - v) + s.m.N[i[:, 1]] * u + s.m.N[i[:, 2]] * v
        N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
        P = O + D * np.where(ok, q['tfar'], 0)[:, None]
        return P.astype(float), N.astype(float), ok

    def ray(s, o, d):
        P, N, ok = s.cast([o], d)
        assert ok[0]
        return P[0], N[0]


def patch(skin, c, w, h, view='L', ang=0, nu=40, nv=14, off=0.0009):
    """Decal patch projected on the skin. view: L/R flank (c = z, y) or T top, reading from the front (c = z, x)."""
    u, v = np.meshgrid(np.linspace(-0.5, 0.5, nu), np.linspace(-0.5, 0.5, nv))
    a = np.radians(ang)
    r = u * w * np.cos(a) - v * h * np.sin(a)
    t = u * w * np.sin(a) + v * h * np.cos(a)
    if view in 'LR':
        sg = 1 if view == 'L' else -1
        O = np.stack([np.full_like(r, 1.6 * sg), c[1] + t, c[0] - r * sg], -1)
        D = (-sg, 0, 0)
    elif view == 'T':
        O = np.stack([c[1] + r, np.full_like(r, 1.6), c[0] - t], -1)
        D = (0, -1, 0)
    P, N, ok = skin.cast(O.reshape(-1, 3), D)
    m = grid((P + N * off).reshape(nv, nu, 3), UV=np.stack([u + 0.5, v + 0.5], -1))
    m.N = N
    good = ok[m.I].all(1)
    # drop triangles that jump across an edge
    e = np.linalg.norm(m.P[m.I[:, 0]] - m.P[m.I[:, 1]], axis=1) + np.linalg.norm(
        m.P[m.I[:, 1]] - m.P[m.I[:, 2]], axis=1
    )
    good &= e < 6 * max(w / nu, h / nv)
    m.I = m.I[good]
    fn = np.cross(m.P[m.I[:, 1]] - m.P[m.I[:, 0]], m.P[m.I[:, 2]] - m.P[m.I[:, 0]])
    if (fn * N[m.I[:, 0]]).sum() < 0:
        m.I = m.I[:, ::-1]
    return m


def ribbon(P, N, w=0.0024, off=0.0005, closed=False):
    P, N = np.asarray(P), np.asarray(N)
    t = np.gradient(P, axis=0) if not closed else (np.roll(P, -1, 0) - np.roll(P, 1, 0))
    t /= np.linalg.norm(t, axis=1, keepdims=True) + 1e-9
    s = np.cross(N, t)
    s /= np.linalg.norm(s, axis=1, keepdims=True) + 1e-9
    A = np.stack([P + N * off - s * w / 2, P + N * off + s * w / 2], 1)
    m = grid(A, closed_v=closed)
    m.N = np.repeat(N, 2, 0)
    fn = np.cross(m.P[m.I[:, 1]] - m.P[m.I[:, 0]], m.P[m.I[:, 2]] - m.P[m.I[:, 0]])
    if (fn * m.N[m.I[:, 0]]).sum() < 0:
        m.I = m.I[:, ::-1]
    return m


def side_line(skin, pts, n=80, **k):
    q = catmull(pts, n) if len(pts) > 2 else np.linspace(pts[0], pts[1], n)
    out = []
    for sg in (1, -1):
        P, N, ok = skin.cast(np.c_[np.full(n, 1.6 * sg), q[:, 1], q[:, 0]], (-sg, 0, 0))
        out.append(ribbon(P[ok], N[ok], **k))
    return merge(out)


def top_line(skin, pts, n=60, **k):
    q = catmull(pts, n) if len(pts) > 2 else np.linspace(pts[0], pts[1], n)
    out = []
    for sg in (1, -1):
        P, N, ok = skin.cast(np.c_[q[:, 1] * sg, np.full(n, 1.6), q[:, 0]], (0, -1, 0))
        out.append(ribbon(P[ok], N[ok], **k))
    return merge(out)


def ring(skin, z, yc, n=120, a0=0, a1=360, **k):
    a = np.radians(np.linspace(a0, a1, n, endpoint=abs(a1 - a0) < 360))
    D = np.c_[np.sin(a), np.cos(a), 0 * a]
    P, N, ok = skin.cast(np.c_[0 * a, 0 * a + yc, 0 * a + z] + D * 1.2, -D)
    return ribbon(P[ok], N[ok], closed=abs(a1 - a0) >= 360 and ok.all(), **k)


def studs(skin, pts, view, r=0.0045):
    ms = []
    for a, b in pts:
        for sg in (1, -1):
            o, d = (
                ((1.6 * sg, b, a), (-sg, 0, 0)) if view == 'S' else ((b * sg, 1.6, a), (0, -1, 0))
            )
            P, N, ok = skin.cast([o], d)
            if not ok[0]:
                continue
            p, n = P[0], N[0]
            t = np.cross(n, [0, 0, 1.0])
            t /= np.linalg.norm(t)
            s = np.cross(n, t)
            q = np.linspace(0, 2 * PI, 12, endpoint=False)
            R = p + n * 0.0007 + (np.cos(q)[:, None] * t + np.sin(q)[:, None] * s) * r
            m = cap(R)
            m.N = np.tile(n, (13, 1))
            m = orient_to_n(m, n)
            ms.append(m)
    return merge(ms)


def orient_to_n(m, n):
    if (np.cross(m.P[m.I[:, 1]] - m.P[m.I[:, 0]], m.P[m.I[:, 2]] - m.P[m.I[:, 0]]) @ n).sum() < 0:
        m.I = m.I[:, ::-1]
    return m
