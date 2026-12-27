import { Core } from "./core.ts";

export type Grid = { columns: number; rows: number; cells: Float32Array };

export type Terrain = { level: number; relief: number };

const core = new Core();
const terrains = core.answers(core.run.pb_terrains).map(Number);

export const HORIZON: Terrain = { level: terrains[0], relief: terrains[1] };
export const PEAKS: Terrain = { level: terrains[2], relief: terrains[3] };

export function texture(seed: number) {
  const { run } = new Core();
  const noise = run.pb_texture_new(seed);
  return (x: number, y: number) => run.pb_texture_at(noise, x, y);
}

export function landscape(
  seed: number,
  { level, relief }: Terrain,
  columns: number,
  rows: number,
  scale: number,
): Grid {
  return grid(columns, rows, (...out) =>
    core.run.pb_landscape(seed, level, relief, columns, rows, scale, ...out),
  );
}

export function crags(
  seed: number,
  columns: number,
  rows: number,
  scale: number,
): Grid {
  return grid(columns, rows, (...out) =>
    core.run.pb_crags(seed, columns, rows, scale, ...out),
  );
}

function grid(
  columns: number,
  rows: number,
  draw: (address: number, length: number) => void,
): Grid {
  const length = columns * rows;
  const room = core.allocate(length * 4 + 4);
  draw(room[0], length);
  const cells = new Float32Array(core.run.memory.buffer, room[0], length).slice();
  core.run.blood_free(...room);
  return { columns, rows, cells };
}
