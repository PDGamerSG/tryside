# SPDX-License-Identifier: GPL-3.0-or-later
"""Fits studio-made game characters onto the measuring body.

The MakeHuman body stays the one that is measured, simulated and collided with. What people see
comes from Microsoft Rocketbox (MIT): scanned-looking faces, painted skin with matching relief and
shine, hair cards, and real clothes. Each character is warped so its joints and its skin surface
land on the measuring body, then takes over that body's bones, weights and tape-measure morphs.
"""
import glob
import os

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree

from tryside_body import BODY_VERTS

SOURCE = os.environ["ROCKETBOX"]
P = "mixamorig:"

FINGERS = {"0": "Thumb", "1": "Index", "2": "Middle", "3": "Ring", "4": "Pinky"}
BONES = {"Pelvis": "Hips", "Spine": "Spine", "Spine1": "Spine1", "Spine2": "Spine2", "Neck": "Neck", "Head": "Head"}
for s, side in (("L", "Left"), ("R", "Right")):
    for a, b in (("Clavicle", "Shoulder"), ("UpperArm", "Arm"), ("Forearm", "ForeArm"), ("Hand", "Hand"),
                 ("Thigh", "UpLeg"), ("Calf", "Leg"), ("Foot", "Foot"), ("Toe0", "ToeBase")):
        BONES[f"{s} {a}"] = side + b
    for f, name in FINGERS.items():
        for j, tail in enumerate(("", "1", "2")):
            BONES[f"{s} Finger{f}{tail}"] = f"{side}Hand{name}{j + 1}"

# Where a limb bone points, for lining the two skeletons up.
NEXT = {}
for side in ("Left", "Right"):
    NEXT.update({side + "Shoulder": side + "Arm", side + "Arm": side + "ForeArm", side + "ForeArm": side + "Hand",
                 side + "Hand": side + "HandMiddle1", side + "UpLeg": side + "Leg", side + "Leg": side + "Foot", side + "Foot": side + "ToeBase"})
    for name in FINGERS.values():
        NEXT[f"{side}Hand{name}1"] = f"{side}Hand{name}2"
        NEXT[f"{side}Hand{name}2"] = f"{side}Hand{name}3"
TORSO = ("Hips", "Spine", "Spine1", "Spine2")


def smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


