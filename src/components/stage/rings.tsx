"use client";
import { useEffect, useMemo } from "react";
import { BufferAttribute, Color, InstancedBufferAttribute, InstancedBufferGeometry, ShaderMaterial } from "three";
import type { Fabric, GarmentTemplate } from "@/contracts";
import type { Wear } from "@/cloth/wear";
import { EXAGGERATED, PULLS, strainLevel } from "@/lib/strain";

/** Metres between ring centres, and a ring's own radius. */
const GAP = 0.046, RADIUS = 0.0125;

/** Evenly spaced places on the garment, in rows, as if the cloth had been printed with a grid before it was sewn. */
export function ringPlaces(wear: Wear, template: GarmentTemplate): number[] {
  const n = wear.share.length / 2, p = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const s = wear.share[i * 2], r = wear.share[i * 2 + 1], w = [1 - s - r, s, r];
    for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) p[i * 3 + c] += template.positions[wear.on[i * 3 + k] * 3 + c] * w[k];
  }
  const row = GAP * 0.87, order = Array.from({ length: n }, (_, i) => i).filter((i) => Math.abs(p[i * 3 + 1] / row - Math.round(p[i * 3 + 1] / row)) < 0.16);
  // Row by row, and around each row from the middle of the front, so left and right match.
  order.sort((a, b) => Math.round(p[b * 3 + 1] / row) - Math.round(p[a * 3 + 1] / row) || Math.abs(Math.atan2(p[a * 3], p[a * 3 + 2])) - Math.abs(Math.atan2(p[b * 3], p[b * 3 + 2])));
  const taken = new Map<string, number[]>(), cell = (x: number) => Math.floor(x / GAP), out: number[] = [];
  for (const i of order) {
    const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
    let free = true;
    for (let a = -1; a < 2 && free; a++) for (let b = -1; b < 2 && free; b++) for (let c = -1; c < 2 && free; c++)
      for (const j of taken.get(`${cell(x) + a},${cell(y) + b},${cell(z) + c}`) ?? [])
        if ((p[j * 3] - x) ** 2 + (p[j * 3 + 1] - y) ** 2 + (p[j * 3 + 2] - z) ** 2 < (GAP * 0.94) ** 2) { free = false; break; }
    if (!free) continue;
    out.push(i);
    const k = `${cell(x)},${cell(y)},${cell(z)}`;
    taken.set(k, [...(taken.get(k) ?? []), i]);
  }
  return out;
}

/** Where the garment is in the frame being drawn: its points, their normals and stretch, and the sheet beneath. */
export interface Drape { points: Float32Array; normals: Float32Array; strain: Float32Array; sheet: Float32Array;
  /** Moves the rings to match. The garment calls it once its own points are in place, so both are always from the same moment. */
  print?: (dt: number) => void }

interface Props { wear: Wear; template: GarmentTemplate; drape: Drape; fabric: Fabric; color: string; show: boolean }

