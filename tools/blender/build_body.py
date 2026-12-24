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
from mathutils.bvhtree import BVHTree  # noqa: E402
from mathutils.kdtree import KDTree  # noqa: E402
from characters import Avatar, Fit, bake_colour, covered, linear, normals, refine, round_edges, seam_tint, smooth  # noqa: E402

args = sys.argv[sys.argv.index("--") + 1:]
sex, public = args[0], args[1]
preview = args[2] if len(args) > 2 else None

# Texture patches (u0, v0, u1, v1) say which part of a character is skin, shirt, trousers or shoe.
SHOES = ((0.15, 0.73, 0.3, 1.0), (0.7, 0.73, 0.85, 1.0))
CAST = {
    "f": dict(
        head="Sports_Female_02", ankle=0.085,
        skin=("Sports_Female_01", ((0.0, 0.75, 0.18, 1.0), (0.82, 0.75, 1.0, 1.0), (0.02, 0.44, 0.98, 0.92), (0.36, 0.29, 0.64, 0.55), (0.01, 0.01, 0.3, 0.46), (0.7, 0.01, 0.99, 0.46), *SHOES)),
        parts=dict(
            shoes=("Sports_Female_02", *SHOES),
            base_top=("Sports_Female_02", (0.36, 0.21, 0.64, 0.536), (0.36, 0.63, 0.64, 1.0), (0.32, 0.21, 0.36, 0.41), (0.64, 0.21, 0.68, 0.41)),
            base_bottom=("Female_Adult_08", (0.0, 0.0, 0.31, 0.42), (0.69, 0.0, 1.0, 0.42)),
        ),
    ),
    "m": dict(
        head="Sports_Male_04", ankle=0.05,
        skin=("Sports_Male_04", ((0.0, 0.0, 0.29, 0.82), (0.71, 0.0, 1.0, 0.82), (0.35, 0.18, 0.65, 0.93))),
        parts=dict(
            shoes=("Business_Male_06", (0.2, 0.0, 0.4, 0.28), (0.6, 0.0, 0.8, 0.28)),
            base_top=("Business_Male_06", (0.35, 0.3, 0.65, 1.0), (0.01, 0.16, 0.29, 0.555), (0.71, 0.16, 0.99, 0.555), (0.35, 0.22, 0.65, 0.3)),
            base_bottom=("Business_Male_06", (0.0, 0.555, 0.28, 1.0), (0.72, 0.555, 1.0, 1.0)),
        ),
    ),
}

h = Human(sex)
rig, look = h.rig, h.look


def new_image(name, px, colour=False):
    h_, w_ = px.shape[:2]
    img = bpy.data.images.new(name, w_, h_, alpha=px.shape[2] == 4)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    full = np.ones((h_, w_, 4), np.float32)
    full[..., :px.shape[2]] = np.clip(px, 0, 1)
    img.pixels.foreach_set(full.ravel())
    img.pack()
    return img


