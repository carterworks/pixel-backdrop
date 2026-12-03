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

test("a beam shows white from its source to the glass, where every colour still overlaps", async () => {
  pointerAt(canvas, "pointermove", 10, 100);
  await frames(1);

  // A third of the way from the source to the prism's centre, on the beam's axis.
  const colour = shown(Math.round(10 + 70 / 3), Math.round(100 - 20 / 3));
  expect(Math.min(...colour)).toBeGreaterThan(200);
});

test("the light leaves the prism split into a spectrum, red bent least and violet most", async () => {
  pointerAt(canvas, "pointermove", 10, 100);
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

test("the beam shines from wherever the pointer is", async () => {
  pointerAt(canvas, "pointermove", 150, 20);
  await frames(1);

  expect(Math.min(...shown(140, 25))).toBeGreaterThan(200);
  expect(Math.max(...shown(15, 100))).toBe(0);
});

test("a press turns the prism a third of a turn, which looks as it did, and then the loop sleeps", async () => {
  pointerAt(canvas, "pointermove", 10, 100);
  await frames(1);
  const before = bitmap().pixels.slice();

  pointerAt(canvas, "pointerdown", 10, 100);
  await frames(30);
  const turning = bitmap().pixels.slice();
  expect(vi.getTimerCount()).toBeGreaterThan(0);
  await frames(60);

  const after = bitmap().pixels;
  expect(turning).not.toEqual(before);
  expect(vi.getTimerCount()).toBe(0);
  let largest = 0;
  for (let at = 0; at < after.length; at += 1) {
    largest = Math.max(largest, Math.abs(after[at] - before[at]));
  }
  expect(largest).toBeLessThanOrEqual(2);
});

test("it draws once on start and sleeps until the pointer moves", async () => {
  await frames(2);

  expect(vi.getTimerCount()).toBe(0);
  expect(bitmap().pixels.some((value) => value > 0)).toBe(true);
});
