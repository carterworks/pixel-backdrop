import { Bitmap, Core } from "../lib/core.ts";
import { listen, pointOn, type Toy, type ToyCanvas, visibleCells } from "./toy.ts";

// What a toy asks for, as toy.blood lists it.
const WAKE = 1;
const PUT = 2;
const SLEEP = 4;
const NOW = 8;
const FIT = 16;
const CAPTURE = 32;

const [MOVE, DOWN, LIFT, LEAVE] = [0, 1, 2, 3];

const onScreen = (canvas: ToyCanvas) => {
  const { left, top, right, bottom } = visibleCells(canvas);
  return [left, top, right, bottom] as const;
};

function start(kind: number, canvas: ToyCanvas) {
  const context = canvas.getContext("2d");
  if (context === null) return () => {};
  const { width, height } = canvas;
  const core = new Core();
  const { run } = core;
  const bitmap = new Bitmap(core, width, height);
  const toy = run.pb_toy_new(kind, width, height, ...onScreen(canvas), performance.now());
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let misfit = false;

  const paint = (now: number) => {
    if (misfit) run.pb_toy_fit(kind, toy, ...onScreen(canvas));
    misfit = false;
    heed(run.pb_toy_frame(kind, toy, now, performance.now(), ...bitmap.slice));
  };
  const wake = () => {
    clearTimeout(timer);
    frame ??= requestAnimationFrame((now) => {
      frame = undefined;
      paint(now);
    });
  };
  const heed = (asks: number, event?: PointerEvent) => {
    if (asks & FIT) misfit = true;
    if (asks & PUT) context.putImageData(bitmap.image, 0, 0);
    if (asks & NOW) paint(performance.now());
    if (asks & WAKE) wake();
    if (asks & SLEEP) timer = setTimeout(wake, run.pb_toy_delay(kind, toy));
    if (asks & CAPTURE && event?.isTrusted) canvas.setPointerCapture(event.pointerId);
  };
  const hear = (what: number) => (event: PointerEvent) => {
    const { x, y } = pointOn(canvas, event);
    // A canvas that is not laid out has no cells to point at.
    if (!Number.isFinite(x + y)) return;
    const touch = Number(event.pointerType === "touch");
    heed(run.pb_toy_hear(kind, toy, what, x, y, touch, performance.now()), event);
  };

  const first = run.pb_toy_first(kind);
  const resize = () => heed(run.pb_toy_fit(kind, toy, ...onScreen(canvas)));
  const unlisten = listen(
    canvas,
    first & NOW
      ? { resize }
      : { move: hear(MOVE), down: hear(DOWN), lift: hear(LIFT), leave: hear(LEAVE), resize },
  );
  heed(first);

  return () => {
    unlisten();
    cancelAnimationFrame(frame ?? 0);
    clearTimeout(timer);
  };
}

const core = new Core();
const said = core.answers(core.run.pb_toys);

export const TOYS: Toy[] = Array.from({ length: said.length / 2 }, (_, kind) => {
  const [label, ghost, noise, colors] = said[kind * 2 + 1].split("|");
  return {
    id: said[kind * 2],
    label,
    ...(ghost && { look: { ghost: Number(ghost), noise: Number(noise) } }),
    ...(colors && { colors: colors.split(" ") }),
    start: (canvas) => start(kind, canvas),
  };
});

export const named = (id: string) => TOYS.find((toy) => toy.id === id)!;
