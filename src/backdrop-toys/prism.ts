import { clamp } from "../lib/clamp.ts";
import {
  frameLoop,
  pointOn,
  TUNED_GRID,
  visibleCells,
  type Toy,
} from "./toy.ts";

/** The prism's circumradius, in pixels at the tuned width. */
const RADIUS = 14;
/** The beam's half width, in pixels at the tuned width. */
const BEAM = 1.3;
/** Colours the beam is traced as, red to violet. */
const HUES = 18;
/** Rays across the beam's width, per colour. */
const ACROSS = 7;
/**
 * Glass's refractive index for red, and how much more it bends violet:
 * real glass spreads a spectrum by about 0.02, too little to fan out across a
 * few dozen pixels.
 */
const INDEX = 1.42;
const DISPERSION = 0.2;
/** Boundaries a ray crosses or reflects off before it is let go. */
const BOUNCES = 6;
const SPIN_MS = 1200;
/** Light per pixel that shows about two thirds bright; more saturates to white. */
const EXPOSURE = 3;
/** The light the whole beam carries, enough that its middle shows white. */
const LIGHT = 4;
const GLASS = [0.12, 0.15, 0.2];

/**
 * A white beam shines from the pointer into a glass prism and leaves it split
 * into a spectrum, each colour bent by its own index. Light adds up, so where
 * every colour overlaps, in the beam and where it enters the glass, it shows
 * white, and the colours only part once the glass has bent them apart. A press
 * turns the prism a third of a turn, swinging the spectrum round.
 *
 * It draws on transparent, each pixel as opaque as its brightest channel, into
 * its own image data put whole each frame, and sleeps until the pointer moves
 * or the prism turns.
 */
