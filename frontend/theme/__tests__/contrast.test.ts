import { readFileSync, statSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

type Rgb = [number, number, number];
type Paint = { rgb: Rgb; alpha: number };
type Mode = "light" | "dark";

const css = readFileSync("src/app/globals.css", "utf8") + readFileSync("theme/loktantra.css", "utf8");

/** `oklch(L% C H / A)` to sRGB 0..255. */
function parse(value: string): Paint {
  const m = /oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)/.exec(value);
  if (!m) throw new Error(`not an oklch colour: ${value}`);
  const [L, C, H] = [Number(m[1]) / 100, Number(m[2]), (Number(m[3]) * Math.PI) / 180];
  const [a, b] = [C * Math.cos(H), C * Math.sin(H)];
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const n = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [4.0767416621 * l - 3.3077115913 * n + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * n - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * n + 1.707614701 * s];
  const rgb = linear.map((v) => 255 * Math.min(1, Math.max(0, v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055))) as Rgb;
  return { rgb, alpha: m[4] === undefined ? 1 : Number(m[4]) };
}

/** The value of a `--name: light-dark(a, b);` line for one theme. */
function token(name: string, mode: Mode): Paint {
  const m = new RegExp(`${name}:\\s*light-dark\\((oklch\\([^)]*\\)),\\s*(oklch\\([^)]*\\))\\)`).exec(css);
  if (!m) throw new Error(`${name} is not a light-dark() pair`);
  return parse(mode === "light" ? m[1] : m[2]);
}

const luminance = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const over = (top: Paint, under: Rgb) => top.rgb.map((v, i) => v * top.alpha + under[i] * (1 - top.alpha)) as Rgb;
const contrast = (a: Rgb, b: Rgb) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const scene = (mode: Mode, size: string) => `public/scene-${mode}-${size}.webp`;
async function extremes(file: string): Promise<Rgb[]> {
  const { data } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let [min, max]: [number, number] = [Infinity, -Infinity];
  let [dark, light]: Rgb[] = [[0, 0, 0], [0, 0, 0]];
  for (let i = 0; i < data.length; i += 3) {
    const c: Rgb = [data[i], data[i + 1], data[i + 2]];
    const l = luminance(c);
    if (l < min) { min = l; dark = c; }
    if (l > max) { max = l; light = c; }
  }
  return [dark, light];
}

const TEXT = { ink: "--color-text-primary", "ink-muted": "--color-text-secondary", accent: "--color-accent", signal: "--color-signal" };

for (const mode of ["light", "dark"] as const) {
  for (const size of ["wide", "phone"] as const) {
    describe(`${mode} scene, ${size}`, () => {
      const worst = async (text: keyof typeof TEXT, surface?: string) => {
        const grounds = (await extremes(scene(mode, size))).map((c) => over(token("--scene-veil", mode), c));
        const backs = surface ? grounds.map((c) => over(token(surface, mode), c)) : grounds;
        return Math.min(...backs.map((c) => contrast(token(TEXT[text], mode).rgb, c)));
      };

      it("is under 40 KB", () => expect(statSync(scene(mode, size)).size).toBeLessThan(40 * 1024));
      it.each(["ink", "ink-muted", "accent", "signal"] as const)("%s reads on glass and on clear", async (text) => {
        expect(await worst(text, "--glass")).toBeGreaterThanOrEqual(4.5);
        expect(await worst(text, "--clear")).toBeGreaterThanOrEqual(4.5);
      });
      it("ink reads straight on the scene", async () => expect(await worst("ink")).toBeGreaterThanOrEqual(4.5));
    });
  }
}
