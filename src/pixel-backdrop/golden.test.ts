import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  advance,
  DISPLAYS,
  emulatedCanvas,
  play,
  screen,
  setUp,
  tearDown,
  work,
} from "../test/harness.ts";
import { mulberry32 } from "../lib/backdrop-noise.ts";
import "./element.ts";

beforeEach(() => {
  setUp();
  vi.spyOn(Math, "random").mockImplementation(mulberry32(1));
});
afterEach(tearDown);

function hashScreen() {
  const hash = createHash("sha256");
  for (const { pixels, width, height } of screen()) {
    const shown = pixels.slice();
    // A transparent pixel shows nothing, whatever RGB it keeps.
    for (let at = 0; at < shown.length; at += 4) {
      if (shown[at + 3] === 0) shown.fill(0, at, at + 3);
    }
    hash.update(`${width}x${height}`).update(shown);
  }
  return hash.digest("hex");
}

const BITMAP = 160 * 160;

// Every toy, and every display. Digests change only with what is on screen.
test.each([
  ["shimmer", "light"],
  ["pond", "panel"],
  ["pinbed", "dark"],
  ["culture", "backlit"],
  ["wax", "graded"],
  ["silt", "color"],
  ["mote", "panel"],
  ["peaks", "light"],
  ["horizon", "graded"],
  ["crags", "backlit"],
  ["planet", "color"],
  ["prism", "color"],
] as const)("%s on %s", async (toy, display) => {
  const backdrop = document.createElement("pixel-backdrop");
  backdrop.display = DISPLAYS[display];
  backdrop.setToy(toy);
  backdrop.append(emulatedCanvas({ fit: "viewport" }));
  document.body.append(backdrop);

  const digest = createHash("sha256");
  let shown = hashScreen();
  let changes = 0;
  const record = async (ms: number) => {
    for (let left = ms; left > 0; left -= 16) {
      await advance(Math.min(16, left));
      const frame = hashScreen();
      if (frame !== shown) changes += 1;
      shown = frame;
      digest.update(frame);
    }
  };
  await play(record);
  await record(5000);

  expect(
    `${digest.digest("hex")} over ${changes} changed frames`,
  ).toMatchSnapshot();

  // A phone does this 60 times a second: draw, present and a panel's shadow, reading nothing back.
  const copies = display === "panel" ? 3 : 2;
  const afterMount = work.slice(1);
  const most = (key: "calls" | "written" | "read") =>
    Math.max(0, ...afterMount.map((frame) => frame[key]));
  expect(most("calls")).toBeLessThanOrEqual(copies);
  expect(most("written")).toBeLessThanOrEqual(copies * BITMAP);
  expect(most("read")).toBe(0);
});
