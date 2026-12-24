# SPDX-License-Identifier: GPL-3.0-or-later
"""Builds the neutral human for one sex: mesh, rig, tape-measure morphs and collision data.

Shared by build_body.py and build_garments.py. Blender space here is Z up, facing -Y, metres.
Every exported array is converted to glTF space (Y up, facing +Z).
"""
import glob
import json
import math
import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

from bl_ext.user_default.mpfb.services.humanservice import HumanService
from bl_ext.user_default.mpfb.services.locationservice import LocationService
from bl_ext.user_default.mpfb.services.targetservice import TargetService

PACKS = os.environ["PACKS"]
SYS = PACKS + "/makehuman_system_assets"
BODY_VERTS = 13380
TIGHTS = (15328, 18002)

LOOKS = {
    "f": dict(
        macro=dict(gender=0.0, age=0.5, muscle=0.55, weight=0.45, proportions=0.85, height=0.62, cupsize=0.45, firmness=0.6),
        race=dict(asian=0.45, caucasian=0.35, african=0.2),
        skin="young_asian_female", hair="hair/braid01", brows="eyebrow001", lashes="eyelashes02", shoes="clothes/shoes05",
    ),
    "m": dict(
        macro=dict(gender=1.0, age=0.5, muscle=0.62, weight=0.45, proportions=0.85, height=0.55, cupsize=0.5, firmness=0.5),
        race=dict(asian=0.35, caucasian=0.4, african=0.25),
        skin="young_asian_male", hair="hair/short04", brows="eyebrow009", lashes="eyelashes02", shoes="clothes/shoes04",
    ),
}

# Morph name -> MPFB target path. Each one mirrors a tape measurement a shopper can take.
MEASURES = {
    "bust": "torso/measure-bust-circ",
    "waist": "torso/measure-waist-circ",
    "hip": "torso/measure-hips-circ",
    "thigh": "legs/measure-thigh-circ",
    "upperarm": "arms/measure-upperarm-circ",
    "neck": "neck/measure-neck-circ",
}


def first(pattern):
    found = sorted(glob.glob(pattern))
    if not found:
        raise FileNotFoundError(pattern)
    return found[0]


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def shaped_coords(obj):
    """Vertex positions with every shape key applied, ignoring modifiers."""
    n = len(obj.data.vertices)
    keys = obj.data.shape_keys
    base = np.empty(n * 3, np.float64)
    if not keys:
        obj.data.vertices.foreach_get("co", base)
        return base.reshape(-1, 3)
    keys.reference_key.data.foreach_get("co", base)
    out = base.copy()
    buf = np.empty(n * 3, np.float64)
    for k in keys.key_blocks:
        if k == keys.reference_key or k.mute or k.value == 0:
            continue
        k.data.foreach_get("co", buf)
        out += k.value * (buf - base)
    return out.reshape(-1, 3)


def target_delta(obj, rel):
    path = os.path.join(LocationService.get_mpfb_data("targets"), rel + ".target.gz")
    key = TargetService.load_target(obj, path, weight=0.0, name="tmp-delta")
    n = len(obj.data.vertices)
    a, b = np.empty(n * 3), np.empty(n * 3)
    key.data.foreach_get("co", a)
    obj.data.shape_keys.reference_key.data.foreach_get("co", b)
    obj.shape_key_remove(key)
    return (a - b).reshape(-1, 3)


def macro_dict(look, **over):
    m = TargetService.get_default_macro_info_dict()
    m.update(look["macro"])
    m.update(over)
    m["race"] = dict(look["race"])
    return m


