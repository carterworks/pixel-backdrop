import { readFileSync } from "node:fs";
import { join } from "node:path";
import { vi } from "vitest";
import displays from "../../displays.json" with { type: "json" };
import type { BackdropDisplay } from "../pixel-backdrop/display.ts";

export const DISPLAYS = displays satisfies Record<string, BackdropDisplay>;

/** Mulberry32. */
export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const motionListeners = new Set<() => void>();
const motionQuery = {
  matches: false,
  addEventListener: (_: string, listener: () => void) =>
    motionListeners.add(listener),
  removeEventListener: (_: string, listener: () => void) =>
    motionListeners.delete(listener),
};
// The backdrop reads its media query as it loads, so this module comes first.
vi.stubGlobal("matchMedia", () => motionQuery);

export function reduceMotion(reduced: boolean) {
  motionQuery.matches = reduced;
  for (const listener of motionListeners) listener();
}

type Frame = { at: number; calls: number; written: number; read: number };

/** The canvas work each moment asked for. */
export const work: Frame[] = [];

function count(kind: "written" | "read", area: number) {
  const at = performance.now();
  if (work.at(-1)?.at !== at) work.push({ at, calls: 0, written: 0, read: 0 });
  const frame = work.at(-1)!;
  frame.calls += 1;
  frame[kind] += area;
}

/** happy-dom has no canvas; this has the calls the package makes, and throws on any other mode. */
export class SoftCanvas {
  pixels: Uint8ClampedArray;
  globalCompositeOperation = "source-over";

  constructor(
    readonly width: number,
    readonly height: number,
    readonly canvas?: HTMLCanvasElement,
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }

  getContext() {
    return this;
  }

  createImageData(width: number, height: number) {
    return new ImageData(width, height);
  }

  clearRect() {
    this.pixels.fill(0);
  }

  putImageData(image: ImageData, left: number, top: number) {
    count("written", image.width * image.height);
    const line = image.width * 4;
    if (left < 0 || left + image.width > this.width) {
      throw new Error("Drew outside the canvas");
    }
    for (let y = 0; y < image.height; y += 1) {
      const row = image.data.subarray(y * line, (y + 1) * line);
      this.pixels.set(row, ((top + y) * this.width + left) * 4);
    }
  }

  drawImage(source: SoftCanvas) {
    if (this.globalCompositeOperation !== "copy") {
      throw new Error(`Cannot composite with ${this.globalCompositeOperation}`);
    }
    count("written", source.width * source.height);
    this.pixels.set(source.pixels);
  }

  getImageData() {
    count("read", this.width * this.height);
    return new ImageData(this.pixels.slice(), this.width, this.height);
  }
}

export let canvases: SoftCanvas[] = [];

/** The `<canvas>`es on screen, the display first and its shadow last. */
export const screen = () =>
  canvases
    .filter(({ canvas }) => canvas?.isConnected)
    .sort((a, b) => Number(isShadow(a)) - Number(isShadow(b)));

const isShadow = ({ canvas }: SoftCanvas) => canvas!.className === "echo";

export function setUp() {
  canvases = [];
  work.length = 0;
  vi.useFakeTimers({
    toFake: [
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "setTimeout",
      "clearTimeout",
      "performance",
    ],
  });
  vi.stubGlobal("innerWidth", 1024);
  vi.stubGlobal("innerHeight", 768);
  vi.stubGlobal("OffscreenCanvas", SoftCanvas);
  const made = new WeakMap<HTMLCanvasElement, SoftCanvas>();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      if (!made.has(this)) {
        const soft = new SoftCanvas(this.width, this.height, this);
        made.set(this, soft);
        canvases.push(soft);
      }
      return made.get(this) as unknown as RenderingContext;
    },
  );
  // The probe `visibleCells` measures, as happy-dom lays out nothing.
  vi.spyOn(HTMLDivElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 1024, 768),
  );
  const css = readFileSync(
    join(import.meta.dirname, "../../pixel-backdrop.css"),
    "utf8",
  );
  const style = document.createElement("style");
  style.textContent = `:root {${/:where\(:root\) \{([^}]*)\}/.exec(css)![1]}}`;
  document.head.append(style);
}

export function tearDown() {
  document.body.replaceChildren();
  document.head.replaceChildren();
  reduceMotion(false);
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
}

const SIZE = 160;

/** Lays a canvas out as the backdrop does: square, over a 4:3 viewport. */
export function layOut<T extends HTMLElement>(canvas: T): T {
  canvas.getBoundingClientRect = () => new DOMRect(0, -128, 1024, 1024);
  return canvas;
}

export function emulatedCanvas(data: Record<string, string> = {}) {
  const canvas = layOut(document.createElement("emulated-canvas"));
  Object.assign(canvas.dataset, { width: SIZE, height: SIZE }, data);
  return canvas;
}

export function pointer(
  type: string,
  share: number,
  target: EventTarget = window,
  init: PointerEventInit = {},
) {
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      clientX: share * 1024,
      clientY: share * 768,
      pointerType: "mouse",
      pointerId: 1,
      isPrimary: true,
      ...init,
    }),
  );
}

export const advance = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};

/** About 3 s of input: a hover sweep, a drag back up it, a tap, then the pointer leaves. */
export async function play(step = advance, target: EventTarget = window) {
  for (let ms = 0; ms < 1000; ms += 16) {
    pointer("pointermove", ms / 1000, target);
    await step(16);
  }
  pointer("pointerdown", 1, target);
  for (let ms = 0; ms < 1000; ms += 16) {
    pointer("pointermove", 1 - ms / 1000, target);
    await step(16);
  }
  pointer("pointerup", 0, target);
  await step(250);
  pointer("pointerdown", 0.5, target);
  await step(50);
  pointer("pointerup", 0.5, target);
  if (target === window) document.dispatchEvent(new MouseEvent("mouseleave"));
  else pointer("pointerleave", 0.5, target);
  await step(700);
}