/** The ring test: a round ring is easy cloth, an oval one is stretched, and a red one is stretched past comfort. */
export function Rings({ wear, template, drape, fabric, color, show }: Props) {
  const places = useMemo(() => ringPlaces(wear, template), [wear, template]);
  const geometry = useMemo(() => {
    const g = new InstancedBufferGeometry(), n = places.length;
    g.setAttribute("position", new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute("at", new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("up", new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("around", new InstancedBufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute("pull", new InstancedBufferAttribute(new Float32Array(n * 2), 2));
    g.instanceCount = n;
    return g;
  }, [places]);
  /** For each ring, the sheet corners whose difference points around the body. */
  const girth = useMemo(() => places.map((i) => {
    const [a, b, c] = [0, 1, 2].map((k) => wear.on[i * 3 + k]), p = template.positions;
    const e = [b, c].map((v) => [0, 1, 2].map((k) => p[v * 3 + k] - p[a * 3 + k]));
    // Blend the two sides so that the lengthwise part cancels.
    const [m, n] = [e[0][1], e[1][1]];
    const mix = Math.abs(m - n) < 1e-6 ? [1, 0] : [-n / (m - n), m / (m - n)];
    const l = Math.hypot(mix[0], mix[1]) || 1;
    return { a, b, c, m: mix[0] / l, n: mix[1] / l };
  }), [places, wear, template]);

  const material = useMemo(() => {
    const c = new Color(color), light = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b > 0.25;
    return new ShaderMaterial({
      transparent: true, depthWrite: false, side: 2,
      uniforms: { ink: { value: new Color(light ? "#101b3b" : "#ffffff") }, soft: { value: light ? 0.8 : 0.66 }, thick: { value: light ? 0.17 : 0.11 }, amount: { value: 0 }, radius: { value: RADIUS } },
      vertexShader: /* glsl */ `
        attribute vec3 at; attribute vec3 up; attribute vec3 around; attribute vec2 pull;
        uniform float radius;
        varying vec2 vAt; varying vec2 vShape; varying float vLevel; varying float vFacing;
        void main() {
          vec3 n = normalize(up), t = normalize(around - n * dot(around, n)), b = cross(n, t);
          float grow = clamp(pull.x * ${EXAGGERATED.toFixed(1)}, 0.0, 1.25);
          vShape = vec2(1.0 + grow, 1.0 / (1.0 + 0.35 * grow));
          vLevel = pull.y;
          // A ring that pulls is drawn larger, so the place is seen from across the room.
          float size = radius * (1.0 + 0.3 * smoothstep(${(PULLS - 0.06).toFixed(2)}, ${(PULLS + 0.02).toFixed(2)}, vLevel));
          vec2 reach = position.xy * (vShape * size + 0.004);
          vAt = reach / size;
          vec4 seen = modelViewMatrix * vec4(at + t * reach.x + b * reach.y + n * 0.0012, 1.0);
          vFacing = dot(normalize(normalMatrix * n), normalize(-seen.xyz));
          // A ring is printed on the cloth, so a small fold must not cut through it.
          seen.xyz *= 1.0 - 0.006 / length(seen.xyz);
          gl_Position = projectionMatrix * seen;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 ink; uniform float soft; uniform float thick; uniform float amount;
        varying vec2 vAt; varying vec2 vShape; varying float vLevel; varying float vFacing;
        void main() {
          // Distance to the oval's line, near enough for a thin stroke.
          vec2 q = vAt / vShape;
          float r = length(q), d = (r - 1.0) * r / max(length(q / vShape), 1e-3), aa = fwidth(d);
          float hot = smoothstep(${(PULLS - 0.06).toFixed(2)}, ${(PULLS + 0.02).toFixed(2)}, vLevel), wide = mix(thick, 0.36, hot);
          // Past the fabric's own limit the ring breaks, as it does in the table.
          float broken = smoothstep(1.97, 2.0, vLevel) * step(0.62, fract(atan(q.y, q.x) * 0.9549));
          float line = 1.0 - smoothstep(wide - aa, wide + aa, abs(d)), edge = 1.0 - smoothstep(wide + 0.1 - aa, wide + 0.1 + aa, abs(d));
          vec3 red = mix(vec3(1.0, 0.045, 0.01), vec3(0.78, 0.006, 0.006), smoothstep(1.4, 2.0, vLevel));
          vec3 c = mix(mix(ink, vec3(1.0), hot), mix(ink, red, hot), line);
          float cover = mix(line * soft, edge, hot);
          float a = cover * (1.0 - broken) * smoothstep(0.2, 0.5, vFacing) * amount;
          if (a < 0.01) discard;
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
  }, [color]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useEffect(() => {
    drape.print = (dt) => {
    const amount = material.uniforms.amount;
    amount.value += ((show ? 1 : 0) - amount.value) * Math.min(1, dt * 8);
    if (amount.value < 0.01) return;
    const at = geometry.getAttribute("at"), up = geometry.getAttribute("up"), around = geometry.getAttribute("around"), pull = geometry.getAttribute("pull");
    const { points, normals, strain, sheet } = drape;
    places.forEach((i, k) => {
      const g = girth[k], a = g.a * 3, b = g.b * 3, c = g.c * 3;
      for (let x = 0; x < 3; x++) {
        at.array[k * 3 + x] = points[i * 3 + x];
        up.array[k * 3 + x] = normals[i * 3 + x];
        around.array[k * 3 + x] = (sheet[b + x] - sheet[a + x]) * g.m + (sheet[c + x] - sheet[a + x]) * g.n;
      }
      const s = strain[i];
      pull.array[k * 2] = s;
      pull.array[k * 2 + 1] = strainLevel(s, fabric.comfortStretch, fabric.maxStretch);
    });
    at.needsUpdate = up.needsUpdate = around.needsUpdate = pull.needsUpdate = true;
    };
    return () => { drape.print = undefined; };
  }, [drape, places, girth, geometry, material, fabric, show]);

  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