class Human:
    """Neutral coordinates, morph deltas, faces and bone weights as numpy arrays."""

    def __init__(self, sex):
        look = LOOKS[sex]
        self.sex, self.look = sex, look
        clear_scene()
        heavy = shaped_coords(HumanService.create_human(macro_detail_dict=macro_dict(look, weight=0.95), feet_on_ground=False))
        light = shaped_coords(HumanService.create_human(macro_detail_dict=macro_dict(look, weight=0.12), feet_on_ground=False))
        clear_scene()
        self.base = HumanService.create_human(macro_detail_dict=macro_dict(look), feet_on_ground=False)
        raw = shaped_coords(self.base)
        self.floor = raw[:BODY_VERTS, 2].min()
        self.co = raw - [0, 0, self.floor]
        # A resting face reads as stern in 3D, so lift the mouth corners a little.
        for unit, amount in (("mouth-corner-puller", 0.32), ("mouth-elevation", 0.12)):
            for folder in ("caucasian", "asian"):
                self.co += target_delta(self.base, f"expression/units/{folder}/{unit}") * amount / 2

        self.morphs = {}
        for name, rel in MEASURES.items():
            self.morphs[name + "_up"] = target_delta(self.base, rel + "-incr")
            self.morphs[name + "_down"] = target_delta(self.base, rel + "-decr")

        for name, other in (("heavier", heavy), ("lighter", light)):
            d = other - raw
            # Weight also changes standing height and the face. Keep the feet planted and leave
            # the head alone, so hair, eyes and brows still fit.
            d[:, 2] -= other[:BODY_VERTS, 2].min() - raw[:BODY_VERTS, 2].min()
            chin = self.joint("joint-neck")[2]
            fade = np.clip((chin + 0.03 - self.co[:, 2]) / 0.08, 0, 1)[:, None]
            self.morphs[name] = d * fade

        self.leg_joint = self.joint("joint-l-upper-leg")
        self.rig = HumanService.add_builtin_rig(self.base, "mixamo")
        self.rig.location = (0, 0, -self.floor)
        bpy.context.view_layer.update()
        self.bones = [b.name for b in self.rig.data.bones]
        # Read once: callers later move the rig's rest pose.
        self.heads = {b.name: np.array(b.head_local) - [0, 0, self.floor] for b in self.rig.data.bones}
        raw = self._weights(self.base)
        # Which part a vertex belongs to is read before softening, so tapes and seams stay put.
        self.strongest = raw.argmax(axis=1)
        self.weights = self._soften_shoulders(raw)
        self.faces = [tuple(p.vertices) for p in self.base.data.polygons]

    def joint(self, group):
        g = self.base.vertex_groups[group].index
        idx = [v.index for v in self.base.data.vertices if any(e.group == g for e in v.groups)]
        return self.co[idx].mean(axis=0)

    def _weights(self, obj):
        lookup = {obj.vertex_groups[b].index: i for i, b in enumerate(self.bones) if b in obj.vertex_groups}
        w = np.zeros((len(obj.data.vertices), len(self.bones)), np.float32)
        for v in obj.data.vertices:
            for e in v.groups:
                if e.group in lookup:
                    w[v.index, lookup[e.group]] = e.weight
        s = w.sum(axis=1, keepdims=True)
        return w / np.where(s > 0, s, 1)

    def _soften_shoulders(self, w, near=0.20, fade=0.06, blur=0.02):
        """Evens out the jump between arm and trunk weights, which creases the skin when arms move.

        Skin and collision mesh are averaged together, so both follow the bones in the same way.
        """
        out = w.copy()
        used = np.r_[0:BODY_VERTS, TIGHTS[0]:TIGHTS[1]]
        for side in ("Left", "Right"):
            d = np.linalg.norm(self.co[used] - self.bone_head(side + "Arm"), axis=1)
            source, target = used[d < near + 3 * blur], used[d < near]
            gap = np.linalg.norm(self.co[target][:, None] - self.co[source][None], axis=2)
            share = np.exp(-gap ** 2 / (2 * blur ** 2))
            mix = np.clip((near - d[d < near]) / fade, 0, 1)[:, None]
            out[target] = w[target] * (1 - mix) + (share / share.sum(axis=1, keepdims=True)) @ w[source] * mix
        return out

    def bone_head(self, name):
        return self.heads["mixamorig:" + name]

    def region(self, idx):
        """Coarse body part per vertex, taken from its strongest bone."""
        names = [b.replace("mixamorig:", "") for b in self.bones]
        part = []
        for b in names:
            if "Arm" in b or "Hand" in b:
                part.append(1 if b.startswith("Left") else 2)
            elif "Leg" in b or "Foot" in b or "Toe" in b:
                part.append(3 if b.startswith("Left") else 4)
            elif b in ("Head", "Neck"):
                part.append(5)
            else:
                part.append(0)
        return np.array(part)[self.strongest[idx]]


def to_gltf(a):
    a = np.asarray(a, np.float64)
    return np.stack([a[..., 0], a[..., 2], -a[..., 1]], axis=-1)


def top4(weights):
    order = np.argsort(-weights, axis=1)[:, :4]
    w = np.take_along_axis(weights, order, axis=1)
    w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
    return order.astype(int), w


