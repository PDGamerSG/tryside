import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { MAX_JPEG_BYTES, checkPhoto, toCleanJpeg } from "./photo";
import { draw, shopper } from "./testing/pictures";

const codes = async (image: Buffer) => {
  const check = await checkPhoto(await toCleanJpeg(image));
  return { ok: check.ok, codes: check.issues.map((i) => i.code) };
};

describe("toCleanJpeg", () => {
  it("removes EXIF and GPS", async () => {
    const tagged = await sharp(await shopper("#2255aa"))
      .withExif({ IFD0: { Make: "PhoneMaker" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "12/1 58/1 0/1" } })
      .jpeg()
      .toBuffer();
    expect((await sharp(tagged).metadata()).exif).toBeDefined();
    expect(tagged.includes("PhoneMaker")).toBe(true);
    const { jpeg } = await toCleanJpeg(tagged);
    const meta = await sharp(jpeg).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.xmp).toBeUndefined();
    expect(jpeg.includes("PhoneMaker")).toBe(false);
    expect(jpeg.includes("Exif")).toBe(false);
  });

  it("turns the picture upright", async () => {
    // Red on the left. Orientation 6 means "turn a quarter clockwise", which puts red at the top.
    const sideways = await sharp(await draw(800, 600, "#0000ff", [{ x: 0, y: 0, w: 400, h: 600, color: "#ff0000" }]))
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const photo = await toCleanJpeg(sideways);
    expect([photo.width, photo.height]).toEqual([600, 800]);
    const at = async (top: number) =>
      sharp(photo.jpeg).extract({ left: 300, top, width: 1, height: 1 }).raw().toBuffer();
    const upper = await at(100);
    const lower = await at(700);
    expect(upper[0]).toBeGreaterThan(200);
    expect(lower[2]).toBeGreaterThan(200);
  });

  it("limits the long side and the file size", async () => {
    const noise = await sharp({
      create: { width: 3000, height: 4000, channels: 3, background: "#888", noise: { type: "gaussian", mean: 128, sigma: 60 } },
    })
      .jpeg({ quality: 80 })
      .toBuffer();
    const photo = await toCleanJpeg(noise);
    expect(photo.height).toBe(1600);
    expect(photo.width).toBe(1200);
    expect(photo.jpeg.byteLength).toBeLessThan(MAX_JPEG_BYTES);
  });

  it("refuses a file that is not a picture", async () => {
    await expect(toCleanJpeg(Buffer.from("not a picture"))).rejects.toMatchObject({ code: "PHOTO_UNREADABLE", status: 422 });
  });
});

describe("checkPhoto", () => {
  it("accepts a clear upright photo", async () => {
    expect(await codes(await shopper("#2255aa"))).toEqual({ ok: true, codes: [] });
  });

  it("blocks small, dark, washed out, blurred and strip-shaped photos", async () => {
    const good = await shopper("#2255aa");
    const dark = await sharp(good).linear(0.12, 0).jpeg().toBuffer();
    const pale = await sharp(good).linear(0.05, 245).jpeg().toBuffer();
    const blurred = await sharp(good).blur(14).jpeg().toBuffer();
    expect(await codes(await sharp(good).resize(200).toBuffer())).toMatchObject({ ok: false, codes: ["TOO_SMALL"] });
    expect((await codes(dark)).codes).toContain("TOO_DARK");
    expect((await codes(pale)).codes).toContain("TOO_BRIGHT");
    expect(await codes(blurred)).toEqual({ ok: false, codes: ["BLURRED"] });
    expect((await codes(await sharp(good).resize(1500, 500, { fit: "fill" }).toBuffer())).codes).toContain("ODD_SHAPE");
  });

  it("does not call a sharp person on a plain wall blurred", async () => {
    const plain = await draw(900, 1400, "#e8e8e8", [
      { x: 400, y: 300, w: 100, h: 120, color: "#c99b7a" },
      { x: 350, y: 430, w: 200, h: 300, color: "#2255aa" },
      { x: 370, y: 730, w: 160, h: 400, color: "#222222" },
    ]);
    expect((await codes(plain)).ok).toBe(true);
  });
});
