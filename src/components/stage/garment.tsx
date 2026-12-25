"use client";
import { useFrame, useLoader } from "@react-three/fiber";
import { useEffect, useMemo, useRef, type RefObject } from "react";
import { BufferAttribute, BufferGeometry, Color, DoubleSide, FileLoader, type LoadingManager, MeshPhysicalMaterial, SRGBColorSpace, TextureLoader, type Texture } from "three";
import type { BodySex, Fabric, Garment, GarmentTemplate } from "@/contracts";
import { calmNormals, clearOfDrum, follow, HAS_COLOR, HAS_RELIEF, readWear, smoothNormals, straightLegs, wearFile, wearId, wearPicture } from "@/cloth/wear";
import { POSITION_UNIT, SEAT, STRAIN_UNIT, type LabResult } from "@/lab/protocol";
import { PULLS, strainLevel } from "@/lib/strain";
import { openEdges } from "./edges";
import { distances } from "./human";
import { Rings, type Drape } from "./rings";
import { SEWN, sewing } from "./sewing";

/** How stretch is shown: rings on the cloth, colour over it, or nothing. */
export type Marks = "rings" | "heat" | "none";

interface Props { garment: Garment; sex: BodySex; template: GarmentTemplate; result: LabResult; fabric: Fabric; marks: Marks; frame: RefObject<number> }

/** How each cloth meets the light. */
const FINISH: Record<string, { roughness: number; sheen: number; sheenRoughness: number; specular: number; relief: number }> = {
  "rigid-denim": { roughness: 0.86, sheen: 0.25, sheenRoughness: 0.7, specular: 0.3, relief: 1.25 },
  "stretch-denim": { roughness: 0.78, sheen: 0.3, sheenRoughness: 0.6, specular: 0.35, relief: 1.2 },
  "silk-satin": { roughness: 0.5, sheen: 1, sheenRoughness: 0.3, specular: 0.55, relief: 1 },
  "wool-suiting": { roughness: 0.92, sheen: 0.55, sheenRoughness: 0.55, specular: 0.2, relief: 1 },
  linen: { roughness: 0.93, sheen: 0.3, sheenRoughness: 0.8, specular: 0.2, relief: 1.1 },
};
const PLAIN = { roughness: 0.9, sheen: 0.35, sheenRoughness: 0.75, specular: 0.25, relief: 1.1 };

/** One loader of each class is shared by the whole site. A plain FileLoader set to bytes would hand bytes to everyone who asks for text. */
class BytesLoader extends FileLoader {
  constructor(manager?: LoadingManager) { super(manager); this.setResponseType("arraybuffer"); }
}