def shrink(px, size):
    """Halves by averaging until the long side fits."""
    while max(px.shape[:2]) > size:
        h_, w_ = px.shape[0] // 2 * 2, px.shape[1] // 2 * 2
        px = px[:h_, :w_].reshape(h_ // 2, 2, w_ // 2, 2, -1).mean((1, 3))
    return px


def material(name, colour, normal=None, rough=0.6):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Metallic"].default_value = 0

    def picture(px, srgb=False):
        t = nodes.new("ShaderNodeTexImage")
        t.image = new_image(f"{name}_{len(nodes)}", px, srgb)
        return t

    t = picture(colour, True)
    links.new(t.outputs["Color"], bsdf.inputs["Base Color"])
    if colour.shape[2] == 4:
        links.new(t.outputs["Alpha"], bsdf.inputs["Alpha"])
        m.surface_render_method = "DITHERED"
    if normal is not None:
        bump = nodes.new("ShaderNodeNormalMap")
        links.new(picture(normal).outputs["Color"], bump.inputs["Color"])
        links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    if np.isscalar(rough):
        bsdf.inputs["Roughness"].default_value = rough
    else:
        split = nodes.new("ShaderNodeSeparateColor")
        links.new(picture(np.repeat(rough[..., None], 3, 2)).outputs["Color"], split.inputs["Color"])
        links.new(split.outputs["Green"], bsdf.inputs["Roughness"])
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


cast = CAST[sex]
avatars = {name: Avatar(name) for name in {cast["skin"][0], cast["head"], *(v[0] for v in cast["parts"].values())}}
fit = Fit(h, avatars[cast["skin"][0]])
places = {name: fit.apply(a) for name, a in avatars.items()}
bones = {name: fit.follow(a, places[name]) for name, a in avatars.items()}


def piece(name, source, tris, mat, crop=None, co=None, extra=None, normal=None, marks=None, tint=None, fine=True, flat=None):
    """One exported mesh, cut out of a character by its texture patches."""
    a, at = avatars[source], places[source] if co is None else co
    faces, uv = a.tris[tris], a.uv[tris].copy()
    if crop is not None:
        uv = (uv - crop[0]) / (crop[1] - crop[0])
    # The source splits vertices at texture seams. Weld them, or seams shade as hard edges.
    _, first, weld = np.unique(at.round(5), axis=0, return_index=True, return_inverse=True)
    corners = weld.ravel()[faces]
    ok = (corners[:, 0] != corners[:, 1]) & (corners[:, 1] != corners[:, 2]) & (corners[:, 0] != corners[:, 2])
    corners, uv = corners[ok], uv[ok]
    used, corners = np.unique(corners, return_inverse=True)
    pick, corners = first[used], corners.reshape(-1, 3)
    point = at[pick]
    shade = normals(point, corners) if normal is None else normal[pick]
    weights, morphs = bones[source]
    morphs = {**morphs, **(extra or {})}
    marks = marks or {}
    layers = [weights[pick], *(d[pick] for d in morphs.values()), np.ones((len(pick), 3)) if tint is None else tint[pick]]
    if fine:
        corners, uv, point, shade, layers = refine(corners, uv, point, shade, layers, None if flat is None else flat[pick])
    if name == "base_top" and sex == "f":
        point = round_edges(point, corners, point[:, 2] > 1.17)
        # The source tank has a lining at its edges. Fitted this close it lies in the cloth itself and flickers, so it goes,
        # and so do the few thin triangles that rounding folds over.
        x, y, z = (point[corners[:, i]] for i in range(3))
        face_n = np.cross(y - x, z - x)
        face_n /= np.maximum(np.linalg.norm(face_n, axis=1, keepdims=True), 1e-12)
        out = np.array([fit.tree.find_nearest(Vector(c))[1] for c in (x + y + z) / 3])
        ok = ((face_n * out).sum(1) > 0.2) | (z[:, 2] < 1.17)
        corners, uv = corners[ok], uv[ok]
        print("LINING", int((~ok).sum()), "of", len(ok))
    me = bpy.data.meshes.new(name)
    me.from_pydata(point.tolist(), [], corners.tolist())
    if len(me.polygons) != len(uv):
        raise ValueError(name)
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(shade.tolist())
    n = 1 + len(morphs)
    for key, cloth in marks.items():
        on = covered(point, shade, corners, *cloth)
        me.attributes.new(key, "FLOAT", "POINT").data.foreach_set("value", on.astype(np.float32))
    if tint is not None:
        me.attributes.new("_tint", "FLOAT_VECTOR", "POINT").data.foreach_set("vector", layers[-1].astype(np.float32).ravel())
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    attach(o, layers[0])
    add_morphs(o, point, {k: np.where(np.abs(d) < 5e-5, 0, d) for k, d in zip(morphs, layers[1:n])})
    print("PIECE", name, source, len(me.vertices), "v", len(me.polygons), "f")
    return o


def look_of(a, kind, crop=None, size=2048, fix=None, shine=(0.78, 1.1), alpha=False):
    """Colour, relief and roughness for one texture sheet, cropped to the part that is used."""
    colour, relief = a.image(kind, "color"), None
    if not alpha:
        colour = colour[..., :3]
    if fix:
        colour = fix(colour)
    cut = lambda px: px
    if crop is not None:
        h_, w_ = colour.shape[:2]
        x0, y0, x1, y1 = (np.array([*crop[0], *crop[1]]) * [w_, h_, w_, h_]).round().astype(int)
        cut = lambda px: px[y0:y1, x0:x1]
    colour = shrink(cut(colour), size)
    if alpha:
        return colour, None, 0.5
    relief = shrink(cut(a.image(kind, "normal")[..., :3]), size)
    dark = shrink(colour, size // 2) @ [0.3, 0.6, 0.1]
    gloss = shrink(cut(a.image(kind, "specular")[..., :3]), size // 2).mean(2)
    rough = np.clip(shine[0] - shine[1] * gloss, 0.3, 0.95)
    if kind == "head":
        # Hair painted on the scalp must not shine like skin.
        rough = np.where(dark < 0.3, np.maximum(rough, 0.62), rough)
    return colour, relief, rough


def crop_of(a, tris):
    uv = a.uv[tris].reshape(-1, 2)
    # Snap to 1/64 so the crop falls on whole pixels at every size.
    return np.clip(np.floor(uv.min(0) * 64) / 64, 0, 1), np.clip(np.ceil(uv.max(0) * 64) / 64, 0, 1)


skin, face = avatars[cast["skin"][0]], avatars[cast["head"]]
weights, morphs = bones[face.name]
weights = weights.copy()
only_head = np.zeros(len(h.bones))
only_head[h.bones.index("mixamorig:Head")] = 1
middle = {i: places[face.name][face.tris[face.island == i]].mean((0, 1)) for i in face.boxes}
loose = [i for i, (kind, lo, hi) in face.boxes.items() if kind == "opacity" or (kind == "head" and (hi - lo).max() < 0.4)]
weights[np.unique(face.tris[np.isin(face.island, loose)])] = only_head
if sex == "f":
    # A ponytail hangs from the head but rests on the back, so its end follows the spine when she bends.
    # Core and strands share one rule by height, or they would split apart.
    tail_tris = np.isin(face.island, [i for i in loose if middle[i][1] > fit.eye_to[1] + 0.1 and middle[i][2] < fit.eye_to[2] - 0.05])
    tail = np.unique(face.tris[tail_tris])
    t = smooth((fit.eye_to[2] - 0.09 - places[face.name][tail, 2]) / 0.16)[:, None]
    back = np.zeros(len(h.bones))
    back[h.bones.index("mixamorig:Neck")], back[h.bones.index("mixamorig:Spine2")] = 0.4, 0.6
    weights[tail] = only_head * (1 - t) + back * t
    print("TAIL", len(tail), "v")
bones[face.name] = (weights, morphs)
eye_box = (0.2, 0.0, 0.33, 0.14)
eyes = face.patch("head", eye_box)
head = (face.kind == "head") & ~eyes
# The core of the ponytail is painted on the face sheet, but it is hair: the page must not treat it as skin under cloth.
core = head & tail_tris if sex == "f" else np.zeros(len(head), bool)
head &= ~core
body = skin.patch("body", *cast["skin"][1])

own = places[skin.name]
# Shoes replace the feet. The last ring of ankle reaches down into them, so no gap opens when a foot bends.
body &= own[skin.tris][:, :, 2].min(1) > cast["ankle"]
if sex == "m":
    # The undershirt ends at the waist instead of bunching inside the trousers.
    body &= ~(skin.patch("body", (0.35, 0.18, 0.65, 0.93)) & (own[skin.tris][:, :, 2].max(1) < 0.985))
own[:, 2] -= np.clip(0.13 - own[:, 2], 0, 0.05) * 0.9

# Clothes ride on the skin with a little air.
parts = {}
for name, (source, *boxes) in cast["parts"].items():
    a = avatars[source]
    tris = a.patch("body", *boxes)
    co = fit.lift(places[source], 0.007)
    if name == "shoes":
        # In the held poses the ankles stand 9 mm lower than in the bind pose. Thinner shoes keep the soles on the floor.
        co = places[source] * [1, 1, 0.91] + [0, 0, 0.009]
    if name == "base_bottom" and sex == "f":
        # Her jeans are cut low. Raise the waist, so no skin shows between them and a top that rides up.
        t = smooth((co[:, 2] - 0.86) / 0.11)
        co = co + np.stack([0 * t, 0 * t, 0.09 * t], 1)
        for i in np.nonzero(t > 0)[0]:
            hit, away, _, _ = fit.tree.find_nearest(Vector(co[i]))
            snug = np.array(hit) + np.array(away) * 0.009
            co[i] = co[i] * (1 - t[i]) + snug * t[i]
    if name == "base_top" and sex == "f":
        # It was cut for other shoulders. Straps and armholes follow hers: enough air for raised arms, no loose loops.
        # On top of the shoulder a strap is seen from the side, where any air under it shows, so it lies closer there.
        for i in np.nonzero(co[:, 2] > 1.17)[0]:
            hit, away, _, _ = fit.tree.find_nearest(Vector(co[i]))
            gap = (Vector(co[i]) - hit).length
            t = float(smooth((co[i, 2] - 1.17) / 0.08))
            on_top = float(smooth((co[i, 2] - 1.3) / 0.06))
            air = np.clip(gap, 0.012 - 0.004 * on_top, 0.016 - 0.007 * on_top)
            co[i] = co[i] * (1 - t) + (np.array(hit) + np.array(away) * float(air)) * t
    if name == "base_top":
        # Tucked in: below the waistband line the shirt lies flat on the body, with no folds left to stick out.
        t = smooth((1.185 - co[:, 2]) / 0.06) * (np.abs(co[:, 0]) < 0.24)
        for i in np.nonzero(t > 0)[0]:
            hit, away, _, _ = fit.tree.find_nearest(Vector(co[i]))
            co[i] = co[i] * (1 - t[i]) + (np.array(hit) + np.array(away) * 0.011) * t[i]
    parts[name] = (source, tris, co)

smile = {k: d * fit.size for k, d in face.keys.items()}
places[face.name] = places[face.name] + 0.16 * (smile["AK_44_MouthSmileLeft"] + smile["AK_45_MouthSmileRight"])
# The source faces hold their eyes wide open. Relaxed lids look less like a stare.
places[face.name] += 0.12 * (smile["AK_19_EyeSquintLeft"] + smile["AK_20_EyeSquintRight"]) + 0.03 * smile["AU_45_Blink"]


def no_print(px):
    """Removes the swimsuit's print and shading from the skin sheet."""
    # The sheet is painted darker where the swimsuit sat. Bring that back to plain skin.
    n = len(px)
    box = np.s_[int(0.29 * n):int(0.57 * n), int(0.36 * n):int(0.64 * n)]
    plain = np.median(px[int(0.62 * n):int(0.68 * n), int(0.4 * n):int(0.6 * n)].reshape(-1, 3), 0)
    px = px.copy()
    px[box] = np.maximum(px[box], plain * 0.97)
    pink = np.clip((px[..., 0] - px[..., 1] * 1.7) * 6, 0, 1)[..., None] * (px[..., 2:3] > px[..., 1:2] * 1.15)
    return px * (1 - pink) + 0.13 * pink


def colour_at(a, kind, tris):
    """Average colour of the sheet around each triangle's middle, in linear light."""
    px = a.image(kind, "color")[..., :3]
    px = shrink(px, 256)
    at = (np.clip(a.uv[tris].mean(1), 0, 0.999) * 256).astype(int)
    colour = linear(px[at[:, 1], at[:, 0]])
    # Hair and the sheet's empty background are not skin.
    return colour, colour @ [0.3, 0.6, 0.1] > 0.16


def match_skin():
    """Tint for the body character so its skin runs into the face character's neck."""
    near = lambda a, tris: places[a.name][a.tris[tris]].mean(1)
    face_tris = np.nonzero(head)[0][near(face, head)[:, 2] < fit.dst["Neck"][2] + 0.01]
    skin_tris = np.nonzero(skin.patch("body", (0.02, 0.44, 0.98, 0.92)))[0]
    samples = []
    for a, kind, tris in ((face, "head", face_tris), (skin, "body", skin_tris)):
        colour, ok = colour_at(a, kind, tris)
        samples += [near(a, tris)[ok], colour[ok]]
    return seam_tint(*samples, own)


def clean_neck(px):
    """Lifts the shadows that a strap left painted on the woman's collarbones."""
    n = len(px)
    box = np.s_[int(0.12 * n):int(0.37 * n), int(0.1 * n):int(0.9 * n)]
    plain = np.median(px[int(0.28 * n):int(0.36 * n), int(0.38 * n):int(0.62 * n)].reshape(-1, 3), 0)
    skin_here = (px[box] @ [0.3, 0.6, 0.1] > 0.3)[..., None]
    px = px.copy()
    px[box] = np.where(skin_here, np.maximum(px[box], plain * 0.93), px[box])
    return px


def even_tank(px):
    """Removes the shadows painted into the tank's folds and under the ponytail, and the bright scraps at its armholes.

    The page casts real shadows.
    """
    n = len(px)
    box = np.s_[int(0.2 * n):, int(0.32 * n):int(0.68 * n)]
    grey = np.median(px[int(0.3 * n):int(0.42 * n), int(0.42 * n):int(0.58 * n)].reshape(-1, 3), 0)
    px = px.copy()
    px[box] = np.clip(px[box], grey * 0.78, grey * 1.12)
    return px


def undershirt(px):
    """The running vest becomes a plain white undershirt, which can show at an open collar."""
    blue = np.clip((px[..., 2] - px[..., 0] * 1.15) * 14, 0, 1)[..., None]
    fold = (px @ np.array([0.3, 0.4, 0.3]))[..., None]
    fold = fold / max(float(np.median(fold[blue > 0.9])), 1e-3)
    return px * (1 - blue) + np.clip(0.72 + 0.1 * (fold - 1), 0.4, 0.84) * blue


# Neck normals come from the measuring body, so the face and body meshes shade as one surface.
def blended_normals(a, tris, co):
    _, first, weld = np.unique(co.round(5), axis=0, return_index=True, return_inverse=True)
    n = normals(co[first], weld.ravel()[a.tris[tris]])[weld.ravel()]
    for i in np.unique(a.tris[tris]):
        t = float(smooth((co[i, 2] - fit.dst["LeftArm"][2] + 0.04) / 0.04)) * float(fit.limits(co[i:i + 1])[0])
        if a.name in rims:
            t = max(t, rims[a.name][i])
        if t > 0:
            true = np.array(fit.tree.find_nearest(Vector(co[i]))[1])
            n[i] = n[i] * (1 - t) + true * t
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)


hair_near = np.zeros(len(face.co), bool)
if (face.kind == "opacity").any():
    cards = BVHTree.FromPolygons(places[face.name].tolist(), face.tris[face.kind == "opacity"].tolist())
    hair_near = np.array([cards.find_nearest(Vector(c), 0.03)[0] is not None for c in places[face.name]])
body_tint = None if skin is face else match_skin()


def along_arm(co):
    """0 at the shoulder joint, 1 at the elbow."""
    out = np.zeros(len(co))
    for side in ("Left", "Right"):
        a, b = fit.dst[side + "Arm"], fit.dst[side + "ForeArm"]
        mine = co[:, 0] * a[0] > 0
        out[mine] = ((co[mine] - a) @ (b - a)) / ((b - a) @ (b - a))
    return out


def encoded(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


rims = {}


def close_nape():
    """Her head and body come from two characters whose necks only just meet. Slide the edge of the head down over the body.

    There it moves like the body does, or the two would part again when she bends her neck.
    """
    at = places[face.name]
    _, weld = np.unique(at.round(5), axis=0, return_inverse=True)
    weld = weld.ravel()
    t = weld[face.tris[head]]
    e, times = np.unique(np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1), axis=0, return_counts=True)
    under = BVHTree.FromPolygons(own.tolist(), skin.tris[body].tolist())
    ids = np.unique(skin.tris[body])
    points = KDTree(len(ids))
    for i in ids:
        points.insert(own[i], int(i))
    points.balance()
    (mine, my_shapes), (theirs, their_shapes) = bones[face.name], bones[skin.name]
    for i in np.nonzero(np.isin(weld, e[times == 1]))[0]:
        if under.find_nearest(Vector(at[i]), 0.005)[0] is None:
            continue
        hit, away, _, _ = under.find_nearest(Vector(at[i]) - Vector((0, 0, 0.014)))
        at[i] = np.array(hit) + np.array(away) * 0.0006
        by = points.find_n(hit, 4)
        w = np.array([1 / max(q[2], 1e-4) for q in by])
        w /= w.sum()
        by = [q[1] for q in by]
        mine[i] = w @ theirs[by]
        for k, d in my_shapes.items():
            d[i] = w @ their_shapes[k][by]


def one_trunk():
    """Her chest, shoulders and upper arms as one continuous skin.

    The source characters meet here in three pieces, with nothing under the swimsuit straps. The
    measuring body has no such gaps and moves exactly like the cloth, so it carries their colours.
    """
    global head, body
    neck, at = fit.dst["Neck"][2], places[face.name]
    arm = along_arm(h.co)
    whole = np.array([t for f in h.faces if all(v < BODY_VERTS for v in f) for t in ((f[0], f[1], f[2]), (f[0], f[2], f[-1]))])
    n = normals(h.co, whole)
    # On top of the shoulders the trunk rises beside the neck, which is slimmer on the face mesh.
    beside = (n[:, 2] > 0.2) & (np.hypot(h.co[:, 0], (h.co[:, 1] - fit.dst["Neck"][1]) * 0.8) > 0.056)
    inside = (h.co[:, 2] > 1.0) & (h.co[:, 2] < np.where(beside, neck + 0.06, neck - 0.01)) & (arm < 0.72)
    polys = [p for p in h.base.data.polygons if len(p.vertices) == 4 and all(v < BODY_VERTS and inside[v] for v in p.vertices)]
    quads = np.array([p.vertices[:] for p in polys])
    flat_uv = np.empty(len(h.base.data.loops) * 2, np.float32)
    h.base.data.uv_layers.active.data.foreach_get("uv", flat_uv)
    corner = flat_uv.reshape(-1, 2)[np.array([p.loop_indices[:] for p in polys])]
    tris = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    uv = np.concatenate([corner[:, [0, 1, 2]], corner[:, [0, 2, 3]]]).astype(float)

    def source(a, points, chosen, sheet, tint=None):
        def lookup(tri, w):
            spot = (a.uv[chosen][tri] * w[..., None]).sum(1)
            size = sheet.shape[0]
            c = linear(sheet[np.clip((spot[:, 1] * size).astype(int), 0, size - 1), np.clip((spot[:, 0] * size).astype(int), 0, size - 1)])
            return c if tint is None else c * (tint[a.tris[chosen][tri]] * w[..., None]).sum(1)
        return points[a.tris[chosen]], lookup

    neckline = np.nonzero(head)[0][at[face.tris[head]][:, :, 2].max(1) < neck + 0.03]
    colour, lo, span = bake_colour(h.co, uv, tris, [
        source(face, at, neckline, clean_neck(face.image("head", "color")[..., :3])),
        source(skin, own, np.nonzero(body)[0], no_print(skin.image("body", "color")[..., :3]), body_tint),
    ])
    used, small = np.unique(tris, return_inverse=True)
    small = small.reshape(-1, 3)
    e = np.sort(np.concatenate([quads[:, [i, (i + 1) % 4]] for i in range(4)]), 1)
    e, times = np.unique(e, axis=0, return_counts=True)
    edge = KDTree(int((times == 1).sum()) * 3)
    for i, (p, q) in enumerate(e[times == 1]):
        for k in range(3):
            edge.insert(h.co[p] + (h.co[q] - h.co[p]) * k / 3, i * 3 + k)
    edge.balance()
    # The sleeve of skin ends above the elbow. Its rim dips just into the forearm, or the outline of the arm shows a step.
    shape = h.co.copy()
    for v in used[arm[used] > 0.45]:
        shape[v] -= n[v] * 0.003 * max(0, 1 - edge.find(h.co[v])[2] / 0.025)
    me = bpy.data.meshes.new("torso")
    me.from_pydata(shape[used].tolist(), [], small.tolist())
    me.uv_layers.new(name="UVMap").data.foreach_set("uv", ((uv - lo) / span).astype(np.float32).ravel())
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(n[used].tolist())
    for k in ("top", "bottom"):
        name, cloth, co = parts[f"base_{k}"]
        on = covered(h.co[used], n[used], small, co, avatars[name].tris[cloth])
        me.attributes.new(f"_under_{k}", "FLOAT", "POINT").data.foreach_set("value", on.astype(np.float32))
    me.materials.append(material("torso", encoded(colour), None, 0.55))
    o = bpy.data.objects.new("torso", me)
    bpy.context.scene.collection.objects.link(o)
    attach(o, h.weights[used])
    add_morphs(o, shape[used], {k: np.where(np.abs(d[used]) < 5e-5, 0, d[used]) for k, d in h.morphs.items()})

    # What the trunk replaces goes. The rims that stay slip under its edge, deeper the further in they reach,
    # so they overlap without a gap or a flicker.
    trunk = BVHTree.FromPolygons(h.co.tolist(), quads.tolist())

    def tuck(co, a, chosen):
        rims[a.name] = np.zeros(len(co))
        ids, along = np.unique(a.tris[chosen]), along_arm(co)
        deep = np.zeros(len(co))
        for i in ids:
            hit, away, _, dist = trunk.find_nearest(Vector(co[i]), 0.05)
            if hit is None:
                continue
            rim = edge.find(hit)[2]
            if rim > 0.002:
                deep[i] = rim
                rims[a.name][i] = 1
                co[i] = np.array(hit) - np.array(away) * (0.0004 + (0.002 if along[i] > 0.45 else 0.004) * min(1, rim / 0.03))
            else:
                t = float(smooth(1 - dist / 0.03))
                back, up, _, _ = fit.tree.find_nearest(Vector(co[i]))
                co[i] = co[i] * (1 - t) + (np.array(back) - np.array(up) * 0.0004) * t
                rims[a.name][i] = t
        return chosen & ~(deep > 0.036)[a.tris].all(1)

    body = tuck(own, skin, body)
    head = tuck(at, face, head)
    close_nape()
    # Near its rim the trunk fades out on the page, over skin of the same colour, so no line is left to see.
    # Where nothing lies beneath, it stays solid. The page takes away skin that the straps cover, so that counts as nothing.
    name, cloth, co = parts["base_top"]
    left = skin.tris[body]
    left = left[~covered(own, normals(own, left), left, co, avatars[name].tris[cloth])[left].all(1)]
    rest = np.concatenate([own[left], at[face.tris[head]]]).reshape(-1, 3)
    rest = BVHTree.FromPolygons(rest.tolist(), np.arange(len(rest)).reshape(-1, 3).tolist())
    held = np.zeros(len(h.co), bool)
    held[used] = [rest.find_nearest(Vector(c), 0.0045)[0] is not None for c in h.co[used]]
    held[quads[~held[quads].all(1)]] = False
    fade = np.array([min(1, edge.find(h.co[v])[2] / 0.028) if held[v] else 1 for v in used])
    # Seen edge-on, a rim that fades while it stands off the skin shows what is behind her. So it settles into the skin as it fades.
    settle = np.zeros((len(used), 3))
    for i in np.nonzero(fade < 1)[0]:
        hit = rest.find_nearest(Vector(shape[used[i]]))[0]
        settle[i] = (np.array(hit) - n[used[i]] * 0.0012 - shape[used[i]]) * min(1, 2 * (1 - fade[i]))
    for data in (me.vertices, *(k.data for k in me.shape_keys.key_blocks)):
        at_rest = np.empty(len(used) * 3)
        data.foreach_get("co", at_rest)
        data.foreach_set("co", at_rest + settle.ravel())
    # Beside the neck she is always seen at a slant, so there the settled rim stays solid.
    fade[beside[used]] = 1
    me.attributes.new("_fade", "FLOAT", "POINT").data.foreach_set("value", fade.astype(np.float32))
    print("TORSO", len(used), "v", len(tris), "f, rim without skin below", int((~held[used]).sum()))


if sex == "f":
    one_trunk()
piece("head", face.name, head, material("head", *look_of(face, "head", fix=clean_neck if sex == "f" else None, shine=(0.7, 0.8))), flat=hair_near | (places[face.name][:, 2] < fit.dst["Neck"][2] + 0.03),
      extra={"blink": smile["AU_45_Blink"]}, normal=blended_normals(face, head, places[face.name]))
piece("body", skin.name, body, material("body", *look_of(skin, "body", fix=undershirt if sex == "m" else no_print, shine=(0.7, 0.8))),
      normal=blended_normals(skin, body, own), tint=body_tint,
      marks={f"_under_{k}": (parts[f"base_{k}"][2], avatars[parts[f"base_{k}"][0]].tris[parts[f"base_{k}"][1]]) for k in ("top", "bottom")},
      flat=(own[:, 2] > fit.dst["Neck"][2] - 0.1) & (np.abs(own[:, 0]) < 0.16))
if sex == "m":
    # His own neck ends under the collar. A strip of the measuring body just below keeps the opening closed.
    top = fit.dst["Neck"][2] + 0.03
    quads = np.array([f for f in h.faces if len(f) == 4 and all(v < BODY_VERTS and 1.24 < h.co[v, 2] < top and abs(h.co[v, 0]) < 0.13 for v in f)])
    tris = np.concatenate([quads[:, [0, 1, 2]], quads[:, [0, 2, 3]]])
    n = normals(h.co, tris)
    used, small = np.unique(tris, return_inverse=True)
    at = h.co[used] - n[used] * 0.01
    # His neck is slimmer than the measured one, so go down from whichever lies deeper.
    seen = np.concatenate([own[skin.tris[body]], places[face.name][face.tris[head]]]).reshape(-1, 3)
    seen = BVHTree.FromPolygons(seen.tolist(), np.arange(len(seen)).reshape(-1, 3).tolist())
    for i in range(len(at)):
        hit, away, _, _ = seen.find_nearest(Vector(at[i]), 0.06)
        if hit is not None:
            at[i] -= np.array(away) * max(0, (Vector(at[i]) - hit).dot(away) + 0.008)
    sheet = face.image("head", "color")[..., :3]
    size = len(sheet)
    plain = np.median(sheet[int(0.3 * size):int(0.36 * size), int(0.38 * size):int(0.62 * size)].reshape(-1, 3), 0)
    me = bpy.data.meshes.new("plug")
    me.from_pydata(at.tolist(), [], small.reshape(-1, 3).tolist())
    me.uv_layers.new(name="UVMap")
    me.shade_smooth()
    me.normals_split_custom_set_from_vertices(n[used].tolist())
    for k in ("top", "bottom"):
        source, cloth, co = parts[f"base_{k}"]
        on = covered(h.co[used], n[used], small.reshape(-1, 3), co, avatars[source].tris[cloth])
        me.attributes.new(f"_under_{k}", "FLOAT", "POINT").data.foreach_set("value", on.astype(np.float32))
    me.materials.append(material("plug", np.tile(plain, (4, 4, 1)), None, 0.6))
    o = bpy.data.objects.new("plug", me)
    bpy.context.scene.collection.objects.link(o)
    attach(o, h.weights[used])
    add_morphs(o, at, {k: np.where(np.abs(d[used]) < 5e-5, 0, d[used]) for k, d in h.morphs.items()})
    print("PLUG", len(used), "v")

crop = crop_of(face, eyes)
colour, relief, _ = look_of(face, "head", crop, 512)
piece("eyes", face.name, eyes, material("eyes", colour, None, 0.08), crop, fine=False)

if (face.kind == "opacity").any():
    where = places[face.name][face.tris].mean(1)
    lashes = np.isin(face.island, [i for i, (k, lo, hi) in face.boxes.items() if k == "opacity" and (hi - lo).prod() < 0.012])
    hair = (face.kind == "opacity") & ~lashes
    # Two cards lie flat on the crown and only fray its outline. The fringe and ponytail are the ones that add hair.
    middle = {i: where[face.island == i] for i in np.unique(face.island[hair])}
    hair &= ~np.isin(face.island, [i for i, q in middle.items() if q[:, 1].min() > fit.eye_to[1] + 0.05 and q[:, 2].min() > fit.eye_to[2] - 0.05])
    sheet = look_of(face, "opacity", alpha=True, size=1024)
    # Thin strands are half transparent. Cut out at a threshold they would leave see-through stripes.
    sheet[0][..., 3] = np.clip(sheet[0][..., 3] * 2.2, 0, 1)
    hair_mat = material("hair", *sheet)
    # Loose strands lie just clear of the scalp and take its shading, so they read as one head of hair.
    at = places[face.name].copy()
    scalp = BVHTree.FromPolygons(at.tolist(), face.tris[head].tolist())
    own_normal = normals(at, face.tris[hair])
    for i in np.unique(face.tris[hair]):
        hit, n, _, dist = scalp.find_nearest(Vector(at[i]), 0.05)
        # The ponytail is already joined to its own core. Moving its strands would open a gap.
        if hit is None or at[i][1] > fit.eye_to[1] + 0.12:
            continue
        rise = (Vector(at[i]) - hit).dot(n)
        at[i] += np.array(n) * max(0, 0.003 - rise)
        t = float(smooth(1 - (dist - 0.01) / 0.04))
        own_normal[i] = own_normal[i] * (1 - t) + np.array(n) * t
    # Loose strands beside the ponytail would stick into the shoulders. Keep them close to it.
    side = (at[:, 1] > fit.eye_to[1] + 0.1) & (np.abs(at[:, 0]) > 0.028)
    at[side, 0] = np.sign(at[side, 0]) * (0.028 + (np.abs(at[side, 0]) - 0.028) * 0.35)
    crop = crop_of(face, core)
    piece("hair_core", face.name, core, material("hair_core", *look_of(face, "head", crop, 512)), crop)
    piece("hair", face.name, hair, hair_mat, co=at, normal=own_normal, fine=False)
    crop = crop_of(face, lashes)
    piece("lashes", face.name, lashes, material("lashes", *look_of(face, "opacity", crop, 512, alpha=True)), crop, extra={"blink": smile["AU_45_Blink"]}, fine=False)

for name, (source, tris, co) in parts.items():
    crop = crop_of(avatars[source], tris)
    shade = None
    if name == "base_top":
        # Where it is tucked, take the body's own direction, so pulling it inward cannot fold it out.
        _, first, weld = np.unique(co.round(5), axis=0, return_index=True, return_inverse=True)
        shade = normals(co[first], weld.ravel()[avatars[source].tris[tris]])[weld.ravel()]
        t = smooth((1.185 - co[:, 2]) / 0.06) * (np.abs(co[:, 0]) < 0.24)
        for i in np.nonzero(t > 0)[0]:
            shade[i] = shade[i] * (1 - t[i]) + np.array(fit.tree.find_nearest(Vector(co[i]))[1]) * t[i]
        shade /= np.maximum(np.linalg.norm(shade, axis=1, keepdims=True), 1e-9)
    piece(name, source, tris, material(name, *look_of(avatars[source], "body", crop, 1024, fix=even_tank if (sex, name) == ("f", "base_top") else None, shine=(0.8, 1.0) if name == "shoes" else (0.92, 0.7))), crop, co=co, normal=shade, fine=name != "shoes",
          flat=co[:, 2] > fit.dst["Neck"][2] - 0.07)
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
    export_skins=True, export_attributes=True, export_image_format="WEBP", export_image_quality=86, export_tangents=False,
)
# The movement test loads the skeleton from its own small file. Run tools/lab/rig.mts after this.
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