export const prism: Toy = {
  id: "prism",
  label: "Prism",
  look: { ghost: 55, noise: 6 },
  start(canvas) {
    const context = canvas.getContext("2d");
    if (context === null) return () => {};
    const { width, height } = canvas;
    const scale = width / TUNED_GRID;
    const image = context.createImageData(width, height);
    const pixels = image.data;
    const light = new Float32Array(width * height * 3);
    const tone = new Uint8ClampedArray(1024);
    for (let at = 0; at < tone.length; at += 1) {
      tone[at] = 255 * (1 - Math.exp((-at / 256) * EXPOSURE));
    }

    // Each colour's share of the beam, so all of them sum to white.
    const spectrum = new Float32Array(HUES * 3);
    const index = new Float32Array(HUES);
    const sums = [0, 0, 0];
    for (let hue = 0; hue < HUES; hue += 1) {
      const t = hue / (HUES - 1);
      index[hue] = INDEX + DISPERSION * t;
      const degrees = 270 * t;
      for (let c = 0; c < 3; c += 1) {
        const k = ([0, 8, 4][c] + degrees / 30) % 12;
        const value = 0.5 - 0.5 * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        spectrum[hue * 3 + c] = value;
        sums[c] += value;
      }
    }
    for (let at = 0; at < spectrum.length; at += 1) {
      spectrum[at] *= LIGHT / (sums[at % 3] * ACROSS);
    }

    const corners = new Float64Array(6);
    let centreX = 0;
    let centreY = 0;
    let sourceX = 0;
    let sourceY = 0;
    let angle = -Math.PI / 2;
    let spinFrom = angle;
    let spinTo = angle;
    let spinStart: number | undefined;
    let spinning = false;
    let dirty = true;

    const fit = () => {
      const { left, top, right, bottom } = visibleCells(canvas);
      centreX = (left + right) / 2;
      centreY = (top + bottom) / 2;
      sourceX = left + (right - left) * 0.08;
      sourceY = centreY + (bottom - top) * 0.14;
      dirty = true;
    };

    const place = () => {
      const radius = RADIUS * scale;
      for (let corner = 0; corner < 3; corner += 1) {
        const at = angle + (corner * 2 * Math.PI) / 3;
        corners[corner * 2] = centreX + radius * Math.cos(at);
        corners[corner * 2 + 1] = centreY + radius * Math.sin(at);
      }
    };

    /** Adds `r, g, b` along the segment, each point shared out over its four nearest pixels. */
    const stroke = (
      x0: number,
      y0: number,
      x1: number,
      y1: number,
      r: number,
      g: number,
      b: number,
    ) => {
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
      if (steps === 0) return;
      const share = 0.5;
      for (let step = 0; step <= steps; step += 1) {
        const x = x0 + ((x1 - x0) * step) / steps - 0.5;
        const y = y0 + ((y1 - y0) * step) / steps - 0.5;
        const column = Math.floor(x);
        const row = Math.floor(y);
        const fx = x - column;
        const fy = y - row;
        for (let dy = 0; dy < 2; dy += 1) {
          const py = row + dy;
          if (py < 0 || py >= height) continue;
          const wy = dy === 0 ? 1 - fy : fy;
          for (let dx = 0; dx < 2; dx += 1) {
            const px = column + dx;
            if (px < 0 || px >= width) continue;
            const weight = share * wy * (dx === 0 ? 1 - fx : fx);
            const at = (py * width + px) * 3;
            light[at] += r * weight;
            light[at + 1] += g * weight;
            light[at + 2] += b * weight;
          }
        }
      }
    };

    const inside = (x: number, y: number) => {
      let sign = 0;
      for (let edge = 0; edge < 3; edge += 1) {
        const ax = corners[edge * 2];
        const ay = corners[edge * 2 + 1];
        const bx = corners[((edge + 1) % 3) * 2];
        const by = corners[((edge + 1) % 3) * 2 + 1];
        const side = Math.sign((bx - ax) * (y - ay) - (by - ay) * (x - ax));
        if (sign !== 0 && side !== sign) return false;
        sign = side;
      }
      return true;
    };

    /** Follows one ray through the glass to the canvas's edge, in its colour. */
    const trace = (
      startX: number,
      startY: number,
      directionX: number,
      directionY: number,
      hue: number,
    ) => {
      let x = startX;
      let y = startY;
      let dx = directionX;
      let dy = directionY;
      let inGlass = inside(x, y);
      const r = spectrum[hue * 3];
      const g = spectrum[hue * 3 + 1];
      const b = spectrum[hue * 3 + 2];
      for (let bounce = 0; bounce <= BOUNCES; bounce += 1) {
        let nearest = Infinity;
        let normalX = 0;
        let normalY = 0;
        for (let edge = 0; edge < 3; edge += 1) {
          const ax = corners[edge * 2];
          const ay = corners[edge * 2 + 1];
          const ex = corners[((edge + 1) % 3) * 2] - ax;
          const ey = corners[((edge + 1) % 3) * 2 + 1] - ay;
          const denominator = dx * ey - dy * ex;
          if (Math.abs(denominator) < 1e-9) continue;
          const t = ((ax - x) * ey - (ay - y) * ex) / denominator;
          const u = ((ax - x) * dy - (ay - y) * dx) / denominator;
          if (t > 1e-6 && u >= 0 && u <= 1 && t < nearest) {
            nearest = t;
            const length = Math.hypot(ex, ey);
            normalX = ey / length;
            normalY = -ex / length;
          }
        }
        if (nearest === Infinity || bounce === BOUNCES) {
          const exitX = dx > 0 ? (width - x) / dx : dx < 0 ? -x / dx : Infinity;
          const exitY =
            dy > 0 ? (height - y) / dy : dy < 0 ? -y / dy : Infinity;
          const reach = Math.max(0, Math.min(exitX, exitY));
          stroke(x, y, x + dx * reach, y + dy * reach, r, g, b);
          return;
        }
        const hitX = x + dx * nearest;
        const hitY = y + dy * nearest;
        stroke(x, y, hitX, hitY, r, g, b);
        if (normalX * dx + normalY * dy > 0) {
          normalX = -normalX;
          normalY = -normalY;
        }
        const ratio = inGlass ? index[hue] : 1 / index[hue];
        const cosine = -(normalX * dx + normalY * dy);
        const bent = 1 - ratio * ratio * (1 - cosine * cosine);
        if (bent < 0) {
          dx += 2 * cosine * normalX;
          dy += 2 * cosine * normalY;
        } else {
          const along = ratio * cosine - Math.sqrt(bent);
          dx = ratio * dx + along * normalX;
          dy = ratio * dy + along * normalY;
          inGlass = !inGlass;
        }
        const length = Math.hypot(dx, dy);
        dx /= length;
        dy /= length;
        x = hitX + dx * 1e-4;
        y = hitY + dy * 1e-4;
      }
    };

    const draw = (now: number) => {
      if (spinning) {
        spinStart ??= now;
        const progress = Math.min(1, (now - spinStart) / SPIN_MS);
        const eased = progress * progress * (3 - 2 * progress);
        angle = spinFrom + (spinTo - spinFrom) * eased;
        if (progress === 1) spinning = false;
        dirty = true;
      }
      if (!dirty) return false;
      dirty = false;
      place();
      light.fill(0);
      for (let edge = 0; edge < 3; edge += 1) {
        stroke(
          corners[edge * 2],
          corners[edge * 2 + 1],
          corners[((edge + 1) % 3) * 2],
          corners[((edge + 1) % 3) * 2 + 1],
          GLASS[0],
          GLASS[1],
          GLASS[2],
        );
      }
      let dx = centreX - sourceX;
      let dy = centreY - sourceY;
      const length = Math.hypot(dx, dy);
      if (length > 1e-6) {
        dx /= length;
        dy /= length;
        const half = BEAM * scale;
        for (let ray = 0; ray < ACROSS; ray += 1) {
          const offset = half * ((2 * ray) / (ACROSS - 1) - 1);
          const x = sourceX - dy * offset;
          const y = sourceY + dx * offset;
          for (let hue = 0; hue < HUES; hue += 1) trace(x, y, dx, dy, hue);
        }
      }
      for (let at = 0, i = 0; at < light.length; at += 3, i += 4) {
        const r = tone[Math.min(1023, (light[at] * 256) | 0)];
        const g = tone[Math.min(1023, (light[at + 1] * 256) | 0)];
        const b = tone[Math.min(1023, (light[at + 2] * 256) | 0)];
        const alpha = Math.max(r, g, b);
        const lift = alpha === 0 ? 0 : 255 / alpha;
        pixels[i] = r * lift;
        pixels[i + 1] = g * lift;
        pixels[i + 2] = b * lift;
        pixels[i + 3] = alpha;
      }
      context.putImageData(image, 0, 0);
      return spinning;
    };

    const { wake, stop } = frameLoop(draw);

    const aim = (event: PointerEvent) => {
      const point = pointOn(canvas, event);
      sourceX = clamp(point.x, 0, width);
      sourceY = clamp(point.y, 0, height);
      dirty = true;
      wake();
    };

    const onDown = (event: PointerEvent) => {
      aim(event);
      spinFrom = angle;
      spinTo = (spinning ? spinTo : angle) + (2 * Math.PI) / 3;
      spinStart = undefined;
      spinning = true;
      wake();
    };

    const onResize = () => {
      fit();
      wake();
    };

    const listening = new AbortController();
    const { signal } = listening;
    canvas.addEventListener("pointermove", aim, { signal });
    canvas.addEventListener("pointerdown", onDown, { signal });
    window.addEventListener("resize", onResize, { signal });
    fit();
    wake();

    return () => {
      listening.abort();
      stop();
    };
  },
};
