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
        "shirt-f": ("shirt-f", SYSTEM + "female_elegantsuit01", "top", 2),
        "tee-f": ("tee-f", SYSTEM + "female_casualsuit01", "top", 2),
        "dress-f": ("dress-f", "dress01/clothes/toigo_camisole_dress_with_full_skirt", "all", 1),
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


for ident, (template, pack, want, rounds) in WEAR.items():
    if only and ident not in only:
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

    # The sheet and the garment were cut to different heights. Meet at the waist and the hem.
    lo, hi = tp[:, 2].min(), tp[:, 2].max()
    z = co[:, 2].copy()
    legs = (part == 3) | (part == 4)
    if want == "bottom":
        top, hem = np.percentile(z, 99.7), z.min()
        up = z > crotch
        z[up] = crotch + (z[up] - crotch) * (hi + 0.001 - crotch) / (top - crotch)
        z[~up] = crotch + (z[~up] - crotch) * (crotch - lo) / (crotch - hem)
    else:
        trunk = ~((part == 1) | (part == 2))
        hem, waist = z[trunk].min(), h.leg_joint[2] + 0.16
        below = trunk & (z < waist)
        z[below] = waist + (z[below] - waist) * (waist - lo) / (waist - hem)
    moved = co.copy()
    moved[:, 2] = z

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

    tri_id, bary, off = np.zeros(len(p), int), np.zeros((len(p), 2)), np.zeros((len(p), 3))
    height, past = np.zeros(len(p)), np.zeros(len(p))
    for i, c in enumerate(p):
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
        past[i] = np.linalg.norm(v - nn * (v @ nn))
    # Only the fine relief is the garment's own. How loosely it hangs is for the test to say.
    low = smooth_field(height, pairs, 60)
    relief = np.clip(height - low, -0.012, 0.02)
    if want == "bottom":
        # A waistband is drawn in to the body, however wide it was modelled. Without a picture of its folds, a trouser only has ripples.
        relief *= 0.25 if ident == "trouser-m" else 0.8
        off[:, :2] *= np.minimum(1, 0.005 / np.maximum(past, 1e-6))[:, None]
        past = np.zeros(len(p))
    mix = np.clip(past / 0.012, 0, 1)
    off[:, 2] = (0.0025 + relief) * (1 - mix) + np.clip(height, -0.004, 0.03) * mix
    if want != "bottom":
        off[:, :2] *= np.clip(past / 0.004, 0, 1)[:, None]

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
    head = json.dumps(dict(id=ident, template=template, points=len(p), corners=len(at), indices=len(index))).encode()
    head += b" " * (-(len(head) + 4) % 4)
    q16 = lambda a: np.round(np.clip(a, 0, 1) * 65535).astype("<u2").tobytes()  # noqa: E731
    blob = struct.pack("<I", len(head)) + head
    for part_bytes in (tri_id.astype("<u2").tobytes(), q16(bary), np.round(np.clip(off, -0.32, 0.32) * 1e5).astype("<i2").tobytes(),
                       at.astype("<u2").tobytes(), q16(uvs), index.astype("<u2").tobytes()):
        blob += part_bytes
    os.makedirs(f"{public}/wear", exist_ok=True)
    open(f"{public}/wear/{ident}.bin", "wb").write(blob)
    mat = {}
    for line in open(first(f"{folder}/*.mhmat")):
        w = line.split()
        if len(w) > 1 and w[0].endswith("Texture"):
            mat[w[0].replace("mapTexture", "").replace("Texture", "")] = f"{folder}/{w[1]}"
    os.makedirs(raw, exist_ok=True)
    json.dump(dict(id=ident, box=[*lo_uv.tolist(), *hi_uv.tolist()], maps=mat), open(f"{raw}/{ident}.json", "w"))
    print("WEAR", ident, "points", len(p), "corners", len(at), "tris", len(index) // 3, "KB", len(blob) // 1024, "past", (past > 0.012).sum(), "box", lo_uv.round(2), hi_uv.round(2))
