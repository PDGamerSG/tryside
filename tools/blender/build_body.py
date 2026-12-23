# SPDX-License-Identifier: GPL-3.0-or-later
"""blender -b -P build_body.py -- <f|m> <public dir> [preview dir]

Writes models/<sex>.glb (rendered human, morphs, moves) and models/<sex>.collider.json
(the light mesh that cloth collides with, plus tape-measure lines).
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tryside_body import *  # noqa: E402,F403
import moves  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
sex, public = args[0], args[1]
preview = args[2] if len(args) > 2 else None

h = Human(sex)
rig, look = h.rig, h.look


def material(name, mhmat, rough=0.6, alpha=False, size=1024):
    folder, tex = os.path.dirname(mhmat), None
    for line in open(mhmat, encoding="utf-8", errors="ignore"):
        w = line.strip().split(None, 1)
        if len(w) == 2 and w[0] == "diffuseTexture":
            tex = os.path.normpath(os.path.join(folder, w[1].strip()))
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0
    if tex and os.path.exists(tex):
        img = bpy.data.images.load(tex)
        if img.size[0] > size:
            img.scale(size, int(size * img.size[1] / img.size[0]))
            img.pack()
        t = m.node_tree.nodes.new("ShaderNodeTexImage")
        t.image = img
        m.node_tree.links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
        if alpha:
            m.node_tree.links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
            m.surface_render_method = "DITHERED"
    else:
        print("NO TEXTURE", name, mhmat)
    return m


def add_morphs(obj, co, deltas):
    obj.shape_key_add(name="Basis", from_mix=False)
    for name, d in deltas.items():
        k = obj.shape_key_add(name=name, from_mix=False)
        k.data.foreach_set("co", (co + d).ravel())
        k.value = 0


def attach(obj, weights):
    for i, b in enumerate(h.bones):
        idx = np.nonzero(weights[:, i] > 0.001)[0]
        if len(idx):
            g = obj.vertex_groups.new(name=b)
            for v in idx:
                g.add([int(v)], float(weights[v, i]), "REPLACE")
    obj.parent = rig
    obj.modifiers.new("Armature", "ARMATURE").object = rig


# The rig was built around the unshifted mesh. Move its rest pose so the feet sit at zero.
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
shift = Vector((0, 0, -h.floor))
points = [(b, b.head.copy(), b.tail.copy(), b.roll) for b in rig.data.edit_bones]
for b, a, c, r in points:
    b.head, b.tail, b.roll = a + shift, c + shift, r
bpy.ops.object.mode_set(mode="OBJECT")
rig.location = (0, 0, 0)
bpy.context.view_layer.update()


def grid_mesh(name, co, faces, uv_source=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata(co.tolist(), [], faces)
    if uv_source is not None:
        layer = me.uv_layers.new(name="UVMap")
        layer.data.foreach_set("uv", np.asarray(uv_source, np.float32).ravel())
    me.shade_smooth()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


src = h.base.data
uv = np.empty(len(src.loops) * 2, np.float32)
src.uv_layers.active.data.foreach_get("uv", uv)
uv = uv.reshape(-1, 2)
keep = [p for p in src.polygons if all(v < BODY_VERTS for v in p.vertices)]
body = grid_mesh("body", h.co[:BODY_VERTS], [tuple(p.vertices) for p in keep], np.concatenate([uv[list(p.loop_indices)] for p in keep]))
body.data.materials.append(material("skin", first(f"{SYS}/skins/{look['skin']}/*.mhmat"), rough=0.52, size=2048))
attach(body, h.weights[:BODY_VERTS])
add_morphs(body, h.co[:BODY_VERTS], {k: d[:BODY_VERTS] for k, d in h.morphs.items()})

tree = KDTree(BODY_VERTS)
for i, c in enumerate(h.co[:BODY_VERTS]):
    tree.insert(c, i)
tree.balance()


def dress(name, folder, kind, rough, alpha=False, size=1024, mhmat=None):
    """Fits a MakeHuman asset, then rebuilds it as a plain mesh that follows body and morphs."""
    clo = first(f"{folder}/*.mhclo")
    asset = HumanService.add_mhclo_asset(clo, h.base, asset_type=kind, subdiv_levels=0, material_type="NONE", set_up_rigging=False)
    co = shaped_coords(asset)
    m = np.array(asset.matrix_world)
    co = co @ m[:3, :3].T + m[:3, 3]
    co[:, 2] -= h.floor
    me = asset.data
    luv = np.empty(len(me.loops) * 2, np.float32)
    me.uv_layers.active.data.foreach_get("uv", luv)
    o = grid_mesh(name, co, [tuple(p.vertices) for p in me.polygons], luv)
    mats = sorted(glob.glob(f"{folder}/*.mhmat"))
    o.data.materials.append(material(name, mhmat or mats[0], rough, alpha, size))
    near = [tree.find_n(c, 4) for c in co]
    idx = np.array([[n[1] for n in r] for r in near])
    w = 1 / np.maximum(np.array([[n[2] for n in r] for r in near]), 1e-4)
    w /= w.sum(axis=1, keepdims=True)
    weights = (h.weights[idx] * w[..., None]).sum(axis=1)
    if kind in ("Eyes", "Hair", "Eyebrows", "Eyelashes"):
        weights[:] = 0
        weights[:, h.bones.index("mixamorig:Head")] = 1
    attach(o, weights)
    deltas = {k: (d[idx] * w[..., None]).sum(axis=1) for k, d in h.morphs.items()}
    if kind == "Clothes":
        add_morphs(o, co, deltas)
    bpy.data.objects.remove(asset, do_unlink=True)
    return o


dress("eyes", f"{SYS}/eyes/high-poly", "Eyes", 0.08, True, 512, mhmat=f"{SYS}/eyes/materials/brown.mhmat")
dress("brows", f"{SYS}/eyebrows/{look['brows']}", "Eyebrows", 0.8, True, 512)
dress("lashes", f"{SYS}/eyelashes/{look['lashes']}", "Eyelashes", 0.8, True, 512)
dress("hair", f"{SYS}/{look['hair']}", "Hair", 0.55, True, 1024)
dress("shoes", f"{SYS}/{look['shoes']}", "Clothes", 0.6, False, 512)
dress("base_bottom", f"{PACKS}/pants01/clothes/toigo_wool_pants", "Clothes", 0.85, False, 1024)
dress("base_top", f"{PACKS}/shirts01/clothes/toigo_basic_tucked_t-shirt", "Clothes", 0.85, False, 1024)
bpy.data.objects.remove(h.base, do_unlink=True)

poser = moves.Poser(rig)
for name, (fn, n) in moves.MOVES.items():
    moves.bake(rig, poser, name, fn, n)

os.makedirs(f"{public}/models", exist_ok=True)
bpy.context.scene.render.fps = moves.FPS
bpy.ops.export_scene.gltf(
    filepath=f"{public}/models/{sex}.glb", export_format="GLB", export_yup=True,
    export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=False,
    export_morph=True, export_morph_normal=False, export_morph_animation=False,
    export_skins=True, export_image_format="WEBP", export_image_quality=86, export_tangents=False,
)
print("GLB", os.path.getsize(f"{public}/models/{sex}.glb") // 1024, "KB")

i0, i1 = TIGHTS
idx = np.arange(i0, i1)
faces = [tuple(v - i0 for v in q) for q in h.faces if all(i0 <= v < i1 for v in q)]
edges, region = edges_of(faces), h.region(idx)
lines = tape_lines(h, h.co[idx], edges, region)
si, sw = top4(h.weights[idx])
write_json(f"{public}/models/{sex}.collider.json", dict(
    sex=sex, heightCm=round(float(h.co[:BODY_VERTS, 2].max()) * 100, 2), bones=h.bones,
    positions=rounded(to_gltf(h.co[idx])),
    triangles=[int(v) for q in faces for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))[: len(q) - 2] for v in t],
    skinIndex=si.ravel().tolist(), skinWeight=rounded(sw, 4),
    morphs={k: rounded(to_gltf(d[idx])) for k, d in h.morphs.items()},
    tapes={z: dict(normal=rounded(to_gltf(l["normal"])), a=l["cut"][0].tolist(), b=l["cut"][1].tolist(), t=rounded(l["cut"][2], 4),
                   girthCm=round(l["girth"] * 100, 2), y=round(float(l["origin"][2]), 4)) for z, l in lines.items()},
))

if preview:
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.eevee.taa_render_samples = 16
    sc.render.resolution_x, sc.render.resolution_y = 420, 620
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.8, 0.82, 0.88, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.6
    for loc, e, s in (((-2, -3, 2.6), 90, 1.4), ((2.5, -2, 1.8), 60, 2), ((1, 3, 2.6), 80, 1.2)):
        l = bpy.data.lights.new("l", "AREA")
        l.energy, l.size = e, s
        o = bpy.data.objects.new("l", l)
        sc.collection.objects.link(o)
        o.location = loc
        o.rotation_euler = (Vector((0, 0, 1)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 50
    cam.location = (2.6, -3.2, 1.25)
    cam.rotation_euler = (Vector((0, 0, 0.95)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    for name, f in (("walk", 0), ("walk", 12), ("sit", 45), ("reach", 39), ("bend", 44), ("climb", 42)):
        rig.animation_data.action = bpy.data.actions[name]
        sc.frame_set(f)
        sc.render.filepath = f"{preview}/{sex}_{name}{f}.png"
        bpy.ops.render.render(write_still=True)
