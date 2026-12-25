"""blender -b -P tools/blender/flat_lay.py -- <dir from lay.mts> <out dir> [ids]

Lays each garment flat on a pale table and photographs it from above, as a shop would. The body it was modelled on is
pressed out: the two layers lie on each other, the sides run in clean lines, and only small creases are kept.
"""
import json, math, os, sys
import bpy
import numpy as np
from mathutils.bvhtree import BVHTree
from mathutils import Vector

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
only = (sys.argv[sys.argv.index("--") + 1:] + [""])[2]
only = only.split(",") if only else [f[:-5] for f in sorted(os.listdir(src)) if f.endswith(".json")]
SAMPLES = int(os.environ.get("SAMPLES", "96"))
SIZE = int(os.environ.get("SIZE", "100"))


def spread(v, a, b, deg, rounds, w=0.6, pin=None):
    """Laplacian smoothing over mesh edges."""
    v = v.copy()
    for _ in range(rounds):
        s = np.zeros_like(v)
        np.add.at(s, a, v[b]); np.add.at(s, b, v[a])
        m = s / (deg[:, None] if v.ndim > 1 else deg)
        n = v + w * (m - v)
        if pin is not None: n[pin] = v[pin]
        v = n
    return v


def loops_of(tris):
    seen = {}
    for t in tris:
        for i in range(3):
            e = (int(t[i]), int(t[(i + 1) % 3])); k = (min(e), max(e)); seen[k] = seen.get(k, 0) + 1
    near = {}
    for (i, j), c in seen.items():
        if c == 1: near.setdefault(i, []).append(j); near.setdefault(j, []).append(i)
    done, res = set(), []
    for s in near:
        if s in done: continue
        loop, cur = [s], s; done.add(s)
        while True:
            nx = [k for k in near[cur] if k not in done]
            if not nx: break
            cur = nx[0]; done.add(cur); loop.append(cur)
        if len(loop) > 12: res.append(loop)
    return np.array(list(seen)), res


def lay(g):
    p = np.array(g["points"]).reshape(-1, 3); at = np.array(g["at"]); idx = np.array(g["index"]).reshape(-1, 3)
    tris = at[idx]; uv = np.array(g["uv"]).reshape(-1, 2)
    ok = (tris[:, 0] != tris[:, 1]) & (tris[:, 1] != tris[:, 2]) & (tris[:, 0] != tris[:, 2])
    tris, idx = tris[ok], idx[ok]
    edges, loops = loops_of(tris)
    a, b = edges[:, 0], edges[:, 1]
    deg = np.maximum(1, np.bincount(np.r_[a, b], minlength=len(p)))
    # Openings run in clean curves.
    for l in loops:
        q = p[l].copy()
        n = len(l); soft = q.copy()
        for _ in range(30 if n > 60 else 8): soft = 0.5 * soft + 0.25 * (np.roll(soft, 1, 0) + np.roll(soft, -1, 0))
        move = np.zeros_like(p); mask = np.zeros(len(p)); move[l] = soft - q; mask[l] = 1
        near = spread(np.c_[move, mask], a, b, deg, 14, 0.8, pin=np.array(l))
        p = p + near[:, :3]
    print("LAY", g["id"], "points", len(p), "loops", [(len(l), round(float(p[l][:, 1].mean()), 2)) for l in loops], "x", p[:, 0].min().round(2), p[:, 0].max().round(2), "y", p[:, 1].min().round(2), p[:, 1].max().round(2))
    return p, tris, idx, uv, a, b, deg, loops


def press(g, p, tris, a, b, deg, loops):
    # Middle between the front and the back at every point, found by looking straight through.
    tree = BVHTree.FromPolygons([Vector(v) for v in p], [tuple(map(int, t)) for t in tris])
    mid, half = np.zeros(len(p)), np.zeros(len(p))
    for i, v in enumerate(p):
        f = tree.ray_cast(Vector((v[0], v[1], 2)), Vector((0, 0, -1)))[0]; k = tree.ray_cast(Vector((v[0], v[1], -2)), Vector((0, 0, 1)))[0]
        zf, zb = (f.z if f else v[2]), (k.z if k else v[2])
        mid[i], half[i] = (zf + zb) / 2, max(1e-4, (zf - zb) / 2)
    mid = spread(mid, a, b, deg, 40)
    z = p[:, 2] - mid
    soft = spread(z, a, b, deg, 60)
    fold = z - spread(z, a, b, deg, 25)
    return soft, fold