/** A shopper's own garment photo as the front of the cloth. */
function printTexture(url: string): Texture {
  const t = new TextureLoader().load(url);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A real garment riding on the sheet of cloth that the test simulates. */
export function GarmentMesh({ garment, sex, template, result, fabric, marks, frame }: Props) {
  const id = wearId(garment, sex), painted = !!garment.imageUrl && HAS_COLOR.has(id);
  const file = useLoader(BytesLoader, wearFile(id)) as ArrayBuffer;
  const pictures = useLoader(TextureLoader, [...(painted ? [wearPicture(id, "color")] : []), ...(HAS_RELIEF.has(id) ? [wearPicture(id, "relief")] : [])]) as Texture[];
  const color = painted ? pictures[0] : null, relief = HAS_RELIEF.has(id) ? pictures[painted ? 1 : 0] : null;
  const amount = useRef(marks === "heat" ? 1 : 0);

  const { geometry, sheet, wear, drape, spare, legs } = useMemo(() => {
    const wear = readWear(file, template.triangles), corners = wear.at.length;
    const sheet = new BufferGeometry();
    sheet.setIndex(template.triangles);
    sheet.setAttribute("position", new BufferAttribute(Float32Array.from(template.positions), 3));
    sheet.computeVertexNormals();
    const facing = new Float32Array(corners), flat = new Float32Array(corners * 2), turned = sheet.getAttribute("normal");
    for (let c = 0; c < corners; c++) {
      const i = wear.at[c], [a, b, d] = [0, 1, 2].map((k) => wear.on[i * 3 + k]), s = wear.share[i * 2], r = wear.share[i * 2 + 1], q = 1 - s - r;
      facing[c] = turned.getZ(a) * q + turned.getZ(b) * s + turned.getZ(d) * r;
      for (let k = 0; k < 2; k++) flat[c * 2 + k] = template.uvs[a * 2 + k] * q + template.uvs[b * 2 + k] * s + template.uvs[d * 2 + k] * r;
    }
    // How far each corner lies from the top opening and from the other edges, and where it was before anyone moved. Seams are drawn from these.
    const bind = new Float32Array(corners * 3), at0 = template.positions;
    for (let c = 0; c < corners; c++) for (let k = 0; k < 3; k++) {
      const i = wear.at[c], s = wear.share[i * 2], r = wear.share[i * 2 + 1];
      bind[c * 3 + k] = at0[wear.on[i * 3] * 3 + k] * (1 - s - r) + at0[wear.on[i * 3 + 1] * 3 + k] * s + at0[wear.on[i * 3 + 2] * 3 + k] * r;
    }
    const loops = openEdges(template.triangles).loops.map((l) => ({ l, y: l.reduce((sum, v) => sum + at0[v * 3 + 1], 0) / l.length })).sort((a, b) => b.y - a.y);
    // Points along the edge, close enough together that the distance to the nearest is the distance to the line.
    const dense = (loop: number[]) => loop.flatMap((v, j) => { const w = loop[(j + 1) % loop.length]; return Array.from({ length: 12 }, (_, q) => [0, 1, 2].map((k) => at0[v * 3 + k] + (at0[w * 3 + k] - at0[v * 3 + k]) * (q / 12))).flat(); });
    const place = new BufferAttribute(bind, 3), far = (x: number) => Math.min(x, 0.08);
    const top = distances(place, dense(loops[0].l), 0.08).map(far), rest = distances(place, loops.slice(1).flatMap((x) => dense(x.l)), 0.08).map(far);
    const geometry = new BufferGeometry();
    geometry.setIndex(new BufferAttribute(wear.index, 1));
    geometry.setAttribute("bind", place);
    geometry.setAttribute("cut", new BufferAttribute(Float32Array.from({ length: corners * 2 }, (_, i) => (i % 2 ? rest : top)[i >> 1]), 2));
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(corners * 3), 3));
    geometry.setAttribute("normal", new BufferAttribute(new Float32Array(corners * 3), 3));
    geometry.setAttribute("uv", new BufferAttribute(wear.uv, 2));
    // A shopper's own photo is laid on from the front, as it was taken.
    geometry.setAttribute("flat2", new BufferAttribute(flat, 2));
    geometry.setAttribute("facing", new BufferAttribute(facing, 1));
    geometry.setAttribute("level", new BufferAttribute(new Float32Array(corners), 1));
    return { geometry, sheet, wear, legs: garment.kind === "trousers" && !garment.cut ? straightLegs(wear, bind) : null, drape: { points: new Float32Array(wear.on.length), normals: new Float32Array(wear.on.length), strain: new Float32Array(wear.on.length / 3), sheet: sheet.getAttribute("position").array as Float32Array } satisfies Drape as Drape, spare: new Float32Array(template.positions.length) };
  }, [file, template, garment.kind, garment.cut]);

  const { material, uniforms } = useMemo(() => {
    const f = FINISH[fabric.id] ?? PLAIN, print = garment.printUrl ? printTexture(garment.printUrl) : null;
    if (color) { color.colorSpace = SRGBColorSpace; color.anisotropy = 8; }
    if (relief) relief.anisotropy = 8;
    const uniforms = { heatAmount: { value: 1 }, pullAmount: { value: 0 }, printMap: { value: print } };
    const tint = new Color(garment.color);
    const sewn = SEWN[id] ?? 0;
    const material = new MeshPhysicalMaterial({
      map: color, color: color || print ? "#fff" : tint, normalMap: relief, side: DoubleSide,
      roughness: f.roughness, specularIntensity: f.specular, sheen: f.sheen, sheenRoughness: f.sheenRoughness, sheenColor: tint.clone().lerp(new Color("#fff"), 0.35),
    });
    // The women's tee was sculpted tightly to a bust. At full strength its picture reads as a body cast.
    const depth = f.relief * (id === "tee-f" ? 0.4 : 1);
    material.normalScale.set(depth, depth);
    material.defines = { ...material.defines, ...(print ? { PRINTED: "" } : {}), SEWN: sewn };
    material.customProgramCacheKey = () => `garment${!!print}${sewn}`;
    const cloth = tint.clone();
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, uniforms, { clothColor: { value: cloth }, topEdge: { value: Math.max(...template.positions.filter((_, i) => i % 3 === 1)) } });
      s.vertexShader = s.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float level;\nattribute float facing;\nattribute vec2 flat2;\nattribute vec3 bind;\nattribute vec2 cut;\nvarying vec3 vBind;\nvarying vec2 vCut;\nvarying float vLevel;\nvarying float vFacing;\nvarying vec2 vFlat;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLevel = level;\nvBind = bind;\nvCut = cut;\nvFacing = facing;\nvFlat = flat2;");
      s.fragmentShader = s.fragmentShader
        .replace("#include <common>", `#include <common>
          uniform float heatAmount;
          uniform float pullAmount;
          uniform vec3 clothColor;
          uniform sampler2D printMap;
          varying float vLevel;
          varying float vFacing;
          varying vec2 vFlat;
          varying vec3 vBind;
          varying vec2 vCut;
          uniform float topEdge;
          ${sewing}
          // Green would say "fine", so easy cloth keeps its own colour and the scale starts at yellow.
          vec3 scale(float l) {
            vec3 c = mix(vec3(1.0, 0.72, 0.03), vec3(1.0, 0.21, 0.0), smoothstep(0.45, 1.05, l));
            return mix(c, vec3(0.72, 0.0, 0.035), smoothstep(1.05, 1.8, l));
          }`)
        .replace("#include <map_fragment>", `#include <map_fragment>
          #ifdef PRINTED
          diffuseColor.rgb = vFacing > 0.0 ? texture2D(printMap, vFlat).rgb : clothColor;
          #endif
          diffuseColor.rgb *= sewn(vBind, vCut, vFacing);
          {
            float grain = clamp(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)) / max(0.02, dot(clothColor, vec3(0.3, 0.59, 0.11))), 0.45, 1.5);
            float cover = smoothstep(0.3, 0.75, vLevel) * heatAmount;
            vec3 hot = scale(vLevel) * mix(1.0, grain, 0.45);
            // Contour lines, as on an engineer's stress plot: each one joins cloth that is equally stretched.
            float band = vLevel * 6.0, wide = fwidth(band);
            float line = (1.0 - smoothstep(0.6, 1.5, abs(fract(band - 0.5) - 0.5) / max(wide, 1e-4))) * (1.0 - smoothstep(0.25, 0.6, wide));
            hot = mix(hot, hot * 0.5, line * 0.55);
            diffuseColor.rgb = mix(diffuseColor.rgb, hot, cover * 0.9);
            // With the rings shown, only cloth past the pull line blushes. Easy cloth never does.
            float past = smoothstep(${(PULLS + 0.01).toFixed(2)}, ${(PULLS + 0.12).toFixed(2)}, vLevel) * pullAmount;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.02, 0.008) * mix(1.0, grain, 0.5), past * 0.5);
          }`)
        // The inside of a leg or a sleeve gets little light.
        .replace("#include <opaque_fragment>", "if (!gl_FrontFacing) outgoingLight *= 0.45;\n#include <opaque_fragment>");
    };
    return { material, uniforms };
  }, [id, template, color, relief, fabric, garment.color, garment.printUrl]);

  useEffect(() => () => { uniforms.printMap.value?.dispose(); material.dispose(); }, [material, uniforms]);
  useEffect(() => () => { geometry.dispose(); sheet.dispose(); }, [geometry, sheet]);

  useFrame((_, dt) => {
    amount.current += ((marks === "heat" ? 1 : 0) - amount.current) * Math.min(1, dt * 8);
    uniforms.heatAmount.value = amount.current;
    uniforms.pullAmount.value += ((marks === "rings" ? 1 : 0) - uniforms.pullAmount.value) * Math.min(1, dt * 8);
    const position = sheet.getAttribute("position") as BufferAttribute, p = position.array as Float32Array, n = result.vertices;
    if (position.count !== n) return;
    const f = Math.min(frame.current, result.frames - 1), a = Math.floor(f), b = Math.min(a + 1, result.frames - 1), t = f - a;
    for (let i = 0, ia = a * n * 3, ib = b * n * 3; i < n * 3; i++) p[i] = (result.positions[ia + i] * (1 - t) + result.positions[ib + i] * t) * POSITION_UNIT;
    sheet.computeVertexNormals();
    const out = sheet.getAttribute("normal").array as Float32Array;
    calmNormals(template.edges, out, spare);
    const { points, normals, strain: pulled } = drape;
    follow(wear, p, out, points);
    legs?.(points);
    if (result.move === "sit" && result.propY !== null) clearOfDrum(points, result.propY, SEAT.radius, -SEAT.back * result.shape.scale);
    smoothNormals(wear, points, normals);
    const at = geometry.getAttribute("position"), up = geometry.getAttribute("normal"), level = geometry.getAttribute("level");
    const x = at.array, u = up.array, l = level.array, { on, share } = wear;
    const strain = (v: number) => (result.strain[a * n + v] * (1 - t) + result.strain[b * n + v] * t) * STRAIN_UNIT;
    for (let i = 0; i < pulled.length; i++) {
      const q = i * 3, s = share[i * 2], r = share[i * 2 + 1];
      pulled[i] = strain(on[q]) * (1 - s - r) + strain(on[q + 1]) * s + strain(on[q + 2]) * r;
    }
    for (let c = 0; c < wear.at.length; c++) {
      const i = wear.at[c], o = c * 3, q = i * 3;
      x[o] = points[q]; x[o + 1] = points[q + 1]; x[o + 2] = points[q + 2];
      u[o] = normals[q]; u[o + 1] = normals[q + 1]; u[o + 2] = normals[q + 2];
      l[c] = strainLevel(pulled[i], fabric.comfortStretch, fabric.maxStretch);
    }
    at.needsUpdate = up.needsUpdate = level.needsUpdate = true;
    drape.print?.(dt);
  });

  return (
    <>
      <mesh geometry={geometry} material={material} castShadow receiveShadow frustumCulled={false} />
      <Rings wear={wear} template={template} drape={drape} fabric={fabric} color={garment.color} show={marks === "rings"} />
    </>
  );
}
