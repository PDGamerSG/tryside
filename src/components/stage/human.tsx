"use client";
import { useGLTF } from "@react-three/drei";
import { asset } from "@/lib/asset";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { AnimationMixer, BufferAttribute, Color, DoubleSide, type InterleavedBufferAttribute, type Mesh, MeshPhysicalMaterial, type MeshStandardMaterial, type Object3D, ShaderChunk, type SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { BodySex, GarmentKind, GarmentTemplate, Move } from "@/contracts";
import type { BodyShape } from "@/body/shape";
import { armTurner } from "./armTurner";
import { openEdges } from "./edges";

/** For each vertex, the distance to the nearest of the points, or infinity beyond reach. */
export function distances(pos: BufferAttribute | InterleavedBufferAttribute, points: ArrayLike<number>, reach: number): Float32Array {
  const grid = new Map<string, number[]>(), slot = (x: number) => Math.floor(x / reach);
  for (let i = 0; i < points.length; i += 3) {
    const k = `${slot(points[i])},${slot(points[i + 1])},${slot(points[i + 2])}`;
    const g = grid.get(k);
    if (g) g.push(i);
    else grid.set(k, [i]);
  }
  return Float32Array.from({ length: pos.count }, (_, v) => {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    let best = reach * reach;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++)
      for (const i of grid.get(`${slot(x) + a},${slot(y) + b},${slot(z) + c}`) ?? [])
        best = Math.min(best, (points[i] - x) ** 2 + (points[i + 1] - y) ** 2 + (points[i + 2] - z) ** 2);
    return best < reach * reach ? Math.sqrt(best) : Infinity;
  });
}

/** For each vertex, whether any of the points lies within reach. */
export const near = (pos: BufferAttribute | InterleavedBufferAttribute, points: ArrayLike<number>, reach: number) =>
  Uint8Array.from(distances(pos, points, reach), (d) => +(d < reach));

/** Moves a mesh's surface inward by a per-vertex depth, so layers above it never get poked through. */
export function sink(mesh: SkinnedMesh, depth: (v: number) => number) {
  const from = mesh.geometry.getAttribute("position"), normal = mesh.geometry.getAttribute("normal");
  const pos = new BufferAttribute(new Float32Array(from.count * 3), 3);
  for (let v = 0; v < from.count; v++) {
    const d = depth(v);
    pos.setXYZ(v, from.getX(v) - normal.getX(v) * d, from.getY(v) - normal.getY(v) * d, from.getZ(v) - normal.getZ(v) * d);
  }
  mesh.geometry = mesh.geometry.clone();
  mesh.geometry.setAttribute("position", pos);
}

/** Keeps only the part of a base layer on one side of a height: trousers under a top, or a top tucked into trousers. */
function cut(mesh: SkinnedMesh, keepIf: (y: number) => boolean) {
  const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex()!;
  const keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (t.some((v) => keepIf(pos.getY(v)))) keep.push(...t);
  }
  mesh.geometry.setIndex(keep);
}

/** Drops triangles whose corners are all hidden, so cloth can never be cut by the skin beneath it. */
export function dropHidden(mesh: SkinnedMesh, hidden: ArrayLike<number>) {
  const index = mesh.geometry.getIndex()!, keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    if (!(hidden[a] && hidden[b] && hidden[c])) keep.push(a, b, c);
  }
  mesh.geometry.setIndex(keep);
}

/**
 * Skin lets light travel under its surface, mostly red light, so shadow edges are soft and warm.
 * Letting each colour channel wrap a little past the terminator gives that look at no cost.
 */