def width_line(g, p):
    """Moves the sides in or out so they run straight. Returns new x."""
    x, y = p[:, 0].copy(), p[:, 1]
    if g["kind"] == "trousers":
        lo, hi = y.min(), y.max(); crotch = None
        ys = np.linspace(lo + 0.004, hi - 0.004, 160); cen, wid = [], []
        for h in ys:
            r = np.abs(y - h) < 0.012; s = r & (x > 0.0)
            if not s.any(): cen.append(np.nan); wid.append(np.nan); continue
            l, u = x[s].min(), x[s].max(); cen.append(l); wid.append(u)
        inn, outr = np.array(cen), np.array(wid)
        legs = inn > 0.012
        top = ys[legs].max() - 0.03
        below = ys < top
        # A straight line, or for the skinny cut a gentle curve, from the fork to the hem.
        d = 2 if g["slim"] else 1
        # Flat cloth is wider than the leg was thick.
        fo = np.polyfit(ys[below], outr[below], d); fi = np.polyfit(ys[below], inn[below], d)
        blend = np.clip((top + 0.02 - y) / 0.16, 0, 1); blend = blend * blend * (3 - 2 * blend)
        s, m = np.sign(x), np.abs(x)
        o0, i0 = np.interp(y, ys, outr), np.interp(y, ys, inn)
        o1, i1 = np.polyval(fo, y), np.maximum(0.006, np.polyval(fi, y))
        if not g["slim"]:
            # A straight cut keeps the width of its knee down to the hem, or nearly.
            knee = lo + 0.62 * (top - lo); wide = (np.polyval(fo, knee) - np.polyval(fi, knee)) * 1.12
            share = np.clip((knee - y) / (knee - lo), 0, 1); w_ = (o1 - i1) * (1 - share) + share * wide * (0.94 if g["sex"] == "m" else 1.0)
            w_ = np.maximum(w_, np.where(y < knee, wide * 0.93, w_)); o1 = np.minimum((o1 + i1) / 2 + 0.004 + w_ / 2, outr[~np.isnan(outr)].max() * 0.99); i1 = np.maximum(0.006, o1 - w_)
        k = np.clip((m - i0) / np.maximum(1e-3, o0 - i0), -0.1, 1.1)
        return s * (m * (1 - blend) + (i1 + k * (o1 - i1)) * blend)
    return x


def torso(g, p, a, b):
    x, y = p[:, 0], p[:, 1]
    lo, hi = y.min(), y.max(); ys = np.linspace(lo + 0.01, hi - 0.01, 120); w, split = [], []
    for h in ys:
        m = np.sort(np.abs(x[np.abs(y - h) < 0.012])); gap = np.nonzero((np.diff(m) > 0.018) & (m[:-1] > (0.13 if g["sex"] == "m" else 0.1)))[0]
        w.append(m[gap[0]] if len(gap) else (m[-1] if len(m) else np.nan)); split.append(len(gap) > 0)
    w, split = np.array(w), np.array(split)
    # Where a row met no gap because a cuff or a slit was in the way, take the rows around it.
    if split.any():
        pit = ys[split].max(); body = np.median(w[split]); bad = (ys < pit) & (~split | (np.abs(w - body) > 0.06)) & (w > body + 0.08)
        w[bad] = np.interp(ys[bad], ys[~bad], w[~bad])
    return ys, w, split


def side_line(g, p, a, b):
    x, y = p[:, 0].copy(), p[:, 1]
    ys, w, split = torso(g, p, a, b)
    if g["kind"] == "dress":
        d = np.polyfit(ys, w, 5); t = np.polyval(d, ys)
        # A dress keeps its waist, softly.
        t = 0.5 * t + 0.5 * w; f = np.interp(y, ys, t) / np.interp(y, ys, w); return x * f
    pit = ys[split].max()
    below = ys < pit - 0.01
    line = np.polyfit(ys[below], w[below], 1); t = np.where(below, np.polyval(line, ys), w)
    k = np.clip((pit - ys) / 0.05, 0, 1); t = np.where(below, w + (t - w) * k, w)
    delta = np.interp(y, ys, t - w); body = np.interp(y, ys, w); body = np.where(y < pit, body, np.inf)
    m = np.abs(x); f = np.where(m <= body + 0.004, m / np.maximum(body, 1e-3), 1)
    print("  armpit", round(float(pit), 2), "largest change", np.round(np.abs(t - w).max(), 3))
    return x + np.sign(x) * delta * np.where(np.isfinite(body), f, 0)


