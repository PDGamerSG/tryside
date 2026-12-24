import { ZONES, type BodyMotion, type GarmentTemplate } from "../contracts";
import { type BodyGrid, K } from "./bodyGrid";

export const ANY_PART = 255;
const TRUNK = 1;
const PARTS = [TRUNK, 2, 4, 8, 16];
const [, LEFT_ARM, RIGHT_ARM, LEFT_LEG, RIGHT_LEG] = PARTS;
const UPPERARM = ZONES.indexOf("upperarm");
const THIGH = ZONES.indexOf("thigh");
const HIP = ZONES.indexOf("hip");

/** Cloth further from the skin than this cannot say which part of the body it belongs to. */
const TOUCHING = 0.035;
/** Wide enough to step between rows of the coarse leg mesh. */
const LINK = 0.07;
/** How far over bare skin the garment can reach: a little at the top, down to the knee from the hip. */
const REACH = 0.5;
const REACH_UPPER = 0.1;
/** Where two parts meet, both count, so there is no gap in the body at the shoulder or crotch. */
const OVERLAP = 0.09;
/** Trunk cloth meets the arm only at the armhole seam. Any further down, a swinging arm drags the side of a shirt along. */
const ARMHOLE = 0.02;
/** Points on one patch of skin stay this close to their starting distance through the move. */
const STRETCHY = 0.02;

/**
 * Which part of the garment each vertex belongs to. Sleeves and trouser legs are told apart by
 * side. A skirt has no thigh zone, so it stays part of the trunk and meets both legs.
 */
export function partsOfCloth(template: GarmentTemplate, loops: number[][]): Uint8Array {
  const { edges, edgeZone, skinIndex, skinWeight, bones, positions } = template;
  const n = positions.length / 3;
  const arm = new Int32Array(n), leg = new Int32Array(n), degree = new Int32Array(n);
  for (let e = 0; e < edgeZone.length; e++) {
    for (const v of [edges[e * 2], edges[e * 2 + 1]]) {
      degree[v]++;
      if (edgeZone[e] === UPPERARM) arm[v]++;
      if (edgeZone[e] === THIGH) leg[v]++;
    }
  }
  const out = new Uint8Array(n).fill(TRUNK);
  for (let v = 0; v < n; v++) {
    const limb = arm[v] * 2 > degree[v] ? 1 : leg[v] * 2 > degree[v] ? 2 : 0;
    if (limb === 0) continue;
    let left = 0, right = 0;
    for (let k = 0; k < 4 && bones.length > 0; k++) {
      const name = bones[skinIndex[v * 4 + k]] ?? "";
      if (name.includes("Left")) left += skinWeight[v * 4 + k];
      else if (name.includes("Right")) right += skinWeight[v * 4 + k];
    }
    if (left === right) continue;
    out[v] = limb === 1 ? (left > right ? LEFT_ARM : RIGHT_ARM) : left > right ? LEFT_LEG : RIGHT_LEG;
  }
  // An armhole crosses from arm to torso. Letting its vertices alternate would tear the edge.
  for (const loop of loops) {
    const votes = new Map<number, number>();
    for (const v of loop) votes.set(out[v], (votes.get(out[v]) ?? 0) + 1);
    const winner = [...votes].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
    for (const v of loop) out[v] = winner;
  }
  return out;
}

/**
 * Labels every body vertex with the garment parts it may touch, by walking over the skin from
 * where the garment touches it. Without this a hand hanging by the hip catches the side of a
 * shirt: the back of the hand faces the same way as the hip, so facing cannot tell them apart.
 *
 * A hand resting on the hip also looks like connected skin in any single pose, so two vertices
 * only count as neighbours when they stay together for the whole move.
 */