function skinMaterial(from: MeshStandardMaterial, tinted: boolean, fading: boolean) {
  const m = new MeshPhysicalMaterial({
    map: from.map, normalMap: from.normalMap, roughnessMap: from.roughnessMap, roughness: 1,
    specularIntensity: 0.85, sheen: 0.14, sheenRoughness: 0.45, sheenColor: new Color("#ffc4ae"),
  });
  m.normalScale.set(0.85, 0.85);
  m.defines = { ...m.defines, ...(tinted ? { SKIN_TINT: "" } : {}), ...(fading ? { SKIN_FADE: "" } : {}) };
  m.customProgramCacheKey = () => `skin${tinted}${fading}`;
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n#ifdef SKIN_TINT\nattribute vec3 _tint;\n#endif\n#ifdef SKIN_FADE\nattribute float _fade;\n#endif\nvarying vec3 vTint;\nvarying float vFade;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvTint = vec3(1.0);\n#ifdef SKIN_TINT\nvTint = _tint;\n#endif\nvFade = 1.0;\n#ifdef SKIN_FADE\nvFade = _fade;\n#endif");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vTint;
        varying float vFade;
        float flesh;
        float speck(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pore(vec2 p) {
          vec2 i = floor(p), f = smoothstep(0.0, 1.0, fract(p));
          return mix(mix(speck(i), speck(i + vec2(1, 0)), f.x), mix(speck(i + vec2(0, 1)), speck(i + vec2(1, 1)), f.x), f.y);
        }`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        #ifdef SKIN_FADE
        // The rim of one skin mesh thins out in a fine dot pattern over the next one, which has the same colour.
        vec2 cell = mod(floor(gl_FragCoord.xy), 4.0), half2 = mod(cell, 2.0), big = floor(cell / 2.0);
        float dots = (4.0 * mod(2.0 * half2.x + 3.0 * half2.y, 4.0) + mod(2.0 * big.x + 3.0 * big.y, 4.0) + 0.5) / 16.0;
        if (vFade < dots) discard;
        #endif
        // Hair is painted on the same sheet as the face. It is far darker than any skin, and must not glow like it.
        flesh = smoothstep(0.025, 0.1, dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)));
        diffuseColor.rgb *= vTint * mix(vec3(0.62, 0.6, 0.62), vec3(1.12, 1.02, 0.98), flesh);`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        // Pores: too fine for the texture, faded out before they could shimmer at a distance.
        vec2 grain = vMapUv * 900.0;
        float near = clamp(1.0 - max(fwidth(grain.x), fwidth(grain.y)), 0.0, 1.0) * flesh;
        normal = normalize(normal + near * 0.09 * (vec3(pore(grain), pore(grain + 37.0), pore(grain + 91.0)) - 0.5));`)
      .replace("#include <lights_physical_fragment>", `#include <lights_physical_fragment>
        material.sheenColor *= flesh;`);
    // Only the diffuse part wraps. Shine has to keep the true light angle, or edges burn out to white.
    const direct = ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directDiffuse += irradiance *", `vec3 bleed = vec3(0.34, 0.13, 0.07) * flesh;
      vec3 soft = clamp((dot(geometryNormal, directLight.direction) + bleed) / ((1.0 + bleed) * (1.0 + bleed)), 0.0, 1.0) * directLight.color;
      reflectedLight.directDiffuse += soft *`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_pars_fragment>", direct);
  };
  return m;
}

const SKIN = new Set(["body", "head", "torso", "plug"]);

/** How closed the eyes are. Blinks last a sixth of a second, at uneven gaps of three to six seconds. */
function blink(t: number) {
  const cycle = Math.floor(t / 4.4), at = 1 + 2.6 * Math.abs(Math.sin(cycle * 12.9898));
  const x = (t - cycle * 4.4 - at) / 0.17;
  return x > 0 && x < 1 ? Math.sin(Math.PI * x) * 0.9 : 0;
}

interface Props { sex: BodySex; kind: GarmentKind; template: GarmentTemplate; shape: BodyShape; turns: Float32Array; move: Move; fps: number; frame: RefObject<number> }

export function Human({ sex, kind, template, shape, turns, move, fps, frame }: Props) {
  const gltf = useGLTF(asset(`/models/${sex}.glb`));
  const { root, meshes, mixer } = useMemo(() => {
    const root = clone(gltf.scene);
    const meshes: SkinnedMesh[] = [];
    root.traverse((o) => {
      const m = o as SkinnedMesh;
      if (!m.isMesh) return;
      meshes.push(m);
      m.frustumCulled = false;
      m.castShadow = m.receiveShadow = true;
      const old = m.material as MeshStandardMaterial;
      if (SKIN.has(m.name)) {
        m.material = skinMaterial(old, !!m.geometry.getAttribute("_tint"), !!m.geometry.getAttribute("_fade"));
      } else {
        const next = old.clone();
        if (m.name === "eyes") Object.assign(next, { roughness: 0.04, envMapIntensity: 1.3 });
        else if (/hair|brows|lashes/.test(m.name)) Object.assign(next, { transparent: false, alphaTest: m.name === "hair" ? 0.35 : 0.3, alphaToCoverage: true, side: 2, roughness: m.name === "hair_core" ? 0.7 : 0.55 });
        m.material = next;
      }
      // Three draws only the far side of a surface into shadows. Necks and collars are open, so theirs would have holes.
      (m.material as MeshStandardMaterial).shadowSide = DoubleSide;
    });
    return { root, meshes, mixer: new AnimationMixer(root) };
  }, [gltf]);

  useLayoutEffect(() => {
    const source = (name: string) => (gltf.scene.getObjectByName(name) as Mesh).geometry;
    const base = kind === "trousers" ? "base_top" : kind === "dress" ? null : "base_bottom";
    const hem = template.hem.reduce((low, v) => Math.min(low, template.positions[v * 3 + 1]), Infinity);
    const rim = openEdges(template.triangles).verts.flatMap((v) => template.positions.slice(v * 3, v * 3 + 3));
    let waist = 0;
    for (let i = 1; i < template.positions.length; i += 3) waist = Math.max(waist, template.positions[i]);
    for (const m of meshes) {
      if (m.name === "base_top" || m.name === "base_bottom") m.visible = m.name === base;
      if (!SKIN.has(m.name) && m.name !== base) continue;
      m.geometry = source(m.name);
      const pos = m.geometry.getAttribute("position");
      const under = near(pos, template.positions, 0.05);
      if (m.name === base) {
        const part = (x: number) => Math.min(1, Math.max(0, x));
        // Trousers come back to full size gradually below a hem, or a hem that rides up would uncover a step.
        const away = base === "base_bottom" ? distances(pos, template.positions, 0.12) : null;
        // The inner thighs hang free of a top until one leg lifts, and then they press out through its front.
        const between = (v: number) => part((0.07 - Math.abs(pos.getX(v))) / 0.03) * part((pos.getY(v) - hem + 0.1) / 0.05);
        sink(m, (v) => 0.018 * (under[v] ? 1 : away ? Math.max(part((0.12 - away[v]) / 0.07), between(v)) : 0));
        // Reaching up can lift a hem by several centimetres, so leave that much below it.
        if (base === "base_bottom") cut(m, (y) => y < hem + 0.19);
        else cut(m, (y) => y > waist - 0.05);
        continue;
      }
      const cloth = distances(pos, template.positions, 0.022), touching = Uint8Array.from(cloth, (d) => +(d < 0.022));
      // Well inside the garment nobody sees the skin, so it can sit deep. At openings it has to stay close.
      // It gets there gradually, or a wrist would show a step at the edge of a cuff.
      const edge = distances(pos, rim, 0.055), opening = Uint8Array.from(edge, (d) => +(d < 0.055));
      // Skin whose closest bit of cloth is the edge itself lies outside, and must ease back to full size.
      const shallow = (v: number) => edge[v] - cloth[v] < 0.0005 ? 0.003 * (1 - edge[v] / 0.022) : 0.003 + 0.008 * Math.min(1, edge[v] / 0.03);
      const dressed = base ? near(pos, source(base).getAttribute("position").array, 0.028) : null;
      // Beside a strap on top of the shoulder any gap shows. Lower down, a raised arm needs the room.
      const airy = (v: number) => 0.01 - (m.name === "torso" ? 0.006 * Math.min(1, Math.max(0, (pos.getY(v) - 1.32) / 0.05)) : 0);
      // Skin under both layers has to clear the base layer, which has itself moved in.
      sink(m, (v) => (dressed?.[v] && under[v] ? 0.032 : under[v] && !opening[v] ? 0.024 : touching[v] ? shallow(v) : dressed?.[v] ? airy(v) : 0));
      // The model marks the skin each base layer covers. Trousers never lift off, so what they cover can go too.
      const marks = base && m.geometry.getAttribute(base === "base_top" ? "_under_top" : "_under_bottom");
      dropHidden(m, Uint8Array.from({ length: pos.count }, (_, v) => +((!!marks && marks.getX(v) > 0.5) || (kind === "trousers" && !!under[v] && !opening[v]))));
    }
    const mine = meshes.filter((m) => m.geometry !== source(m.name)).map((m) => m.geometry);
    return () => mine.forEach((g) => g.dispose());
  }, [meshes, kind, template, gltf]);

  useLayoutEffect(() => {
    for (const m of meshes) {
      if (!m.morphTargetDictionary || !m.morphTargetInfluences) continue;
      for (const [name, i] of Object.entries(m.morphTargetDictionary)) m.morphTargetInfluences[i] = shape.morphs[name] ?? 0;
    }
  }, [meshes, shape]);

  // Switching the clip inside the frame loop keeps the body and the cloth on the same move in every
  // drawn frame. An effect would run a step later and could show one without the other.
  const active = useRef<Move | null>(null);
  const arms = useMemo(() => ["LeftArm", "RightArm"].map((name) => {
    let found: Object3D | undefined;
    root.traverse((o) => { if (o.name.endsWith(name)) found = o; });
    return armTurner(found!);
  }), [root]);
  const lids = useMemo(() => meshes.filter((m) => m.morphTargetDictionary?.blink !== undefined), [meshes]);
  useFrame(({ clock }) => {
    if (active.current !== move) {
      const clip = gltf.animations.find((a) => a.name === move);
      if (!clip) return;
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().play();
      active.current = move;
    }
    mixer.setTime(Math.min(frame.current / fps, mixerEnd(gltf.animations, move)));
    const last = turns.length / 4 - 1, f = Math.min(frame.current, last), from = Math.floor(f), to = Math.min(from + 1, last);
    const at = (k: number) => turns[from * 4 + k] + (turns[to * 4 + k] - turns[from * 4 + k]) * (f - from);
    arms.forEach((turn, side) => turn(at(side * 2), at(side * 2 + 1)));
    const shut = blink(clock.elapsedTime);
    for (const m of lids) m.morphTargetInfluences![m.morphTargetDictionary!.blink] = shut;
  });
  useEffect(() => { active.current = null; }, [mixer, gltf]);
  useEffect(() => () => meshes.forEach((m) => { (m.material as MeshStandardMaterial).dispose(); m.skeleton?.dispose(); }), [meshes]);
  const scale = useMemo(() => new Vector3().setScalar(shape.scale), [shape]);
  return <primitive object={root} scale={scale} />;
}

// Exactly at the clip's end the mixer wraps to the start, which would flash one wrong frame.
export const mixerEnd = (clips: { name: string; duration: number }[], move: Move) => (clips.find((c) => c.name === move)?.duration ?? 1) - 1e-4;
