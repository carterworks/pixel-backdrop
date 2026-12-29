import { mulberry32 } from "../lib/backdrop-noise.ts";
import { clamp } from "../lib/clamp.ts";
import { line } from "./line.ts";
import {
  easeOff,
  fixedStep,
  frameLoop,
  pointOn,
  visibleCells,
  type Point,
  type Toy,
} from "./toy.ts";

// Land in 10° cells, from 90°N and 180°W.
const LAND = [
  "............###.....................",
  ".......#########..........###.......",
  ".####.#####..##.#..#################",
  "..##.#####.#.....#.################.",
  ".....########....######.#########...",
  "......######.....###..###########...",
  ".......###......########.#######....",
  "........##......######.#..#.###.....",
  "..........###.....######.....###....",
  "..........#####.....####.....#####..",
  "..........######....####.......###..",
  "...........###......###.......#####.",
  "...........##........#.........##...",
  "...........#......................#.",
  "...........#........................",
  "...........##.......................",
  "######.....#########################",
  "####################################",
];
const SPHERE_POINTS = 16_000;
const CITIES = 80;
const SPIRE = 1.015;
const TILT = 0.55;
const DRIFT = 0.00003;
const DRIFT_MS = 15_000;
const EASE_OUT_MS = 8000;
const FRICTION = 0.96;
const STILL_SPEED = 1e-6;
const FLING_MS = 100;
const STEP_MS = 1000 / 60;
const MAX_CATCH_UP_MS = 100;

