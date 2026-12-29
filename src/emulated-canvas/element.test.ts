import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  advance,
  emulatedCanvas,
  screen,
  setUp,
  tearDown,
  work,
} from "../test/harness.ts";
import { SHAPES } from "./element.ts";

beforeEach(setUp);
afterEach(tearDown);

function mount(size: number, data: Record<string, string> = {}) {
  const canvas = emulatedCanvas({
    width: String(size),
    height: String(size),
    ...data,
  });
  document.body.append(canvas);
  return canvas;
}

function draw(canvas: ReturnType<typeof mount>, ...greys: number[]) {
  const { width, height } = canvas;
  const image = new ImageData(width, height);
  for (let at = 0; at < width * height; at += 1) {
    const grey = greys[at % greys.length];
    image.data.set([grey, grey, grey, 255], at * 4);
  }
  canvas.getContext("2d")!.putImageData(image, 0, 0);
}

const reds = () => [...screen()[0].pixels].filter((_, at) => at % 4 === 0);

test("has its size and context before it is connected", () => {
  const canvas = document.createElement("emulated-canvas");
  expect([canvas.width, canvas.height]).toEqual([64, 64]);
  canvas.dataset.width = "80";
  expect(canvas.width).toBe(80);
  expect(canvas.getContext("2d")).not.toBeNull();
});

test("shows what was drawn once the drawing code returns, then schedules nothing", async () => {
  const canvas = mount(1);
  draw(canvas, 10);
  draw(canvas, 20);
  expect(screen()).toEqual([]);

  await advance(1000);

  expect(reds()).toEqual([20]);
  expect(vi.getTimerCount()).toBe(0);
});

test("a manual canvas shows a frame only on present", async () => {
  const canvas = mount(1, { manual: "" });
  draw(canvas, 20);
  await advance(100);
  expect(screen()).toEqual([]);

  expect(canvas.present()).toBe(false);
  expect(reds()).toEqual([20]);
});

test("a palette runs luma from base to ink through its stops, snapped to its levels", async () => {
  const canvas = mount(2, { paletteBase: "#000000", paletteInk: "#0000ff" });
  draw(canvas, 0, 100, 128, 255);
  await advance(16);
  const blues = () => [...screen()[0].pixels].filter((_, at) => at % 4 === 2);
  expect(blues()).toEqual([0, 100, 128, 255]);

  canvas.dataset.paletteLevels = "2";
  await advance(16);
  expect(blues()).toEqual([0, 0, 255, 255]);

  canvas.dataset.paletteStops = "#ff0000";
  canvas.dataset.paletteLevels = "3";
  await advance(16);
  expect(reds()).toEqual([0, 255, 255, 0]);

  screen()[0].clearRect();
  screen()[0].canvas!.dispatchEvent(new Event("contextrestored"));
  await advance(16);
  expect(reds()).toEqual([0, 255, 255, 0]);
});

test("a ghost fades the last frame out over time, then lets the canvas rest", async () => {
  const canvas = mount(1, { ghost: "70" });
  draw(canvas, 255);
  await advance(100);
  draw(canvas, 0);

  await advance(50);
  expect(reds()[0]).toBeGreaterThan(10);
  expect(reds()[0]).toBeLessThan(200);

  await advance(1000);
  expect(reds()).toEqual([0]);
  expect(vi.getTimerCount()).toBe(0);
});

test("drifting noise presents at about 8 fps", async () => {
  const canvas = mount(4, { noise: "50", noiseSpeed: "5" });
  draw(canvas, 0);
  await advance(1000);
  work.length = 0;
  await advance(1000);
  expect(work).toHaveLength(8);
});

test.each<Record<string, string>>([
  {},
  { ghost: "50" },
])("a transition dissolves the frame on show into the next over 800 ms %o", async (data) => {
  const canvas = mount(32, data);
  draw(canvas, 255);
  await advance(16);
  canvas.transition();
  draw(canvas, 0);
  const white = () => reds().filter((red) => red === 255).length;

  await advance(16);
  expect(white()).toBeGreaterThan(1000);
  await advance(400);
  expect(white()).toBeGreaterThan(100);
  expect(white()).toBeLessThan(900);
  await advance(500);
  expect(white()).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

test("each shape keeps the pixels and stylesheet that draw it", async () => {
  const attachShadow = vi.spyOn(Element.prototype, "attachShadow");
  const digests: Record<string, string> = {};
  for (const shape of SHAPES) {
    const canvas = mount(4, { shape, scale: "8", gap: "3" });
    draw(canvas, 0, 90, 180, 255, 40);
    await advance(16);
    const root: ShadowRoot = attachShadow.mock.results.at(-1)!.value;
    const hash = createHash("sha256").update(
      root.querySelector("style")!.textContent.replace(/\s+/g, " "),
    );
    for (const { pixels } of screen()) hash.update(pixels);
    digests[shape] = hash.digest("hex").slice(0, 12);
    canvas.remove();
  }
  expect(digests).toMatchInlineSnapshot(`
    {
      "circle": "2f37a488c075",
      "cross": "1b7a0f0ac28f",
      "dash": "5dff04cec9f4",
      "diamond": "11ebbfa4b331",
      "hex": "313d25480e93",
      "ring": "98714644610e",
      "slash": "a72b55375bec",
      "square": "2763d1cc4ab1",
      "subpixel": "8f3fccb0ae56",
      "triangle": "1c2dfb9056ee",
    }
  `);
});