class Avatar:
    """One source character as plain arrays, in metres, Z up, facing -Y."""

    def __init__(self, name):
        self.name, self.folder = name, f"{SOURCE}/{name}"
        before = set(bpy.data.objects)
        bpy.ops.import_scene.fbx(filepath=f"{self.folder}/{name}_facial.fbx", use_anim=False)
        new = [o for o in bpy.data.objects if o not in before]
        obj = next(o for o in new if o.type == "MESH")
        rig = next(o for o in new if o.type == "ARMATURE")
        bpy.context.view_layer.update()
        me, n = obj.data, len(obj.data.vertices)
        m = np.array(obj.matrix_world)
        place = lambda a: a.reshape(-1, 3) @ m[:3, :3].T + m[:3, 3]
        co = np.empty(n * 3)
        me.vertices.foreach_get("co", co)
        self.co = place(co)
        self.tris = np.array([p.vertices[:] for p in me.polygons])
        uv = np.empty(len(me.loops) * 2)
        me.uv_layers[0].data.foreach_get("uv", uv)
        self.uv = uv.reshape(-1, 3, 2)
        kinds = [k.name.split("_")[-1].split(".")[0] for k in me.materials]
        self.kind = np.array([kinds[p.material_index] for p in me.polygons])
        self.joints = {}
        for b in rig.data.bones:
            short = b.name.replace("Bip01 ", "")
            if short in BONES:
                self.joints[BONES[short]] = np.array(rig.matrix_world @ b.head_local)
            elif short in ("LEye", "REye"):
                self.joints[short] = np.array(rig.matrix_world @ b.head_local)
        self.names = list(BONES.values())
        group = {}
        for g in obj.vertex_groups:
            b = rig.data.bones.get(g.name)
            while b and b.name.replace("Bip01 ", "") not in BONES:
                b = b.parent
            if b:
                group[g.index] = self.names.index(BONES[b.name.replace("Bip01 ", "")])
        self.weights = np.zeros((n, len(self.names)))
        for v in me.vertices:
            for e in v.groups:
                if e.group in group:
                    self.weights[v.index, group[e.group]] += e.weight
        self.weights /= np.maximum(self.weights.sum(1, keepdims=True), 1e-9)
        self.keys = {}
        if me.shape_keys:
            for k in ("AU_45_Blink", "AK_44_MouthSmileLeft", "AK_45_MouthSmileRight", "AK_19_EyeSquintLeft", "AK_20_EyeSquintRight"):
                a = np.empty(n * 3)
                me.shape_keys.key_blocks[k].data.foreach_get("co", a)
                self.keys[k] = place(a) - self.co
        self.island, self.boxes = self._islands()
        for o in new:
            bpy.data.objects.remove(o, do_unlink=True)

    def _islands(self):
        """Labels each triangle with its patch of the texture, which is how clothes and skin come apart."""
        at = np.concatenate([self.co[self.tris].round(5), self.uv.round(5)], 2).reshape(-1, 5)
        at = np.concatenate([at, np.repeat(np.unique(self.kind, return_inverse=True)[1], 3)[:, None]], 1)
        _, corner = np.unique(at, axis=0, return_inverse=True)
        corner = corner.reshape(-1, 3)
        label = np.arange(corner.max() + 1)
        while True:
            low = label[corner].min(1)
            new = label.copy()
            np.minimum.at(new, corner.ravel(), np.repeat(low, 3))
            new = new[new]
            if (new == label).all():
                break
            label = new
        tri = label[corner[:, 0]]
        boxes = {i: (self.kind[tri == i][0], self.uv[tri == i].reshape(-1, 2).min(0), self.uv[tri == i].reshape(-1, 2).max(0)) for i in np.unique(tri)}
        return tri, boxes

    def patch(self, kind, *boxes):
        """Triangles whose texture patch lies inside any of the given (u0, v0, u1, v1) boxes."""
        ok = [i for i, (k, lo, hi) in self.boxes.items() if k == kind and any(
            lo[0] >= b[0] - 0.006 and lo[1] >= b[1] - 0.006 and hi[0] <= b[2] + 0.006 and hi[1] <= b[3] + 0.006 for b in boxes)]
        out = np.isin(self.island, ok)
        if not out.any():
            raise ValueError(f"{self.name}: nothing in {kind} {boxes}")
        return out

    def image(self, kind, layer):
        """Pixels as float rows from the bottom up."""
        img = bpy.data.images.load(sorted(glob.glob(f"{self.folder}/*_{kind}_{layer}.tga"))[0])
        w, h = img.size
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        bpy.data.images.remove(img)
        return px.reshape(h, w, 4)


def basis(d, up):
    d = d / np.linalg.norm(d)
    u = up - d * (up @ d)
    u /= np.linalg.norm(u)
    return np.stack([d, u, np.cross(d, u)], 1)


