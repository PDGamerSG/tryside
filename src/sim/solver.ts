import type { SimInput, SimResult } from "../contracts";
import { BodyGrid, K } from "./bodyGrid";
import { labelBody, partsOfCloth } from "./bodyParts";
import { StrainMeter, measureRideUp } from "./measure";
import { THICKNESS, restShape } from "./rest";
import { RingMeter, summariseRings } from "./rings";
import { squeezeOf } from "./squeeze";
import { buildTopology, colourOrder } from "./topology";

/**
 * About a third of real gravity. One solver pass per step lets hanging cloth sag in proportion to
 * its weight, far more than real thread would, so the full load makes shirts creep down the body.
 */
const GRAVITY = -3.4;
/**
 * Share of its sideways offset every vertex recovers per step, standing in for the friction,
 * seams and layers that keep real clothes from wandering. It never pulls cloth onto the body, so
 * loose sizes still hang loose. Raising it hides ride-up.
 */
const GUIDE = 0.0015;
const DEFAULT_SUBSTEPS = 10;
/** Frames of settling before the move starts. */
const WARMUP_FRAMES = 18;
/** Share of the settling time over which the garment shrinks from its start pose to its true size. */
const WARMUP_BLEND = 0.5;
/** Newtons per metre of cloth width at full stretch, used to derive stiffness. */
const TENSION_AT_MAX = 60;
/** Cloth buckles in folds finer than the mesh, so it barely resists being squashed. */
const SLACK_GAIN = 0.1;
/** Cloth pulled on the bias shears easily. Relative to pulling along the threads. */
const BIAS_GAIN = 0.1;
/**
 * Where the skeleton squeezes the cloth, bending changes over from springs between triangle tips to
 * a pull that opens folds. The springs also resist squashing. That gives loose cloth its folds, but
 * on a raised shoulder there is far more cloth than room and they roll it up into a standing flap.
 * These are the shares of shortening where the change starts and where it is complete.
 */
const SQUEEZE_FROM = 0.2;
const SQUEEZE_FULL = 0.3;
/** Newtons per metre on a pair folded right over. It grows with the square of the fold, so soft folds stay. */
const CREASE = 80;
/** Stitching keeps a hem line even. Share of the unevenness removed per step. */
const RIM_SMOOTHING = 0.2;
/** Per second. Cloth motion is measured against the body, so this calms it without holding it back. */
const DRAG = 25;
const MAX_SPEED = 2;
/** Fraction of its offset a fully held vertex recovers per step. Low enough to let it slide. */
const HOLD_PULL = 0.08;
/** Deepest correction per step, metres. Anything deeper is worked off over several steps. */
const MAX_PUSH = 0.006;
/** Beyond this sideways offset the nearest body vertex says nothing about inside or outside. */
const MAX_LATERAL = 0.04;
/** Steps between contact plane refits. The body turns very little in that time. */
const REFIT_EVERY = 5;
/** Frames between neighbour searches. Cloth slides less than one body vertex in that time. */
const SEARCH_EVERY = 3;
/** Cloth starts each frame outside the body, so anything deeper than this is another limb. */
const MAX_DEPTH = 0.035;
/** Lowest dot product between cloth facing and body facing for the two to touch. */
const FACING = -0.2;

