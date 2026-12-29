import {
  easeOff,
  frameLoop,
  pointOn,
  TUNED_GRID,
  visibleCells,
  type Toy,
} from "./toy.ts";

const RADIUS = 14;
const BEAM = 1.3;
const HUES = 18;
const ACROSS = 7;
const INDEX = 1.42;
// Real glass spreads by about 0.02, too little to fan out across a few dozen pixels.
const DISPERSION = 0.2;
const BOUNCES = 6;
const DRIFT = (2 * Math.PI) / 60_000;
const DRIFT_MS = 15_000;
const EASE_OUT_MS = 4000;
const KICK = (2 * Math.PI) / 1500;
const KICK_FADE_MS = 900;
const SPUN = DRIFT / 100;
const SQUEEZE = 0.12;
const PRESS_MS = 240;
const FROM_X = -1;
const FROM_Y = 0.3;
const EXPOSURE = 3;
const LIGHT = 4;
const GLASS = [0.12, 0.15, 0.2];

type Path = { count: number; cells: Int32Array; weights: Float64Array };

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
    const words = new Uint32Array(pixels.buffer);
    // A cell wider on every side, so a line along an edge needs no checks.
    const stride = width + 2;
    const light = new Float32Array(stride * (height + 2) * 3);
    const tone = new Uint8ClampedArray(1024);
    for (let at = 0; at < tone.length; at += 1) {
      tone[at] = 255 * (1 - Math.exp((-at / 256) * EXPOSURE));
    }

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
    const fromLength = Math.hypot(FROM_X, FROM_Y);
    let fromX = FROM_X / fromLength;
    let fromY = FROM_Y / fromLength;
    let angle = -Math.PI / 2;
    let kick = 0;
    let touchedAt: number | undefined;
    let pressedAt = -Infinity;
    let last: number | undefined;
    let dirty = true;

    const fit = () => {
      const { left, top, right, bottom } = visibleCells(canvas);
      centreX = (left + right) / 2;
      centreY = (top + bottom) / 2;
      dirty = true;
    };

    const drift = (now: number) => {
      touchedAt ??= now;
      return DRIFT * easeOff(now - touchedAt, DRIFT_MS, EASE_OUT_MS);
    };

    const squeeze = (now: number) => {
      const progress = (now - pressedAt) / PRESS_MS;
      return progress >= 0 && progress < 1 ? Math.sin(Math.PI * progress) : 0;
    };

    const place = (squeezed: number) => {
      const radius = RADIUS * scale * (1 - SQUEEZE * squeezed);
      for (let corner = 0; corner < 3; corner += 1) {
        const at = angle + (corner * 2 * Math.PI) / 3;
        corners[corner * 2] = centreX + radius * Math.cos(at);
        corners[corner * 2 + 1] = centreY + radius * Math.sin(at);
      }
    };

    // Which cells a line lights, as the top left of each block of four, and by how much.
    const path = (): Path => ({
      count: 0,
      cells: new Int32Array(4 * (width + height)),
      weights: new Float64Array(16 * (width + height)),
    });
    const beam = path();
    const spread = path();

    const plan = (
      into: Path,
      x0: number,
      y0: number,
      x1: number,
      y1: number,
    ) => {
      const { cells, weights } = into;
      into.count = 0;
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 2);
      if (steps === 0) return into;
      let at = 0;
      for (let step = 0; step <= steps; step += 1) {
        const x = x0 + ((x1 - x0) * step) / steps - 0.5;
        const y = y0 + ((y1 - y0) * step) / steps - 0.5;
        const column = Math.floor(x) | 0;
        const row = Math.floor(y) | 0;
        if (column < -1 || column >= width || row < -1 || row >= height) {
          continue;
        }
        const fx = x - column;
        const above = 0.5 * (1 - (y - row));
        const below = 0.5 * (y - row);
        cells[at >> 2] = ((row + 1) * stride + column + 1) * 3;
        weights[at] = above * (1 - fx);
        weights[at + 1] = above * fx;
        weights[at + 2] = below * (1 - fx);
        weights[at + 3] = below * fx;
        at += 4;
      }
      into.count = at >> 2;
      return into;
    };

    const layPair = (
      { cells, weights, count }: Path,
      c: number,
      d: number,
      u: number,
      v: number,
    ) => {
      for (let k = 0; k < count; k += 1) {
        const at = cells[k];
        const under = at + stride * 3;
        const topLeft = weights[k * 4];
        const topRight = weights[k * 4 + 1];
        const lowLeft = weights[k * 4 + 2];
        const lowRight = weights[k * 4 + 3];
        light[at + c] += u * topLeft;
        light[at + d] += v * topLeft;
        light[at + 3 + c] += u * topRight;
        light[at + 3 + d] += v * topRight;
        light[under + c] += u * lowLeft;
        light[under + d] += v * lowLeft;
        light[under + 3 + c] += u * lowRight;
        light[under + 3 + d] += v * lowRight;
      }
    };

    // Each hue leaves a channel dark, and adding nothing costs as much as adding light.
    const lay = (along: Path, r: number, g: number, b: number) => {
      if (b === 0) layPair(along, 0, 1, r, g);
      else if (g === 0) layPair(along, 0, 2, r, b);
      else {
        layPair(along, 1, 2, g, b);
        if (r > 0) layPair(along, 0, 0, r, 0);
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
          lay(plan(spread, x, y, x + dx * reach, y + dy * reach), r, g, b);
          return;
        }
        const hitX = x + dx * nearest;
        const hitY = y + dy * nearest;
        const along = bounce === 0 ? beam : spread;
        if (bounce > 0 || hue === 0) plan(along, x, y, hitX, hitY);
        lay(along, r, g, b);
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
      const elapsed = last === undefined ? 0 : now - last;
      last = now;
      kick *= Math.exp(-elapsed / KICK_FADE_MS);
      if (kick < SPUN) kick = 0;
      const speed = drift(now) + kick;
      const squeezed = squeeze(now);
      const pressing = squeezed > 0 || now - pressedAt < PRESS_MS;
      if (speed > 0 || pressing) {
        angle += speed * elapsed;
        dirty = true;
      }
      if (!dirty) {
        last = undefined;
        return false;
      }
      dirty = false;
      place(squeezed);
      light.fill(0);
      const glow = 1 + 3 * squeezed;
      for (let edge = 0; edge < 3; edge += 1) {
        lay(
          plan(
            spread,
            corners[edge * 2],
            corners[edge * 2 + 1],
            corners[((edge + 1) % 3) * 2],
            corners[((edge + 1) % 3) * 2 + 1],
          ),
          GLASS[0] * glow,
          GLASS[1] * glow,
          GLASS[2] * glow,
        );
      }
      const reach = Math.min(
        fromX > 0
          ? (width - centreX) / fromX
          : fromX < 0
            ? -centreX / fromX
            : Infinity,
        fromY > 0
          ? (height - centreY) / fromY
          : fromY < 0
            ? -centreY / fromY
            : Infinity,
      );
      const sourceX = centreX + fromX * reach;
      const sourceY = centreY + fromY * reach;
      const half = BEAM * scale;
      for (let ray = 0; ray < ACROSS; ray += 1) {
        const offset = half * ((2 * ray) / (ACROSS - 1) - 1);
        const x = sourceX + fromY * offset;
        const y = sourceY - fromX * offset;
        for (let hue = 0; hue < HUES; hue += 1)
          trace(x, y, -fromX, -fromY, hue);
      }
      words.fill(0);
      let at = stride * 3;
      for (let i = 0; i < pixels.length; i += 4, at += 3) {
        // The margin's two cells, between one row and the next.
        if (i % (width * 4) === 0) at += i === 0 ? 3 : 6;
        if (light[at] + light[at + 1] + light[at + 2] === 0) continue;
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
      return true;
    };

    const loop = frameLoop(draw);

    const aim = (event: PointerEvent) => {
      const point = pointOn(canvas, event);
      const dx = point.x - centreX;
      const dy = point.y - centreY;
      const length = Math.hypot(dx, dy);
      if (length > RADIUS * scale) {
        fromX = dx / length;
        fromY = dy / length;
      }
      touchedAt = performance.now();
      dirty = true;
      loop.wake();
    };

    const onDown = (event: PointerEvent) => {
      aim(event);
      kick += KICK;
      pressedAt = performance.now();
      loop.wake();
    };

    const onResize = () => {
      fit();
      loop.wake();
    };

    fit();
    return loop.run(canvas, {
      move: aim,
      down: onDown,
      resize: onResize,
    });
  },
};
