# SPDX-License-Identifier: GPL-3.0-or-later
"""blender -b -P build_dummy.py -- <f|m> <public dir>

Writes models/<sex>.dummy.glb: the measuring body itself, finished as a shop mannequin with a calm,
closed face. Its moves come from models/<sex>.rig.glb. The page draws the joints and test marks, and
finds them in models/<sex>.dummy.json.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tryside_body import *  # noqa: E402,F403

args = sys.argv[sys.argv.index("--") + 1:]
sex, public = args[0], args[1]
h = Human(sex)
rig = h.rig

bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
shift = Vector((0, 0, -h.floor))
points = [(b, b.head.copy(), b.tail.copy(), b.roll) for b in rig.data.edit_bones]
for b, a, c, r in points:
    b.head, b.tail, b.roll = a + shift, c + shift, r
bpy.ops.object.mode_set(mode="OBJECT")
rig.location = (0, 0, 0)
bpy.context.view_layer.update()

co = h.co.copy()


def unit(name, amount):
    for folder in ("caucasian", "asian"):
        co[:] += target_delta(h.base, f"expression/units/{folder}/{name}") * amount / 2


for side in ("left", "right"):
    unit(f"eye-{side}-closure", 1.0)
# Resting lips. The smile the measuring body wears would leave them parted.
unit("mouth-corner-puller", -0.22)
unit("mouth-elevation", -0.12)
unit("mouth-compression", 0.35)

faces = [f for f in h.faces if all(v < BODY_VERTS for v in f)]
edges = edges_of(faces)
degree = np.maximum(np.bincount(edges.ravel(), minlength=len(co)), 1)[:, None]


def smooth_step(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def relax(c, weight, rounds, melt=False):
    """Smooths with a matching push back out, so the shape keeps its size and loses only small detail."""
    c = c.copy()
    for _ in range(rounds):
        for step in (0.5,) if melt else (0.5, -0.52):
            s = np.zeros_like(c)
            np.add.at(s, edges[:, 0], c[edges[:, 1]])
            np.add.at(s, edges[:, 1], c[edges[:, 0]])
            c += (s / degree - c) * step * weight[:, None]
    return c


tapes = tape_lines(h, h.co[np.arange(*TIGHTS)], edges_of([tuple(v - TIGHTS[0] for v in q) for q in h.faces if all(TIGHTS[0] <= v < TIGHTS[1] for v in q)]), h.region(np.arange(*TIGHTS)))
bust, hip = float(tapes["bust"]["origin"][2]), float(tapes["hip"]["origin"][2])
part = h.region(np.arange(len(co)))
# A shop mannequin has the figure but none of the anatomy.
chest = np.clip(1 - np.abs(co[:, 2] - bust) / 0.11, 0, 1) * (part == 0) * (co[:, 1] < 0)
groin = np.clip(1 - np.linalg.norm(co - [0, -0.02, h.leg_joint[2] - 0.07], axis=1) / 0.13, 0, 1)
navel = np.clip(1 - np.linalg.norm(co - [0, -0.1, (tapes["waist"]["origin"][2] + hip) / 2], axis=1) / 0.12, 0, 1)
co = relax(co, np.clip(chest * 1.6, 0, 1), 5, melt=True)
co = relax(co, np.clip(chest + groin + navel, 0, 1), 26)
co = relax(co, (part == 5) * 0.55, 2)
# Feet are cast in one piece, like a shoe last: the tight wrap around the real foot, with no toes.
ANKLE = 0.082
weights = h.weights
deltas = dict(h.morphs)
import bmesh  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402
faces = [f for f in faces if not all(co[v, 2] < ANKLE for v in f)]
for side in (1, -1):
    foot = np.nonzero((co[:BODY_VERTS, 2] < ANKLE + 0.012) & (co[:BODY_VERTS, 0] * side > 0) & np.isin(part[:BODY_VERTS], (3, 4)))[0]
    bm = bmesh.new()
    for v in foot:
        bm.verts.new(co[v])
    hull = bmesh.ops.convex_hull(bm, input=bm.verts)
    bmesh.ops.delete(bm, geom=list({g for g in hull["geom_interior"] + hull["geom_unused"] if isinstance(g, bmesh.types.BMVert)}), context="VERTS")
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z > 0.9 and f.calc_center_median().z > ANKLE], context="FACES")
    for _ in range(3):
        long = [e for e in bm.edges if e.calc_length() > 0.009]
        bmesh.ops.subdivide_edges(bm, edges=long, cuts=1)
        bmesh.ops.triangulate(bm, faces=list(bm.faces))
        inner = [v for v in bm.verts if not v.is_boundary]
        for _ in range(5):
            bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.index_update()
    new = np.array([v.co for v in bm.verts])
    # Smoothing lifts the sole and shortens the toe. Put both back where the foot stood.
    new[:, 2] = np.where(new[:, 2] < 0.05, new[:, 2] - new[:, 2].min() * (1 - np.clip(new[:, 2] / 0.05, 0, 1)), new[:, 2])
    tree = KDTree(len(foot))
    for v in foot:
        tree.insert(co[v], int(v))
    tree.balance()
    like = np.array([tree.find(c)[1] for c in new])
    start = len(co)
    co = np.vstack([co, new])
    weights = np.vstack([weights, weights[like]])
    deltas = {k: np.vstack([d, d[like]]) for k, d in deltas.items()}
    part = np.append(part, part[like])
    faces += [tuple(start + v.index for v in f.verts) for f in bm.faces]
    bm.free()
co[:, 2] -= min(0, co[part >= 0][:, 2].min())
keep = np.unique(np.array([v for f in faces for v in f]))
slot = np.full(len(co), -1)
slot[keep] = np.arange(len(keep))
me = bpy.data.meshes.new("dummy")
me.from_pydata(co[keep].tolist(), [], [[int(slot[v]) for v in f] for f in faces])
me.shade_smooth()
mat = bpy.data.materials.new("dummy")
mat.use_nodes = True
me.materials.append(mat)
o = bpy.data.objects.new("dummy", me)
bpy.context.scene.collection.objects.link(o)
w = weights[keep]
for i, b in enumerate(h.bones):
    idx = np.nonzero(w[:, i] > 0.001)[0]
    if len(idx):
        g = o.vertex_groups.new(name=b)
        for v in idx:
            g.add([int(v)], float(w[v, i]), "REPLACE")
o.parent = rig
o.modifiers.new("Armature", "ARMATURE").object = rig
o.shape_key_add(name="Basis", from_mix=False)
for name, d in deltas.items():
    k = o.shape_key_add(name=name, from_mix=False)
    d = np.where(np.abs(d[keep]) < 5e-5, 0, d[keep])
    k.data.foreach_set("co", (co[keep] + d).ravel())
    k.value = 0
bpy.data.objects.remove(h.base, do_unlink=True)

os.makedirs(f"{public}/models", exist_ok=True)
path = f"{public}/models/{sex}.dummy.glb"
bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", export_yup=True, export_animations=False, export_morph=True, export_morph_normal=False,
                          export_skins=True, export_texcoords=False, export_materials="NONE", export_tangents=False)
print("GLB", os.path.getsize(path) // 1024, "KB", len(keep), "v")

# Where the body turns, as a point and the direction the limb runs, and where a crash lab would stick its targets.
at = lambda b: h.bone_head(b)  # noqa: E731
joints, marks = [], []


def outside(origin, direction, limbs, reach=0.25):
    """The skin point furthest out from a joint in one direction."""
    d = np.array(direction, float)
    d /= np.linalg.norm(d)
    p = co[keep][np.isin(part[keep], limbs)]
    along = (p - origin) @ d
    off = np.linalg.norm(p - origin - along[:, None] * d, axis=1)
    near = p[(off < 0.02) & (along > 0) & (along < reach)]
    return near[((near - origin) @ d).argmax()] if len(near) else origin + d * 0.05


neck = at("Neck") * 0.45 + at("Head") * 0.55
joints.append((neck, at("Head") - at("Neck"), 0.11))
for s, sign, arm, leg in (("Left", 1, 1, 3), ("Right", -1, 2, 4)):
    a, e, wr = at(s + "Arm"), at(s + "ForeArm"), at(s + "Hand")
    t, k, an = at(s + "UpLeg"), at(s + "Leg"), at(s + "Foot")
    joints += [(a + (e - a) * 0.12, e - a, 0.12), (e, wr - a, 0.08), (wr + (e - wr) * 0.03, wr - e, 0.06),
               (t + (k - t) * 0.12, [sign * 0.75, 0, -1.0], 0.17), (k, an - t, 0.12), (an + (k - an) * 0.06, an - k, 0.09)]
    marks += [(outside(a + (e - a) * 0.3, [sign, -0.1, 0.25], [arm]), [sign, -0.1, 0.25], 0.026),
              (outside(k, [sign, -0.15, 0], [leg]), [sign, -0.15, 0], 0.026),
              (outside(at("Head") + [0, -0.012, 0.15], [sign, 0, 0.05], [5]), [sign, 0, 0.05], 0.024)]
unitv = lambda v: (np.array(v, float) / np.linalg.norm(v)).tolist()  # noqa: E731
write_json(f"{public}/models/{sex}.dummy.json", dict(
    joints=[dict(at=rounded(to_gltf(p)), axis=rounded(to_gltf(unitv(d))), reach=r) for p, d, r in joints],
    # A plain fitted base layer: from below the collarbones to the middle of the thigh.
    layer=dict(top=round(float(at("LeftArm")[2]) - 0.012, 4), low=round(float(at("LeftUpLeg")[2] * 0.62 + at("LeftLeg")[2] * 0.38), 4), strap=round(abs(float(at("LeftArm")[0])) * 0.62, 4)),
    marks=[dict(at=rounded(to_gltf(p)), axis=rounded(to_gltf(unitv(d))), radius=r) for p, d, r in marks],
))