class Fit:
    """Maps a Rocketbox bind pose onto the measuring body `h`."""

    def __init__(self, h, reference):
        self.h, self.ref = h, reference
        src = reference.joints
        dst = {b.replace(P, ""): c for b, c in h.heads.items()}
        self.src, self.dst = src, dst
        eyes = (h.joint("joint-l-eye") + h.joint("joint-r-eye")) / 2
        self.eye_from, self.eye_to = (src["LEye"] + src["REye"]) / 2, eyes
        self.size = eyes[2] / self.eye_from[2]
        self.body = h.co[:BODY_VERTS]
        faces = [f for f in h.faces if all(v < BODY_VERTS for v in f)]
        self.tree = BVHTree.FromPolygons(self.body.tolist(), faces)
        tri = np.array([t for f in faces for t in ((f[0], f[1], f[2]), (f[0], f[2], f[-1]))])
        self.facing = normals(self.body, tri)
        self.points = KDTree(BODY_VERTS)
        used = np.unique([v for f in faces for v in f])
        for i in used:
            self.points.insert(self.body[i], int(i))
        self.points.balance()
        self._field()

    def _torso(self, x):
        """Piecewise stretch between hip joints, shoulder joints and the base of the neck."""
        s, d = self.src, self.dst
        levels = [(0.0, 0.0, 1.0, 0.0)]
        for a in ("LeftUpLeg", "LeftArm"):
            levels.append((s[a][2], d[a][2], d[a][0] / s[a][0], d[a][1] - s[a][1] * self.size))
        zs, zd, wide, deep = map(np.array, zip(*levels[1:]))
        slope = (zd[1] - zd[0]) / (zs[1] - zs[0])
        z = zd[0] + (x[:, 2] - zs[0]) * slope
        t = np.clip((x[:, 2] - zs[0]) / (zs[1] - zs[0]), 0, 1)
        return np.stack([x[:, 0] * (wide[0] + (wide[1] - wide[0]) * t), x[:, 1] * self.size + deep[0] + (deep[1] - deep[0]) * t, z], 1)

    def _head(self, x):
        return (x - self.eye_from) * self.size + self.eye_to

    def pose(self, a):
        """Joint-to-joint alignment, blended by the character's own weights."""
        out, up = np.zeros_like(a.co), np.array([0.0, -1.0, 0.0])
        for i, name in enumerate(a.names):
            w = a.weights[:, i:i + 1]
            hit = w[:, 0] > 0
            if not hit.any():
                continue
            x = a.co[hit]
            if name in TORSO:
                y = self._torso(x)
            elif name == "Head":
                y = self._head(x)
            elif name == "Neck":
                low, high = self.src["Neck"][2] - 0.03, self.src["Head"][2]
                t = smooth((x[:, 2] - low) / (high - low))[:, None]
                y = self._torso(x) * (1 - t) + self._head(x) * t
            elif "Foot" in name or "Toe" in name:
                # Feet stand flat on the floor in both poses, so only turn them, never tilt them.
                side = "Left" if name.startswith("Left") else "Right"
                s0, d0 = self.src[side + "Foot"], self.dst[side + "Foot"]
                a0, a1 = self.src[side + "ToeBase"] - s0, self.dst[side + "ToeBase"] - d0
                turn = np.arctan2(a1[1], a1[0]) - np.arctan2(a0[1], a0[0])
                cs, sn = np.cos(turn) * self.size, np.sin(turn) * self.size
                r = x - s0
                y = np.stack([d0[0] + cs * r[:, 0] - sn * r[:, 1], d0[1] + sn * r[:, 0] + cs * r[:, 1], x[:, 2] * self.size], 1)
            else:
                bone = name if name in NEXT else name[:-1] + "2"
                s0, s1, d0, d1 = self.src[bone], self.src[NEXT[bone]], self.dst[bone], self.dst[NEXT[bone]]
                long = np.linalg.norm(d1 - d0) / np.linalg.norm(s1 - s0)
                hand = self._hand(name)
                turn_from, turn_to = basis(s1 - s0, up), basis(d1 - d0, up)
                if hand:
                    turn_from, turn_to = basis(s1 - s0, hand[0]), basis(d1 - d0, hand[1])
                wide = self.size if not hand else hand[2]
                y = (((x - s0) @ turn_from) * [long, wide, wide]) @ turn_to.T + d0
            out[hit] += y * w[hit]
        return out

    def _hand(self, name):
        if "Hand" not in name:
            return None
        side = "Left" if name.startswith("Left") else "Right"
        across = lambda j: j[side + "HandPinky1"] - j[side + "HandIndex1"]
        return across(self.src), across(self.dst), np.linalg.norm(across(self.dst)) / np.linalg.norm(across(self.src))

    def limits(self, co, head=True):
        """1 where skin must lie on the measuring body, 0 on head, hands and feet, which keep their own shape."""
        d = self.dst
        m = smooth((d["Neck"][2] + 0.045 - co[:, 2]) / 0.05)
        m = np.where((np.abs(co[:, 0]) > 0.2) | (not head), 1, m)
        for side in ("Left", "Right"):
            e, w = d[side + "ForeArm"], d[side + "Hand"]
            axis = (w - e) / np.linalg.norm(w - e)
            mine = co[:, 0] * w[0] > 0
            far = np.abs(co[:, 0]) > abs(e[0]) - 0.02
            m = np.where(mine & far, np.minimum(m, smooth(((w - co) @ axis - 0.0) / 0.07)), m)
        return np.minimum(m, smooth((co[:, 2] - d["LeftFoot"][2] - 0.005) / 0.06))

    def _field(self):
        """How far each part of the posed reference skin must move to reach the measuring body."""
        a = self.ref
        _, first, weld = np.unique(a.co.round(5), axis=0, return_index=True, return_inverse=True)
        weld = weld.ravel()
        keep = np.isin(a.island, [i for i, b in a.boxes.items() if self.skin_patch(b)])
        tris = weld[a.tris[keep]]
        co = self.pose(a)[first]
        used = np.unique(tris)
        e = np.unique(np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1), axis=0)
        e = np.concatenate([e, e[:, ::-1]])
        count = np.maximum(np.bincount(e[:, 0], minlength=len(co)), 1)[:, None]

        def relax(d, rounds):
            for _ in range(rounds):
                s = np.zeros_like(d)
                np.add.at(s, e[:, 0], d[e[:, 1]])
                d = d * 0.4 + s / count * 0.6
            return d

        start = co.copy()
        for rounds in (14, 6, 2):
            normal = normals(co, tris)
            d = np.zeros_like(co)
            for v in used:
                d[v] = self._reach(co[v], normal[v])
            co = co + relax(d * self.limits(co)[:, None], rounds)
        miss = [abs(self.tree.find_nearest(co[v])[3]) for v in used if self.limits(co[v:v + 1])[0] > 0.99]
        print(f"FIT {a.name} size {self.size:.3f} mean {np.mean(miss) * 1000:.1f} mm, 95% {np.percentile(miss, 95) * 1000:.1f} mm")
        self.posed_tree = KDTree(len(used))
        for v in used:
            self.posed_tree.insert(start[v], int(v))
        self.posed_tree.balance()
        self.move = co - start

    def skin_patch(self, box):
        kind, lo, hi = box
        if kind == "head":
            return hi[0] - lo[0] > 0.7
        return not (0.3 < (lo[0] + hi[0]) / 2 < 0.7 and hi[1] < 0.25 and self.ref.name.startswith("Sports_Female"))

    def _reach(self, p, n):
        best = None
        for sign in (1, -1):
            hit, normal, _, dist = self.tree.ray_cast(Vector(p), Vector(n * sign), 0.07)
            if hit and normal.dot(Vector(n)) > 0.3 and (best is None or dist < best[0]):
                best = (dist, np.array(hit) - p)
        if best:
            return best[1]
        hit, _, _, dist = self.tree.find_nearest(Vector(p))
        return np.array(hit) - p

    def apply(self, a):
        """Final position of every vertex of a character that shares the reference's skeleton."""
        co = self.pose(a)
        out = co.copy()
        for i, c in enumerate(co):
            near = self.posed_tree.find_n(c, 5)
            w = np.array([1 / max(q[2], 1e-4) ** 2 for q in near])
            out[i] += (self.move[[q[1] for q in near]] * w[:, None]).sum(0) / w.sum()
        return out

    def lift(self, co, gap):
        """Keeps clothes at least `gap` off the measuring body, so coarse triangles never cut into skin."""
        out, m = co.copy(), self.limits(co)
        for i, c in enumerate(co):
            hit, normal, _, _ = self.tree.find_nearest(Vector(c))
            away = (Vector(c) - hit).dot(normal)
            if away < gap:
                out[i] += np.array(normal) * (gap - away) * m[i]
        return out

    def follow(self, a, co):
        """Weights and morphs. The trunk and limbs copy the measuring body, hands and head keep their own."""
        idx = np.empty((len(co), 4), int)
        w = np.empty((len(co), 4))
        _, first, weld = np.unique(co.round(5), axis=0, return_index=True, return_inverse=True)
        weld = weld.ravel()
        facing = normals(co[first], weld[a.tris])[weld]
        for i, c in enumerate(co):
            near = self.points.find_n(c, 16)
            # In the armpit the arm and the ribs almost touch. Only copy from skin that faces the same way.
            same = [q for q in near if self.facing[q[1]] @ facing[i] > 0.35]
            near = (same + [q for q in near if q not in same])[:4] if len(same) < 4 else same[:4]
            idx[i], w[i] = [q[1] for q in near], [1 / max(q[2], 1e-4) for q in near]
        w /= w.sum(1, keepdims=True)
        own = np.zeros((len(co), len(self.h.bones)))
        for i, name in enumerate(a.names):
            own[:, self.h.bones.index(P + name)] += a.weights[:, i]
        # Skin, clothes and hidden layers all read the measuring body here, exactly as the simulated cloth
        # does, so none of them can drift through another. Only hands and feet keep their own weights.
        m = self.limits(co, head=False)[:, None]
        weights = (self.h.weights[idx] * w[..., None]).sum(1) * m + own * (1 - m)
        return weights, {k: (d[idx] * w[..., None]).sum(1) for k, d in self.h.morphs.items()}


