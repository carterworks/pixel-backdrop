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
    const table = new Uint32Array(BAYER.length * 256);
    const shades = new Uint8ClampedArray(table.buffer);
    return {
      configure(data) {
        const levels = Number.parseInt(data.paletteLevels ?? "");
        steps = levels >= 2 ? levels - 1 : 0;
        stale = true;
        base = data.paletteBase;
        ink = data.paletteInk;
        stops = data.paletteStops;
        dither = data.paletteDither !== undefined;
        invert = data.paletteInvert !== undefined;
      },
      active: () => base !== undefined && ink !== undefined,
      apply(words, { width, changed, count }) {
        if (stale) {
          stale = false;
          const colours = [
            base!,
            ...(stops?.split(" ").filter(Boolean) ?? []),
            ink!,
          ].map(colourRgb);
          const segments = colours.length - 1;
          const step = dither && steps > 0 ? 255 / steps : 0;
          for (let entry = 0; entry < table.length; entry += 1) {
            const nudge = BAYER[entry >> 8] * step;
            const level = clamp(Math.round((entry & 255) + nudge), 0, 255);
            const shade =
              steps > 0
                ? (Math.round((level * steps) / 255) * 255) / steps
                : level;
            const place = (shade * segments) / 255;
            const segment = Math.min(Math.floor(place), segments - 1);
            const from = colours[segment];
            const to = colours[segment + 1];
            for (let channel = 0; channel < 3; channel += 1) {
              shades[entry * 4 + channel] =
                from[channel] +
                (to[channel] - from[channel]) * (place - segment);
            }
            shades[entry * 4 + 3] = 255;
          }
        }
        for (let k = 0; k < count; k += 1) {
          const at = changed[k];
          const word = words[at];
          // Rec. 709 weights in 256ths.
          const luma =
            ((word & 255) * 54 +
              ((word >> 8) & 255) * 183 +
              ((word >> 16) & 255) * 19) >>
            8;
          const alpha = word >>> 24;
          let level = invert ? 255 - luma : luma;
          if (alpha < 255) level = ((level * alpha) / 255) | 0;
          if (dither) {
            const y = (at / width) | 0;
            level |= ((y & 3) << 10) | (((at - y * width) & 3) << 8);
          }
          words[at] = table[level];
        }
        return "still";
      },
    };
  },
};
