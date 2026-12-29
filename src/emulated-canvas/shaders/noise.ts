import {
  makeNoise2D,
  NOISE_OFFSET_X,
  NOISE_OFFSET_Y,
  NOISE_SEED,
} from "../../lib/backdrop-noise.ts";
import { clamp } from "../../lib/clamp.ts";
import type { Shader } from "../shader.ts";

const MAX_NOISE_STEP = 4;

const OPAQUE = 0xff000000;

// Fewer samples per feature visibly flatten its peaks.
const NOISE_SAMPLES_PER_FEATURE = 7.5;

function knob(value: string | undefined, fallback: number) {
  const parsed = Number.parseFloat(value ?? "");
  return Number.isFinite(parsed) ? parsed : fallback;
}

export const noise: Shader = {
  attributes: ["data-noise", "data-noise-scale", "data-noise-speed"],
  create() {
    const sample = makeNoise2D(NOISE_SEED);
    let lattice = new Float32Array(0);
    let line = new Float32Array(0);
    let levels = new Int16Array(0);
    let clock = 0;
    let intensity = 0;
    let speed = 0;
    let feature = 8;
    let step = 1;
    return {
      configure(data) {
        intensity = clamp(knob(data.noise, 0), 0, 100) / 100;
        speed = knob(data.noiseSpeed, 0);
        feature = Math.max(1, knob(data.noiseScale, 8));
        step = clamp(
          Math.floor(feature / NOISE_SAMPLES_PER_FEATURE),
          1,
          MAX_NOISE_STEP,
        );
      },
      active: () => intensity > 0,
      // Samples every `step` cells and fills between: near-identical for 1/step² of the cost.
      apply(words, frame) {
        const { width, height, elapsedMs, source, changed } = frame;
        if (levels.length !== words.length)
          levels = new Int16Array(words.length);
        if (frame.count === levels.length) levels.fill(-1);
        else for (let k = 0; k < frame.count; k += 1) levels[changed[k]] = -1;
        let count = 0;
        const columns = (Math.ceil((width - 1) / step) + 1) | 0;
        const rows = (Math.ceil((height - 1) / step) + 1) | 0;
        if (lattice.length !== columns * rows) {
          lattice = new Float32Array(columns * rows);
          line = new Float32Array(columns + 1);
        }
        clock += elapsedMs;
        const drift = clock * speed * 0.00005;
        const half = intensity * 0.5;
        const spacing = step * (1 / feature);
        for (let row = 0, k = 0; row < rows; row += 1) {
          const y = row * spacing + (drift * 0.5 + NOISE_OFFSET_Y);
          for (let column = 0; column < columns; column += 1, k += 1) {
            const x = column * spacing + (drift + NOISE_OFFSET_X);
            lattice[k] = half + half * sample(x, y);
          }
        }
        for (let y = 0, at = 0; y < height; y += 1) {
          const row = (y / step) | 0;
          const above = row * columns;
          const below = row + 1 < rows ? above + columns : above;
          for (let column = 0; column < columns; column += 1) {
            const top = lattice[above + column];
            line[column] =
              top + (lattice[below + column] - top) * (y / step - row);
          }
          line[columns] = line[columns - 1];
          const end = at + width;
          for (let column = 0; at < end; column += 1) {
            let value = line[column];
            const slope = (line[column + 1] - value) / step;
            const stop = Math.min(end, at + step) | 0;
            for (; at < stop; at += 1, value += slope) {
              const level = (Math.fround(value) * 255 + 0.5) | 0;
              if (level === levels[at]) continue;
              levels[at] = level;
              words[at] = lighten(source[at], level);
              changed[count++] = at;
            }
          }
        }
        frame.count = count;
        return speed > 0 ? "idle" : "still";
      },
    };
  },
};

// Over black, so a transparent pixel takes the noise rather than hiding it.
function lighten(word: number, level: number) {
  const alpha = word >>> 24;
  if (alpha === 0) return (level * 0x010101) | OPAQUE;
  const lit = (shift: number) =>
    Math.max(level, ((((word >> shift) & 255) * alpha + 127) / 255) | 0) <<
    shift;
  return lit(0) | lit(8) | lit(16) | OPAQUE;
}
