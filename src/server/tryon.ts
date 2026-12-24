import type { TryOn } from "clothsy-ai";
import type { Garment } from "../contracts";
import { askClaude } from "./claude";
import { clothsy, sha256 } from "./clothsy";
import { clothsyBaseUrl, env, features } from "./env";
import { ApiError, limitCaller, toApiError } from "./http";
import { TtlStore, singleton, sleep } from "./limits";
import { type PhotoIssue, checkPhoto, toCleanJpeg } from "./photo";
import { findGarment, garmentPhoto } from "./products";
import { type TryOnCheck, verifyTryOn } from "./verify";

const PHOTO_LIFE_MS = 30 * 60_000;
const RECORD_LIFE_MS = 60 * 60_000;
/** The API allows 30 checks a minute for each try-on. */
const POLL_GAP_MS = 2100;
/** Slower when another server started the try-on: each new request then begins with a check of its own. */
const UNKNOWN_POLL_GAP_MS = 2500;

export interface Timings {
  /** Sending the shopper's photo. It happens when the photo is chosen, not when they press the button. */
  uploadMs: number | null;
  /** Waiting for picture ids after the click. Close to zero when both were sent early. */
  prepareMs: number;
  queueMs: number;
  startMs: number;
  /** Click to first status answer. */
  firstPollMs: number | null;
  /** Click to the moment this server saw the finished picture. */
  finishedMs: number | null;
  polls: number;
}

interface Photo {
  jpeg: Buffer;
  uploadMs: number;
}

interface Session {
  id: string;
  garment: Garment;
  clickedAt: number;
  timings: Timings;
  last: TryOn;
  lastPollAt: number;
  polling: Promise<void> | null;
  person: Buffer | null;
  result: Buffer | null;
  check: TryOnCheck | null;
  checking: Promise<void> | null;
  checkFailed: boolean;
  /** The picture has reached the browser, so a further wait is for the check. */
  delivered: boolean;
}

export interface TryOnView {
  id: string;
  status: TryOn["status"];
  resultUrl: string | null;
  message: string | null;
  garmentId: string | null;
  label: string;
  timings: Timings | null;
  verify: TryOnCheck | null;
  verifyStatus: "waiting" | "running" | "done" | "unavailable";
  /** True only in development, when CLOTHSY_BASE_URL points at a stand-in server. */
  testServer: boolean;
}

const photos = () => singleton("photos", () => new TtlStore<Photo>(PHOTO_LIFE_MS, 100));
const records = () => singleton("records", () => new TtlStore<Session>(RECORD_LIFE_MS, 300));
const clicks = () => singleton("clicks", () => new TtlStore<Promise<Session>>(RECORD_LIFE_MS, 2000));
const finishTimes = () => singleton("finish-times", () => [] as number[]);

export async function addPhoto(input: Buffer, ip: string, garmentId?: string) {
  const service = clothsy();
  limitCaller("photo", ip, env().TRYON_PER_IP_PER_HOUR * 2);
  const garment = garmentId ? findGarment(garmentId) : undefined;
  const photo = await toCleanJpeg(input);
  const check = await checkPhoto(photo);
  if (!check.ok) {
    const issues: PhotoIssue[] = check.issues;
    throw new ApiError(422, "PHOTO_NOT_USABLE", issues.find((i) => i.blocking)?.message ?? "Please choose another photo.", {
      issues,
    });
  }
  // The shopper is still reading the page, so get the slow parts out of the way now.
  if (garment) garmentPhoto(garment).then((jpeg) => service.uploadOnce(jpeg)).catch(() => {});
  service.canStart().catch(() => {});
  const t = performance.now();
  await service.uploadOnce(photo.jpeg);
  const uploadMs = Math.round(performance.now() - t);
  const photoId = `ph_${sha256(photo.jpeg)}`;
  photos().set(photoId, { jpeg: photo.jpeg, uploadMs });
  return { photoId, expiresInSeconds: PHOTO_LIFE_MS / 1000, uploadMs, check };
}

export async function startTryOn(
  input: { photoId: string; garmentId: string; requestId: string },
  ip: string,
): Promise<TryOnView> {
  clothsy();
  const garment = findGarment(input.garmentId);
  const photo = photos().get(input.photoId);
  if (!photo) throw new ApiError(410, "PHOTO_EXPIRED", "We no longer have your photo. Please add it again.");
  return view(await begin(garment, photo.jpeg, input.requestId, ip, photo.uploadMs));
}

/** Adds another garment on top of a finished try-on. */
export async function addToOutfit(
  input: { tryonId: string; garmentId: string; requestId: string },
  ip: string,
): Promise<TryOnView> {
  const service = clothsy();
  const garment = findGarment(input.garmentId);
  const previous = await refresh(input.tryonId);
  if (previous.last.status !== "success" || !previous.last.resultUrl) {
    throw new ApiError(409, "TRYON_NOT_READY", "Wait for the first garment to finish, then add the next one.");
  }
  const bytes = previous.result ?? (await service.download(previous.last.resultUrl));
  const person = (await toCleanJpeg(bytes)).jpeg;
  return view(await begin(garment, person, input.requestId, ip, null));
}

