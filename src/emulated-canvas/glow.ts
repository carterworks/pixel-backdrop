import type { Layer, Rows } from "./layer.ts";

// The glow is plain paint, not a blur filter with an additive blend, which software rendering re-does on every present.
const GLOW = 0.8;

export type Glow = Layer & { light: Float32Array; across: Float32Array };

// Paint can only cover, never add, so stripes are lit brighter to make up for the glow laid over them.
export function shine(
  frame: ImageData,
  { top, bottom }: Rows,
  glow: Glow,
  stripes: Layer,
) {
  const { light, across } = glow;
  const columns = frame.width;
  const line = columns * 3;
  const pixels = frame.data;
  for (let pixel = top * columns; pixel < bottom * columns; pixel += 1) {
    const alpha = pixels[pixel * 4 + 3] / 255;
    for (let c = 0; c < 3; c += 1) {
      light[pixel * 3 + c] = pixels[pixel * 4 + c] * alpha;
    }
  }
  for (let row = top, at = top * line; row < bottom; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const left = column > 0 ? -3 : 0;
      const right = column < columns - 1 ? 3 : 0;
      for (let c = 0; c < 3; c += 1, at += 1) {
        across[at] = (light[at + left] + 6 * light[at] + light[at + right]) / 8;
      }
    }
  }
  const shone = glow.image.data;
  const striped = stripes.image.data;
  const words = new Uint32Array(pixels.buffer);
  // The glow of a row reaches the ones either side.
  const start = Math.max(0, top - 1) * columns;
  const end = Math.min(frame.height, bottom + 1) * columns;
  for (let pixel = start; pixel < end; pixel += 1) {
    const at = pixel * 3;
    const i = pixel * 4;
    const up = at >= line ? -line : 0;
    const down = at < light.length - line ? line : 0;
    let peak = 0;
    let same = pixel > start && words[pixel] === words[pixel - 1];
    for (let c = at; c < at + 3; c += 1) {
      const blurred = (across[c + up] + 6 * across[c] + across[c + down]) / 8;
      light[c] = GLOW * blurred;
      peak = Math.max(peak, light[c]);
      same &&= light[c] === light[c - 3];
    }
    if (same) {
      glow.words[pixel] = glow.words[pixel - 1];
      for (let k = at; k < at + 3; k += 1) {
        stripes.words[k] = stripes.words[k - 3];
      }
      continue;
    }
    const cover = Math.round(peak);
    const shown = cover / 255;
    shone[i + 3] = cover;
    for (let c = 0; c < 3; c += 1) {
      const lit = light[at + c];
      shone[i + c] = cover === 0 ? 0 : Math.min(255, lit / shown);
      const under = shown * shone[i + c];
      const spill = (Math.min(255, lit) - under) / (1 - shown);
      const own = Math.min(255, lit + pixels[i + c]);
      for (let k = 0; k < 3; k += 1) striped[(at + k) * 4 + c] = spill;
      striped[(at + c) * 4 + c] = (own - under) / (1 - shown);
      striped[(at + c) * 4 + 3] = pixels[i + 3];
    }
  }
}
