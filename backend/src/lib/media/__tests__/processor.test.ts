import sharp from "sharp";
import { expect, it } from "vitest";
import { generateVariant } from "../processor";

it("an upright portrait keeps its top, where the head is, whatever draws attention below", async () => {
  const noise = await sharp({ create: { width: 300, height: 200, channels: 3, background: "#f00", noise: { type: "gaussian", mean: 128, sigma: 90 } } }).png().toBuffer();
  const head = await sharp({ create: { width: 300, height: 60, channels: 3, background: "#0000ff" } }).png().toBuffer();
  const portrait = await sharp({ create: { width: 300, height: 600, channels: 3, background: "#888" } })
    .composite([{ input: head, top: 0, left: 0 }, { input: noise, top: 400, left: 0 }]).png().toBuffer();
  const { data } = await sharp((await generateVariant(portrait, "avatar")).buffer).raw().toBuffer({ resolveWithObject: true });
  expect(data[2]).toBeGreaterThan(200); // the first pixel is the blue band
  expect(data[0]).toBeLessThan(60);
});
