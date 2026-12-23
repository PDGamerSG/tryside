"use client";
import { useFrame } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, DoubleSide, MeshPhysicalMaterial, RepeatWrapping } from "three";
import type { Fabric, GarmentTemplate } from "@/contracts";
import { strainColor, strainLevel } from "@/lib/strain";
import { POSITION_UNIT, STRAIN_UNIT, type LabResult } from "@/lab/protocol";
import { garmentTexture, printTexture, weaveTexture } from "./patterns";

interface Props { template: GarmentTemplate; result: LabResult; fabric: Fabric; color: string; print?: string; heat: boolean; frame: RefObject<number> }

export function Cloth({ template, result, fabric, color, print, heat, frame }: Props) {
  const heatAmount = useRef(heat ? 1 : 0);
  const geometry = useMemo(() => {
    const g = new BufferGeometry(), n = template.positions.length / 3;
    g.setIndex(template.triangles);
    g.setAttribute("position", new BufferAttribute(Float32Array.from(template.positions), 3));
    g.computeVertexNormals();
    const normal = g.getAttribute("normal");
    const facing = new Float32Array(n), weave = new Float32Array(n * 2);
    for (let v = 0; v < n; v++) {
      facing[v] = normal.getZ(v);
      const x = template.positions[v * 3], y = template.positions[v * 3 + 1], z = template.positions[v * 3 + 2];
      weave[v * 2] = (Math.abs(normal.getX(v)) > 0.7 ? z : x) * 60;
      weave[v * 2 + 1] = y * 60;
    }
    g.setAttribute("uv", new BufferAttribute(Float32Array.from(template.uvs), 2));
    g.setAttribute("uv1", new BufferAttribute(weave, 2));
    g.setAttribute("facing", new BufferAttribute(facing, 1));
    g.setAttribute("heat", new BufferAttribute(new Float32Array(n * 4), 4));
    return g;
  }, [template]);

  const { material, uniforms } = useMemo(() => {
    const front = print ? printTexture(print) : garmentTexture(template.kind, color, fabric.id, "front");
    const back = garmentTexture(template.kind, color, fabric.id, "back");
    const bump = weaveTexture(fabric.id);
    bump.wrapS = bump.wrapT = RepeatWrapping;
    bump.channel = 1;
    const satin = fabric.id === "silk-satin";
    const uniforms = { backMap: { value: back }, heatAmount: { value: 1 } };
    const material = new MeshPhysicalMaterial({
      map: front, bumpMap: bump, bumpScale: satin ? 0.1 : 0.7, side: DoubleSide,
      roughness: satin ? 0.36 : 0.9, sheen: satin ? 0.8 : 0.35, sheenRoughness: satin ? 0.3 : 0.8, sheenColor: color,
    });
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms);
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float facing;\nattribute vec4 heat;\nvarying float vFacing;\nvarying vec4 vHeat;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvFacing = facing;\nvHeat = heat;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform sampler2D backMap;\nuniform float heatAmount;\nvarying float vFacing;\nvarying vec4 vHeat;")
        .replace("#include <map_fragment>", `vec4 cloth = vFacing >= 0.0 ? texture2D(map, vMapUv) : texture2D(backMap, vMapUv);
          diffuseColor *= cloth;
          diffuseColor.rgb = mix(diffuseColor.rgb, vHeat.rgb, heatAmount * vHeat.a * 0.92);`);
    };
    return { material, uniforms };
  }, [template, color, fabric, print]);

  useEffect(() => () => { material.map?.dispose(); material.bumpMap?.dispose(); uniforms.backMap.value.dispose(); material.dispose(); }, [material, uniforms]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, dt) => {
    heatAmount.current += ((heat ? 1 : 0) - heatAmount.current) * Math.min(1, dt * 8);
    uniforms.heatAmount.value = heatAmount.current;
    const f = Math.min(frame.current, result.frames - 1), a = Math.floor(f), b = Math.min(a + 1, result.frames - 1), t = f - a;
    const p = geometry.getAttribute("position") as BufferAttribute, h = geometry.getAttribute("heat") as BufferAttribute;
    const out = p.array as Float32Array, hot = h.array as Float32Array, n = result.vertices;
    if (out.length !== n * 3) return;
    for (let i = 0, ia = a * n * 3, ib = b * n * 3; i < n * 3; i++) out[i] = (result.positions[ia + i] * (1 - t) + result.positions[ib + i] * t) * POSITION_UNIT;
    for (let v = 0; v < n; v++) {
      const s = (result.strain[a * n + v] * (1 - t) + result.strain[b * n + v] * t) * STRAIN_UNIT;
      const c = strainColor(strainLevel(s, fabric.comfortStretch, fabric.maxStretch));
      // Linear working space: the ramp is authored in sRGB.
      hot[v * 4] = c[0] ** 2.2; hot[v * 4 + 1] = c[1] ** 2.2; hot[v * 4 + 2] = c[2] ** 2.2; hot[v * 4 + 3] = c[3];
    }
    p.needsUpdate = h.needsUpdate = true;
    geometry.computeVertexNormals();
  });

  return <mesh geometry={geometry} material={material} castShadow receiveShadow frustumCulled={false} />;
}
