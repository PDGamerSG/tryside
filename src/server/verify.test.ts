import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";
import type { AskClaude } from "./claude";
import { ciede2000, hexToLab, type Lab } from "./color";
import { draw, productPhoto, shopper } from "./testing/pictures";
import { type DetailCheck, verifyTryOn } from "./verify";

const RED = "#b03030";
const answer = (d: Partial<DetailCheck>): AskClaude =>
  vi.fn(async () => ({ print: "same", neckline: "same", sleeveLength: "same", closure: "same", ...d })) as unknown as AskClaude;

describe("verifyTryOn", () => {
  it("reports a match when the garment took the product's colour", async () => {
    const check = await verifyTryOn({ person: await shopper("#2255aa"), result: await shopper(RED), product: await productPhoto(RED) });
    expect(check.verdict).toBe("match");
    expect(check.colour.deltaE00).toBeLessThan(2);
    // The top is 240 by 280 of 600 by 900.
    expect(check.garmentArea).toBeCloseTo((240 * 280) / (600 * 900), 1);
    expect(check.drift?.changedShare).toBeLessThan(0.005);
    expect(check.details).toBeNull();
  });

  it.each([
    ["#b03030", "#c8553a", "close"],
    ["#b03030", "#2f7d3a", "off"],
  ])("measures product %s against result %s as %s", async (product, result, verdict) => {
    const check = await verifyTryOn({
      person: await shopper("#2255aa"),
      result: await shopper(result),
      product: await productPhoto(product),
    });
    const known = ciede2000(hexToLab(product) as Lab, hexToLab(result) as Lab);
    expect(Math.abs((check.colour.deltaE00 as number) - known)).toBeLessThan(1.5);
    expect(check.verdict).toBe(verdict);
  });

  it("measures drift when the face and wall were repainted", async () => {
    const result = await shopper(RED, [{ x: 0, y: 0, w: 170, h: 900, color: "#604020" }], "#5a3a28");
    const check = await verifyTryOn({ person: await shopper("#2255aa"), result, product: await productPhoto(RED) });
    expect(check.drift?.changedShare).toBeGreaterThan(0);
    const clean = await verifyTryOn({ person: await shopper("#2255aa"), result: await shopper(RED), product: await productPhoto(RED) });
    expect(check.drift?.meanDeltaE00).toBeGreaterThan(clean.drift?.meanDeltaE00 as number);
    expect(check.verdict).not.toBe("match");
  });

  it.each([
    ["an unchanged picture", async () => ({ result: await shopper("#2255aa"), product: await productPhoto(RED) })],
    ["a differently framed picture", async () => ({ result: await sharp(await shopper(RED)).resize(600, 600).toBuffer(), product: await productPhoto(RED) })],
    ["a fully redrawn picture", async () => ({ result: await draw(600, 900, "#401060", []), product: await productPhoto("#401060") })],
    ["a white garment on white", async () => ({ result: await shopper("#fefefe"), product: await productPhoto("#fefefe") })],
    ["a product photo without a backdrop", async () => ({ result: await shopper(RED), product: await draw(500, 500, "#ffffff", [
        { x: 0, y: 0, w: 250, h: 250, color: "#204080" },
        { x: 250, y: 250, w: 250, h: 250, color: "#508030" },
        { x: 150, y: 150, w: 200, h: 200, color: RED },
      ]) })],
  ])("says it cannot tell for %s", async (_, make) => {
    const ask = answer({});
    const check = await verifyTryOn({ person: await shopper("#2255aa"), ...(await make()) }, ask);
    expect(check.verdict).toBe("cannot-tell");
    expect(check.colour.deltaE00).toBeNull();
    expect(check.reasons.length).toBeGreaterThan(0);
  });

  it("lets a wrong print overrule a right colour", async () => {
    const pictures = { person: await shopper("#2255aa"), result: await shopper(RED), product: await productPhoto(RED) };
    expect((await verifyTryOn(pictures, answer({ print: "different" }))).verdict).toBe("off");
    expect((await verifyTryOn(pictures, answer({ neckline: "different" }))).verdict).toBe("close");
    expect((await verifyTryOn(pictures, answer({}))).verdict).toBe("match");
  });

  it("sends Claude only the garment area, and copes when it fails", async () => {
    const pictures = { person: await shopper("#2255aa"), result: await shopper(RED), product: await productPhoto(RED) };
    const ask = vi.fn(async () => {
      throw new Error("down");
    });
    const check = await verifyTryOn(pictures, ask as unknown as AskClaude);
    expect(check.verdict).toBe("match");
    expect(check.details).toBeNull();
    const [{ content }] = ask.mock.calls[0] as unknown as [{ content: { source: { data: string } }[] }];
    const sent = await sharp(Buffer.from(content[1].source.data, "base64")).metadata();
    expect(sent.width).toBeLessThan(300);
    expect(sent.height).toBeLessThan(340);
  });
});
