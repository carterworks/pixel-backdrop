import { makeNoise2D, mulberry32 } from "./backdrop-noise.ts";

export type Grid = { columns: number; rows: number; cells: Float32Array };

export type Terrain = { level: number; relief: number };

export const HORIZON: Terrain = { level: 12, relief: 5 };
export const PEAKS: Terrain = { level: 19, relief: 9 };

export function texture(seed: number) {
  const noise = makeNoise2D(seed);
  return (x: number, y: number) =>
    (noise(x / 15, y / 15) + 0.5 * noise(x / 6 + 99, y / 6)) / 1.5;
}

// Sizes were tuned on an 80-column grid; `scale` is how many cells here span one of those.
export function landscape(
  seed: number,
  { level, relief }: Terrain,
  columns: number,
  rows: number,
  scale: number,
): Grid {
  const cells = new Float32Array(columns * rows);
  const ridge = makeNoise2D(seed ^ 7);
  const mottle = texture(seed);
  for (let x = 0; x < columns; x += 1) {
    const top =
      rows -
      level * scale -
      relief *
        scale *
        (ridge(x / (18 * scale), 0.5) + 0.3 * ridge(x / (5 * scale), 9));
    for (let y = Math.max(0, Math.ceil(top)); y < rows; y += 1) {
      const value =
        0.35 +
        mottle(x / scale, y / scale) * 0.5 +
        Math.min(0.3, (y - top) / (30 * scale));
      cells[y * columns + x] = Math.min(1, Math.max(0.15, value));
    }
  }
  return { columns, rows, cells };
}

type Noise = ReturnType<typeof makeNoise2D>;

function ridged(noise: Noise, x: number, y: number, octaves: number) {
  let sum = 0;
  let total = 0;
  for (
    let octave = 0, weight = 1, frequency = 1;
    octave < octaves;
    octave += 1
  ) {
    sum +=
      weight *
      (1 - Math.abs(noise(x * frequency + octave * 31, y * frequency)));
    total += weight;
    weight /= 2;
    frequency *= 2.1;
  }
  return sum / total;
}

export function crags(
  seed: number,
  columns: number,
  rows: number,
  scale: number,
): Grid {
  const cells = new Float32Array(columns * rows);
  const noise = makeNoise2D(seed);
  const jitter = mulberry32(seed);
  // Kept, as the slope of each cell asks for its four neighbours.
  const heights = new Float64Array((columns + 2) * (rows + 2)).fill(NaN);
  const rock = (x: number, y: number) => {
    const at = (y + 1) * (columns + 2) + x + 1;
    if (Number.isNaN(heights[at])) {
      heights[at] =
        ridged(noise, x / (25 * scale), y / (25 * scale), 5) +
        2 * ridged(noise, x / (70 * scale) + 50, y / (70 * scale), 2);
    }
    return heights[at];
  };
  for (let x = 0; x < columns; x += 1) {
    const top =
      rows -
      18 * scale -
      22 * scale * ridged(noise, x / (45 * scale), 0.5, 4) ** 2;
    for (let y = Math.max(0, Math.ceil(top)); y < rows; y += 1) {
      const across = rock(x + 1, y) - rock(x - 1, y);
      const down = rock(x, y + 1) - rock(x, y - 1);
      const lit = Math.tanh(3 * scale * (0.8 * across - 0.6 * down));
      const shade = 0.74 - 0.4 * lit + (jitter() - 0.5) * 0.36;
      cells[y * columns + x] = Math.min(1, Math.max(0.3, shade));
    }
  }
  return { columns, rows, cells };
}