def sleeves_down(g, p, a, b, deg):
    """Turns each sleeve about its shoulder, so a long shirt lies as it would on a table."""
    if g["kind"] != "shirt": return p
    p = p.copy(); ys, w, split = torso(g, p, a, b); pit = ys[split].max(); edge = np.interp(pit - 0.02, ys, w)
    for s in (1, -1):
        m = p[:, 0] * s; far = p[(m > edge + 0.12)]; tip = p[np.argmax(m)]
        hub = np.array([s * (edge - 0.012), pit + 0.075]); d = np.array([tip[0], tip[1]]) - hub; now = math.atan2(-d[1], d[0] * s)
        turn = math.radians(71) - now
        along = ((p[:, 0] - hub[0]) * s * math.cos(now) - (p[:, 1] - hub[1]) * math.sin(now))
        # Only the sleeve turns. The side of the body below the armpit stays.
        body = (m < np.interp(p[:, 1], ys, w) + 0.006) & (p[:, 1] < pit)
        k = np.where(body, 0, np.clip((along + 0.02) / 0.13, 0, 1)); k = k * k * (3 - 2 * k)
        k = spread(k, a, b, deg, 6, 0.5); an = -s * turn * k
        x, y = p[:, 0] - hub[0], p[:, 1] - hub[1]
        on = m > 0.02
        p[:, 0] = np.where(on, hub[0] + x * np.cos(an) - y * np.sin(an), p[:, 0]); p[:, 1] = np.where(on, hub[1] + x * np.sin(an) + y * np.cos(an), p[:, 1])
    return p


