"""Fast CPU preview (embree) so shapes can be judged before they reach the browser."""

import numpy as np, cv2
from embreex import rtcore_scene as rtcs
from embreex.mesh_construction import TriangleMesh


def env(d):
    up = np.clip(d[:, 1] * 0.5 + 0.5, 0, 1)
    c = np.outer(0.05 + 0.16 * up**2, [1, 1.02, 1.08])
    # overhead softboxes and side strips (projected on planes)
    y = np.maximum(d[:, 1], 1e-3)
    px, pz = d[:, 0] / y, d[:, 2] / y
    ok = d[:, 1] > 0.05

    def panel(cx, cz, hx, hz, v, e=0.05):
        a = np.clip((hx - np.abs(px - cx)) / e, 0, 1) * np.clip((hz - np.abs(pz - cz)) / e, 0, 1)
        return a * v * ok

    s = panel(0, 0, 0.55, 2.6, 2.6) + panel(1.75, 0, 0.22, 3, 1.6) + panel(-1.75, 0, 0.22, 3, 1.6)
    w = np.maximum(np.abs(d[:, 0]), 1e-3)
    qy, qz = d[:, 1] / w, d[:, 2] / w
    s += (
        np.clip((0.05 - np.abs(qy - 0.22)) / 0.02, 0, 1)
        * np.clip((2.2 - np.abs(qz)) / 0.2, 0, 1)
        * 1.2
    )
    return c + s[:, None]


def render(
    meshes,
    eye,
    at,
    fov=28,
    size=(1200, 600),
    path='preview.png',
    ss=2,
    ground=True,
    floorcol=(0.035, 0.037, 0.042),
):
    """meshes: list of (Mesh, rgb, rough, metal)."""
    W, Hh = size[0] * ss, size[1] * ss
    sc = rtcs.EmbreeScene()
    Vs, Is, Ns, C, R, M = [], [], [], [], [], []
    o = 0
    for m, col, ro, me in meshes:
        Vs.append(m.P)
        Is.append(m.I + o)
        Ns.append(m.N)
        o += len(m.P)
        k = len(m.I)
        C.append(np.tile(np.asarray(col, float), (k, 1)))
        R.append(np.full(k, ro))
        M.append(np.full(k, me))
    V, I, N = np.vstack(Vs), np.vstack(Is), np.vstack(Ns)
    C, R, M = np.vstack(C), np.concatenate(R), np.concatenate(M)
    TriangleMesh(sc, V.astype(np.float32), I.astype(np.int32))
    eye, at = np.array(eye, float), np.array(at, float)
    f = at - eye
    f /= np.linalg.norm(f)
    r = np.cross(f, [0, 1, 0])
    r /= np.linalg.norm(r)
    u = np.cross(r, f)
    X, Y = np.meshgrid((np.arange(W) + 0.5) / W * 2 - 1, 1 - (np.arange(Hh) + 0.5) / Hh * 2)
    t = np.tan(np.radians(fov) / 2)
    D = f + (X[..., None] * W / Hh * t) * r + (Y[..., None] * t) * u
    D = D.reshape(-1, 3)
    D /= np.linalg.norm(D, axis=1, keepdims=True)
    O = np.broadcast_to(eye, D.shape)

    def trace(O, D):
        q = sc.run(O.astype(np.float32), D.astype(np.float32), output=1)
        return q['primID'], q['tfar'], q['u'], q['v']

    pid, tf, uu, vv = trace(O, D)
    img = np.tile(np.array([0.012, 0.013, 0.016]), (len(D), 1))
    hit = pid >= 0
    rng = np.random.default_rng(1)

    def shade(P, n, d, col, ro, me):
        n = np.where((n * d).sum(1, keepdims=True) > 0, -n, n)
        rd = d - 2 * (d * n).sum(1, keepdims=True) * n
        rj = rd + rng.normal(size=rd.shape) * ro[:, None] * 0.10
        rj /= np.linalg.norm(rj, axis=1, keepdims=True)
        E = env(rj)
        q, _, _, _ = trace(P + n * 1e-3, rj)
        occ = q >= 0
        E[occ] *= 0.12
        dn = rj[:, 1] < 0
        E[dn & ~occ] = 0.05
        fr = 0.04 + 0.96 * (1 - np.clip(-(d * n).sum(1), 0, 1)) ** 5
        ao = np.zeros(len(P))
        ns = 8
        irr = np.zeros((len(P), 3))
        for _ in range(ns):
            v = rng.normal(size=n.shape)
            v /= np.linalg.norm(v, axis=1, keepdims=True)
            w = n + v * 0.98
            w /= np.linalg.norm(w, axis=1, keepdims=True)
            q, tt, _, _ = trace(P + n * 1e-3, w)
            o_ = q >= 0
            e = env(w)
            e[o_] *= 0.08
            dn = w[:, 1] < 0
            e[dn & ~o_] = 0.06
            irr += e
        irr /= ns
        spec = fr[:, None] * (1 - me[:, None]) + me[:, None] * col
        return col * irr * (1 - me[:, None]) + spec * E

    if hit.any():
        p = pid[hit]
        b1, b2 = uu[hit][:, None], vv[hit][:, None]
        n = N[I[p, 0]] * (1 - b1 - b2) + N[I[p, 1]] * b1 + N[I[p, 2]] * b2
        n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
        P = O[hit] + D[hit] * tf[hit][:, None]
        img[hit] = shade(P, n, D[hit], C[p], R[p], M[p])
    if ground:
        g = (~hit) & (D[:, 1] < -1e-3)
        tg = -O[g, 1] / D[g, 1]
        P = O[g] + D[g] * tg[:, None]
        n = np.tile([0.0, 1, 0], (len(P), 1))
        c = shade(
            P,
            n,
            D[g],
            np.tile(np.array(floorcol), (len(P), 1)),
            np.full(len(P), 0.25),
            np.zeros(len(P)),
        )
        fade = np.exp(-((np.linalg.norm(P, axis=1) / 7) ** 2))[:, None]
        img[g] = c * fade + img[g] * (1 - fade)
    img = img.reshape(Hh, W, 3) * 1.25
    img = (img * (2.51 * img + 0.03)) / (img * (2.43 * img + 0.59) + 0.14)
    img = np.clip(img, 0, 1) ** (1 / 2.2)
    img = cv2.resize((img * 255).astype(np.uint8), size, interpolation=cv2.INTER_AREA)
    cv2.imwrite(path, img[..., ::-1])
    return img


def sheet(meshes, path, views, size=(900, 470), cols=2, **k):
    ims = [render(meshes, *v, size=size, path='preview.png', **k) for v in views]
    while len(ims) % cols:
        ims.append(np.zeros_like(ims[0]))
    rows = [np.hstack(ims[i : i + cols]) for i in range(0, len(ims), cols)]
    cv2.imwrite(path, np.vstack(rows)[..., ::-1])


SIDE = ((12, 1.0, 0.15), (0, 0.47, 0.15), 14)
F34 = ((4.6, 1.5, 6.2), (0, 0.42, 0.30), 24)
R34 = ((4.4, 1.7, -5.6), (0, 0.42, -0.2), 24)
TOP = ((0.001, 12, 0.15), (0, 0, 0.15), 14)
FRONT = ((0, 0.75, 9), (0, 0.5, 0), 9)
LOW = ((3.4, 0.45, 4.4), (0.1, 0.42, 0.9), 24)
BACK = ((0.6, 0.9, -9), (0, 0.5, 0), 9)
