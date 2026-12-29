import { clamp } from "../lib/clamp.ts";

export type ToyContext = Omit<OffscreenCanvasRenderingContext2D, "canvas">;

export type ToyCanvas = HTMLElement & {
  readonly width: number;
  readonly height: number;
  getContext(contextId: "2d"): ToyContext | null;
};

export type Look = { ghost: number; noise: number };

// `start` draws on `canvas` and returns the stop. A toy must stop asking for frames within 30 s of the last input.
export type Toy = {
  id: string;
  label: string;
  look?: Look;
  // Has light parts that must show light, so a dark ink inverts the palette for it.
  picture?: boolean;
  // Faintest to brightest, as hex, for a full-colour display. Unset, it shows the colours it draws.
  colors?: readonly string[];
  start(canvas: ToyCanvas): () => void;
};

export const TUNED_GRID = 80;

export const CLEAR_WHITE = 0x00ffffff;

const REFERENCE_WIDTH_PX = 1440;

export const cellScale = (designCellPx: number, width: number) =>
  (designCellPx * width) / REFERENCE_WIDTH_PX;

// Steps at a fixed rate whatever the display's, and never replays more than `maxCatchUpMs`, as after a hidden tab.
export function fixedStep(stepMs: number, maxCatchUpMs: number) {
  let last: number | undefined;
  let owed = 0;
  return {
    advance(now: number, step: () => void) {
      owed = Math.min(
        owed + (last === undefined ? stepMs : now - last),
        maxCatchUpMs,
      );
      last = now;
      while (owed >= stepMs) {
        owed -= stepMs;
        step();
      }
    },
    restart() {
      last = undefined;
    },
  };
}

// How much of an idle drift is left: all of it for `holdMs`, then eased down to none over `easeMs`.
export const easeOff = (idleMs: number, holdMs: number, easeMs: number) =>
  (1 + Math.cos(Math.PI * clamp((idleMs - holdMs) / easeMs, 0, 1))) / 2;

export function frameLoop(step: (now: number) => boolean) {
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const tick = (now: number) => {
    frame = undefined;
    if (step(now)) wake();
  };
  const wake = () => {
    clearTimeout(timer);
    if (frame === undefined) frame = requestAnimationFrame(tick);
  };
  return {
    wake,
    wakeIn(ms: number) {
      timer = setTimeout(wake, ms);
    },
    run(canvas: ToyCanvas, on: Listeners) {
      const unlisten = listen(canvas, on);
      wake();
      return () => {
        unlisten();
        clearTimeout(timer);
        cancelAnimationFrame(frame ?? 0);
        frame = undefined;
      };
    },
  };
}

type Listener = (event: PointerEvent) => void;

type Listeners = {
  move?: Listener;
  down?: Listener;
  lift?: Listener;
  leave?: Listener;
  resize?: () => void;
};

export function listen(canvas: ToyCanvas, on: Listeners) {
  const listening = new AbortController();
  const { signal } = listening;
  const listeners = {
    pointermove: on.move,
    pointerdown: on.down,
    pointerup: on.lift,
    pointercancel: on.lift,
    pointerleave: on.leave,
  };
  for (const [type, listener] of Object.entries(listeners)) {
    if (listener) {
      canvas.addEventListener(type, listener as EventListener, { signal });
    }
  }
  if (on.resize) window.addEventListener("resize", on.resize, { signal });
  return () => listening.abort();
}

export type Point = { x: number; y: number };

export type CellRect = {
  left: number;
  top: number;
  right: number;
  bottom: number;
};

export const sameRect = (a: CellRect, b: CellRect) =>
  a.left === b.left &&
  a.top === b.top &&
  a.right === b.right &&
  a.bottom === b.bottom;

export function pointOn(
  canvas: ToyCanvas,
  { clientX, clientY }: { clientX: number; clientY: number },
): Point {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((clientX - rect.left) * canvas.width) / rect.width,
    y: ((clientY - rect.top) * canvas.height) / rect.height,
  };
}

let probe: HTMLElement | undefined;

// Only a probe can measure the small viewport. The visual one would reshape toys as toolbars slide.
function smallViewport() {
  if (probe?.isConnected !== true) {
    probe = document.createElement("div");
    probe.ariaHidden = "true";
    probe.style.cssText = `
      position: fixed;
      left: env(safe-area-inset-left);
      top: env(safe-area-inset-top);
      inline-size: calc(100svw - env(safe-area-inset-left) - env(safe-area-inset-right));
      block-size: calc(100svh - env(safe-area-inset-top) - env(safe-area-inset-bottom));
      visibility: hidden;
      pointer-events: none;
    `;
    document.body.append(probe);
  }
  return probe.getBoundingClientRect();
}

export function visibleCells(canvas: ToyCanvas): CellRect {
  const { width, height } = canvas;
  const whole = { left: 0, top: 0, right: width, bottom: height };
  if (canvas.dataset.fit !== "viewport") return whole;
  const rect = canvas.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return whole;
  const view = smallViewport();
  const across = (offset: number, extent: number, count: number) =>
    clamp((offset * count) / extent, 0, count);
  return {
    left: across(view.left - rect.left, rect.width, width),
    top: across(view.top - rect.top, rect.height, height),
    right: across(view.right - rect.left, rect.width, width),
    bottom: across(view.bottom - rect.top, rect.height, height),
  };
}
