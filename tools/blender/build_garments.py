# SPDX-License-Identifier: GPL-3.0-or-later
"""blender -b -P build_garments.py -- <f|m> <public dir> [preview dir]

Cuts single-layer garment templates out of a smooth body shell. Every edge records how much of
it runs around the body and how much runs along it, which is what lets one template take any size.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tryside_body import *  # noqa: E402,F403
import bmesh  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
sex, public = args[0], args[1]
preview = args[2] if len(args) > 2 else None
ZONES = ["bust", "waist", "hip", "thigh", "upperarm", "neck"]

h = Human(sex)
i0, i1 = TIGHTS
idx = np.arange(i0, i1)
shell_co, shell_w = h.co[idx], h.weights[idx]
shell_faces = [tuple(v - i0 for v in q) for q in h.faces if all(i0 <= v < i1 for v in q)]
shell_region = h.region(idx)
tapes = tape_lines(h, shell_co, edges_of(shell_faces), shell_region)
Z = {k: float(v["origin"][2]) for k, v in tapes.items()}
crotch = h.leg_joint[2] - 0.075

tree = KDTree(len(shell_co))
for i, c in enumerate(shell_co):
    tree.insert(c, i)
tree.balance()


def from_shell(points, field):
    near = [tree.find_n(p, 4) for p in points]
    j = np.array([[n[1] for n in r] for r in near])
    w = 1 / np.maximum(np.array([[n[2] for n in r] for r in near]), 1e-4) ** 2
    w /= w.sum(axis=1, keepdims=True)
    return (field[j] * w[..., None]).sum(axis=1)


arm = {s: (h.bone_head(s + "Arm"), h.bone_head(s + "ForeArm"), h.bone_head(s + "Hand")) for s in ("Left", "Right")}


def cut(bm, origin, normal, part=None, above=None):
    """Removes everything on the normal side, limited to one body part when given."""
    # Blender measures the snap distance in units of this vector's length.
    normal = Vector(normal).normalized()
    faces = list(bm.faces)
    if part is not None:
        faces = [f for f in faces if all(shell_region[tree.find(v.co)[1]] == part for v in f.verts)]
    if above is not None:
        faces = [f for f in faces if all(v.co.z > above for v in f.verts)]
    geom = set(faces)
    for f in faces:
        geom.update(f.verts)
        geom.update(f.edges)
    # Vertices this close to the plane are used as the edge itself. Cutting past them would
    # leave slivers that make the solver jitter.
    bmesh.ops.bisect_plane(bm, geom=list(geom), plane_co=origin, plane_no=normal, clear_outer=True, dist=0.0045)
    # Snapped vertices still sit a few millimetres off the plane, which shows as a ragged hem.
    o, n = Vector(origin), Vector(normal).normalized()
    for v in bm.verts:
        if v.is_boundary and abs((v.co - o).dot(n)) < 0.006:
            v.co -= n * (v.co - o).dot(n)


def along_arm(side, t):
    a, b, c = arm[side]
    p = a + (b - a) * t if t <= 1 else b + (c - b) * (t - 1)
    d = (b - a) if t <= 1 else (c - b)
    return p, d / np.linalg.norm(d)


def shell():
    bm = bmesh.new()
    vs = [bm.verts.new(c) for c in shell_co]
    for f in shell_faces:
        bm.faces.new([vs[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.subdivide_edges(bm, edges=list(bm.edges), cuts=1, use_grid_fill=True, smooth=0.6)
    bm.normal_update()
    for v in bm.verts:
        v.co += v.normal * 0.004
    return bm


def neckline(bm, drop, tilt):
    base = h.bone_head("Neck")
    cut(bm, base + np.array([0, 0, -drop]), (0, -tilt, 1.0))


def sleeves(bm, t):
    for side, part in (("Left", 1), ("Right", 2)):
        p, d = along_arm(side, t)
        cut(bm, p, d, part)


def bridge_bust(bm, lo, hi):
    """Softens the bodice so satin spans the bust instead of copying it. Edges stay as cut."""
    edge = [v.co.copy() for v in bm.verts if v.is_boundary and v.co.z > lo]
    band = [v for v in bm.verts if lo < v.co.z < hi and not v.is_boundary and min((v.co - e).length for e in edge) > 0.02]
    for _ in range(10):
        bmesh.ops.smooth_vert(bm, verts=band, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)


def outline(points, middle, angles):
    """How far the convex outline of some points lies from the middle in each direction."""
    p = sorted(map(tuple, points - middle))
    sides = []
    for run in (p, p[::-1]):
        side = []
        for q in run:
            while len(side) > 1 and np.cross(np.subtract(side[-1], side[-2]), np.subtract(q, side[-1])) <= 0:
                side.pop()
            side.append(q)
        sides += side[:-1]
    a = np.array(sides)
    b = np.roll(a, -1, axis=0) - a
    ray = np.stack([np.cos(angles), np.sin(angles)], axis=1)
    # Each side of the outline limits the ray that crosses it. The nearest limit is the outline.
    facing = ray[:, None, 0] * b[None, :, 1] - ray[:, None, 1] * b[None, :, 0]
    reach = (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0])[None] / np.where(facing > 1e-9, facing, np.nan)
    return np.nanmin(reach, axis=1)


def span_hollows(bm, full, none):
    """Loose cloth hangs across the hollow of the seat and spine, like a tape, and does not line it.

    Below the height `full` the trunk is pushed out to its convex outline, fading to nothing at `none`.
    """
    verts = [v for v in bm.verts if v.co.z < none and shell_region[tree.find(v.co)[1]] not in (1, 2)]
    inside = set(verts)
    co = np.array([v.co for v in verts])
    order = {v: i for i, v in enumerate(verts)}
    edges = np.array([[order[v] for v in e.verts] for e in bm.edges if all(v in inside for v in e.verts)])
    bins = np.linspace(-np.pi, np.pi, 181)[:-1]
    rows = []
    for z in np.arange(co[:, 2].min() - 0.006, none + 0.006, 0.006):
        a, b, s = slice_edges(co, edges, np.array([0, 0, z]), (0.0, 0.0, 1.0), np.ones(len(co), bool))
        if len(a) < 40:
            continue
        ring = (co[a] + (co[b] - co[a]) * s[:, None])[:, :2]
        middle = (ring.min(axis=0) + ring.max(axis=0)) / 2
        rows.append((z, middle, outline(ring, middle, bins)))
    heights = np.array([z for z, _, _ in rows])

    def out(p):
        """The point pushed out to the outline, and how far it had to go."""
        near = np.interp(p[2], heights, np.arange(len(rows)))
        i = min(int(near), len(rows) - 2)
        f = near - i
        middle = rows[i][1] * (1 - f) + rows[i + 1][1] * f
        d = p[:2] - middle
        angle, far = np.arctan2(d[1], d[0]), np.linalg.norm(d)
        edge = sum(w * np.interp(angle, bins, rows[j][2], period=2 * np.pi) for j, w in ((i, 1 - f), (i + 1, f)))
        fade = np.clip((none - p[2]) / (none - full), 0, 1)
        gap = max(0, edge - far) * fade * fade * (3 - 2 * fade)
        return np.append(p[:2] + d / far * gap, p[2]), gap

    moved = set()
    for v in verts:
        v.co, gap = out(np.array(v.co))
        if gap > 0.004:
            moved.add(v)
    # Both walls of a hollow land on the same line, so spread them out again along the new surface.
    for _ in range(3):
        moved |= {e.other_vert(v) for v in moved for e in v.link_edges} & inside
    for _ in range(40):
        spread = {}
        for v in moved:
            rim = v.is_boundary
            near = [e.other_vert(v).co for e in v.link_edges if e.is_boundary or not rim]
            p = np.array(v.co) * 0.5 + np.mean(near, axis=0) * 0.5
            if rim:
                p[2] = v.co.z
            spread[v] = out(p)[0]
        for v, p in spread.items():
            v.co = p


def loops(bm):
    """Open boundary loops, each as an ordered vertex list."""
    left = {e for e in bm.edges if e.is_boundary}
    out = []
    while left:
        e = left.pop()
        loop = [e.verts[0], e.verts[1]]
        while True:
            nxt = next((x for x in loop[-1].link_edges if x in left), None)
            if nxt is None:
                break
            left.discard(nxt)
            loop.append(nxt.other_vert(loop[-1]))
        out.append(loop[:-1] if loop[0] == loop[-1] else loop)
    return sorted(out, key=lambda l: np.mean([v.co.z for v in l]))


def skirt(bm, length, flare):
    """Extrudes the hip loop down as rings that widen toward the hem."""
    ring = loops(bm)[0]
    start = np.array([v.co for v in ring])
    centre = start.mean(axis=0)
    rows = max(3, round(length / 0.02))
    prev = ring
    for r in range(1, rows + 1):
        t = r / rows
        grow = 1 + flare * t
        new = []
        for c in start:
            p = centre + (c - centre) * [grow, grow, 0]
            p[2] = c[2] - length * t
            new.append(bm.verts.new(p))
        n = len(ring)
        for i in range(n):
            bm.faces.new((prev[i], prev[(i + 1) % n], new[(i + 1) % n], new[i]))
        prev = new
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)


# Lowest height at which the trunk is still one tube. Below it the shell splits into legs, and a
# hem cut there gets pinched between them, so anything longer hangs straight down from here.
TUBE = max(Z["hip"], crotch + 0.03) + 0.004


def tee():
    bm = shell()
    cut(bm, (0, 0, TUBE), (0, 0, -1))
    sleeves(bm, 0.66)
    neckline(bm, 0.005, 0.42)
    span_hollows(bm, Z["waist"], Z["bust"])
    skirt(bm, 0.03, 0.015)
    return bm


def shirt():
    bm = shell()
    cut(bm, (0, 0, TUBE), (0, 0, -1))
    sleeves(bm, 1.93)
    neckline(bm, -0.012, 0.25)
    span_hollows(bm, Z["waist"], Z["bust"])
    skirt(bm, 0.075, 0.03)
    return bm


def trousers():
    bm = shell()
    sleeves(bm, -0.3)
    trunk_only = [v for v in bm.verts if shell_region[tree.find(v.co)[1]] in (1, 2)]
    bmesh.ops.delete(bm, geom=trunk_only, context="VERTS")
    # Sits at the natural waist, the same line a tape measure follows.
    cut(bm, (0, 0, Z["waist"] + 0.012), (0, 0, 1))
    cut(bm, (0, 0, 0.075), (0, 0, -1))
    return bm


def dress():
    bm = shell()
    cut(bm, (0, 0, max(Z["hip"], crotch + 0.03)), (0, 0, -1))
    # One slanted plane per side, from the shoulder point to the side seam just below the armpit.
    # It takes the whole arm off in a single pass, so the armhole edge comes out clean.
    shoulder = h.bone_head("LeftArm")
    ribs = shell_co[(shell_region == 0) & (np.abs(shell_co[:, 2] - Z["bust"] + 0.05) < 0.02)]
    top = np.array([abs(shoulder[0]) * 0.8, shoulder[2] + 0.02])
    side = np.array([np.abs(ribs[:, 0]).max() + 0.006, Z["bust"] - 0.005])
    along = side - top
    for sign in (1, -1):
        cut(bm, (sign * top[0], 0, top[1]), (sign * -along[1], 0, along[0]))
    neckline(bm, 0.008, 0.5)
    bridge_bust(bm, Z["waist"] + 0.04, Z["bust"] + 0.08)
    span_hollows(bm, Z["waist"], Z["bust"])
    skirt(bm, 0.40, 0.42)
    return bm


# Straight-leg trousers are cut wider than the calf they cover.
def ease(kind, co, region, slim=False):
    e = np.ones(len(co))
    # A straight leg widens below the knee. A slim one keeps to the calf.
    if kind == "trousers" and not slim:
        below = np.clip((crotch - 0.28 - co[:, 2]) / 0.26, 0, 1)
        e *= 1 + 0.26 * below
    if kind == "shirt":
        reach = np.abs(co[:, 0])
        e *= 1 + 0.12 * np.clip((reach - 0.36) / 0.12, 0, 1)
    return e


def neat_edges(bm):
    """A cut that grazes the surface leaves corners. Real edges are sewn in a flowing line."""
    bmesh.ops.triangulate(bm, faces=list(bm.faces), quad_method="SHORT_EDGE")
    # A triangle with every corner on the edge line turns inside out when that line is smoothed.
    while ears := [v for v in bm.verts if v.is_boundary and len(v.link_edges) == 2]:
        bmesh.ops.delete(bm, geom=ears, context="VERTS")
    for loop in loops(bm):
        n = len(loop)
        if n < 11:
            continue
        for _ in range(6):
            co = [v.co.copy() for v in loop]
            for i, v in enumerate(loop):
                v.co = co[i] * 0.4 + (co[i - 1] + co[(i + 1) % n]) * 0.3


def export(kind, bm, slim=False):
    neat_edges(bm)
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.verts.index_update()
    bm.normal_update()
    bm.verts.ensure_lookup_table()
    co = np.array([v.co for v in bm.verts])
    tris = [tuple(v.index for v in f.verts) for f in bm.faces]
    edges = np.array([[v.index for v in e.verts] for e in bm.edges])
    weights = from_shell(co, shell_w)
    region = shell_region[[tree.find(c)[1] for c in co]].copy()
    low = kind == "dress"
    if low:
        # Sleeveless, so nothing may follow the arms. Otherwise the armpit edge swings with them.
        arms = [i for i, b in enumerate(h.bones) if "Arm" in b or "Hand" in b]
        weights[:, h.bones.index("mixamorig:Spine2")] += weights[:, arms].sum(axis=1)
        weights[:, arms] = 0
        region[(region == 1) | (region == 2)] = 0
        below = co[:, 2] < max(Z["hip"], crotch + 0.03) - 1e-4
        region[below] = 0
        hips = h.bones.index("mixamorig:Hips")
        legs = [h.bones.index("mixamorig:LeftUpLeg"), h.bones.index("mixamorig:RightUpLeg")]
        side = np.clip(co[:, 0] / 0.12, -1, 1) * 0.5 + 0.5
        depth = np.clip((max(Z["hip"], crotch + 0.03) - co[:, 2]) / 0.25, 0, 1) * 0.8
        weights[below] = 0
        weights[below, hips] = 1 - depth[below]
        weights[below, legs[0]] = depth[below] * side[below]
        weights[below, legs[1]] = depth[below] * (1 - side[below])

    # Direction that runs along the body at each vertex, blended where limbs meet the trunk.
    names = [b.replace("mixamorig:", "") for b in h.bones]
    axes = np.zeros((len(names), 3))
    for i, b in enumerate(names):
        side = "Left" if b.startswith("Left") else "Right"
        if "ForeArm" in b or "Hand" in b:
            d = arm[side][2] - arm[side][1]
        elif b.endswith("Arm"):
            d = arm[side][1] - arm[side][0]
        elif "Leg" in b or "Foot" in b or "Toe" in b:
            d = h.bone_head(side + "Foot") - h.bone_head(side + "UpLeg")
        else:
            d = np.array([0, 0, -1.0])
        axes[i] = d / np.linalg.norm(d)
    axis = weights @ axes
    if low:
        axis[below] = [0, 0, -1]
    axis /= np.linalg.norm(axis, axis=1, keepdims=True)

    vec = co[edges[:, 1]] - co[edges[:, 0]]
    ax = axis[edges[:, 0]] + axis[edges[:, 1]]
    ax /= np.linalg.norm(ax, axis=1, keepdims=True)
    dv = np.abs((vec * ax).sum(axis=1))
    du = np.sqrt(np.maximum((vec ** 2).sum(axis=1) - dv ** 2, 0))
    room = ease(kind, co, region, slim)
    du *= (room[edges[:, 0]] + room[edges[:, 1]]) / 2

    mid = (co[edges[:, 0]] + co[edges[:, 1]]) / 2
    part = np.where(region[edges[:, 0]] == region[edges[:, 1]], region[edges[:, 0]], 0)
    zone = np.full(len(edges), ZONES.index("bust"))
    zone[mid[:, 2] < (Z["bust"] + Z["waist"]) / 2] = ZONES.index("waist")
    zone[mid[:, 2] < (Z["waist"] * 0.55 + Z["hip"] * 0.45)] = ZONES.index("hip")
    if kind == "trousers":
        zone[mid[:, 2] < crotch - 0.01] = ZONES.index("thigh")
    zone[(part == 1) | (part == 2)] = ZONES.index("upperarm")

    ls = [l for l in loops(bm) if len(l) > 10]
    height = [np.mean([v.co.z for v in l]) for l in ls]
    hold = np.zeros(len(co))
    if kind == "trousers":
        hem = [v.index for l in ls[:2] for v in l]
        band = co[:, 2] > max(height) - 0.03
        hold[band] = 0.35
    else:
        hem = [v.index for v in ls[0]]
        neck = [v.index for v in ls[-1]]
        d = np.min(np.linalg.norm(co[:, None] - co[neck][None], axis=2), axis=1)
        hold = np.clip(1 - d / 0.03, 0, 1) * 0.4

    trunk = (region == 0) | (region == 3) | (region == 4)
    girths = {}
    for name, keep in (("bust", region == 0), ("waist", trunk), ("hip", trunk), ("thigh", region == 3), ("upperarm", region == 1)):
        t = tapes[name]
        c = slice_edges(co, edges, t["origin"], t["normal"], keep)
        if len(c[0]) >= 12:
            girths[name] = round(girth(co, c, t["normal"]) * 100, 2)
    if kind == "dress":
        girths.pop("thigh", None)
    if kind == "trousers":
        girths.pop("bust", None)

    # Girth of the pattern itself between the tapes. The body narrows and widens in a curve, but a
    # top is sewn with straight side seams, so the solver needs both to cut a size from it.
    seam = None
    if kind != "trousers":
        zs = np.concatenate([np.linspace(Z["hip"], Z["waist"], 12, endpoint=False), np.linspace(Z["waist"], Z["bust"], 9)])
        cms = []
        for z in zs:
            keep = trunk if z <= Z["waist"] else region == 0
            cms.append(girth(co, slice_edges(co, edges, np.array([0, 0, z]), (0.0, 0.0, 1.0), keep), (0.0, 0.0, 1.0)) * 100)
        seam = dict(tapes={k: round(Z[k], 4) for k in ("hip", "waist", "bust")}, y=rounded(zs, 4), cm=rounded(cms, 2))

    span = float(co[:, 2].max() - co[:, 2].min())
    lo, hi = co.min(axis=0), co.max(axis=0)
    uvs = np.stack([(co[:, 0] - lo[0]) / (hi[0] - lo[0]), (co[:, 2] - lo[2]) / (hi[2] - lo[2])], axis=1)
    si, sw = top4(weights)
    ident = f"{kind}-slim-{sex}" if slim else f"{kind}-{sex}"
    print("GARMENT", ident, "verts", len(co), "tris", len(tris), "edges", len(edges), "loops", [len(l) for l in ls], "girths", girths, "len", round(span * 100, 1),
          "min edge mm", round(float(np.linalg.norm(vec, axis=1).min()) * 1000, 1), "edge cm", round(float(np.median(np.linalg.norm(vec, axis=1))) * 100, 2))
    write_json(f"{public}/garments/{ident}.json", dict(
        id=ident, kind=kind, sex=sex, positions=rounded(to_gltf(co)), uvs=rounded(uvs, 4),
        triangles=[int(i) for t in tris for i in t], edges=edges.ravel().tolist(),
        edgeDu=rounded(du), edgeDv=rounded(dv), edgeZone=zone.tolist(), hold=rounded(hold, 3), hem=hem,
        templateGirths=girths, templateLengthCm=round(span * 100, 2), **({"seam": seam} if seam else {}),
        skinIndex=si.ravel().tolist(), skinWeight=rounded(sw, 4), bones=h.bones,
    ))
    return co, tris


built = {}
for kind, make in (("tee", tee), ("shirt", shirt), ("trousers", trousers), ("dress", dress)):
    if kind == "dress" and sex == "m":
        continue
    built[kind] = export(kind, make())
if sex == "f":
    export("trousers", trousers(), slim=True)

if preview:
    clear_scene()
    sc = bpy.context.scene
    for n, (kind, (co, tris)) in enumerate(built.items()):
        me = bpy.data.meshes.new(kind)
        me.from_pydata((co + [n * 1.15, 0, 0]).tolist(), [], tris)
        o = bpy.data.objects.new(kind, me)
        sc.collection.objects.link(o)
        wire = o.modifiers.new("w", "WIREFRAME")
        wire.thickness, wire.use_replace = 0.002, False
    sc.render.engine = "BLENDER_WORKBENCH"
    sc.render.resolution_x, sc.render.resolution_y = 1600, 640
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.type, cam.data.ortho_scale = "ORTHO", 4.6
    cam.location, cam.rotation_euler = (1.7, -4, 0.85), (math.pi / 2, 0, 0)
    sc.render.filepath = f"{preview}/garments_{sex}.png"
    bpy.ops.render.render(write_still=True)
