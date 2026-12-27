import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  advance,
  canvases,
  layOut,
  play,
  setUp,
  tearDown,
} from "../test/harness.ts";
import { TOYS } from "./index.ts";

beforeEach(setUp);
afterEach(tearDown);

test.each(TOYS.flatMap((toy) => [160, 9].map((size) => ({ ...toy, size }))))(
  "$id draws on a plain canvas $size cells wide, goes still by itself, and stops",
  async (toy) => {
    const canvas = layOut(document.createElement("canvas"));
    Object.assign(canvas, { width: toy.size, height: toy.size });
    document.body.append(canvas);
    const stop = toy.start(canvas);

    let lit = 0;
    await play(async (ms) => {
      await advance(ms);
      const { pixels } = canvases[0];
      let now = 0;
      for (let at = 3; at < pixels.length; at += 4) if (pixels[at] > 0) now += 1;
      lit = Math.max(lit, now);
    }, canvas);
    if (toy.size === 160) {
      expect(lit).toBeGreaterThan(100);
      // Silt's sieve drips once a second, so a full tray takes minutes to empty.
      if (toy.id !== "silt") {
        await advance(30_000);
        expect(vi.getTimerCount()).toBe(0);
      }
    }

    stop();
    await play(advance, canvas);
    window.dispatchEvent(new Event("resize"));
    expect(vi.getTimerCount()).toBe(0);
  },
);