def normals(co, tris):
    f = np.cross(co[tris[:, 1]] - co[tris[:, 0]], co[tris[:, 2]] - co[tris[:, 0]])
    n = np.zeros_like(co)
    for k in range(3):
        np.add.at(n, tris[:, k], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


def covered(co, normal, tris, cloth, cloth_tris):
    """Which vertices sit under a garment, leaving a margin of one triangle inside its edges."""
    tree = BVHTree.FromPolygons(cloth.tolist(), cloth_tris.tolist())
    over = lambda at, n: np.array([tree.ray_cast(Vector(c - m * 0.02), Vector(m), 0.1)[0] is not None for c, m in zip(at, n)])
    middle = normal[tris].mean(1)
    middle /= np.maximum(np.linalg.norm(middle, axis=1, keepdims=True), 1e-9)
    whole = over(co, normal)[tris].all(1) & over(co[tris].mean(1), middle)
    out = np.ones(len(co), bool)
    out[tris[~whole]] = False
    return out


def refine(tris, uv, co, normal, layers, flat=None):
    """Splits every triangle in four and rounds the new points outward (Phong tessellation).

    Source characters are built light. This keeps their exact shape at every original point and only
    takes the corners off outlines. Points marked `flat` have another layer just above them and stay put.
    `layers` are per-vertex arrays that get averaged along edges.
    """
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    e, slot = np.unique(e, axis=0, return_inverse=True)
    ab, bc, ca = slot.reshape(3, -1) + len(co)
    a, b, c = tris.T
    new = np.concatenate([np.stack(t, 1) for t in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
    ua, ub, uc = uv[:, 0], uv[:, 1], uv[:, 2]
    uab, ubc, uca = (ua + ub) / 2, (ub + uc) / 2, (uc + ua) / 2
    uvs = np.concatenate([np.stack(t, 1) for t in ((ua, uab, uca), (uab, ub, ubc), (uca, ubc, uc), (uab, ubc, uca))])
    p, q = co[e[:, 0]], co[e[:, 1]]
    np_, nq = normal[e[:, 0]], normal[e[:, 1]]
    mid = (p + q) / 2
    drop = (((mid - p) * np_).sum(1, keepdims=True) * np_ + ((mid - q) * nq).sum(1, keepdims=True) * nq) / 2
    bulge = 0.6 if flat is None else 0.6 * ~(flat[e[:, 0]] | flat[e[:, 1]])[:, None]
    n = np_ + nq
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    grow = [np.concatenate([x, (x[e[:, 0]] + x[e[:, 1]]) / 2]) for x in layers]
    return new, uvs, np.concatenate([co, mid - bulge * drop]), np.concatenate([normal, n]), grow


def round_edges(co, tris, where, rounds=14):
    """Takes the corners off a garment's cut edges, which are coarse in the source. Only edges in `where` move."""
    e = np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), 1)
    e, times = np.unique(e, axis=0, return_counts=True)
    e = e[times == 1]
    e = np.concatenate([e, e[:, ::-1]])
    count = np.bincount(e[:, 0], minlength=len(co))
    move = (count == 2) & where
    out = co.copy()
    for _ in range(rounds):
        around = np.zeros_like(out)
        np.add.at(around, e[:, 0], out[e[:, 1]])
        out[move] += (around[move] / 2 - out[move]) * 0.5
    return out


def linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((np.maximum(c, 0) + 0.055) / 1.055) ** 2.4)


