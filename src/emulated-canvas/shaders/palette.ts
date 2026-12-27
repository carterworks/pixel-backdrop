import { colourRgb } from "../colour.ts";
import type { Shader } from "../shader.ts";
import { clamp } from "../../lib/clamp.ts";

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(
  (rank) => 0.5 - (rank + 0.5) / 16,
);

export const palette: Shader = {
  attributes: [
    "data-palette-base",
    "data-palette-ink",
    "data-palette-stops",
    "data-palette-levels",
    "data-palette-dither",
    "data-palette-invert",
  ],
  create() {
    let base: string | undefined;
    let ink: string | undefined;
    let stops: string | undefined;
    let steps = 0;
    let dither = false;
    let invert = false;
    let stale = true;
    const table = new Uint8ClampedArray(256 * 3);
    return {
      configure(data) {
        const levels = Number.parseInt(data.paletteLevels ?? "");
        const nextSteps = levels >= 2 ? levels - 1 : 0;
        if (
          base !== data.paletteBase ||
          ink !== data.paletteInk ||
          stops !== data.paletteStops ||
          steps !== nextSteps
        ) {
          stale = true;
        }
        base = data.paletteBase;
        ink = data.paletteInk;
        stops = data.paletteStops;
        steps = nextSteps;
        dither = data.paletteDither !== undefined;
        invert = data.paletteInvert !== undefined;
      },
      active: () => base !== undefined && ink !== undefined,
      apply(pixels, { width }) {
        if (stale) {
          stale = false;
          const colours = [
            base!,
            ...(stops?.split(" ").filter(Boolean) ?? []),
            ink!,
          ].map(colourRgb);
          const segments = colours.length - 1;
          for (let level = 0; level < 256; level += 1) {
            const shade =
              steps > 0
                ? (Math.round((level * steps) / 255) * 255) / steps
                : level;
            const place = (shade * segments) / 255;
            const segment = Math.min(Math.floor(place), segments - 1);
            const from = colours[segment];
            const to = colours[segment + 1];
            for (let channel = 0; channel < 3; channel += 1) {
              table[level * 3 + channel] =
                from[channel] +
                (to[channel] - from[channel]) * (place - segment);
            }
          }
        }
        const step = dither && steps > 0 ? 255 / steps : 0;
        for (let i = 0; i < pixels.length; i += 4) {
          let luma =
            // Rec. 709 weights in 256ths.
            (pixels[i] * 54 + pixels[i + 1] * 183 + pixels[i + 2] * 19) >> 8;
          if (invert) luma = 255 - luma;
          let level = ((luma * pixels[i + 3]) / 255) | 0;
          if (step > 0) {
            const pixel = i >> 2;
            const threshold =
              BAYER[(((pixel / width) & 3) << 2) | ((pixel % width) & 3)];
            level = clamp(Math.round(level + threshold * step), 0, 255);
          }
          const entry = level * 3;
          pixels[i] = table[entry];
          pixels[i + 1] = table[entry + 1];
          pixels[i + 2] = table[entry + 2];
          pixels[i + 3] = 255;
        }
        return "still";
      },
    };
  },
};