def hexcol(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


def wrinkles(g, p):
    """Long soft creases, as cloth has after folding."""
    rng = np.random.default_rng(sum(map(ord, g["id"]))); h = np.zeros(len(p)); x, y = p[:, 0], p[:, 1]
    for _ in range(34):
        c = np.array([rng.uniform(x.min(), x.max()), rng.uniform(y.min(), y.max())]); t = rng.normal(math.pi / 2, 0.55)
        u = (x - c[0]) * math.cos(t) + (y - c[1]) * math.sin(t); v = -(x - c[0]) * math.sin(t) + (y - c[1]) * math.cos(t)
        L, W = rng.uniform(0.05, 0.16), rng.uniform(0.006, 0.017)
        v = v + 0.25 * u * u / L * rng.choice([-1, 1])
        h += rng.uniform(0.0006, 0.0022) * np.exp(-(u / L) ** 2 - (v / W) ** 2)
    return h


def shoot(g):
    p, tris, idx, uv, a, b, deg, loops = lay(g)
    soft, fold = press(g, p, tris, a, b, deg, loops)
    p = p.copy()
    p[:, 0] = width_line(g, p) if g["kind"] == "trousers" else side_line(g, p, a, b)
    p = sleeves_down(g, p, a, b, deg)
    rim = np.unique(np.concatenate([np.array(l) for l in loops]))
    p[:, :2] = spread(p[:, :2], a, b, deg, 10, 0.5, pin=rim)
    front = soft > 0
    # Nothing hangs below a hem.
    for l in loops:
        h = p[l]
        if g["kind"] == "shirt" or len(l) < 60 or np.ptp(h[:, 1]) > 0.06 or h[:, 1].mean() > p[:, 1].mean(): continue
        near = (p[:, 0] > h[:, 0].min() - 0.002) & (p[:, 0] < h[:, 0].max() + 0.002) & (p[:, 1] < h[:, 1].mean() + 0.02)
        r = h[np.argsort(h[:, 0])]; line = np.convolve(np.pad(r[:, 1], 6, "edge"), np.ones(13) / 13, "valid")
        base = np.interp(p[near, 0], r[:, 0], line); up = np.maximum(0, p[near, 1] - base); p[near, 1] = base + up
        p[l, 1] = np.interp(p[l, 0], r[:, 0], line)
    amount = {"silk-satin": 0.7, "linen": 0.55, "cotton-poplin": 0.45}.get(g["fabric"], 0.35)
    z = 0.016 * np.tanh(soft / 0.05) + np.clip(fold, -0.006, 0.006) * amount * (0.5 if g["kind"] == "tee" and g["sex"] == "f" else 1)
    z += np.where(front, wrinkles(g, p) * {"silk-satin": 2.4, "linen": 1.5, "cotton-poplin": 1.1, "wool-suiting": 0.6}.get(g["fabric"], 0.9), 0)
    # The raw edge is turned in, so it must lie under the fold and not show through it.
    low = [l for l in loops if p[l][:, 1].mean() < p[:, 1].mean() + 0.1]
    if g["kind"] != "shirt" and low:
        r = np.zeros(len(p)); r[np.concatenate([np.array(l) for l in low])] = 1
        z = z * (1 - 0.45 * np.minimum(1, spread(r, a, b, deg, 2, 0.6) * 2.5)) - np.where(front, 0.0012, -0.0012) * r
    q = np.c_[p[:, 0], p[:, 1], z]
    q[:, 2] -= q[:, 2].min() - 0.0015

    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    me = bpy.data.meshes.new("g"); me.from_pydata(q.tolist(), [], tris.tolist())
    layer = me.uv_layers.new(name="uv"); layer.data.foreach_set("uv", uv[idx.reshape(-1)].astype(np.float32).ravel())
    # Distance to the top opening and to the other edges, for stitching.
    order = sorted(loops, key=lambda l: -p[l][:, 1].mean())
    from mathutils.kdtree import KDTree
    def far(ls):
        pts = []
        for l in ls:
            r = q[l]; nx = np.roll(r, -1, 0)
            for s in np.linspace(0, 1, 5)[:-1]: pts.append(r * (1 - s) + nx * s)
        if not pts: return np.full(len(q), 0.1)
        pts = np.concatenate(pts); t = KDTree(len(pts))
        for i, v in enumerate(pts): t.insert(v, i)
        t.balance(); return np.array([min(0.1, t.find(v)[2]) for v in q])
    for name, d in (("top", far(order[:1])), ("rest", far(order[1:]))):
        me.attributes.new(name, "FLOAT", "POINT").data.foreach_set("value", d.astype(np.float32))
    me.update(); ob = bpy.data.objects.new("g", me); sc.collection.objects.link(ob)
    for f in me.polygons: f.use_smooth = True
    sub = ob.modifiers.new("s", "SUBSURF"); sub.levels = sub.render_levels = 1
    th = ob.modifiers.new("t", "SOLIDIFY"); th.thickness = 0.0012; th.offset = 0

    m = bpy.data.materials.new("m"); m.use_nodes = True; nt = m.node_tree; N, L = nt.nodes, nt.links; bs = N["Principled BSDF"]; me.materials.append(m)
    col = N.new("ShaderNodeRGB"); col.outputs[0].default_value = hexcol(g["tint"]); base = col.outputs[0]
    if g["color"]:
        im = N.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(g["color"]); base = im.outputs[0]
    def math_(op, x, y=None):
        n = N.new("ShaderNodeMath"); n.operation = op
        for i, v in enumerate((x, y)):
            if v is None: continue
            if isinstance(v, (int, float)): n.inputs[i].default_value = v
            else: L.new(v, n.inputs[i])
        return n.outputs[0]
    shade = None
    if g["wear"] in ("tee-f", "tee-m", "trouser-m", "dress-f"):
        def line(attr, d, w, dark):
            at_ = N.new("ShaderNodeAttribute"); at_.attribute_name = attr
            near = math_("LESS_THAN", math_("ABSOLUTE", math_("SUBTRACT", at_.outputs["Fac"], d)), w)
            return math_("SUBTRACT", 1.0, math_("MULTIPLY", near, dark))
        rows = {"tee": [("top", 0.019, 0.0007, 0.35), ("top", 0.0235, 0.0004, 0.2), ("rest", 0.019, 0.0004, 0.2), ("rest", 0.0225, 0.0004, 0.2)], "trousers": [("top", 0.036, 0.0007, 0.4)], "dress": [("top", 0.007, 0.0004, 0.25), ("rest", 0.009, 0.0004, 0.2)]}[g["kind"]]
        for r in rows: s = line(*r); shade = s if shade is None else math_("MULTIPLY", shade, s)
    if shade is not None:
        mx = N.new("ShaderNodeMix"); mx.data_type = "RGBA"; mx.blend_type = "MULTIPLY"; mx.inputs["Factor"].default_value = 1
        L.new(base, mx.inputs[6]); L.new(shade, mx.inputs[7]); base = mx.outputs[2]
    L.new(base, bs.inputs["Base Color"])
    satin = g["fabric"] == "silk-satin"
    bs.inputs["Roughness"].default_value = 0.38 if satin else 0.92; bs.inputs["Specular IOR Level"].default_value = 0.35 if satin else 0.12
    bs.inputs["Sheen Weight"].default_value = 0 if satin else 0.04
    # Weave
    tc = N.new("ShaderNodeTexCoord"); nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 900; L.new(tc.outputs["Object"], nz.inputs["Vector"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.04 if satin else 0.22; bp.inputs["Distance"].default_value = 0.0006; L.new(nz.outputs[0], bp.inputs["Height"])
    if g["relief"]:
        ri = N.new("ShaderNodeTexImage"); ri.image = bpy.data.images.load(g["relief"]); ri.image.colorspace_settings.name = "Non-Color"
        nm = N.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = 0.12 if g["wear"] == "tee-f" else 0.55; L.new(ri.outputs[0], nm.inputs["Color"]); L.new(nm.outputs[0], bp.inputs["Normal"])
    L.new(bp.outputs[0], bs.inputs["Normal"])

    used = q[np.unique(tris)]; lo, hi = np.percentile(used, 0.05, 0), np.percentile(used, 99.95, 0); c = (lo + hi) / 2; span = max((hi[1] - lo[1]) / 0.86, (hi[0] - lo[0]) / 0.84 * 1.25)
    # White cloth needs a darker table, or neither a shopper nor the colour check can tell the two apart.
    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, 0)); fl = bpy.context.object
    fm = bpy.data.materials.new("f"); fm.use_nodes = True; fb = fm.node_tree.nodes["Principled BSDF"]; fb.inputs["Base Color"].default_value = (0.47, 0.56, 0.65, 1) if min(hexcol(g["tint"])[:3]) > 0.75 else (0.86, 0.885, 0.91, 1); fb.inputs["Roughness"].default_value = 1; fb.inputs["Specular IOR Level"].default_value = 0; fl.data.materials.append(fm)
    def lamp(loc, size, power, shine=1):
        d = bpy.data.lights.new("l", "AREA"); d.size = size; d.energy = power; d.specular_factor = shine; o = bpy.data.objects.new("l", d); o.location = (c[0] + loc[0], c[1] + loc[1], loc[2]); sc.collection.objects.link(o)
        o.rotation_euler = (Vector((c[0], c[1], 0)) - o.location).to_track_quat("-Z", "Y").to_euler()
    lamp((-1.6, 1.5, 1.0), 0.8, 40); lamp((1.4, -0.6, 2.2), 2.5, 14, 0)
    w = bpy.data.worlds.new("w"); w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (0.92, 0.96, 1, 1); w.node_tree.nodes["Background"].inputs[1].default_value = 0.56; sc.world = w
    cam = bpy.data.cameras.new("c"); cam.type = "ORTHO"; cam.ortho_scale = span; co = bpy.data.objects.new("c", cam); co.location = (c[0], c[1], 3); sc.collection.objects.link(co); sc.camera = co
    sc.render.engine = "CYCLES"; sc.cycles.samples = SAMPLES; sc.cycles.use_denoising = True
    try:
        pr = bpy.context.preferences.addons["cycles"].preferences; pr.compute_device_type = "METAL"; pr.get_devices(); [setattr(d, "use", True) for d in pr.devices]; sc.cycles.device = "GPU"
    except Exception as e: print("cpu", e)
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = 1024, 1280, SIZE
    sc.view_settings.view_transform = "Standard"; sc.render.image_settings.file_format = "PNG"; sc.render.filepath = f"{out}/product-{g['id']}.png"
    bpy.ops.render.render(write_still=True)


for i in only: shoot(json.load(open(f"{src}/{i}.json")))
