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
    // Floats, as 8-bit steps would stall a fade short of the frame.
    let panel: Float32Array | undefined;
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
      apply(pixels, { elapsedMs }) {
        if (panel?.length !== pixels.length) {
          panel = Float32Array.from(pixels);
          return "still";
        }
        const rise = response(riseTau, elapsedMs);
        const fall = response(fallTau, elapsedMs);
        let changing = false;
        for (let pixel = 0; pixel < pixels.length; pixel += 4) {
          // Per pixel, not per channel, or a colour change splits into a fast and a slow channel.
          const brightening =
            pixels[pixel] + pixels[pixel + 1] + pixels[pixel + 2] >
            panel[pixel] + panel[pixel + 1] + panel[pixel + 2];
          const share = brightening ? rise : fall;
          for (let i = pixel; i < pixel + 4; i += 1) {
            const target = pixels[i];
            const level = panel[i] + (target - panel[i]) * share;
            if (Math.abs(target - level) < SETTLED_LEVELS) {
              panel[i] = target;
            } else {
              panel[i] = level;
              pixels[i] = level;
              changing = true;
            }
          }
        }
        return changing ? "active" : "still";
      },
    };
  },
};
