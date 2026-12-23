"use client";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, DoubleSide, MeshPhysicalMaterial, RepeatWrapping } from "three";
import type { Fabric, GarmentTemplate } from "@/contracts";
import { strainColor, strainLevel } from "@/lib/strain";
import { POSITION_UNIT, STRAIN_UNIT, type LabResult } from "@/lab/protocol";
import { garmentTexture, printTexture, weaveTexture, yarnTexture } from "./patterns";

interface Props { template: GarmentTemplate; result: LabResult; fabric: Fabric; color: string; print?: string; heat: boolean; frame: RefObject<number> }

/** Rows of extra vertices along every open edge: the cloth's thickness, then the folded-in hem. */
const HEM = [{ inward: 0.0028, back: 0 }, { inward: 0.0036, back: 0.012 }];

/** Finds open edges and, for each vertex on one, the neighbour that points into the cloth. */
export function openEdges(triangles: number[]) {
  const seen = new Map<string, [number, number, number]>();
  for (let i = 0; i < triangles.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = triangles[i + k], b = triangles[i + ((k + 1) % 3)], c = triangles[i + ((k + 2) % 3)];
      const id = a < b ? `${a},${b}` : `${b},${a}`;
      if (seen.has(id)) seen.delete(id);
      else seen.set(id, [a, b, c]);
    }
  const edges = [...seen.values()], slot = new Map<number, number>(), verts: number[] = [], into: number[][] = [];
  for (const [a, b, c] of edges)
    for (const v of [a, b]) {
      if (!slot.has(v)) { slot.set(v, verts.length); verts.push(v); into.push([]); }
      into[slot.get(v)!].push(c);
    }
  return { edges, slot, verts, into };
}