function begin(garment: Garment, person: Buffer, requestId: string, ip: string, uploadMs: number | null): Promise<Session> {
  // The pictures are part of the key, so a reused request id can never return someone else's try-on.
  const key = sha256(`${requestId}|${garment.id}|${sha256(person)}`);
  const running = clicks().get(key);
  if (running) return running;
  limitCaller("tryon", ip, env().TRYON_PER_IP_PER_HOUR);
  const service = clothsy();
  const clickedAt = performance.now();
  const started = (async () => {
    const garmentJpeg = await garmentPhoto(garment);
    const { id, queueMs, startMs } = await service.start({ person, garment: garmentJpeg, title: garment.title, key });
    const known = records().get(id);
    if (known) return known;
    const record: Session = {
      id,
      garment,
      clickedAt,
      timings: {
        uploadMs,
        prepareMs: Math.max(0, Math.round(performance.now() - clickedAt - queueMs - startMs)),
        queueMs,
        startMs,
        firstPollMs: null,
        finishedMs: null,
        polls: 0,
      },
      last: { id, status: "pending", resultUrl: null },
      lastPollAt: -Infinity,
      polling: null,
      person,
      result: null,
      check: null,
      checking: null,
      checkFailed: false,
      delivered: false,
    };
    records().set(id, record);
    // The shopper may never come back for the result, and their photo must not outlive the promise on the privacy page.
    setTimeout(() => { record.person = null; }, PHOTO_LIFE_MS).unref();
    return record;
  })();
  clicks().set(key, started);
  started.catch(() => clicks().delete(key));
  return started;
}

/** What is known about a try-on. After a restart only the picture service still knows it. */
async function refresh(id: string): Promise<Pick<Session, "last" | "result"> & { record?: Session }> {
  const record = records().get(id);
  if (!record) return { last: await clothsy().status(id), result: null };
  if (record.last.status === "pending" && performance.now() - record.lastPollAt >= POLL_GAP_MS) {
    record.polling ??= pollOnce(record).finally(() => {
      record.polling = null;
    });
  }
  await record.polling;
  return { last: record.last, result: record.result, record };
}

async function pollOnce(record: Session): Promise<void> {
  record.lastPollAt = performance.now();
  const now = await clothsy().status(record.id);
  const elapsed = Math.round(performance.now() - record.clickedAt);
  record.timings.polls++;
  record.timings.firstPollMs ??= elapsed;
  record.last = now;
  if (now.status === "pending") return;
  record.timings.finishedMs = elapsed;
  if (now.status === "failed") {
    record.person = null;
    clothsy().creditReturned();
    return;
  }
  const times = finishTimes();
  times.push(elapsed);
  if (times.length > 200) times.shift();
  // The picture is shown at once. The accuracy check follows when it is ready.
  record.checking = check(record).catch((error) => {
    record.checkFailed = true;
    console.error("[verify]", toApiError(error).code);
  });
}

async function check(record: Session): Promise<void> {
  const person = record.person;
  if (!person || !record.last.resultUrl) return;
  record.result = await clothsy().download(record.last.resultUrl);
  record.check = await verifyTryOn(
    { person, result: record.result, product: await garmentPhoto(record.garment), declaredColour: record.garment.color },
    features().claude ? askClaude : undefined,
  );
  // Not needed any more, so the shopper's photo is let go early.
  record.person = null;
}

/**
 * Current state. With `waitMs` the answer is held back until something new
 * happens, which saves the browser a round trip and shows the picture sooner.
 */
export async function getTryOn(id: string, waitMs = 0, signal?: AbortSignal): Promise<TryOnView> {
  const deadline = performance.now() + waitMs;
  let state = await refresh(id);
  while (state.last.status === "pending") {
    const next = state.record ? state.record.lastPollAt + POLL_GAP_MS : performance.now() + UNKNOWN_POLL_GAP_MS;
    if (signal?.aborted || next > deadline) break;
    await sleep(Math.max(0, next - performance.now()), signal);
    state = await refresh(id);
  }
  const { record } = state;
  if (!record) return bare(state.last);
  if (record.checking && record.delivered && waitMs > 0) {
    await Promise.race([record.checking, sleep(Math.max(0, deadline - performance.now()), signal)]);
  }
  if (record.last.status !== "pending") record.delivered = true;
  return view(record);
}

/** Work that carries on after the answer was sent. */
export function pendingCheck(id: string): Promise<void> | null {
  return records().get(id)?.checking ?? null;
}

const FAILED = "We couldn't create your try-on. Please try another photo.";

function view(record: Session): TryOnView {
  const { last } = record;
  let verifyStatus: TryOnView["verifyStatus"] = "waiting";
  if (last.status === "failed") verifyStatus = "unavailable";
  else if (record.check) verifyStatus = "done";
  else if (last.status === "success") verifyStatus = record.checkFailed ? "unavailable" : "running";
  return {
    ...bare(last),
    garmentId: record.garment.id,
    timings: { ...record.timings },
    verify: record.check,
    verifyStatus,
  };
}

function bare(last: TryOn): TryOnView {
  return {
    id: last.id,
    status: last.status,
    resultUrl: last.resultUrl,
    message: last.status === "failed" ? FAILED : null,
    garmentId: null,
    label: "AI-generated try-on. The real fit may differ.",
    timings: null,
    verify: null,
    verifyStatus: last.status === "pending" ? "waiting" : "unavailable",
    testServer: Boolean(clothsyBaseUrl()),
  };
}

/** Median click-to-picture time since this server started. */
export function latency(): { samples: number; medianMs: number | null } {
  const sorted = [...finishTimes()].sort((a, b) => a - b);
  return { samples: sorted.length, medianMs: sorted.length ? sorted[sorted.length >> 1] : null };
}
