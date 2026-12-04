import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  installSoftCanvas,
  pointerAt,
  type SoftBitmap,
  useFakeFrames,
  SLOW_TEST_MS,
} from "../test/toy-canvas.ts";
import { prism } from "./prism.ts";

vi.setConfig({ testTimeout: SLOW_TEST_MS });

const SIZE = 160;
const STEP = 1000 / 60;

let canvas: HTMLCanvasElement;
let bitmap: () => SoftBitmap;
let stop: () => void;

beforeEach(() => {
  useFakeFrames();
  const { plain } = installSoftCanvas();
  canvas = document.createElement("canvas");
  Object.assign(canvas, { width: SIZE, height: SIZE });
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, SIZE, SIZE);
  document.body.append(canvas);
  stop = prism.start(canvas);
  bitmap = () => plain[0];
});

afterEach(() => {
  stop();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const frames = (count: number) => vi.advanceTimersByTimeAsync(count * STEP);

/** The colour shown at (`x`, `y`) over black, 0–255 a channel. */
function shown(x: number, y: number) {
  const { pixels } = bitmap();
  const at = (y * SIZE + x) * 4;
  const alpha = pixels[at + 3] / 255;
  return [0, 1, 2].map((c) => pixels[at + c] * alpha);
}

/** The pixels of column `x` whose brightest channel is `channel`, well lit. */
function rowsLitBy(x: number, channel: number) {
  const rows: number[] = [];
  for (let y = 0; y < SIZE; y += 1) {
    const colour = shown(x, y);
    const brightest = Math.max(...colour);
    if (brightest > 60 && colour[channel] === brightest) rows.push(y);
  }
  return rows;
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

/** The brightest channel's weakest over rows `from` to `to` of column `x`: white where the beam crosses it. */
function whitestIn(x: number, from: number, to: number) {
  let whitest = 0;
  for (let y = from; y <= to; y += 1) {
    whitest = Math.max(whitest, Math.min(...shown(x, y)));
  }
  return whitest;
}

/** How far apart two frames are, summed over every pixel's channels as shown. */
function distance(from: Uint8ClampedArray, to: Uint8ClampedArray) {
  let sum = 0;
  for (let at = 0; at < from.length; at += 4) {
    for (let c = 0; c < 3; c += 1) {
      sum += Math.abs(
        (from[at + c] * from[at + 3] - to[at + c] * to[at + 3]) / 255,
      );
    }
  }
  return sum;
}

test("the light comes in white from off the left edge to start with", async () => {
  await frames(1);

  expect(whitestIn(1, 90, 118)).toBeGreaterThan(200);
});

test("the beam comes in from the edge through the pointer and on to the prism, so it never ends at the pointer", async () => {
  pointerAt(canvas, "pointermove", 40, 40);
  await frames(1);

  for (const at of [12, 40, 60]) {
    expect(Math.min(...shown(at, at))).toBeGreaterThan(200);
  }
  expect(whitestIn(1, 90, 118)).toBe(0);
});

test("the light leaves the prism split into a spectrum, red bent least and violet most", async () => {
  await frames(1);

  const red = rowsLitBy(SIZE - 1, 0);
  const green = rowsLitBy(SIZE - 1, 1);
  const blue = rowsLitBy(SIZE - 1, 2);
  expect(red.length).toBeGreaterThan(0);
  expect(green.length).toBeGreaterThan(0);
  expect(blue.length).toBeGreaterThan(0);
  // The beam climbs into the glass and is bent back down, violet furthest.
  expect(mean(red)).toBeLessThan(mean(green));
  expect(mean(green)).toBeLessThan(mean(blue));
});

test("it turns slowly on its own, then eases to rest within 30 s of the last input", async () => {
  await frames(1);
  const first = bitmap().pixels.slice();
  await vi.advanceTimersByTimeAsync(10_000);

  expect(bitmap().pixels).not.toEqual(first);
  expect(vi.getTimerCount()).toBeGreaterThan(0);

  pointerAt(canvas, "pointermove", 20, 120);
  await vi.advanceTimersByTimeAsync(25_000);
  expect(vi.getTimerCount()).toBe(0);
});

test("a press spins it faster, and presses add up", async () => {
  const turned = async (presses: number) => {
    stop();
    stop = prism.start(canvas);
    await frames(1);
    const before = bitmap().pixels.slice();
    for (let press = 0; press < presses; press += 1) {
      pointerAt(canvas, "pointerdown", 10, 100);
    }
    await frames(2);
    return distance(before, bitmap().pixels);
  };

  const drifting = await turned(0);
  const once = await turned(1);
  const thrice = await turned(3);

  expect(once).toBeGreaterThan(drifting * 4);
  expect(thrice).toBeGreaterThan(once * 1.5);
});

test("after presses it still comes to rest within 30 s", async () => {
  await frames(1);
  for (let press = 0; press < 8; press += 1) {
    pointerAt(canvas, "pointerdown", 10, 100);
  }
  await vi.advanceTimersByTimeAsync(29_000);

  expect(vi.getTimerCount()).toBe(0);
});
