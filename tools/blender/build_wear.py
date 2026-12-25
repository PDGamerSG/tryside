# SPDX-License-Identifier: GPL-3.0-or-later
"""blender -b -P build_wear.py -- <f|m> <public dir> <raw texture dir> [ids]

Turns modelled clothes into something the movement test can move. The test simulates a plain sheet
of cloth (public/garments). Here a real garment, with its collar, pockets, belt loops and folds, is
fitted to the same body, and each of its points is pinned to the sheet: which triangle, where on
it, and how far off it. Whatever the sheet does, the garment follows.
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tryside_body import *  # noqa: E402,F403
import bmesh  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
sex, public, raw = args[0], args[1], args[2]
only = args[3].split(",") if len(args) > 3 else None
SYSTEM = "makehuman_system_assets/clothes/"

# On this outfit the shirt and jeans are one mesh. In its picture the jeans lie between these two marks.
JEANS_AT = (0.345, 0.715)

# id: template, garment pack, which part of the outfit, rounds of subdivision
WEAR = {
    "f": {
        "jean-f": ("trousers-f", SYSTEM + "male_casualsuit03", "bottom", 2),
        "slim-jean-f": ("trousers-slim-f", SYSTEM + "female_casualsuit01", "bottom", 2),
        "shirt-f": ("shirt-f", SYSTEM + "male_casualsuit01", "top", 1),
        "tee-f": ("tee-f", SYSTEM + "female_casualsuit01", "top", 2),
        "dress-f": ("dress-f", None, "all", 2),
    },
    "m": {
        "trouser-m": ("trousers-m", SYSTEM + "male_elegantsuit01", "bottom", 2),
        "shirt-m": ("shirt-m", SYSTEM + "male_casualsuit01", "top", 1),
        "tee-m": ("tee-m", SYSTEM + "male_casualsuit06", "top", 1),
    },
}[sex]

h = Human(sex)
region_of = h.region(np.arange(len(h.co)))
crotch = h.leg_joint[2] - 0.075


def read_obj(path):
    vt, faces, count = [], [], 0
    for line in open(path):
        p = line.split()
        if not p:
            continue
        if p[0] == "v":
            count += 1
        elif p[0] == "vt":
            vt.append((float(p[1]), float(p[2])))
        elif p[0] == "f":
            faces.append([tuple(int(x) - 1 if x else 0 for x in (q.split("/") + ["1"])[:2]) for q in p[1:]])
    return count, np.array(vt), faces


def fitted(folder):
    """The garment's points on this body, and the body part under each. See MakeHuman's .mhclo format."""
    path = first(f"{folder}/*.mhclo")
    rows, scale, obj, verts = [], {}, None, False
    for line in open(path):
        p = line.split()
        if not p or p[0] == "#":
            if verts and rows:
                verts = False
            continue
        if p[0] in ("x_scale", "y_scale", "z_scale"):
            axis = {"x": 0, "z": 1, "y": 2}[p[0][0]]
            scale[p[0][0]] = abs(h.co[int(p[1])][axis] - h.co[int(p[2])][axis]) / float(p[3])
        elif p[0] == "obj_file":
            obj = p[1]
        elif p[0] == "verts":
            verts = True
        elif verts and p[0].lstrip("-").isdigit():
            rows.append([float(x) for x in p])
        elif verts:
            verts = False
    co, part = [], []
    for r in rows:
        if len(r) == 1:
            co.append(h.co[int(r[0])])
        else:
            i = [int(x) for x in r[:3]]
            co.append(sum(w * h.co[j] for w, j in zip(r[3:6], i)) + [r[6] * scale["x"], -r[8] * scale["z"], r[7] * scale["y"]])
        part.append(region_of[int(r[0])])
    return np.array(co), np.array(part), f"{folder}/{obj}"


def pieces(count, faces):
    """Sewn-together groups of faces."""
    root = list(range(count))

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i

    for f in faces:
        for a, _ in f[1:]:
            root[find(a)] = find(f[0][0])
    return np.array([find(i) for i in range(count)])


def smooth_field(values, pairs, rounds, fixed=None):
    a, b = pairs[:, 0], pairs[:, 1]
    n = np.bincount(a, minlength=len(values)) + np.bincount(b, minlength=len(values))
    v = values.copy()
    for _ in range(rounds):
        s = np.zeros_like(v)
        np.add.at(s, a, v[b])
        np.add.at(s, b, v[a])
        v = v * 0.4 + 0.6 * (s.T / np.maximum(n, 1)).T
        if fixed is not None:
            v[fixed] = values[fixed]
    return v


def write(ident, template, tri_id, bary, off, at, uvs, index):
    head = json.dumps(dict(id=ident, template=template, points=len(tri_id), corners=len(at), indices=len(index))).encode()
    head += b" " * (-(len(head) + 4) % 4)
    q16 = lambda a: np.round(np.clip(a, 0, 1) * 65535).astype("<u2").tobytes()  # noqa: E731
    blob = struct.pack("<I", len(head)) + head
    for part_bytes in (tri_id.astype("<u2").tobytes(), q16(bary), np.round(np.clip(off, -0.32, 0.32) * 1e5).astype("<i2").tobytes(),
                       at.astype("<u2").tobytes(), q16(uvs), index.astype("<u2").tobytes()):
        blob += part_bytes
    os.makedirs(f"{public}/wear", exist_ok=True)
    open(f"{public}/wear/{ident}.bin", "wb").write(blob)
    print("WEAR", ident, "points", len(tri_id), "corners", len(at), "tris", len(index) // 3, "KB", len(blob) // 1024)


def sewn(ident, template):
    """A dress cut from the sheet itself: a waist seam, bound edges and soft gores that open towards the hem."""
    t = json.load(open(f"{public}/garments/{template}.json"))
    tp, tt = np.array(t["positions"]).reshape(-1, 3), np.array(t["triangles"]).reshape(-1, 3)
    n = len(tp)
    split = {}

    def between(a, b):
        return split.setdefault((min(a, b), max(a, b)), n + len(split))

    fine, tri_id, bary = [], np.zeros(n + len(t["edges"]) // 2 + 9, int), np.zeros((n + len(t["edges"]) // 2 + 9, 2))
    place = ((0, 0), (1, 0), (0, 1), (0.5, 0), (0.5, 0.5), (0, 0.5))
    for i, (a, b, c) in enumerate(tt):
        six = (a, b, c, between(a, b), between(b, c), between(c, a))
        for v, sr in zip(six, place):
            tri_id[v], bary[v] = i, sr
        a, b, c, x, y, z = six
        fine += [(a, x, z), (x, b, y), (z, y, c), (x, y, z)]
    count = n + len(split)
    tri_id, bary, fine = tri_id[:count], bary[:count], np.array(fine)
    corner = tp[tt[tri_id]]
    p = corner[:, 0] * (1 - bary.sum(axis=1))[:, None] + corner[:, 1] * bary[:, :1] + corner[:, 2] * bary[:, 1:]
    uses = {}
    for f in fine:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            e = (min(f[a], f[b]), max(f[a], f[b]))
            uses[e] = uses.get(e, 0) + 1
    rim = np.unique([v for e, c in uses.items() if c == 1 for v in e])
    waist, hem = t["seam"]["tapes"]["waist"] + 0.012, p[:, 1].min()
    turn = np.arctan2(p[:, 0], p[:, 2])
    fall = np.clip((waist - 0.03 - p[:, 1]) / (waist - 0.03 - hem), 0, 1)
    # Eleven gores of uneven width, so the folds do not read as a machine's.
    wave = np.sin(11 * turn + 0.9 * np.sin(2 * turn + 0.4) + 0.5 * np.sin(5 * turn))
    lift = 0.0045 + 0.017 * fall ** 1.25 * np.clip(0.5 + 0.62 * wave, 0, 1.1) ** 1.5
    lift += 0.0022 * np.exp(-((p[:, 1] - waist) / 0.0045) ** 2)
    edge = np.min(np.linalg.norm(p[:, None] - p[rim][None], axis=2), axis=1)
    lift += np.where(p[:, 1] > waist, 0.0016 * np.exp(-((edge - 0.004) / 0.004) ** 2), 0)
    off = np.zeros((count, 3))
    off[:, 2] = lift
    lo_, hi_ = p.min(axis=0), p.max(axis=0)
    uvs = np.stack([(p[:, 0] - lo_[0]) / (hi_[0] - lo_[0]), (p[:, 1] - lo_[1]) / (hi_[1] - lo_[1])], axis=1)
    write(ident, template, tri_id, bary, off, np.arange(count), uvs, fine.ravel())


for ident, (template, pack, want, rounds) in WEAR.items():
    if only and ident not in only:
        continue
    if pack is None:
        sewn(ident, template)
        continue
    folder = f"{PACKS}/{pack}"
    co, part, obj_path = fitted(folder)
    count, vt, faces = read_obj(obj_path)
    assert count == len(co), (ident, count, len(co))
    if pack.endswith("/male_casualsuit01"):
        across = [np.mean([vt[b][0] for _, b in f]) for f in faces]
        faces = [f for f, u in zip(faces, across) if (JEANS_AT[0] < u < JEANS_AT[1]) == (want == "bottom")]
    group = pieces(count, faces)
    keep = set()
    for g in {group[f[0][0]] for f in faces}:
        z = co[group == g][:, 2]
        low = z.min() < crotch - 0.15
        size = (group == g).sum()
        print("PIECE", ident, g, size, round(z.min(), 2), round(z.max(), 2))
        if want == "all" or (want == "bottom") == bool(low):
            # A belt or a loose buckle is a ring at the waist. It belongs to neither half.
            if want == "bottom" or want == "all" or z.max() > crotch + 0.35 or z.min() > crotch + 0.25:
                keep.add(g)
    faces = [f for f in faces if group[f[0][0]] in keep]
    used = sorted({a for f in faces for a, _ in f})
    slot = {a: i for i, a in enumerate(used)}
    co, part = co[used], part[used]

    t = json.load(open(f"{public}/garments/{template}.json"))
    tp = np.array(t["positions"]).reshape(-1, 3)
    tp = np.stack([tp[:, 0], -tp[:, 2], tp[:, 1]], axis=1)
    tt = np.array(t["triangles"]).reshape(-1, 3)
    n = np.cross(tp[tt[:, 1]] - tp[tt[:, 0]], tp[tt[:, 2]] - tp[tt[:, 0]])
    tn = np.zeros_like(tp)
    for k in range(3):
        np.add.at(tn, tt[:, k], n)
    tn /= np.linalg.norm(tn, axis=1, keepdims=True)

    # The sheet and the garment were cut to different heights. Meet at the waist and the hem, all the way
    # round: a jean dips at the front and a skirt hem waves, but the sheet they are pinned to has straight edges.
    lo, hi = tp[:, 2].min(), tp[:, 2].max()
    open_edges = {}
    for f in faces:
        ring = [slot[a] for a, _ in f]
        for i, a in enumerate(ring):
            e = (min(a, ring[i - 1]), max(a, ring[i - 1]))
            open_edges[e] = open_edges.get(e, 0) + 1
    border = np.unique([v for e, c in open_edges.items() if c == 1 for v in e])
    trunk = ~((part == 1) | (part == 2))
    bins = np.linspace(-np.pi, np.pi, 49)[:-1]

    def level(points, pick):
        """Height of an edge in each direction around the body."""
        q = co[points]
        turn = np.arctan2(q[:, 0], -(q[:, 1] - 0.0))
        out = np.array([pick(q[np.abs((turn - b + np.pi) % (2 * np.pi) - np.pi) < 0.2][:, 2], initial=np.nan) if (np.abs((turn - b + np.pi) % (2 * np.pi) - np.pi) < 0.2).any() else np.nan for b in bins])
        good = np.isfinite(out)
        out = np.interp(bins, bins[good], out[good], period=2 * np.pi)
        for _ in range(3):
            out = (np.roll(out, 1) + 2 * out + np.roll(out, -1)) / 4
        return lambda c: np.interp(np.arctan2(c[:, 0], -c[:, 1]), bins, out, period=2 * np.pi)

    hi_of, lo_of = lambda z, initial: z.max(), lambda z, initial: z.min()
    z = co[:, 2].copy()
    if want == "bottom":
        belt = border[co[border, 2] > crotch + 0.1]
        top = level(belt if len(belt) > 8 else np.nonzero(z > z.max() - 0.03)[0], hi_of)(co)
        hem = z.min()
        up = z > crotch
        z[up] = crotch + (z[up] - crotch) * (hi - crotch) / (top[up] - crotch)
        z[~up] = crotch + (z[~up] - crotch) * (crotch - lo) / (crotch - hem)
    else:
        waist = h.leg_joint[2] + (0.3 if ident == "shirt-f" else 0.24)
        rim = border[trunk[border] & (co[border, 2] < waist)]
        hem = level(rim, lo_of)(co) if len(rim) > 8 else np.full(len(z), z[trunk].min())
        below = trunk & (z < waist)
        z[below] = waist + (z[below] - waist) * (waist - lo) / (waist - hem[below])
        if len(rim) > 8:
            # This one was modelled tucked in, so it ends in a tangle at the belt. Cut it straight above that.
            cut_at = min(float(np.max(hem)) + {"tee-m": 0.03, "tee-f": 0.08}.get(ident, 0.05), waist - 0.08)
            print("CUT", ident, round(float(np.max(hem)), 3), round(cut_at, 3), round(waist, 3), round(lo, 3))
            z = co[:, 2].copy()
            z[below] = waist + (z[below] - waist) * (waist - lo) / (waist - cut_at)
    moved = co.copy()
    moved[:, 2] = z if want != "bottom" else np.clip(z, lo, hi)

    me = bpy.data.meshes.new(ident)
    me.from_pydata(moved.tolist(), [], [[slot[a] for a, _ in f] for f in faces])
    uv = me.uv_layers.new(name="uv")
    k = 0
    for f in faces:
        for _, b in f:
            uv.data[k].uv = vt[b]
            k += 1
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if want == "top":
        middle = [f for f in bm.faces if abs(f.calc_center_median().x) < 0.24 and f.calc_center_median().z < lo + 0.3]
        geom = {g for f in middle for g in (f, *f.verts, *f.edges)}
        bmesh.ops.bisect_plane(bm, geom=list(geom), plane_co=(0, 0, lo), plane_no=(0, 0, -1), clear_outer=True, dist=0.0002)
        # Whatever is left loose under the cut was the tucked-in part.
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    lay = bm.verts.layers.int.new("part")
    src = bpy.data.objects.new(ident, me)
    bpy.context.scene.collection.objects.link(src)
    bm.to_mesh(me)
    bm.free()
    sub = src.modifiers.new("s", "SUBSURF")
    sub.levels = sub.render_levels = rounds
    sub.uv_smooth = "PRESERVE_BOUNDARIES"
    fine = src.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    fine.calc_loop_triangles()
    p = np.array([v.co for v in fine.vertices])
    if want == "bottom":
        for side in (1, -1):
            q = tp[[v for v in t["hem"] if tp[v, 0] * side > 0]]
            mid, mine = q[:, :2].mean(axis=0), (p[:, 0] * side > 0) & (p[:, 2] < lo + 0.1)
            turn = np.arctan2(q[:, 0] - mid[0], q[:, 1] - mid[1])
            order = np.argsort(turn)
            line = np.interp(np.arctan2(p[mine, 0] - mid[0], p[mine, 1] - mid[1]), turn[order], q[order, 2], period=2 * np.pi)
            p[mine, 2] += (line + 0.0008 - lo) * np.clip(1 - (p[mine, 2] - lo) / 0.1, 0, 1)
    if want == "top":
        # The sheet's own hem is not quite level. Bend the garment's straight one to follow it.
        q = tp[t["hem"]]
        turn = np.arctan2(q[:, 0], -q[:, 1])
        order = np.argsort(turn)
        line = np.interp(np.arctan2(p[:, 0], -p[:, 1]), turn[order], q[order, 2], period=2 * np.pi)
        p[:, 2] += (line + 0.0008 - lo) * np.clip(1 - (p[:, 2] - lo) / 0.12, 0, 1) * (np.abs(p[:, 0]) < 0.24)
    from mathutils.kdtree import KDTree
    near = KDTree(len(moved))
    for i, c in enumerate(moved):
        near.insert(c, i)
    near.balance()
    fpart = np.array([part[near.find(c)[1]] for c in p])

    # Which body part each corner of the sheet covers, read the same way as for the garment.
    skin = KDTree(TIGHTS[1] - TIGHTS[0])
    for i in range(*TIGHTS):
        skin.insert(h.co[i], i)
    skin.balance()
    tpart = np.array([region_of[skin.find(c)[1]] for c in tp])
    if template.startswith("dress"):
        tpart[(tpart > 0)] = 0
        fpart[:] = 0
    tpart[tpart == 5] = 0
    fpart[fpart == 5] = 0
    pairs = np.array([[e.vertices[0], e.vertices[1]] for e in fine.edges])
    sheets = {}
    for r in range(5):
        has = np.isin(np.arange(len(tp)), np.where(tpart == r)[0])
        for _ in range(3):
            grow = has[tt].any(axis=1)
            has[tt[grow].ravel()] = True
        ids = np.where(has[tt].all(axis=1))[0]
        if len(ids):
            sheets[r] = (BVHTree.FromPolygons(tp.tolist(), tt[ids].tolist()), ids)
    rim = np.zeros(len(tp), bool)
    seen = {}
    for tri in tt:
        for a, b in ((0, 1), (1, 2), (2, 0)):
            e = (min(tri[a], tri[b]), max(tri[a], tri[b]))
            seen[e] = seen.get(e, 0) + 1
    for (a, b), c in seen.items():
        if c == 1:
            rim[a] = rim[b] = True

    def rings(ids, step=0.01):
        """Middle of the sheet at each height."""
        v = tp[np.unique(tt[ids])]
        zs = np.arange(v[:, 2].min(), v[:, 2].max() + step, step)
        mid = []
        for zz in zs:
            near_z = v[np.abs(v[:, 2] - zz) < 0.02]
            mid.append((near_z[:, :2].min(axis=0) + near_z[:, :2].max(axis=0)) / 2 if len(near_z) else mid[-1])
        return zs, np.array(mid)

    axes = {r: rings(ids) for r, (_, ids) in sheets.items() if r in (0, 3, 4)}
    if want == "bottom":
        # Both legs and the seat are one sheet. Above the crotch the middle is the body's own.
        axes[0] = (np.array([crotch, hi]), np.array([[0, 0.0], [0, 0.0]]))
    whole = BVHTree.FromPolygons(tp.tolist(), tt.tolist())
    legs_apart = {side: np.nonzero((tp[tt][:, :, 0] * side > -0.004).all(axis=1))[0] for side in (1, -1)}
    leg_tree = {side: BVHTree.FromPolygons(tp.tolist(), tt[ids].tolist()) for side, ids in legs_apart.items()}
    chest = max(tp[rim_z, 2].max() for rim_z in [np.arange(len(tp))]) - 0.32 if want != "bottom" else hi

    def across(c, r):
        """The place on the sheet straight out from the middle of the trunk or leg, or None."""
        height_at = min(max(c[2], lo + 0.0006), hi - 0.0006)
        if want == "bottom" and height_at < crotch - 0.03:
            side = 1 if c[0] > 0 else -1
            zs, mid = axes.get(3 if side > 0 else 4, axes[0])
            tree, ids = leg_tree[side], legs_apart[side]
        elif want == "bottom" and height_at < crotch + 0.03:
            return None
        elif r in (1, 2) or (want == "top" and height_at > chest):
            return None
        else:
            zs, mid = axes[0]
            tree, ids = whole, None
        o_ = np.array([np.interp(height_at, zs, mid[:, 0]), np.interp(height_at, zs, mid[:, 1])])
        d = c[:2] - o_
        length = np.linalg.norm(d)
        if length < 1e-4:
            return None
        hit, _, f, _ = tree.ray_cast((o_[0], o_[1], height_at), (d[0] / length, d[1] / length, 0))
        if hit is None:
            return None
        return np.array(hit), f if ids is None else ids[f]

    tri_id, bary, off = np.zeros(len(p), int), np.zeros((len(p), 2)), np.zeros((len(p), 3))
    height, past, pinned = np.zeros(len(p)), np.zeros(len(p)), np.zeros(len(p), bool)
    for i, c in enumerate(p):
        found = across(c, fpart[i])
        if found:
            q, f = found
            pinned[i] = True
        else:
            tree, ids = sheets.get(fpart[i], sheets[0])
            q, _, f, _ = tree.find_nearest(c)
            f = ids[f]
        a, b, d = tp[tt[f]]
        m = np.stack([b - a, d - a], axis=1)
        s, r = np.linalg.lstsq(m, np.array(q) - a, rcond=None)[0]
        s, r = np.clip(s, 0, 1), np.clip(r, 0, 1)
        nn = tn[tt[f][0]] * (1 - s - r) + tn[tt[f][1]] * s + tn[tt[f][2]] * r
        nn /= np.linalg.norm(nn)
        e = b - a
        tx = e - nn * (e @ nn)
        tx /= np.linalg.norm(tx)
        by = np.cross(nn, tx)
        v = c - (a + m @ [s, r])
        tri_id[i], bary[i] = f, (s, r)
        off[i] = (v @ tx, v @ by, v @ nn)
        height[i] = v @ nn
        past[i] = 0 if pinned[i] else np.linalg.norm(v - nn * (v @ nn))
    # Two ways of finding the sheet meet at the crotch and under the chest. Even out the step between them.
    def on_sheet(i):
        a, b, d = tp[tt[tri_id[i]]]
        return a + (b - a) * bary[i, 0] + (d - a) * bary[i, 1]

    seam_at, reach = (crotch, 0.045) if want == "bottom" else (chest, 0.05)
    share = np.exp(-((p[:, 2] - seam_at) / reach) ** 2) * (past < 0.004)
    if want == "top":
        share *= np.isin(fpart, (0, 3, 4))
    spot = np.array([on_sheet(i) for i in range(len(p))])
    n_near = np.maximum(np.bincount(pairs.ravel(), minlength=len(p)), 1)[:, None]
    for _ in range(40):
        around = np.zeros_like(spot)
        np.add.at(around, pairs[:, 0], spot[pairs[:, 1]])
        np.add.at(around, pairs[:, 1], spot[pairs[:, 0]])
        spot += (around / n_near - spot) * (0.6 * share)[:, None]
    for i in np.nonzero(share > 0.02)[0]:
        if want == "bottom" and p[i, 2] < crotch + 0.01:
            side = 1 if p[i, 0] > 0 else -1
            tree, ids = leg_tree[side], legs_apart[side]
        else:
            tree, ids = sheets.get(fpart[i], sheets[0]) if want != "bottom" else (whole, np.arange(len(tt)))
        q, _, f, _ = tree.find_nearest(spot[i])
        f = ids[f]
        a, b, d = tp[tt[f]]
        s, r = np.linalg.lstsq(np.stack([b - a, d - a], axis=1), np.array(q) - a, rcond=None)[0]
        tri_id[i], bary[i] = f, (np.clip(s, 0, 1), np.clip(r, 0, 1))
    # Folds of the garment as it was modelled: how far each point stands off its own smoothed shape.
    fn = np.array([v.normal for v in fine.vertices])
    calm = smooth_field(p, pairs, 40)
    own = ((p - calm) * fn).sum(axis=1)
    # Only the fine relief is the garment's own. How loosely it hangs is for the test to say.
    relief = own
    relief = np.clip(relief, -0.01, 0.03)
    if want == "bottom":
        # Without a picture of its folds, a trouser only has ripples. The top edge is one clean line.
        relief *= 0.2 if ident == "trouser-m" else 0.8
        relief *= np.clip((hi - 0.003 - p[:, 2]) / 0.02, 0, 1) * np.clip((p[:, 2] - lo - 0.004) / 0.03, 0, 1)
    if want == "top":
        # Below the waist the garment lies on the sheet, and its hem is the sheet's own clean edge.
        lower = np.isin(fpart, (0, 3, 4)) & (p[:, 2] < lo + 0.14)
        past[lower] = 0
        relief *= np.where(np.isin(fpart, (0, 3, 4)), np.clip((p[:, 2] - lo - 0.002) / 0.03, 0, 1), 1)
        relief = np.clip(relief, -0.008, 0.02)
    mix = np.clip(past / 0.012, 0, 1)
    off[:, 2] = (0.0025 + relief) * (1 - mix) + np.clip(height, -0.004, 0.03) * mix
    off[:, :2] *= np.clip(past / 0.004, 0, 1)[:, None]
    if want == "bottom":
        off[:, :2] = 0
    print("PINNED", ident, int(pinned.sum()), "of", len(p))

    # Points where the picture is cut open appear once for each side of the cut.
    layer = fine.uv_layers.active.data
    vid, at, uvs, index = {}, [], [], []
    for tri in fine.loop_triangles:
        for loop, v in zip(tri.loops, tri.vertices):
            u = layer[loop].uv
            key = (v, round(u[0], 5), round(u[1], 5))
            if key not in vid:
                vid[key] = len(at)
                at.append(v)
                uvs.append((u[0], u[1]))
            index.append(vid[key])
    at, uvs, index = np.array(at), np.array(uvs) % 1.0001, np.array(index)
    lo_uv, hi_uv = uvs.min(axis=0), uvs.max(axis=0)
    uvs = (uvs - lo_uv) / (hi_uv - lo_uv)
    assert len(at) < 65536, (ident, len(at))
    # The tucked-in corners of a shirt front reach far round the side. Nothing real is that long.
    place = np.array([on_sheet(i) for i in range(len(p))]) + tn[tt[tri_id][:, 0]] * off[:, 2:]
    tri3 = index.reshape(-1, 3)
    longest = np.max([np.linalg.norm(place[at[tri3[:, k]]] - place[at[tri3[:, (k + 1) % 3]]], axis=1) for k in range(3)], axis=0)
    print("DROPPED", ident, int((longest > 0.085).sum()))
    index = tri3[longest <= 0.085].ravel()
    write(ident, template, tri_id, bary, off, at, uvs, index)
    mat = {}
    for line in open(first(f"{folder}/*.mhmat")):
        w = line.split()
        if len(w) > 1 and w[0].endswith("Texture"):
            mat[w[0].replace("mapTexture", "").replace("Texture", "")] = f"{folder}/{w[1]}"
    os.makedirs(raw, exist_ok=True)
    json.dump(dict(id=ident, box=[*lo_uv.tolist(), *hi_uv.tolist()], maps=mat), open(f"{raw}/{ident}.json", "w"))
