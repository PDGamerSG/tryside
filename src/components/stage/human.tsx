"use client";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { AnimationMixer, BufferAttribute, Color, type InterleavedBufferAttribute, type Mesh, MeshPhysicalMaterial, type MeshStandardMaterial, type Object3D, ShaderChunk, type SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { BodySex, GarmentKind, GarmentTemplate, Move } from "@/contracts";
import type { BodyShape } from "@/body/shape";
import { armTurner } from "./armTurner";

/** For each vertex, whether any of the points lies within reach. */
function near(pos: BufferAttribute | InterleavedBufferAttribute, points: ArrayLike<number>, reach: number): Uint8Array {
  const grid = new Map<string, number[]>(), slot = (x: number) => Math.floor(x / reach);
  for (let i = 0; i < points.length; i += 3) {
    const k = `${slot(points[i])},${slot(points[i + 1])},${slot(points[i + 2])}`;
    const g = grid.get(k);
    if (g) g.push(i);
    else grid.set(k, [i]);
  }
  return Uint8Array.from({ length: pos.count }, (_, v) => {
    const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++)
      for (const i of grid.get(`${slot(x) + a},${slot(y) + b},${slot(z) + c}`) ?? [])
        if ((points[i] - x) ** 2 + (points[i + 1] - y) ** 2 + (points[i + 2] - z) ** 2 < reach * reach) return 1;
    return 0;
  });
}

/** Moves a mesh's surface inward by a per-vertex depth, so layers above it never get poked through. */
function sink(mesh: SkinnedMesh, depth: (v: number) => number) {
  const from = mesh.geometry.getAttribute("position"), normal = mesh.geometry.getAttribute("normal");
  const pos = new BufferAttribute(new Float32Array(from.count * 3), 3);
  for (let v = 0; v < from.count; v++) {
    const d = depth(v);
    pos.setXYZ(v, from.getX(v) - normal.getX(v) * d, from.getY(v) - normal.getY(v) * d, from.getZ(v) - normal.getZ(v) * d);
  }
  mesh.geometry = mesh.geometry.clone();
  mesh.geometry.setAttribute("position", pos);
}

/** Drops the part of the base trousers a top always hides. Their waistband and button would show through. */
function cutAbove(mesh: SkinnedMesh, y: number) {
  const pos = mesh.geometry.getAttribute("position"), index = mesh.geometry.getIndex()!;
  const keep: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (t.some((v) => pos.getY(v) < y)) keep.push(...t);
  }
  mesh.geometry.setIndex(keep);
}

/**
 * Skin lets light travel under its surface, mostly red light, so shadow edges are soft and warm.
 * Letting each colour channel wrap a little past the terminator gives that look at no cost.
 */
function skinMaterial(from: MeshStandardMaterial) {
  const m = new MeshPhysicalMaterial({
    map: from.map, normalMap: from.normalMap, roughnessMap: from.roughnessMap, roughness: 1,
    specularIntensity: 0.5, sheen: 0.18, sheenRoughness: 0.45, sheenColor: new Color("#ffc4ae"),
  });
  m.normalScale.set(0.7, 0.7);
  m.onBeforeCompile = (shader) => {
    // Only the diffuse part wraps. Shine has to keep the true light angle, or edges burn out to white.
    const direct = ShaderChunk.lights_physical_pars_fragment.replace("reflectedLight.directDiffuse += irradiance *", `vec3 bleed = vec3(0.34, 0.13, 0.07);
      vec3 soft = clamp((dot(geometryNormal, directLight.direction) + bleed) / ((1.0 + bleed) * (1.0 + bleed)), 0.0, 1.0) * directLight.color;
      reflectedLight.directDiffuse += soft *`);
    shader.fragmentShader = shader.fragmentShader.replace("#include <lights_physical_pars_fragment>", direct);
  };
  return m;
}

interface Props { sex: BodySex; kind: GarmentKind; template: GarmentTemplate; shape: BodyShape; turns: Float32Array; move: Move; fps: number; frame: RefObject<number> }

export function Human({ sex, kind, template, shape, turns, move, fps, frame }: Props) {
  const gltf = useGLTF(`/models/${sex}.glb`);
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
      if (m.name === "body") {
        m.material = skinMaterial(old);
      } else {
        const next = old.clone();
        if (m.name === "eyes") Object.assign(next, { transparent: false, alphaTest: 0.5, roughness: 0.12, envMapIntensity: 0.6 });
        else if (/hair|brows|lashes/.test(m.name)) Object.assign(next, { transparent: false, alphaTest: m.name === "hair" ? 0.45 : 0.3, alphaToCoverage: true, side: 2 });
        m.material = next;
      }
    });
    return { root, meshes, mixer: new AnimationMixer(root) };
  }, [gltf]);

  useLayoutEffect(() => {
    const source = (name: string) => (gltf.scene.getObjectByName(name) as Mesh).geometry;
    const base = kind === "trousers" ? "base_top" : kind === "dress" ? null : "base_bottom";
    const hem = template.hem.reduce((low, v) => Math.min(low, template.positions[v * 3 + 1]), Infinity);
    for (const m of meshes) {
      if (m.name === "base_top" || m.name === "base_bottom") m.visible = m.name === base;
      if (m.name !== "body" && m.name !== base) continue;
      m.geometry = source(m.name);
      const pos = m.geometry.getAttribute("position");
      const under = near(pos, template.positions, 0.05);
      if (m.name === base) {
        sink(m, (v) => (under[v] ? 0.018 : 0));
        // Reaching up can lift a hem by several centimetres, so leave that much below it.
        if (base === "base_bottom") cutAbove(m, hem + 0.1);
        continue;
      }
      const touching = near(pos, template.positions, 0.022);
      const dressed = base ? near(pos, source(base).getAttribute("position").array, 0.034) : null;
      // Skin under both layers has to clear the base layer, which has itself moved in.
      sink(m, (v) => (dressed?.[v] ? (under[v] ? 0.03 : 0.022) : touching[v] ? 0.011 : 0));
    }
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
  useFrame(() => {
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
  });
  useEffect(() => { active.current = null; }, [mixer, gltf]);
  const scale = useMemo(() => new Vector3().setScalar(shape.scale), [shape]);
  return <primitive object={root} scale={scale} />;
}

// Exactly at the clip's end the mixer wraps to the start, which would flash one wrong frame.
const mixerEnd = (clips: { name: string; duration: number }[], move: Move) => (clips.find((c) => c.name === move)?.duration ?? 1) - 1e-4;

useGLTF.preload("/models/f.glb");