def hull_perimeter(pts):
    """Tape-measure length: a tape bridges hollows, so use the convex hull."""
    p = sorted(map(tuple, np.round(pts, 6)))
    if len(p) < 3:
        return 0.0

    def half(points):
        out = []
        for q in points:
            while len(out) >= 2 and (out[-1][0] - out[-2][0]) * (q[1] - out[-2][1]) - (out[-1][1] - out[-2][1]) * (q[0] - out[-2][0]) <= 0:
                out.pop()
            out.append(q)
        return out

    h = half(p)[:-1] + half(p[::-1])[:-1]
    return sum(math.dist(h[i], h[(i + 1) % len(h)]) for i in range(len(h)))


def plane_basis(normal):
    n = Vector(normal).normalized()
    u = n.orthogonal().normalized()
    return np.array(n), np.array(u), np.array(n.cross(u))


def slice_edges(co, edges, origin, normal, keep):
    """Edges crossing a plane, as (a, b, t). keep is a boolean mask per vertex."""
    n = np.asarray(normal, float)
    d = (co - origin) @ n
    a, b = edges[:, 0], edges[:, 1]
    hit = (d[a] * d[b] < 0) & keep[a] & keep[b]
    a, b = a[hit], b[hit]
    return a, b, d[a] / (d[a] - d[b])


def girth(co, cut, normal):
    a, b, t = cut
    pts = co[a] + (co[b] - co[a]) * t[:, None]
    _, u, v = plane_basis(normal)
    return hull_perimeter(np.stack([pts @ u, pts @ v], axis=1))


def edges_of(faces):
    s = set()
    for f in faces:
        for i in range(len(f)):
            a, b = f[i], f[(i + 1) % len(f)]
            s.add((min(a, b), max(a, b)))
    return np.array(sorted(s))


def tape_lines(h, co, edges, region):
    """Finds where a tape measure would sit on the neutral body for each zone."""
    up = (0.0, 0.0, 1.0)
    crotch = h.leg_joint[2] - 0.075
    shoulder = h.bone_head("LeftArm")[2]
    trunk = (region == 0) | (region == 3) | (region == 4)

    def scan(lo, hi, mask, pick):
        best = None
        for z in np.arange(lo, hi, 0.005):
            cut = slice_edges(co, edges, np.array([0, 0, z]), up, mask)
            if len(cut[0]) < 8:
                continue
            g = girth(co, cut, up)
            if best is None or pick(g, best[0]):
                best = (g, z)
        return best[1]

    hip_z = scan(crotch + 0.01, crotch + 0.16, trunk, lambda g, b: g > b)
    waist_z = scan(hip_z + 0.12, shoulder - 0.24, trunk, lambda g, b: g < b)
    bust_z = scan(waist_z + 0.10, shoulder - 0.09, region == 0, lambda g, b: g > b)
    arm_a, arm_b = h.bone_head("LeftArm"), h.bone_head("LeftForeArm")
    arm_n = (arm_b - arm_a) / np.linalg.norm(arm_b - arm_a)
    neck_a, neck_b = h.bone_head("Neck"), h.bone_head("Head")
    neck_n = (neck_b - neck_a) / np.linalg.norm(neck_b - neck_a)
    lines = {
        "bust": ((0, 0, bust_z), up, region == 0),
        "waist": ((0, 0, waist_z), up, trunk),
        "hip": ((0, 0, hip_z), up, trunk),
        "thigh": ((0, 0, crotch - 0.05), up, region == 3),
        "upperarm": (tuple(arm_a + (arm_b - arm_a) * 0.45), tuple(arm_n), region == 1),
        "neck": (tuple(neck_a + (neck_b - neck_a) * 0.35), tuple(neck_n), (region == 5) | (region == 0)),
    }
    out = {}
    for zone, (origin, normal, keep) in lines.items():
        cut = slice_edges(co, edges, np.array(origin), normal, keep)
        out[zone] = dict(origin=np.array(origin), normal=np.array(normal), cut=cut, girth=girth(co, cut, normal))
    return out


def rounded(a, digits=5):
    return np.round(np.asarray(a, float).ravel(), digits).tolist()


def write_json(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w") as f:
        json.dump(data, f, separators=(",", ":"))
    print("WROTE", path, os.path.getsize(path) // 1024, "KB")


__all__ = [n for n in dir() if not n.startswith("__")]
