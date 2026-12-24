# SPDX-License-Identifier: GPL-3.0-or-later
"""The five standard moves.

Like a vehicle crash test, every garment faces exactly the same movement, so ratings can be
compared. Moves are written as joint angles in degrees rather than motion capture for that reason.
"""
import math

import numpy as np
from mathutils import Matrix, Quaternion, Vector

FPS = 30
P = "mixamorig:"
# Degrees. Hanging arms pull the collarbones down with them. Left level, the shoulders look like balls.
COLLARBONE_DROP = 12
FULL_SHRUG = 24


def smooth(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * t * (t * (6 * t - 15) + 10)


def envelope(f, n, rise, fall):
    """0 at both ends, 1 through the hold, so each clip loops back to standing."""
    return smooth(f / rise) if f < n / 2 else smooth((n - 1 - f) / fall)


def periodic(points, harmonics=5):
    """Smooth closed curve through gait key points given as (phase, degrees)."""
    xs, ys = zip(*points)
    grid = np.linspace(0, 1, 64, endpoint=False)
    c = np.fft.rfft(np.interp(grid, xs + (1 + xs[0],), ys + (ys[0],)))
    c[harmonics + 1:] = 0

    def f(p):
        k = np.arange(len(c))
        s = np.exp(2j * math.pi * k * (p % 1.0))
        return float((c * s).real[0] + 2 * (c * s).real[1:].sum()) / 64

    return f


HIP = periodic([(0, 28), (0.12, 25), (0.3, 6), (0.5, -11), (0.6, -4), (0.75, 22), (0.87, 32)])
KNEE = periodic([(0, 4), (0.13, 16), (0.38, 4), (0.5, 12), (0.62, 40), (0.72, 60), (0.85, 32), (0.95, 5)])
ANKLE = periodic([(0, 0), (0.07, -5), (0.4, 9), (0.5, 4), (0.62, -17), (0.76, -2), (0.9, 2)])


def walk(f, n):
    p = f / 34.0
    s = math.sin(2 * math.pi * p)
    pose = dict(
        l_hip=HIP(p), l_knee=KNEE(p), l_ankle=ANKLE(p),
        r_hip=HIP(p + 0.5), r_knee=KNEE(p + 0.5), r_ankle=ANKLE(p + 0.5),
        l_arm=-20 * math.cos(2 * math.pi * p) + 2, r_arm=20 * math.cos(2 * math.pi * p) + 2,
        l_elbow=16 - 7 * math.cos(2 * math.pi * p), r_elbow=16 + 7 * math.cos(2 * math.pi * p),
        pelvis_turn=5 * math.cos(2 * math.pi * p), pelvis_list=3.5 * s,
        spine_turn=-9 * math.cos(2 * math.pi * p), spine_list=-3.5 * s,
        adduct=0.6, sway=0.018 * s, spine=2, plant="lowest",
    )
    return pose


def sit(f, n):
    k = envelope(f, n, 30, 30)
    # People lean forward to lower themselves, then sit back up.
    lean = math.sin(math.pi * k) * 28
    return dict(
        l_hip=88 * k, r_hip=88 * k, l_knee=90 * k, r_knee=90 * k, l_ankle=2 * k, r_ankle=2 * k,
        pelvis_tilt=lean * 0.6, spine=6 * k + lean * 0.4,
        # Filled in per body: the hands come to rest on the thighs.
        lap=k, l_elbow=16, r_elbow=16, plant="both",
    )


def reach(f, n):
    k = envelope(f, n, 26, 26)
    return dict(
        l_arm=150 * k, r_arm=150 * k, l_elbow=16 - 6 * k, r_elbow=16 - 6 * k,
        # The upper arm rolls outward as it rises, as a real one must to clear the shoulder.
        # Without it the skin turns nearly half a circle at the joint and pinches to a point.
        roll=100 * k,
        # Lifting the shoulders tips raised arms inward, so they open by as much and a little more.
        shrug=FULL_SHRUG * k, open=28 * k, spine=-9 * k, l_ankle=-14 * k, r_ankle=-14 * k, plant="lowest",
    )


def bend(f, n):
    k = envelope(f, n, 30, 30)
    return dict(
        pelvis_tilt=62 * k, spine=52 * k, neck=-14 * k,
        l_hip=66 * k, r_hip=66 * k, l_knee=10 * k, r_knee=10 * k, l_ankle=6 * k, r_ankle=6 * k,
        l_arm=104 * k, r_arm=104 * k, l_elbow=16 - 4 * k, r_elbow=16 - 4 * k, plant="both",
    )


def climb(f, n):
    k = envelope(f, n, 28, 28)
    return dict(
        # An ordinary stair, about 18 cm, taken with the usual knee lift.
        l_hip=64 * k, l_knee=80 * k, l_ankle=8 * k, r_hip=-4 * k, r_knee=6 * k, r_ankle=8 * k,
        pelvis_tilt=8 * k, spine=8 * k, l_arm=-12 * k, r_arm=20 * k,
        l_elbow=16 + 12 * k, r_elbow=16 + 22 * k, plant="right",
    )


MOVES = {"walk": (walk, 69), "sit": (sit, 90), "reach": (reach, 78), "bend": (bend, 88), "climb": (climb, 84)}


def rot(axis, degrees):
    return Matrix.Rotation(math.radians(degrees), 3, axis)


class Poser:
    """Turns joint angles into bone rotations. World axes: +X is the body's left, -Y is forward."""

    def __init__(self, rig):
        self.bones = rig.data.bones
        self.rest = {b.name: b.matrix_local.copy() for b in self.bones}
        self.order = [b.name for b in self.bones]
        self.parent = {b.name: b.parent.name if b.parent else None for b in self.bones}
        self.lower = {s: self._arm_lower(s) for s in ("Left", "Right")}
        self.stance = {s: self._leg_adduct(s) for s in ("Left", "Right")}
        self.curl = {s: self._curl_axis(s) for s in ("Left", "Right")}
        self.rest_elbow = {s: self._rest_elbow(s) for s in ("Left", "Right")}
        self.pronate = {s: self._pronation(s) for s in ("Left", "Right")}
        self.stand = self.solve(dict(plant="none"))[2]
        self.lap = self._hands_in_lap()

    def head(self, name):
        return self.rest[P + name].translation

    def _arm_lower(self, side):
        d = self.head(side + "ForeArm") - self.head(side + "Arm")
        sign = 1 if side == "Left" else -1
        out = math.degrees(math.atan2(abs(d.x), -d.z))
        # Arms hang a little clear of the ribs, or skin and cloth cut through each other.
        return sign * (out - 9)

    def _leg_adduct(self, side):
        d = self.head(side + "Foot") - self.head(side + "UpLeg")
        # Feet under the hips, as people stand, instead of the wide bind pose.
        return math.degrees(math.atan2(d.x, -d.z)) * 0.72

    def _curl_axis(self, side):
        along = (self.head(side + "HandMiddle2") - self.head(side + "HandMiddle1")).normalized()
        across = (self.head(side + "HandIndex1") - self.head(side + "HandPinky1")).normalized()
        return across if side == "Left" else -across, along

    def _rest_elbow(self, side):
        """The bind pose already has a bent elbow. Measure it so elbow angles are absolute."""
        low = rot("Y", self.lower[side])
        d = low @ (self.head(side + "Hand") - self.head(side + "ForeArm"))
        return math.degrees(math.atan2(-d.y, -d.z))

    def _pronation(self, side):
        """Twist that turns the palm toward the thigh when the arm hangs."""
        low = rot("Y", self.lower[side])
        sign = 1 if side == "Left" else -1
        across, along = self.curl[side]
        palm = low @ (along.cross(across))
        axis = (low @ along).normalized()
        want = Vector((-sign, 0.25, 0))
        want = (want - axis * want.dot(axis)).normalized()
        palm = (palm - axis * palm.dot(axis)).normalized()
        return math.degrees(math.atan2(axis.dot(palm.cross(want)), palm.dot(want))) * 0.8

    def _hands_in_lap(self):
        """Searches for the seated arm pose that rests a palm on the middle of the thigh."""
        base = dict(l_hip=88, l_knee=90, l_ankle=2, spine=6, plant="none")
        best = None
        for arm in range(-20, 44, 4):
            for elbow in range(24, 108, 5):
                for inward in range(0, 34, 4):
                    joints = self.solve(dict(base, l_arm=arm, l_elbow=elbow, l_in=inward))[2]
                    hip, knee = joints["LeftUpLeg"], joints["LeftLeg"]
                    target = hip.lerp(knee, 0.72) + Vector((0.015, 0, 0.108))
                    miss = (joints["LeftHandMiddle1"] - target).length + abs(joints["LeftHand"].z - target.z - 0.015) * 0.6
                    if best is None or miss < best[0]:
                        best = (miss, dict(arm=arm, elbow=elbow, inward=inward))
        print("LAP", round(best[0] * 100, 1), "cm", best[1])
        return best[1]

    def rotations(self, a):
        g = lambda k: a.get(k, 0.0)
        out = {}
        out["Hips"] = rot("Z", g("pelvis_turn")) @ rot("Y", g("pelvis_list")) @ rot("X", g("pelvis_tilt"))
        for i, b in enumerate(("Spine", "Spine1", "Spine2")):
            out[b] = rot("Z", g("spine_turn") / 3) @ rot("Y", g("spine_list") / 3) @ rot("X", g("spine") / 3)
        out["Neck"] = rot("X", g("neck") / 2 - g("spine") * 0.12)
        out["Head"] = rot("X", g("neck") / 2 - g("spine") * 0.12)
        for side, s in (("Left", "l_"), ("Right", "r_")):
            sign = 1 if side == "Left" else -1
            # The pelvis carries the legs, so hip angles are measured from the pelvis.
            out[side + "UpLeg"] = rot("X", -g(s + "hip")) @ rot("Y", self.stance[side] + sign * g("adduct"))
            out[side + "Leg"] = rot("X", g(s + "knee"))
            out[side + "Foot"] = rot("X", -g(s + "ankle"))
            drop = COLLARBONE_DROP * (1 - min(1, abs(g("shrug")) / FULL_SHRUG))
            low = rot("Y", self.lower[side] - sign * g("open") - sign * drop)
            flex = g(s + "arm")
            out[side + "Shoulder"] = rot("Y", sign * (drop - g("shrug")))
            along_arm = self.head(side + "ForeArm") - self.head(side + "Arm")
            roll = Matrix.Rotation(math.radians(sign * g("roll")), 3, along_arm)
            out[side + "Arm"] = rot("Z", -sign * g(s + "in")) @ rot("X", -flex) @ low @ roll
            axis = low.inverted() @ Vector((1, 0, 0))
            curl, along = self.curl[side]
            turn = self.pronate[side] / 2 + sign * g("palm") / 2
            twist = Matrix.Rotation(math.radians(turn), 3, along)
            out[side + "ForeArm"] = Matrix.Rotation(math.radians(self.rest_elbow[side] - g(s + "elbow")), 3, axis) @ twist
            out[side + "Hand"] = twist
            for finger, amount in (("Index", 8), ("Middle", 11), ("Ring", 13), ("Pinky", 15)):
                for j in (1, 2, 3):
                    out[f"{side}Hand{finger}{j}"] = Matrix.Rotation(math.radians(-amount * (1 if j == 1 else 1.3)), 3, curl)
        return out

    def solve(self, a):
        """Returns per-bone basis matrices, the root offset, and world joint positions."""
        if a.get("lap"):
            k, lap = a["lap"], self.lap
            # The trunk leans while sitting down, so the shoulders undo that lean to keep the hands low.
            lean = a.get("pelvis_tilt", 0) + a.get("spine", 0) - 6 * k
            a = dict(a, palm=82 * k)
            for s in ("l_", "r_"):
                a[s + "arm"], a[s + "elbow"], a[s + "in"] = lap["arm"] * k + lean, 16 + (lap["elbow"] - 16) * k, lap["inward"] * k
        r = self.rotations(a)
        world, basis = {}, {}
        for n in self.order:
            rest = self.rest[n]
            m = r.get(n.replace(P, ""), Matrix.Identity(3)).to_4x4()
            rr = rest.to_3x3().to_4x4()
            basis[n] = rr.inverted() @ m @ rr
            par = self.parent[n]
            world[n] = (world[par] @ self.rest[par].inverted() @ rest if par else rest) @ basis[n]
        joints = {n.replace(P, ""): world[n].translation.copy() for n in self.order}
        plant = a.get("plant", "both")
        move = Vector((a.get("sway", 0.0), 0, 0))
        if plant != "none":
            feet = {"both": ("LeftFoot", "RightFoot"), "right": ("RightFoot",)}.get(plant)
            if feet:
                want = sum((self.stand[k] for k in feet), Vector()) / len(feet)
                have = sum((joints[k] for k in feet), Vector()) / len(feet)
                move += want - have
            else:
                low = min(min(joints[s + "ToeBase"].z - self.stand[s + "ToeBase"].z, joints[s + "Foot"].z - self.stand[s + "Foot"].z) for s in ("Left", "Right"))
                move.z -= low
        return basis, move, joints


def bake(rig, poser, name, fn, n):
    """Writes one action with a key on every frame, so no exporter interpolation can drift."""
    import bpy

    rig.animation_data_create()
    action = bpy.data.actions.new(name)
    rig.animation_data.action = action
    hips = P + "Hips"
    hips_rest = poser.rest[hips].to_3x3()
    last = {}
    for f in range(n):
        basis, move, _ = poser.solve(fn(f, n))
        for b, m in basis.items():
            pb = rig.pose.bones[b]
            pb.rotation_mode = "QUATERNION"
            q = m.to_quaternion()
            if b in last and last[b].dot(q) < 0:
                q.negate()
            last[b] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=f)
        pb = rig.pose.bones[hips]
        pb.location = hips_rest.inverted() @ move
        pb.keyframe_insert("location", frame=f)
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in bag.fcurves:
                    for key in curve.keyframe_points:
                        key.interpolation = "LINEAR"
    action.use_fake_user = True
    return action
