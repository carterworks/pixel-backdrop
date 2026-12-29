import { clamp } from "../../lib/clamp.ts";
import type { Shader } from "../shader.ts";

// Below 1, so the panel can never freeze on one frame.
const MAX_GHOST = 0.98;
const SIXTY_HZ_FRAME_MS = 1000 / 60;

function retention(ghost: string | undefined) {
  const percent = Number.parseInt(ghost ?? "");
  return Number.isFinite(percent) ? clamp(percent / 100, 0, MAX_GHOST) : 0;
}

function timeConstant(retained: number) {
  return SIXTY_HZ_FRAME_MS / -Math.log(retained);
}

function response(tau: number, elapsedMs: number) {
  // No retention gives a zero tau, and 0 / 0 at no elapsed time is NaN.
  return tau > 0 ? 1 - Math.exp(-elapsedMs / tau) : 1;
}

// Snapping within one level ends a fade instead of approaching its target forever.
const SETTLED_LEVELS = 1;

export const ghost: Shader = {
  attributes: ["data-ghost", "data-ghost-rise", "data-ghost-fall"],
  create() {
    // Floats, as 8-bit steps would stall a fade short of the frame. Kept up only for fading pixels.
    let panel = new Float32Array(0);
    let target = new Uint32Array(0);
    let fading = new Uint32Array(0);
    let isFading = new Uint8Array(0);
    let count = 0;
    let riseTau = 0;
    let fallTau = 0;
    let active = false;
    return {
      configure(data) {
        const rise = retention(data.ghostRise ?? data.ghost);
        const fall = retention(data.ghostFall ?? data.ghost);
        riseTau = timeConstant(rise);
        fallTau = timeConstant(fall);
        active = rise > 0 || fall > 0;
      },
      active: () => active,
      apply(words, frame) {
        const pixels = new Uint8ClampedArray(words.buffer);
        if (target.length !== words.length) {
          panel = new Float32Array(pixels.length);
          target = words.slice();
          fading = new Uint32Array(words.length);
          isFading = new Uint8Array(words.length);
          return "still";
        }
        const { elapsedMs, changed } = frame;
        const rise = response(riseTau, elapsedMs);
        const fall = response(fallTau, elapsedMs);
        // Drifting noise moves most pixels by one level, which any response settles at once.
        const settles = Math.min(rise, fall) > 1e-6;
        let shown = 0;
        for (let k = 0; k < frame.count; k += 1) {
          const at = changed[k];
          const from = target[at];
          const to = words[at];
          if (to === from) continue;
          target[at] = to;
          if (isFading[at] === 1) continue;
          if (settles && withinOne(from, to)) {
            changed[shown++] = at;
            continue;
          }
          isFading[at] = 1;
          fading[count++] = at;
          for (let c = 0; c < 4; c += 1) {
            panel[at * 4 + c] = (from >>> (c * 8)) & 255;
          }
        }
        const fade = (i: number, share: number) => {
          const goal = pixels[i];
          const level = panel[i] + (goal - panel[i]) * share;
          const changing = Math.abs(goal - level) >= SETTLED_LEVELS;
          panel[i] = changing ? level : goal;
          if (changing) pixels[i] = level;
          return changing;
        };
        let kept = 0;
        for (let k = 0; k < count; k += 1) {
          const at = fading[k];
          const i = at * 4;
          words[at] = target[at];
          changed[shown++] = at;
          // Per pixel, not per channel, or a colour change splits into a fast and a slow channel.
          const brightening =
            pixels[i] + pixels[i + 1] + pixels[i + 2] >
            panel[i] + panel[i + 1] + panel[i + 2];
          const share = brightening ? rise : fall;
          const red = fade(i, share);
          const green = fade(i + 1, share);
          const blue = fade(i + 2, share);
          if (fade(i + 3, share) || red || green || blue) fading[kept++] = at;
          else isFading[at] = 0;
        }
        frame.count = shown;
        count = kept;
        return count > 0 ? "active" : "still";
      },
    };
  },
};

const withinOne = (a: number, b: number) =>
  Math.abs((a & 255) - (b & 255)) <= 1 &&
  Math.abs(((a >>> 8) & 255) - ((b >>> 8) & 255)) <= 1 &&
  Math.abs(((a >>> 16) & 255) - ((b >>> 16) & 255)) <= 1 &&
  Math.abs((a >>> 24) - (b >>> 24)) <= 1;