export function labelBody(
  grid: BodyGrid, motion: BodyMotion, template: GarmentTemplate, clothParts: Uint8Array,
  normals: Float64Array, facing: Float64Array,
): Uint8Array {
  const count = motion.bodyVertexCount;
  const n = clothParts.length;
  const body = motion.bodyPositions, cloth = motion.garmentTargets;
  const poses = [0.2, 0.4, 0.6, 0.8, 1].map((s) => Math.round((motion.frames - 1) * s));
  const between = (a: Float32Array, i: number, b: Float32Array, j: number) =>
    Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]);
  const stays = (a: Float32Array, i: number, sizeA: number, j: number, distance: number) =>
    poses.every((f) => between(a, (f * sizeA + i) * 3, body, (f * count + j) * 3) < distance + STRETCHY);

  const found = new Int32Array(K);
  const links: number[][] = Array.from({ length: count }, () => []);
  for (let b = 0; b < count; b++) {
    const i = b * 3;
    for (let c = b + 1; c < count; c++) {
      const j = c * 3;
      const dy = body[i + 1] - body[j + 1];
      if (dy > LINK || dy < -LINK) continue;
      const d = between(body, i, body, j);
      if (d > LINK || normals[i] * normals[j] + normals[i + 1] * normals[j + 1] + normals[i + 2] * normals[j + 2] < 0.2) continue;
      if (!stays(body, b, count, c, d)) continue;
      links[b].push(c);
      links[c].push(b);
    }
  }

  /** Skin vertex under each cloth vertex, or -1. */
  const under = new Int32Array(n).fill(-1);
  for (let v = 0; v < n; v++) {
    const i = v * 3;
    const near = grid.nearest(
      cloth[i], cloth[i + 1], cloth[i + 2], facing[i], facing[i + 1], facing[i + 2], 0.3, 1, ANY_PART, found, 0,
    );
    if (near === 0) continue;
    const d = between(cloth, i, body, found[0] * 3);
    if (d < TOUCHING && stays(cloth, v, n, found[0], d)) under[v] = found[0];
  }

  const walk = (startAt: (v: number) => number): Float64Array => {
    const distance = new Float64Array(count).fill(Infinity);
    let front: number[] = [];
    for (let v = 0; v < n; v++) {
      const d = startAt(v);
      if (under[v] < 0 || d >= distance[under[v]]) continue;
      distance[under[v]] = d;
      front.push(under[v]);
    }
    while (front.length > 0) {
      const next: number[] = [];
      for (const b of front) {
        for (const c of links[b]) {
          const d = distance[b] + between(body, b * 3, body, c * 3);
          if (d < distance[c] - 1e-9 && d < REACH + OVERLAP) {
            distance[c] = d;
            next.push(c);
          }
        }
      }
      front = next;
    }
    return distance;
  };

  const lower = new Uint8Array(n);
  for (let e = 0; e < template.edgeZone.length; e++) {
    const z = template.edgeZone[e];
    if (z === HIP || z === THIGH) lower[template.edges[e * 2]] = lower[template.edges[e * 2 + 1]] = 1;
  }
  const reach = walk((v) => (lower[v] ? 0 : REACH - REACH_UPPER));
  // A hanging arm touches the ribs and hips, so closeness alone would wrap a hem around it.
  const sleeved = template.edgeZone.includes(UPPERARM);
  const arms = motion.arms;
  const distances = PARTS.map((part) => walk((v) => (clothParts[v] === part ? 0 : Infinity)));
  const parts = new Uint8Array(count);
  let any = false;
  for (let b = 0; b < count; b++) {
    if (reach[b] > REACH || (arms?.[b] && !sleeved)) continue;
    const nearest = Math.min(...distances.map((d) => d[b]));
    PARTS.forEach((part, i) => {
      // Only a sleeve may touch the forearm and hand. A hem or waist has to pass inside them.
      if (arms?.[b] === 2 && part !== LEFT_ARM && part !== RIGHT_ARM) return;
      const overlap = arms?.[b] && part === TRUNK ? ARMHOLE : OVERLAP;
      if (distances[i][b] <= nearest + overlap) parts[b] |= part;
    });
    any = true;
  }
  // Nothing touches at the start, so there is nothing to go by. Let everything collide.
  return any ? parts : parts.fill(ANY_PART);
}