def seam_tint(face_at, face_colour, skin_at, skin_colour, co, reach=0.13):
    """Per-vertex colour factor that makes the body's skin meet the face's skin without a visible line."""
    want = KDTree(len(face_at))
    for i, c in enumerate(face_at):
        want.insert(c, i)
    want.balance()
    pairs = []
    for c, colour in zip(skin_at, skin_colour):
        _, i, dist = want.find(c)
        if dist < 0.025:
            pairs.append((c, np.log(np.maximum(face_colour[i], 1e-3) / np.maximum(colour, 1e-3))))
    at, ratio = np.array([q[0] for q in pairs]), np.array([q[1] for q in pairs])
    middle = np.median(ratio, 0)
    out = np.empty((len(co), 3))
    for i, c in enumerate(co):
        dist = np.linalg.norm(at - c, axis=1)
        w = 1 / (dist + 0.012) ** 3
        local = (ratio * w[:, None]).sum(0) / w.sum()
        out[i] = middle + (local - middle) * smooth(1 - dist.min() / reach)
    print("TINT", len(pairs), "pairs, overall", np.exp(middle).round(3))
    return np.exp(np.clip(out, -0.7, 0.7))


def bake_colour(co, uv, tris, layers, size=1024, far=0.005):
    """Paints colours found on nearby source surfaces onto a mesh with its own texture layout.

    `layers` are (corner points, corner colour lookup) pairs, best first. Places with no source skin
    within reach, and the texture's margins, are filled from their surroundings.
    """
    lo, hi = uv.reshape(-1, 2).min(0), uv.reshape(-1, 2).max(0)
    span = (hi - lo).max() * 1.02
    lo = (lo + hi) / 2 - span / 2
    px = (uv - lo) / span * size
    rows, cols, points = [], [], []
    for t, q in zip(tris, px):
        x0, y0 = np.maximum(np.floor(q.min(0)).astype(int) - 1, 0)
        x1, y1 = np.minimum(np.ceil(q.max(0)).astype(int) + 2, size)
        gx, gy = np.meshgrid(np.arange(x0, x1), np.arange(y0, y1))
        d = (q[1, 1] - q[2, 1]) * (q[0, 0] - q[2, 0]) + (q[2, 0] - q[1, 0]) * (q[0, 1] - q[2, 1])
        if abs(d) < 1e-9:
            continue
        a = ((q[1, 1] - q[2, 1]) * (gx + 0.5 - q[2, 0]) + (q[2, 0] - q[1, 0]) * (gy + 0.5 - q[2, 1])) / d
        b = ((q[2, 1] - q[0, 1]) * (gx + 0.5 - q[2, 0]) + (q[0, 0] - q[2, 0]) * (gy + 0.5 - q[2, 1])) / d
        inside = (a > -0.02) & (b > -0.02) & (a + b < 1.02)
        a, b = a[inside][:, None], b[inside][:, None]
        rows.append(gy[inside])
        cols.append(gx[inside])
        points.append(co[t[0]] * a + co[t[1]] * b + co[t[2]] * (1 - a - b))
    rows, cols, points = np.concatenate(rows), np.concatenate(cols), np.concatenate(points)
    colour, known = np.zeros((len(points), 3)), np.zeros(len(points), bool)
    for corners, lookup in layers:
        tree = BVHTree.FromPolygons(corners.reshape(-1, 3).tolist(), np.arange(len(corners) * 3).reshape(-1, 3).tolist())
        todo = np.nonzero(~known)[0]
        hits = [tree.find_nearest(Vector(points[i]), far) for i in todo]
        ok = np.array([q[0] is not None for q in hits])
        at = np.array([q[0] for q, k in zip(hits, ok) if k])
        tri = np.array([q[2] for q, k in zip(hits, ok) if k])
        p, q, r = corners[tri, 0], corners[tri, 1], corners[tri, 2]
        n = np.cross(q - p, r - p)
        area = np.maximum((n * n).sum(1), 1e-18)
        wa, wb = (np.cross(q - at, r - at) * n).sum(1) / area, (np.cross(r - at, p - at) * n).sum(1) / area
        colour[todo[ok]] = lookup(tri, np.stack([wa, wb, 1 - wa - wb], 1))
        known[todo[ok]] = True
    image, weight = np.zeros((size, size, 3)), np.zeros((size, size, 1))
    image[rows[known], cols[known]], weight[rows[known], cols[known]] = colour[known], 1
    print("BAKE", len(points), "texels,", f"{known.mean():.1%} from source skin")

    def spread(a, r):
        for axis in (0, 1):
            c = np.cumsum(np.concatenate([np.zeros_like(np.take(a, [0], axis)), np.repeat(np.take(a, [0], axis), r, axis), a, np.repeat(np.take(a, [-1], axis), r, axis)], axis), axis)
            k = 2 * r + 1
            a = (np.take(c, range(k, c.shape[axis]), axis) - np.take(c, range(0, c.shape[axis] - k), axis)) / k
        return a

    # Widening blurs: each pixel takes the sharpest one that has any skin in it.
    filled, have = image * weight, weight[..., 0] > 0
    for r in (3, 8, 20, 60, 200):
        w = spread(spread(weight, r), r)
        near = spread(spread(image * weight, r), r) / np.maximum(w, 1e-6)
        fresh = ~have & (w[..., 0] > 1e-3)
        filled[fresh] = near[fresh]
        have |= fresh
    return spread(filled, 2), lo, span