export function Cloth({ template, result, fabric, color, print, heat, frame }: Props) {
  const heatAmount = useRef(heat ? 1 : 0);
  const { geometry, rim, base } = useMemo(() => {
    const g = new BufferGeometry(), n = template.positions.length / 3;
    const rim = openEdges(template.triangles), m = rim.verts.length;
    // Normals come from this index alone, so the hem strips do not darken the outer edge.
    const base = new BufferGeometry();
    base.setIndex(template.triangles);
    base.setAttribute("position", new BufferAttribute(Float32Array.from(template.positions), 3));
    base.computeVertexNormals();
    const index = [...template.triangles];
    for (const [a, b] of rim.edges) {
      const i = rim.slot.get(a)!, j = rim.slot.get(b)!;
      index.push(b, a, n + i, b, n + i, n + j, n + j, n + i, n + m + i, n + j, n + m + i, n + m + j);
    }
    g.setIndex(index);
    const total = n + m * HEM.length;
    const spread = (from: ArrayLike<number>, size: number) => {
      const out = new Float32Array(total * size);
      out.set(from);
      for (let h = 0; h < HEM.length; h++) rim.verts.forEach((v, i) => { for (let c = 0; c < size; c++) out[(n + h * m + i) * size + c] = from[v * size + c]; });
      return new BufferAttribute(out, size);
    };
    g.setAttribute("position", spread(template.positions, 3));
    g.setAttribute("normal", spread(base.getAttribute("normal").array, 3));
    const normal = base.getAttribute("normal");
    const facing = new Float32Array(n), weave = new Float32Array(n * 2);
    for (let v = 0; v < n; v++) {
      facing[v] = normal.getZ(v);
      const x = template.positions[v * 3], y = template.positions[v * 3 + 1], z = template.positions[v * 3 + 2];
      weave[v * 2] = (Math.abs(normal.getX(v)) > 0.7 ? z : x) * 60;
      weave[v * 2 + 1] = y * 60;
    }
    g.setAttribute("uv", spread(template.uvs, 2));
    g.setAttribute("uv1", spread(weave, 2));
    g.setAttribute("facing", spread(facing, 1));
    g.setAttribute("heat", new BufferAttribute(new Float32Array(total * 4), 4));
    return { geometry: g, rim, base };
  }, [template]);

  const { material, uniforms } = useMemo(() => {
    const front = print ? printTexture(print) : garmentTexture(template.kind, color, fabric.id, "front");
    const back = garmentTexture(template.kind, color, fabric.id, "back");
    const bump = weaveTexture(fabric.id);
    bump.wrapS = bump.wrapT = RepeatWrapping;
    bump.channel = 1;
    const satin = fabric.id === "silk-satin";
    const yarn = yarnTexture(fabric.id);
    yarn.wrapS = yarn.wrapT = RepeatWrapping;
    yarn.anisotropy = 8;
    const uniforms = { backMap: { value: back }, yarnMap: { value: yarn }, heatAmount: { value: 1 } };
    const material = new MeshPhysicalMaterial({
      map: front, bumpMap: bump, bumpScale: satin ? 0.1 : 0.7, side: DoubleSide,
      // Satin glows along its folds instead of mirroring lights the way vinyl does.
      roughness: satin ? 0.52 : 0.92, specularIntensity: satin ? 0.55 : 0.3, sheen: satin ? 1 : 0.35, sheenRoughness: satin ? 0.38 : 0.8, sheenColor: color,
    });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float facing;\nattribute vec4 heat;\nvarying float vFacing;\nvarying vec4 vHeat;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFacing = facing;\nvHeat = heat;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D backMap;\nuniform sampler2D yarnMap;\nuniform float heatAmount;\nvarying float vFacing;\nvarying vec4 vHeat;")
        .replace("#include <map_fragment>", `vec4 cloth = vFacing >= 0.0 ? texture2D(map, vMapUv) : texture2D(backMap, vMapUv);
          diffuseColor *= cloth;
          diffuseColor.rgb *= 0.45 + 1.1 * texture2D(yarnMap, vBumpMapUv * 0.045).r;
          diffuseColor.rgb = mix(diffuseColor.rgb, vHeat.rgb, heatAmount * vHeat.a * 0.92);`);
    };
    return { material, uniforms };
  }, [template, color, fabric, print]);

  useEffect(() => () => { material.map?.dispose(); material.bumpMap?.dispose(); uniforms.backMap.value.dispose(); uniforms.yarnMap.value.dispose(); material.dispose(); }, [material, uniforms]);
  useEffect(() => () => { geometry.dispose(); base.dispose(); }, [geometry, base]);

  useFrame((_, dt) => {
    heatAmount.current += ((heat ? 1 : 0) - heatAmount.current) * Math.min(1, dt * 8);
    uniforms.heatAmount.value = heatAmount.current;
    const f = Math.min(frame.current, result.frames - 1), a = Math.floor(f), b = Math.min(a + 1, result.frames - 1), t = f - a;
    const p = geometry.getAttribute("position") as BufferAttribute, h = geometry.getAttribute("heat") as BufferAttribute;
    const out = p.array as Float32Array, hot = h.array as Float32Array, n = result.vertices;
    if (base.getAttribute("position").count !== n) return;
    for (let i = 0, ia = a * n * 3, ib = b * n * 3; i < n * 3; i++) out[i] = (result.positions[ia + i] * (1 - t) + result.positions[ib + i] * t) * POSITION_UNIT;
    for (let v = 0; v < n; v++) {
      const s = (result.strain[a * n + v] * (1 - t) + result.strain[b * n + v] * t) * STRAIN_UNIT;
      const c = strainColor(strainLevel(s, fabric.comfortStretch, fabric.maxStretch));
      // Linear working space: the ramp is authored in sRGB.
      hot[v * 4] = c[0] ** 2.2; hot[v * 4 + 1] = c[1] ** 2.2; hot[v * 4 + 2] = c[2] ** 2.2; hot[v * 4 + 3] = c[3];
    }
    const flat = base.getAttribute("position") as BufferAttribute, soft = geometry.getAttribute("normal") as BufferAttribute;
    (flat.array as Float32Array).set(out.subarray(0, n * 3));
    base.computeVertexNormals();
    const nn = base.getAttribute("normal").array, sn = soft.array as Float32Array, m = rim.verts.length;
    sn.set(nn);
    rim.verts.forEach((v, i) => {
      const towards = [0, 0, 0];
      for (const c of rim.into[i]) for (let k = 0; k < 3; k++) towards[k] += out[c * 3 + k] - out[v * 3 + k];
      const l = Math.hypot(towards[0], towards[1], towards[2]) || 1;
      HEM.forEach((row, r) => {
        const o = n + r * m + i;
        for (let k = 0; k < 3; k++) {
          out[o * 3 + k] = out[v * 3 + k] - nn[v * 3 + k] * row.inward + (towards[k] / l) * row.back;
          // The thin edge faces outward from the opening, the folded part faces the body.
          sn[o * 3 + k] = r === 0 ? -towards[k] / l : -nn[v * 3 + k];
        }
        for (let k = 0; k < 4; k++) hot[o * 4 + k] = hot[v * 4 + k];
      });
    });
    p.needsUpdate = h.needsUpdate = soft.needsUpdate = true;
  });

  return <mesh geometry={geometry} material={material} castShadow receiveShadow frustumCulled={false} />;
}
