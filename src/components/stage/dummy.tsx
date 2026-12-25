"use client";
import { useGLTF } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from "react";
import { AnimationMixer, Color, DoubleSide, type Mesh, MeshPhysicalMaterial, type Object3D, type SkinnedMesh, Vector3 } from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import type { BodySex, GarmentKind, GarmentTemplate, Move } from "@/contracts";
import type { BodyShape } from "@/body/shape";
import { personFiles } from "@/lab/files";
import { asset } from "@/lib/asset";
import female from "../../../public/models/f.dummy.json";
import male from "../../../public/models/m.dummy.json";
import { armTurner } from "./armTurner";
import { openEdges } from "./edges";
import { distances, dropHidden, mixerEnd, near, sink } from "./human";

const MARKS = { f: female, m: male };
const JOINTS = female.joints.length, TARGETS = female.marks.length;

/** Vinyl finishes, light to dark. */
export const FINISHES = { bone: "#e6dccb", sand: "#c9a27e", clay: "#96684a", umber: "#5b3a2a" } as const;
export type Finish = keyof typeof FINISHES;

const vec = (v: number[]) => new Vector3(v[0], v[1], v[2]);

/** Matte vinyl with a groove at every joint and the tracking marks a test lab uses to follow a body on film. */
function vinyl(sex: BodySex, kind: GarmentKind) {
  const { joints, marks, layer } = MARKS[sex];
  const uniforms = {
    // A dress is worn on its own: under one the layer would show at the armholes.
    layer: { value: new Vector3(kind === "dress" ? layer.low + 0.24 : layer.top, layer.low, layer.strap) },
    jointAt: { value: joints.map((j) => vec(j.at)) }, jointAxis: { value: joints.map((j) => vec(j.axis)) }, jointReach: { value: joints.map((j) => j.reach) },
    markAt: { value: marks.map((m) => vec(m.at)) }, markAxis: { value: marks.map((m) => vec(m.axis)) }, markRadius: { value: marks.map((m) => m.radius) },
  };
  const m = new MeshPhysicalMaterial({ color: FINISHES.bone, roughness: 0.62, specularIntensity: 0.5, sheen: 0.25, sheenRoughness: 0.6, sheenColor: new Color("#fff2dd"), side: DoubleSide });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vBind;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>
        varying vec3 vBind;
        uniform vec3 layer;
        uniform vec3 jointAt[${JOINTS}];
        uniform vec3 jointAxis[${JOINTS}];
        uniform float jointReach[${JOINTS}];
        uniform vec3 markAt[${TARGETS}];
        uniform vec3 markAxis[${TARGETS}];
        uniform float markRadius[${TARGETS}];
        float groove;
        float ink;
        float base;`)
      .replace("#include <map_fragment>", `#include <map_fragment>
        groove = 0.0;
        for (int i = 0; i < ${JOINTS}; i++) {
          vec3 d = vBind - jointAt[i];
          float along = dot(d, jointAxis[i]);
          if (length(d - along * jointAxis[i]) > jointReach[i] || abs(along) > 0.03) continue;
          float soft = max(fwidth(along), 0.0004);
          groove = max(groove, 1.0 - smoothstep(0.0011, 0.0011 + 1.6 * soft, abs(along)));
        }
        // The base layer: a tank with a scooped neck, down to mid-thigh shorts. Arms stay bare.
        float out2 = abs(vBind.x), scoop = layer.x - 0.075 * (1.0 - smoothstep(0.0, layer.z * 1.15, out2)) + 0.12 * smoothstep(layer.z * 0.75, layer.z * 1.1, out2);
        // The armhole: a line just inside the shoulder joint that swings out under the arm.
        float wide2 = abs(jointAt[1].x), under2 = smoothstep(0.05, 0.13, jointAt[1].y - vBind.y), hole = wide2 * mix(0.84, 1.34, under2);
        float inArm = smoothstep(-0.0006, 0.0006, out2 - hole);
        // The inner side of a thick upper arm lies closer in than that line. It is told by its distance from the arm's own middle.
        vec3 arm2 = vec3(out2, vBind.yz) - vec3(wide2, jointAt[1].yz);
        float down2 = dot(arm2, jointAxis[1]);
        inArm = max(inArm, step(0.05, down2) * step(length(arm2 - down2 * jointAxis[1]), 0.075));
        float edge2 = min(scoop - vBind.y, vBind.y - layer.y), soft2 = max(fwidth(edge2), 0.0004);
        base = smoothstep(-soft2, soft2, edge2) * (1.0 - inArm);
        float seam2 = 1.0 - smoothstep(0.0012, 0.0012 + soft2, abs(edge2 - 0.009));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.87, 0.875) * (1.0 - 0.22 * seam2), base);
        groove *= 1.0 - base;
        ink = 0.0;
        for (int i = 0; i < ${TARGETS}; i++) {
          vec3 d = vBind - markAt[i];
          float up = dot(d, markAxis[i]);
          vec3 flat3 = d - up * markAxis[i];
          float r = length(flat3), soft = max(fwidth(r), 0.0002), size = markRadius[i];
          if (r > size + 2.0 * soft || up < -0.03) continue;
          float disc = 1.0 - smoothstep(size - soft, size + soft, r);
          // A tracking mark: a solid ring round a dot.
          float dot2 = 1.0 - smoothstep(size * 0.3 - soft, size * 0.3 + soft, r);
          vec3 paint = mix(vec3(0.93, 0.92, 0.89), vec3(0.006, 0.012, 0.045), max(smoothstep(size * 0.72 - soft, size * 0.72 + soft, r), dot2));
          diffuseColor.rgb = mix(diffuseColor.rgb, paint, disc);
          ink = max(ink, disc);
        }
        // Cast rubber feet.
        float boot = 1.0 - smoothstep(0.083 - fwidth(vBind.y), 0.083 + fwidth(vBind.y), vBind.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.006, 0.012, 0.045), boot);
        ink = max(ink, boot * 0.6);
        diffuseColor.rgb *= 1.0 - 0.82 * groove;`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.42, ink), 0.95, base);");
  };
  return m;
}

interface Props { sex: BodySex; kind: GarmentKind; template: GarmentTemplate; shape: BodyShape; turns: Float32Array; move: Move; fps: number; frame: RefObject<number>; finish?: Finish }

/** The body the test measures, shown as what it is: a test dummy with your measurements. */
export function Dummy({ sex, kind, template, shape, turns, move, fps, frame, finish = "bone" }: Props) {
  const model = useGLTF(asset(`/models/${sex}.dummy.glb`)), { animations } = useGLTF(personFiles(sex).rig);
  const { root, body, mixer } = useMemo(() => {
    const root = clone(model.scene);
    let body!: SkinnedMesh;
    root.traverse((o) => { if ((o as Mesh).isMesh) body = o as SkinnedMesh; });
    body.frustumCulled = false;
    body.castShadow = body.receiveShadow = true;
    body.material = vinyl(sex, kind);
    return { root, body, mixer: new AnimationMixer(root) };
  }, [model, sex, kind]);
  useEffect(() => () => { (body.material as MeshPhysicalMaterial).dispose(); body.skeleton.dispose(); }, [body]);
  useEffect(() => { (body.material as MeshPhysicalMaterial).color.set(FINISHES[finish]); }, [body, finish]);

  // Vinyl under cloth is drawn in or left out, so it can never cut through a fold.
  useLayoutEffect(() => {
    let source!: Mesh;
    model.scene.traverse((o) => { if ((o as Mesh).isMesh) source = o as Mesh; });
    body.geometry = source.geometry;
    const pos = body.geometry.getAttribute("position");
    const rim = openEdges(template.triangles).verts.flatMap((v) => template.positions.slice(v * 3, v * 3 + 3));
    const under = near(pos, template.positions, 0.05), cloth = distances(pos, template.positions, 0.022), edge = distances(pos, rim, 0.06);
    const depth = kind === "trousers" ? 0.02 : 0.024, hem = template.hem.reduce((low, v) => Math.min(low, template.positions[v * 3 + 1]), Infinity);
    sink(body, (v) => {
      // A skirt hangs clear of the legs until she sits. Slimmer thighs give its folds room.
      if (kind === "dress" && pos.getY(v) < hem + 0.42) return 0.013 * Math.min(1, Math.max(0, (pos.getY(v) - hem + 0.03) / 0.06));
      if (!under[v]) return 0;
      if (edge[v] === Infinity) return depth;
      // Close to an opening the skin is seen. It eases inward from there, so no step shows.
      const outside = edge[v] - cloth[v] < 0.0005;
      const lip = kind === "dress" ? 0.022 : 0.006;
      return outside ? 0.005 * Math.max(0, 1 - edge[v] / 0.022) : lip + (depth - lip) * Math.min(1, edge[v] / 0.06) ** 0.75;
    });
    // Near a loose hem the body can come into view as it lifts. Anywhere else, what is well inside is never seen. An arm below its sleeve is near the cloth too, but the nearest cloth is the sleeve's edge.
    dropHidden(body, Uint8Array.from({ length: pos.count }, (_, v) => +(kind === "trousers" ? !!under[v] && edge[v] === Infinity : cloth[v] < 0.022 && edge[v] - cloth[v] > 0.015 && edge[v] > 0.03 && pos.getY(v) > hem + 0.24)));
    // The shaped copy is this dummy's own. The file it came from stays in the loader's cache.
    const mine = body.geometry;
    return () => mine.dispose();
  }, [body, model, template, kind]);

  useLayoutEffect(() => {
    for (const [name, i] of Object.entries(body.morphTargetDictionary ?? {})) body.morphTargetInfluences![i] = shape.morphs[name] ?? 0;
  }, [body, shape]);

  const active = useRef<Move | null>(null);
  const arms = useMemo(() => ["LeftArm", "RightArm"].map((name) => {
    let found: Object3D | undefined;
    root.traverse((o) => { if (o.name.endsWith(name)) found = o; });
    return armTurner(found!);
  }), [root]);
  // Switching the clip inside the frame loop keeps the body and the cloth on the same move in every drawn frame.
  useFrame(() => {
    if (active.current !== move) {
      const clip = animations.find((a) => a.name === move);
      if (!clip) return;
      mixer.stopAllAction();
      mixer.clipAction(clip).reset().play();
      active.current = move;
    }
    mixer.setTime(Math.min(frame.current / fps, mixerEnd(animations, move)));
    const last = turns.length / 4 - 1, f = Math.min(frame.current, last), from = Math.floor(f), to = Math.min(from + 1, last);
    const at = (k: number) => turns[from * 4 + k] + (turns[to * 4 + k] - turns[from * 4 + k]) * (f - from);
    arms.forEach((turn, side) => turn(at(side * 2), at(side * 2 + 1)));
  });
  useEffect(() => { active.current = null; }, [mixer, animations]);
  const scale = useMemo(() => new Vector3().setScalar(shape.scale), [shape]);
  return <primitive object={root} scale={scale} />;
}

useGLTF.preload(asset("/models/f.dummy.glb"));
