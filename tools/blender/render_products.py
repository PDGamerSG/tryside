"""blender -b -P render_products.py -- <drape dir> <texture dir> <out dir> <ids,comma separated>

Product photos of the catalogue garments, rendered from the same draped cloth the movement test
uses. Front view, no wearer, plain grey backdrop: the kind of picture try-on works best with.
"""
import json
import math
import sys

import bpy
import addon_utils
from mathutils import Vector

drape, tex, out, ids = sys.argv[sys.argv.index("--") + 1:][:4]
addon_utils.enable("cycles")
sc = bpy.context.scene
sc.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
prefs.compute_device_type = "METAL"
prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == "METAL"
sc.cycles.device = "GPU"
sc.cycles.samples = 96
sc.cycles.use_denoising = True
sc.render.resolution_x, sc.render.resolution_y = 1024, 1280
sc.render.image_settings.file_format = "JPEG"
sc.render.image_settings.quality = 90
sc.view_settings.view_transform = "Khronos PBR Neutral"

ROUGH = {"silk-satin": 0.46, "cotton-jersey": 0.9, "rigid-denim": 0.85, "stretch-denim": 0.82, "wool-suiting": 0.88}


def fabric(g):
    m = bpy.data.materials.new(g["id"])
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = next(x for x in n if x.type == "BSDF_PRINCIPLED")
    front, back = n.new("ShaderNodeTexImage"), n.new("ShaderNodeTexImage")
    front.image = bpy.data.images.load(f"{tex}/{g['id']}_front.png")
    back.image = bpy.data.images.load(f"{tex}/{g['id']}_back.png")
    face = n.new("ShaderNodeAttribute")
    face.attribute_name = "facing"
    mix = n.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    l.new(face.outputs["Fac"], mix.inputs[0])
    l.new(back.outputs["Color"], mix.inputs[6])
    l.new(front.outputs["Color"], mix.inputs[7])
    # Yarn dyes unevenly. A slight mottle keeps flat colour from looking like plastic.
    cloudy = n.new("ShaderNodeTexNoise")
    cloudy.inputs["Scale"].default_value = 260 if "denim" in g["fabricId"] or "wool" in g["fabricId"] else 90
    cloudy.inputs["Detail"].default_value = 6
    hsv = n.new("ShaderNodeHueSaturation")
    ramp = n.new("ShaderNodeMapRange")
    ramp.inputs["To Min"].default_value, ramp.inputs["To Max"].default_value = (0.7, 1.3) if "denim" in g["fabricId"] else (0.94, 1.06)
    l.new(cloudy.outputs["Fac"], ramp.inputs["Value"])
    l.new(ramp.outputs["Result"], hsv.inputs["Value"])
    l.new(mix.outputs[2], hsv.inputs["Color"])
    l.new(hsv.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = ROUGH.get(g["fabricId"], 0.8)
    b.inputs["Sheen Weight"].default_value = 0.35 if g["fabricId"] == "silk-satin" else 0.25
    b.inputs["Sheen Roughness"].default_value = 0.4
    if g["fabricId"] == "silk-satin":
        b.inputs["Specular IOR Level"].default_value = 0.42
        b.inputs["Anisotropic"].default_value = 0.5
    weave = n.new("ShaderNodeTexWave")
    weave.inputs["Scale"].default_value = 190
    weave.inputs["Distortion"].default_value = 1.5
    weave.bands_direction = "DIAGONAL" if "denim" in g["fabricId"] or "wool" in g["fabricId"] else "X"
    bump = n.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.05 if g["fabricId"] == "silk-satin" else 0.22
    bump.inputs["Distance"].default_value = 0.0006
    l.new(weave.outputs["Fac"], bump.inputs["Height"])
    l.new(bump.outputs["Normal"], b.inputs["Normal"])
    return m


def light(loc, target, energy, size):
    d = bpy.data.lights.new("l", "AREA")
    d.energy, d.size = energy, size
    o = bpy.data.objects.new("l", d)
    sc.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()


for ident in ids.split(","):
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    g = json.load(open(f"{drape}/{ident}.json"))
    p, t, uv, bind = g["positions"], g["triangles"], g["uvs"], g["bind"]
    me = bpy.data.meshes.new(ident)
    me.from_pydata([(p[i], -p[i + 2], p[i + 1]) for i in range(0, len(p), 3)], [], [tuple(t[i:i + 3]) for i in range(0, len(t), 3)])
    layer = me.uv_layers.new(name="UVMap")
    for loop in me.loops:
        layer.data[loop.index].uv = (uv[loop.vertex_index * 2], uv[loop.vertex_index * 2 + 1])
    rest = bpy.data.meshes.new("rest")
    rest.from_pydata([(bind[i], -bind[i + 2], bind[i + 1]) for i in range(0, len(bind), 3)], [], [tuple(t[i:i + 3]) for i in range(0, len(t), 3)])
    face = me.attributes.new("facing", "FLOAT", "POINT")
    for i, v in enumerate(rest.vertices):
        face.data[i].value = 1.0 if v.normal.y < 0 else 0.0
    me.shade_smooth()
    me.materials.append(fabric(g))
    o = bpy.data.objects.new(ident, me)
    sc.collection.objects.link(o)
    smooth = o.modifiers.new("relax", "SMOOTH")
    smooth.factor, smooth.iterations = 0.4, 4
    sub = o.modifiers.new("sub", "SUBSURF")
    sub.render_levels = 2
    solid = o.modifiers.new("thick", "SOLIDIFY")
    solid.thickness = 0.0022 if "denim" in g["fabricId"] else 0.0014

    xs, zs = [v.co.x for v in me.vertices], [v.co.z for v in me.vertices]
    mid = Vector(((min(xs) + max(xs)) / 2, 0, (min(zs) + max(zs)) / 2))
    tall = max(max(zs) - min(zs), (max(xs) - min(xs)) * 1.25)

    wall = bpy.data.meshes.new("wall")
    wall.from_pydata([(-6, 0.9, -4), (6, 0.9, -4), (6, 0.9, 6), (-6, 0.9, 6)], [], [(0, 1, 2, 3)])
    w = bpy.data.objects.new("wall", wall)
    sc.collection.objects.link(w)
    grey = bpy.data.materials.new("grey")
    grey.use_nodes = True
    next(x for x in grey.node_tree.nodes if x.type == "BSDF_PRINCIPLED").inputs["Base Color"].default_value = (0.62, 0.62, 0.61, 1)
    wall.materials.append(grey)

    light((-1.6, -2.2, mid.z + 1.3), mid, 62, 1.1)
    light((2.2, -1.8, mid.z + 0.2), mid, 20, 1.8)
    light((0.4, 0.6, mid.z + 1.7), mid, 26, 0.9)
    if not sc.world:
        sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (1, 1, 1, 1)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.32
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens, cam.data.sensor_fit, cam.data.sensor_height = 85, "VERTICAL", 36
    d = tall * 1.2 / (36 / 85)
    cam.location = (mid.x, -d, mid.z)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.render.filepath = f"{out}/{ident}.jpg"
    bpy.ops.render.render(write_still=True)
    print("PHOTO", ident)