export function simulate(input: SimInput, onProgress?: (fraction: number) => void): SimResult {
  const { template, size, fabric, motion } = input;
  const substeps = Math.max(1, Math.round(input.substeps ?? DEFAULT_SUBSTEPS));
  const { frames, bodyVertexCount: bodyCount, garmentTargets: targets } = motion;
  const n = template.positions.length / 3;
  const n3 = n * 3;
  const { edges, triangles, hold } = template;
  const edgeCount = edges.length / 2;
  if (targets.length !== frames * n3) throw new Error("garmentTargets does not match the template");
  if (motion.bodyPositions.length !== frames * bodyCount * 3) throw new Error("bodyPositions does not match the vertex count");

  const rest = restShape(template, size, targets);
  const topo = buildTopology(template, rest);
  const rings = new RingMeter(template, rest);
  const clothParts = partsOfCloth(template, topo.loops);
  const meter = new StrainMeter(template, rest);
  const dt = 1 / (motion.fps * substeps);
  const dt2 = dt * dt;
  const guide = (GUIDE * DEFAULT_SUBSTEPS) / substeps;
  const holdPull = (HOLD_PULL * DEFAULT_SUBSTEPS) / substeps;

  const x = new Float64Array(n3);
  const prev = new Float64Array(n3);
  const vel = new Float64Array(n3);
  /** Where the skeleton takes each vertex this step. Riding along keeps fast limbs from outrunning the cloth. */
  const carried = new Float64Array(n3);
  const invMass = new Float64Array(n);
  const typicalArea = topo.vertexArea.slice().sort()[n >> 1] || 1e-4;
  for (let v = 0; v < n; v++) {
    // Slivers in the mesh would otherwise make featherweight vertices that never settle.
    const area = Math.min(2 * typicalArea, Math.max(0.5 * typicalArea, topo.vertexArea[v]));
    invMass[v] = 1 / (fabric.weight * area);
  }

  const order = colourOrder(edges, rest.girthShare, n);
  const edgeA = order.map((e) => edges[e * 2] * 3);
  const edgeB = order.map((e) => edges[e * 2 + 1] * 3);
  const restTrue = Float64Array.from(order, (e) => rest.length[e]);
  const restNow = restTrue.slice();
  const pullGain = new Float64Array(edgeCount);
  const pushGain = new Float64Array(edgeCount);
  const capLength = new Float64Array(edgeCount);
  const shareA = new Float64Array(edgeCount);
  const membrane = TENSION_AT_MAX / Math.max(0.01, fabric.maxStretch);
  for (let e = 0; e < edgeCount; e++) {
    const wa = invMass[edgeA[e] / 3], wb = invMass[edgeB[e] / 3];
    const l = restTrue[e];
    const stiffness = (membrane * Math.max(topo.edgeArea[order[e]], 0.1 * l * l)) / (l * l);
    pullGain[e] = (wa + wb) / (wa + wb + 1 / (stiffness * dt2));
    const along = 2 * rest.girthShare[order[e]] - 1;
    // A hem or neckline is stitched, so its rim holds its length whichever way it runs.
    const bias = topo.rim[order[e]] ? 1 : BIAS_GAIN + (1 - BIAS_GAIN) * along * along;
    pullGain[e] *= bias;
    pushGain[e] = pullGain[e] * SLACK_GAIN;
    capLength[e] = l * (1 + fabric.maxStretch / bias);
    shareA[e] = wa / (wa + wb);
  }

  const { bendVerts, bendShare, bendSpan, bendRest, tetherPairs, tetherRest } = topo;
  const bendCount = bendRest.length;
  const bendGain = new Float64Array(bendCount);
  const bendStiffness = 0.1 + 5 * fabric.bend * fabric.bend;
  const creaseGain = new Float64Array(bendCount);
  /** How far each of the four corners moves when a pair opens, and how easily the whole pair does. */
  const openMove = new Float64Array(bendCount * 4);
  const openEase = new Float64Array(bendCount);
  const squeeze = squeezeOf(edges, targets, frames, n);
  for (let b = 0; b < bendCount; b++) {
    const squeezed = (squeeze[bendVerts[b * 4]] + squeeze[bendVerts[b * 4 + 1]]) / 2;
    const change = Math.min(1, Math.max(0, (squeezed - SQUEEZE_FROM) / (SQUEEZE_FULL - SQUEEZE_FROM)));
    const w = invMass[bendVerts[b * 4 + 2]] + invMass[bendVerts[b * 4 + 3]];
    bendGain[b] = (1 - change) * 0.5 * (w / (w + 1 / (bendStiffness * dt2)));
    creaseGain[b] = (change * CREASE * dt2) / (bendSpan[b] * bendSpan[b] + 1e-12);
    for (let k = b * 4; k < b * 4 + 4; k++) {
      openMove[k] = invMass[bendVerts[k]] * bendShare[k];
      openEase[b] += openMove[k] * bendShare[k];
    }
  }
  const tetherCount = tetherRest.length;

  const body0 = new Float64Array(bodyCount * 3);
  const body1 = new Float64Array(bodyCount * 3);
  const bodyMid = new Float64Array(bodyCount * 3);
  const normal0 = new Float64Array(bodyCount * 3);
  const normal1 = new Float64Array(bodyCount * 3);
  const normalMid = new Float64Array(bodyCount * 3);
  const target0 = new Float64Array(n3);
  const target1 = new Float64Array(n3);
  const facing = new Float64Array(n3);
  const near = new Int32Array(n * K);
  const nearCount = new Int32Array(n);
  const grid = new BodyGrid(bodyCount);
  const dist = new Float64Array(K);
  const planeOn = new Uint8Array(n);
  const touching = new Uint8Array(n);
  const planeN = new Float64Array(n3);
  const planeD = new Float64Array(n);
  /** Body movement under each contact over the whole frame. */
  const drift = new Float64Array(n3);
  let planeTime = 0;
  let facingSign = 0;

  function loadFrame(from: number, to: number, search: boolean): void {
    const b3 = bodyCount * 3;
    for (let i = 0; i < b3; i++) {
      body0[i] = motion.bodyPositions[from * b3 + i];
      body1[i] = motion.bodyPositions[to * b3 + i];
      bodyMid[i] = (body0[i] + body1[i]) / 2;
      normal0[i] = motion.bodyNormals[from * b3 + i];
      normal1[i] = motion.bodyNormals[to * b3 + i];
      normalMid[i] = (normal0[i] + normal1[i]) / 2;
    }
    for (let i = 0; i < n3; i++) {
      target0[i] = targets[from * n3 + i];
      target1[i] = targets[to * n3 + i];
    }
    if (!search) return;
    computeFacing();
    grid.build(bodyMid, normalMid);
  }

  /** Outward direction of the cloth as the skeleton carries it. */
  function computeFacing(): void {
    facing.fill(0);
    for (let t = 0; t < triangles.length; t += 3) {
      const a = triangles[t] * 3, b = triangles[t + 1] * 3, c = triangles[t + 2] * 3;
      const ux = target1[b] - target1[a], uy = target1[b + 1] - target1[a + 1], uz = target1[b + 2] - target1[a + 2];
      const vx = target1[c] - target1[a], vy = target1[c + 1] - target1[a + 1], vz = target1[c + 2] - target1[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      facing[a] += nx; facing[a + 1] += ny; facing[a + 2] += nz;
      facing[b] += nx; facing[b + 1] += ny; facing[b + 2] += nz;
      facing[c] += nx; facing[c + 1] += ny; facing[c + 2] += nz;
    }
    const flip = facingSign < 0 ? -1 : 1;
    for (let i = 0; i < n3; i += 3) {
      const l = flip * (Math.hypot(facing[i], facing[i + 1], facing[i + 2]) || 1);
      facing[i] /= l;
      facing[i + 1] /= l;
      facing[i + 2] /= l;
    }
  }

  /** Templates may wind their triangles either way, so let the body decide which side is out. */
  function orientFacing(): void {
    let vote = 0;
    const one = new Int32Array(K);
    for (let v = 0; v < n; v++) {
      const i = v * 3;
      if (grid.nearest(target0[i], target0[i + 1], target0[i + 2], 0, 0, 0, -1, 2, 255, one, 0) === 0) continue;
      const b = one[0] * 3;
      vote += facing[i] * normal0[b] + facing[i + 1] * normal0[b + 1] + facing[i + 2] * normal0[b + 2];
    }
    facingSign = vote < 0 ? -1 : 1;
    computeFacing();
    grid.parts.set(labelBody(grid, motion, template, clothParts, normal0, facing));
  }

  function findNeighbours(maxDepth: number): void {
    for (let v = 0; v < n; v++) {
      const i = v * 3;
      // Tight cloth moves with the body, loose cloth does not. Half way serves both.
      const px = x[i] + (target1[i] - target0[i]) / 2;
      const py = x[i + 1] + (target1[i + 1] - target0[i + 1]) / 2;
      const pz = x[i + 2] + (target1[i + 2] - target0[i + 2]) / 2;
      const rx = facing[i], ry = facing[i + 1], rz = facing[i + 2];
      const offset = v * K;
      const part = clothParts[v];
      let count = grid.nearest(px, py, pz, rx, ry, rz, FACING, 1, part, near, offset);
      if (count < 3 && maxDepth === Infinity) count = grid.nearest(px, py, pz, rx, ry, rz, FACING, 3, part, near, offset);
      if (count > 0) {
        const b = near[offset] * 3;
        const dx = px - bodyMid[b], dy = py - bodyMid[b + 1], dz = pz - bodyMid[b + 2];
        const bx = normalMid[b], by = normalMid[b + 1], bz = normalMid[b + 2];
        const height = dx * bx + dy * by + dz * bz;
        const lateral = dx * dx + dy * dy + dz * dz - height * height;
        if (lateral > MAX_LATERAL * MAX_LATERAL || height < -maxDepth) {
          count = 0;
        } else {
          let kept = 1;
          for (let k = 1; k < count; k++) {
            const c = near[offset + k] * 3;
            if (normalMid[c] * bx + normalMid[c + 1] * by + normalMid[c + 2] * bz > 0.3) near[offset + kept++] = near[offset + k];
          }
          count = kept;
        }
      }
      nearCount[v] = count;
    }
  }

  function solveEdge(e: number): void {
    const a = edgeA[e], b = edgeB[e];
    const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2];
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (l < 1e-9) return;
    const r = restNow[e];
    const c = l - r;
    let move = c * (c > 0 ? pullGain[e] : pushGain[e]);
    const over = l - capLength[e];
    if (over > move && capped) move = over;
    const s = move / l;
    const sa = s * shareA[e], sb = s - sa;
    x[a] -= dx * sa; x[a + 1] -= dy * sa; x[a + 2] -= dz * sa;
    x[b] += dx * sb; x[b + 1] += dy * sb; x[b + 2] += dz * sb;
  }

  function solveBending(): void {
    for (let i = 0; i < bendCount; i++) {
      if (bendGain[i] > 0) pushTipsApart(i);
      if (creaseGain[i] > 0) openFold(i);
    }
  }

  function pushTipsApart(i: number): void {
    const a = bendVerts[i * 4 + 2] * 3, b = bendVerts[i * 4 + 3] * 3;
    const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2];
    const l2 = dx * dx + dy * dy + dz * dz;
    const r = bendRest[i];
    if (l2 >= r * r || l2 < 1e-12) return;
    const l = Math.sqrt(l2);
    const s = ((l - r) / l) * bendGain[i];
    x[a] -= dx * s; x[a + 1] -= dy * s; x[a + 2] -= dz * s;
    x[b] += dx * s; x[b + 1] += dy * s; x[b + 2] += dz * s;
  }

  /** Evenly squashed cloth feels nothing here, and a pair folded right over still opens. */
  function openFold(i: number): void {
    let fx = 0, fy = 0, fz = 0;
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const v = bendVerts[k] * 3, share = bendShare[k];
      fx += share * x[v]; fy += share * x[v + 1]; fz += share * x[v + 2];
    }
    const pull = creaseGain[i] * (fx * fx + fy * fy + fz * fz);
    const g = pull / (1 + pull * openEase[i]);
    for (let k = i * 4; k < i * 4 + 4; k++) {
      const v = bendVerts[k] * 3, m = g * openMove[k];
      x[v] -= m * fx; x[v + 1] -= m * fy; x[v + 2] -= m * fz;
    }
  }

  function solveTethers(slack: number): void {
    for (let i = 0; i < tetherCount; i++) {
      const a = tetherPairs[i * 2] * 3, b = tetherPairs[i * 2 + 1] * 3;
      const dx = x[a] - x[b], dy = x[a + 1] - x[b + 1], dz = x[a + 2] - x[b + 2];
      const l2 = dx * dx + dy * dy + dz * dz;
      const r = tetherRest[i] * slack;
      if (l2 <= r * r) continue;
      const l = Math.sqrt(l2);
      const s = (0.5 * (l - r)) / l;
      x[a] -= dx * s; x[a + 1] -= dy * s; x[a + 2] -= dz * s;
      x[b] += dx * s; x[b + 1] += dy * s; x[b + 2] += dz * s;
    }
  }

  function solveHold(t: number): void {
    for (let v = 0; v < n; v++) {
      const i = v * 3;
      const dx = target0[i] + (target1[i] - target0[i]) * t - x[i];
      const dy = target0[i + 1] + (target1[i + 1] - target0[i + 1]) * t - x[i + 1];
      const dz = target0[i + 2] + (target1[i + 2] - target0[i + 2]) * t - x[i + 2];
      const h = hold[v] * holdPull;
      const fx = facing[i], fy = facing[i + 1], fz = facing[i + 2];
      const out = (dx * fx + dy * fy + dz * fz) * guide;
      const g = h + guide;
      x[i] += dx * g - fx * out;
      x[i + 1] += dy * g - fy * out;
      x[i + 2] += dz * g - fz * out;
    }
  }

  /** Evens out how far neighbouring rim vertices have moved from the skeleton's pose, against sawtooth edges. */
  function smoothRims(t: number): void {
    for (const loop of topo.loops) {
      const count = loop.length;
      const offset = (v: number, k: number) => x[v * 3 + k] - target0[v * 3 + k] - (target1[v * 3 + k] - target0[v * 3 + k]) * t;
      for (let k = 0; k < 3; k++) {
        const first = offset(loop[0], k);
        let before = offset(loop[count - 1], k);
        let here = first;
        for (let i = 0; i < count; i++) {
          const after = i + 1 < count ? offset(loop[i + 1], k) : first;
          x[loop[i] * 3 + k] += RIM_SMOOTHING * ((before + after) / 2 - here);
          before = here;
          here = after;
        }
      }
    }
  }

  /**
   * Fits a smooth contact plane under each cloth vertex. Averaged tangent planes sit outside a
   * curved surface and the averaged point sits inside it by the same amount, so their mean
   * follows the curve between body vertices.
   */
  function fitPlanes(t: number): void {
    planeTime = t;
    for (let v = 0; v < n; v++) {
      const count = nearCount[v];
      planeOn[v] = 0;
      touching[v] = 0;
      if (count === 0) continue;
      const i = v * 3, offset = v * K;
      const px = x[i], py = x[i + 1], pz = x[i + 2];
      let far = 0;
      for (let k = 0; k < count; k++) {
        const b = near[offset + k] * 3;
        const dx = px - body0[b] - (body1[b] - body0[b]) * t;
        const dy = py - body0[b + 1] - (body1[b + 1] - body0[b + 1]) * t;
        const dz = pz - body0[b + 2] - (body1[b + 2] - body0[b + 2]) * t;
        const d = dx * dx + dy * dy + dz * dz;
        dist[k] = d;
        if (d > far) far = d;
      }
      far = far * 1.1 + 1e-12;
      let sw = 0, cx = 0, cy = 0, cz = 0, nx = 0, ny = 0, nz = 0, planes = 0, mx = 0, my = 0, mz = 0;
      for (let k = 0; k < count; k++) {
        const b = near[offset + k] * 3;
        const f = 1 - dist[k] / far;
        const w = f * f;
        const qx = body1[b] - body0[b], qy = body1[b + 1] - body0[b + 1], qz = body1[b + 2] - body0[b + 2];
        const bx = body0[b] + qx * t, by = body0[b + 1] + qy * t, bz = body0[b + 2] + qz * t;
        const ax = normal0[b] + (normal1[b] - normal0[b]) * t;
        const ay = normal0[b + 1] + (normal1[b + 1] - normal0[b + 1]) * t;
        const az = normal0[b + 2] + (normal1[b + 2] - normal0[b + 2]) * t;
        sw += w;
        cx += w * bx; cy += w * by; cz += w * bz;
        nx += w * ax; ny += w * ay; nz += w * az;
        mx += w * qx; my += w * qy; mz += w * qz;
        planes += w * ((px - bx) * ax + (py - by) * ay + (pz - bz) * az);
      }
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-9) continue;
      nx /= nl; ny /= nl; nz /= nl;
      const height = 0.5 * (planes / sw + (px - cx / sw) * nx + (py - cy / sw) * ny + (pz - cz / sw) * nz);
      planeOn[v] = 1;
      planeN[i] = nx; planeN[i + 1] = ny; planeN[i + 2] = nz;
      planeD[v] = nx * px + ny * py + nz * pz - height + THICKNESS;
      drift[i] = mx / sw; drift[i + 1] = my / sw; drift[i + 2] = mz / sw;
    }
  }

  function solveContacts(t0: number, t: number, grip: number): void {
    const step = t - t0, since = t - planeTime;
    for (let v = 0; v < n; v++) {
      if (planeOn[v] === 0) continue;
      const i = v * 3;
      const nx = planeN[i], ny = planeN[i + 1], nz = planeN[i + 2];
      const mx = drift[i], my = drift[i + 1], mz = drift[i + 2];
      touching[v] = 0;
      const depth = planeD[v] + (nx * mx + ny * my + nz * mz) * since - nx * x[i] - ny * x[i + 1] - nz * x[i + 2];
      if (depth <= 0) continue;
      touching[v] = 1;
      const push = depth < MAX_PUSH ? depth : MAX_PUSH;
      const ux = x[i] + nx * push, uy = x[i + 1] + ny * push, uz = x[i + 2] + nz * push;
      const rx = ux - prev[i] - mx * step, ry = uy - prev[i + 1] - my * step, rz = uz - prev[i + 2] - mz * step;
      const rn = rx * nx + ry * ny + rz * nz;
      const tx = rx - rn * nx, ty = ry - rn * ny, tz = rz - rn * nz;
      const slide2 = tx * tx + ty * ty + tz * tz;
      const limit = grip * push;
      const s = slide2 <= limit * limit ? 1 : limit / Math.sqrt(slide2);
      x[i] = ux - tx * s; x[i + 1] = uy - ty * s; x[i + 2] = uz - tz * s;
    }
  }

  // The last step of a frame always refits, so what gets recorded sits on the true surface.
  const refitAt = (k: number) => (substeps - 1 - k) % REFIT_EVERY === 0 || k === 0;

  /** Off while the garment is still shrinking to size. */
  let capped = false;
  let sweep = 0;
  function step(refit: boolean, t0: number, t1: number, gravity: number, keep: number, grip: number, slack: number): void {
    const fall = GRAVITY * gravity * dt2;
    for (let i = 0; i < n3; i++) {
      prev[i] = x[i];
      carried[i] = (target1[i] - target0[i]) * (t1 - t0);
      x[i] += vel[i] * dt + carried[i];
    }
    for (let i = 1; i < n3; i += 3) x[i] += fall;
    solveHold(t1);
    solveTethers(slack);
    solveBending();
    // Alternating direction keeps the solve order from slowly twisting the garment.
    if (sweep++ & 1) for (let e = edgeCount - 1; e >= 0; e--) solveEdge(e);
    else for (let e = 0; e < edgeCount; e++) solveEdge(e);
    smoothRims(t1);
    if (refit) fitPlanes(t1);
    solveContacts(t0, t1, grip);
    const maxMove = MAX_SPEED * dt;
    for (let i = 0; i < n3; i += 3) {
      const dx = x[i] - prev[i] - carried[i], dy = x[i + 1] - prev[i + 1] - carried[i + 1], dz = x[i + 2] - prev[i + 2] - carried[i + 2];
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const s = ((l > maxMove ? maxMove / l : 1) * keep) / dt;
      let vx = dx * s, vy = dy * s, vz = dz * s;
      if (touching[i / 3]) {
        // Being pushed out of the body must not turn into a launch away from it.
        const nx = planeN[i], ny = planeN[i + 1], nz = planeN[i + 2];
        const away = vx * nx + vy * ny + vz * nz;
        if (away > 0) {
          vx -= away * nx;
          vy -= away * ny;
          vz -= away * nz;
        }
      }
      vel[i] = vx;
      vel[i + 1] = vy;
      vel[i + 2] = vz;
    }
  }

  loadFrame(0, 0, true);
  orientFacing();
  x.set(target0);

  const warmSteps = WARMUP_FRAMES * substeps;
  const startLength = new Float64Array(edgeCount);
  // The skinned pose can sit inside a shopper who is bigger than the template, so lift it out first.
  findNeighbours(Infinity);
  for (let k = 0; k < 60; k++) {
    prev.set(x);
    fitPlanes(0);
    solveContacts(0, 0, 0);
  }
  for (let e = 0; e < edgeCount; e++) {
    const a = edgeA[e], b = edgeB[e];
    startLength[e] = Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]);
  }
  for (let k = 0; k < warmSteps; k++) {
    if (k % substeps === 0) findNeighbours(Infinity);
    const u = Math.min(1, (k + 1) / (warmSteps * WARMUP_BLEND));
    const blend = u * u * (3 - 2 * u);
    if (k <= warmSteps * WARMUP_BLEND) {
      for (let e = 0; e < edgeCount; e++) restNow[e] = startLength[e] + (restTrue[e] - startLength[e]) * blend;
    }
    capped = u === 1;
    step(refitAt(k % substeps), 0, 0, blend, 0.96, fabric.friction * blend, 1 + (1 - blend));
  }
  restNow.set(restTrue);

  const positions = new Float32Array(frames * n3);
  const strain = new Float32Array(frames * n);
  const ringStrain = new Float64Array(frames * rings.count);
  positions.set(x, 0);
  meter.measure(x, strain, 0);
  rings.measure(x, ringStrain, 0);
  const keep = Math.exp(-DRAG * dt);
  for (let f = 1; f < frames; f++) {
    const search = (f - 1) % SEARCH_EVERY === 0;
    loadFrame(f - 1, f, search);
    if (search) findNeighbours(MAX_DEPTH);
    for (let k = 0; k < substeps; k++) step(refitAt(k), k / substeps, (k + 1) / substeps, 1, keep, fabric.friction, 1);
    positions.set(x, f * n3);
    meter.measure(x, strain, f * n);
    rings.measure(x, ringStrain, f * rings.count);
    onProgress?.(f / Math.max(1, frames - 1));
  }

  const { zones, worstFrame } = summariseRings(rings, ringStrain, frames);
  return {
    move: motion.move,
    size: size.label,
    frames,
    positions,
    strain,
    zones,
    rideUpCm: measureRideUp(template, rest, positions, targets, frames),
    worstFrame,
  };
}
