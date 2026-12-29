import { clamp } from "../lib/clamp.ts";
import { line } from "./line.ts";
import { frameLoop, pointOn, TUNED_GRID, type Point, type Toy } from "./toy.ts";

const MAX_RIPPLES = 24;
const RIPPLE_SIZE = 25;
const RIPPLE_MS = 900;

type Ripple = Point & { born?: number };

export const shimmer: Toy = {
  id: "shimmer",
  label: "Shimmer",
  colors: ["#6b2cff", "#c43cff", "#ff4fc0", "#ff9ae0"],
  start(canvas) {
    const context = canvas.getContext("2d");
    if (context === null) return () => {};
    const { width, height } = canvas;
    const scale = width / TUNED_GRID;
    const thickness = Math.max(1, Math.round(scale));
    const image = context.createImageData(width, height);
    const pixels = image.data;
    const ripples: Ripple[] = [];
    const hovered: Point = { x: 0, y: 0 };
    const from: Point = { x: 0, y: 0 };
    let hovering = false;
    let moved = false;
    let lit = true;

    const plot = (x: number, y: number, opacity: number) => {
      const i = (y * width + x) * 4;
      if (opacity <= pixels[i + 3]) return;
      pixels[i] = pixels[i + 1] = pixels[i + 2] = 255;
      pixels[i + 3] = opacity;
    };

    const stamp = (x: number, y: number) => {
      const right = Math.min(x + thickness, width);
      const bottom = Math.min(y + thickness, height);
      for (let row = y; row < bottom; row += 1)
        for (let column = x; column < right; column += 1)
          plot(column, row, 255);
    };

    const ring = (ripple: Ripple, progress: number) => {
      const radius = progress * RIPPLE_SIZE * scale;
      const strength = 1 - progress;
      const reach = Math.ceil(radius + 1);
      const top = Math.max(0, Math.floor(ripple.y) - reach);
      const bottom = Math.min(height - 1, Math.floor(ripple.y) + reach);
      const left = Math.max(0, Math.floor(ripple.x) - reach);
      const right = Math.min(width - 1, Math.floor(ripple.x) + reach);
      for (let y = top; y <= bottom; y += 1) {
        for (let x = left; x <= right; x += 1) {
          // Far cheaper than `hypot`, and close enough to rule most cells out.
          const dx = x + 0.5 - ripple.x;
          const dy = y + 0.5 - ripple.y;
          const near = Math.sqrt(dx * dx + dy * dy);
          if (Math.abs(near - radius) > 1.01) continue;
          const distance = Math.hypot(dx, dy);
          const cover = 1 - Math.abs(distance - radius);
          if (cover > 0) plot(x, y, cover * strength * 255);
        }
      }
    };

    const draw = (now: number) => {
      pixels.fill(0);
      let drew = false;
      if (moved && hovering) {
        line(from, hovered, stamp);
        moved = false;
        drew = true;
      }
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const ripple = ripples[i];
        ripple.born ??= now;
        const progress = (now - ripple.born) / RIPPLE_MS;
        if (progress >= 1) {
          ripples.splice(i, 1);
          continue;
        }
        ring(ripple, progress);
        drew = true;
      }
      if (drew || lit) context.putImageData(image, 0, 0);
      lit = drew;
      return drew;
    };

    const loop = frameLoop(draw);

    const onMove = (event: PointerEvent) => {
      const point = pointOn(canvas, event);
      const x = clamp(Math.floor(point.x), 0, width - 1);
      const y = clamp(Math.floor(point.y), 0, height - 1);
      if (!hovering) {
        from.x = x;
        from.y = y;
      } else if (x !== hovered.x || y !== hovered.y) {
        from.x = hovered.x;
        from.y = hovered.y;
      }
      hovered.x = x;
      hovered.y = y;
      hovering = true;
      moved = true;
      loop.wake();
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "touch") hovering = false;
      ripples.push(pointOn(canvas, event));
      if (ripples.length > MAX_RIPPLES) ripples.shift();
      loop.wake();
    };

    const onLift = (event: PointerEvent) => {
      if (event.pointerType === "touch") hovering = false;
    };

    const onLeave = () => {
      hovering = false;
    };

    return loop.run(canvas, {
      move: onMove,
      down: onDown,
      lift: onLift,
      leave: onLeave,
    });
  },
};
