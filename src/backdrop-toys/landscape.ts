import {
  crags as cragsScene,
  type Grid,
  HORIZON,
  landscape,
  PEAKS,
} from "../lib/landscape.ts";
import { TUNED_GRID, visibleCells, type Toy } from "./toy.ts";

type Scene = (
  seed: number,
  columns: number,
  rows: number,
  scale: number,
) => Grid;

/**
 * A still scene on the bottom of the visible cells. Each start picks a new
 * one, which a resize redraws unchanged.
 */
function still(id: string, label: string, colors: string[], scene: Scene): Toy {
  return {
    id,
    label,
    colors,
    start(canvas) {
      const context = canvas.getContext("2d");
      const seed = Math.floor(Math.random() * 2 ** 32);
      const draw = () => {
        if (context === null) return;
        context.clearRect(0, 0, canvas.width, canvas.height);
        const visible = visibleCells(canvas);
        const left = Math.floor(visible.left);
        const top = Math.floor(visible.top);
        const columns = Math.ceil(visible.right) - left;
        const rows = Math.ceil(visible.bottom) - top;
        if (columns === 0 || rows === 0) return;
        const { cells } = scene(seed, columns, rows, canvas.width / TUNED_GRID);
        const image = context.createImageData(columns, rows);
        cells.forEach((value, i) => {
          image.data.fill(255, i * 4, i * 4 + 3);
          image.data[i * 4 + 3] = value * 255;
        });
        context.putImageData(image, left, top);
      };
      draw();
      const listening = new AbortController();
      window.addEventListener("resize", draw, { signal: listening.signal });
      return () => listening.abort();
    },
  };
}

/** The link previews' ranges. */
export const peaks = still(
  "peaks",
  "Peaks",
  ["#2b1055", "#7a2a8c", "#e2577a", "#ffb36b"],
  (seed, ...size) => landscape(seed, PEAKS, ...size),
);
export const horizon = still(
  "horizon",
  "Horizon",
  ["#0e2a47", "#2d6e8e", "#8fc9b9", "#f4ecd0"],
  (seed, ...size) => landscape(seed, HORIZON, ...size),
);
export const crags = still(
  "crags",
  "Crags",
  ["#2a1a12", "#7a3e1d", "#c8743a", "#f4c38a"],
  cragsScene,
);