export const planet: Toy = {
  id: "planet",
  label: "Planet",
  colors: ["#2050d0", "#40e0a0", "#b0ffd0", "#e8fff0", "#ffffff"],
  start(canvas) {
    const context = canvas.getContext("2d");
    if (context === null) return () => {};
    const { width, height } = canvas;
    const image = context.createImageData(width, height);
    const pixels = image.data;
    const land: number[] = [];
    for (let i = 0; i < SPHERE_POINTS; i += 1) {
      const y = 1 - (2 * (i + 0.5)) / SPHERE_POINTS;
      const r = Math.sqrt(1 - y * y);
      const x = Math.cos(i * 2.39996) * r;
      const z = Math.sin(i * 2.39996) * r;
      const row = Math.floor((90 - (Math.asin(y) * 180) / Math.PI) / 10);
      const column = Math.floor((Math.atan2(z, x) * 18) / Math.PI + 18) % 36;
      if (LAND[Math.min(17, row)][column] === "#") land.push(x, y, z);
    }
    const points = Float32Array.from(land);
    const random = mulberry32(9);
    const cities: number[] = [];
    while (cities.length < CITIES) {
      const at = Math.floor(random() * (points.length / 3)) * 3;
      if (Math.abs(points[at + 1]) < 0.8) cities.push(at);
    }

    let cx = 0;
    let cy = 0;
    let radius = 1;
    let rim: Point[] = [];
    const fit = () => {
      const { right, bottom, left, top } = visibleCells(canvas);
      const across = right - left;
      const tall = bottom - top;
      const size = Math.min(tall, (across * 9) / 16);
      const portrait = clamp(((1 - across / tall) * 16) / 7, 0, 1);
      cx = right - 0.46 * size;
      cy = bottom + (0.42 - 0.88 * portrait) * size;
      radius = 1.15 * size;
      rim = [];
      for (let turn = Math.PI; turn < 2 * Math.PI; turn += 0.6 / radius) {
        if (Math.round(turn * radius) % 2 !== 0) continue;
        const x = cx + Math.cos(turn) * radius;
        rim.push({ x, y: cy + Math.sin(turn) * radius });
      }
    };
    fit();

    let angle = 0;
    let speed = DRIFT;
    let direction = 1;
    let touchedAt = performance.now();
    let now = touchedAt;
    let held = false;
    let dragging = false;
    let dragX = 0;
    let movedAt = 0;

    const tiltSin = Math.sin(TILT);
    const tiltCos = Math.cos(TILT);
    // Fields, as a number that closures share is boxed anew on every write.
    const turned = { sin: 0, cos: 1 };
    const seen = { x: 0, y: 0, depth: 0 };
    const project = (at: number, lift: number) => {
      const { sin, cos } = turned;
      const x = points[at] * lift;
      const y = points[at + 1] * lift;
      const z = points[at + 2] * lift;
      const turnedZ = x * sin + z * cos;
      seen.x = cx + (x * cos - z * sin) * radius;
      seen.y = cy - (y * tiltCos - turnedZ * tiltSin) * radius;
      seen.depth = y * tiltSin + turnedZ * tiltCos;
    };

    const plot = (px: number, py: number, level: number) => {
      const x = Math.round(px) | 0;
      const y = Math.round(py) | 0;
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const i = (y * width + x) * 4;
      const opacity = level * 255;
      if (opacity <= pixels[i + 3]) return;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
      pixels[i + 3] = opacity;
    };

    const base: Point = { x: 0, y: 0 };
    const tip: Point = { x: 0, y: 0 };
    let spireLength = 1;
    const spirePixel = (x: number, y: number) => {
      const along = Math.max(Math.abs(x - base.x), Math.abs(y - base.y));
      plot(x, y, 0.3 + (0.1 * along) / spireLength);
    };

    const draw = () => {
      pixels.fill(0);
      turned.sin = Math.sin(angle);
      turned.cos = Math.cos(angle);
      for (let at = 0; at < points.length; at += 3) {
        project(at, 1);
        const { x, y, depth } = seen;
        if (depth > 0.05) plot(x, y, 0.16 + depth * 0.22);
      }
      for (const { x, y } of rim) plot(x, y, 0.3);
      for (const at of cities) {
        project(at, 1);
        if (seen.depth < 0.1) continue;
        base.x = Math.round(seen.x);
        base.y = Math.round(seen.y);
        project(at, SPIRE);
        tip.x = Math.round(seen.x);
        tip.y = Math.round(seen.y);
        spireLength = Math.max(
          1,
          Math.abs(tip.x - base.x),
          Math.abs(tip.y - base.y),
        );
        line(base, tip, spirePixel);
      }
      context.putImageData(image, 0, 0);
    };

    const drift = () =>
      held
        ? 0
        : DRIFT * direction * easeOff(now - touchedAt, DRIFT_MS, EASE_OUT_MS);

    const coast = () => {
      const target = drift();
      angle += speed * STEP_MS;
      speed = target + (speed - target) * FRICTION;
      if (Math.abs(speed - target) < STILL_SPEED) speed = target;
    };
    const pace = fixedStep(STEP_MS, MAX_CATCH_UP_MS);

    const loop = frameLoop((time) => {
      now = time;
      if (held && now - movedAt > FLING_MS) speed = 0;
      if (!dragging) pace.advance(now, coast);
      draw();
      if (!dragging && (speed !== 0 || drift() !== 0)) return true;
      pace.restart();
      return false;
    });

    const onDown = (event: PointerEvent) => {
      // The backdrop's forwarded copies are untrusted, and it already holds the pointer.
      if (event.isTrusted) canvas.setPointerCapture(event.pointerId);
      held = true;
      dragX = pointOn(canvas, event).x;
      movedAt = touchedAt = performance.now();
    };

    const onMove = (event: PointerEvent) => {
      if (!held) return;
      dragging = true;
      const x = pointOn(canvas, event).x;
      const now = performance.now();
      const turn = (dragX - x) / radius;
      angle += turn;
      speed += (turn / Math.max(1, now - movedAt) - speed) * 0.5;
      dragX = x;
      movedAt = now;
      loop.wake();
    };

    const onLift = () => {
      if (!held) return;
      held = dragging = false;
      touchedAt = performance.now();
      if (speed !== 0) direction = Math.sign(speed);
      if (touchedAt - movedAt > FLING_MS) speed = 0;
      loop.wake();
    };

    const onResize = () => {
      fit();
      loop.wake();
    };

    return loop.run(canvas, {
      down: onDown,
      move: onMove,
      lift: onLift,
      resize: onResize,
    });
  },
};
