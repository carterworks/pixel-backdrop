import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  DISPLAYS,
  emulatedCanvas,
  pointer,
  reduceMotion,
  setUp,
  tearDown,
} from "../test/harness.ts";
import { EmulatedCanvas } from "../emulated-canvas/element.ts";
import { listen, type Toy } from "../backdrop-toys/toy.ts";
import type { PixelBackdrop } from "./element.ts";
import { KNOBS, property } from "./knobs.ts";
import "./element.ts";

let log: string[];
let backdrop: PixelBackdrop;
let canvas: EmulatedCanvas;

const probe: Toy = {
  id: "probe",
  label: "Probe",
  look: { ghost: 55, noise: 12 },
  start(canvas) {
    log.push("start");
    const hear = ({ type }: PointerEvent) => log.push(type);
    const unlisten = listen(canvas, {
      move: hear,
      down: hear,
      lift: hear,
      leave: hear,
    });
    return () => {
      log.push("stop");
      unlisten();
    };
  },
};

beforeEach(() => {
  setUp();
  log = [];
  backdrop = document.createElement("pixel-backdrop");
  canvas = emulatedCanvas();
  backdrop.append(canvas);
  backdrop.play(probe);
  document.body.append(backdrop);
});
afterEach(tearDown);

const touch = { pointerType: "touch", pointerId: 7 };

function scrollBlocked() {
  const move = new TouchEvent("touchmove", { bubbles: true, cancelable: true });
  document.body.dispatchEvent(move);
  return move.defaultPrevented;
}

test("runs its toy only while connected, enabled and in motion", () => {
  backdrop.configure({ enabled: false });
  expect(canvas.dataset.manual).toBe("");
  backdrop.configure({ enabled: true });
  reduceMotion(true);
  reduceMotion(false);
  backdrop.remove();
  document.body.append(backdrop);

  expect(log.join(" ")).toBe("start stop start stop start stop start");
});

test("waits for a canvas that is parsed after it", async () => {
  const late = document.createElement("pixel-backdrop");
  late.play({ ...probe });
  document.body.append(late);
  log = [];
  late.append(emulatedCanvas());
  await Promise.resolve();
  expect(log).toEqual(["start"]);
});

test("dissolves into a new toy, and ignores an unknown id or the same toy", () => {
  const transition = vi.spyOn(EmulatedCanvas.prototype, "transition");
  backdrop.setToy("missing");
  backdrop.play(probe);
  expect(transition).not.toHaveBeenCalled();

  backdrop.setToy("peaks");
  expect(backdrop.toy).toBe("peaks");
  expect(log).toEqual(["start", "stop"]);
  expect(transition).toHaveBeenCalledOnce();
});

test("a tweak beats the display, which beats the toy's look, which beats the default", () => {
  expect(backdrop.knobs).toMatchObject({ ghost: 55, noise: 12, gap: 2 });
  backdrop.display = DISPLAYS.backlit;
  expect(backdrop.knobs).toMatchObject({ ghost: 55, noise: 0, gap: 1 });
  expect(canvas.dataset).toMatchObject({ ghostRise: "86", paletteLevels: "4" });
  expect(backdrop.hasAttribute("data-vignette")).toBe(true);

  backdrop.configure({ gap: 5, ghost: 20 });
  expect(canvas.dataset).toMatchObject({ gap: "5", ghost: "20" });
  expect(canvas.dataset.ghostRise).toBeUndefined();

  backdrop.reset();
  expect(backdrop.tweaks).toEqual({});
  expect(canvas.dataset).toMatchObject({ gap: "1", ghostRise: "86" });
});

test("a picture shows light as light when the ink is the darker colour", () => {
  backdrop.play({ ...probe, picture: true });
  backdrop.display = DISPLAYS.light;
  expect(canvas.dataset.paletteInvert).toBe("");
  backdrop.display = DISPLAYS.dark;
  expect(canvas.dataset.paletteInvert).toBeUndefined();
});

test("a colour display runs a toy through its own colours, or shows what it draws", () => {
  backdrop.display = DISPLAYS.color;
  expect(canvas.dataset.paletteInk).toBeUndefined();
  backdrop.play({ ...probe, colors: ["#111111", "#222222", "#333333"] });
  expect(canvas.dataset).toMatchObject({
    paletteBase: "#000000",
    paletteStops: "#111111 #222222",
    paletteInk: "#333333",
  });
});

test("every knob has a default in pixel-backdrop.css", () => {
  const styles = getComputedStyle(document.documentElement);
  for (const knob of Object.keys(KNOBS)) {
    expect(styles.getPropertyValue(property(knob)), knob).not.toBe("");
  }
});

test("hears a hover, but not a touch that is not held", () => {
  pointer("pointermove", 0.5);
  pointer("pointermove", 0.5, window, touch);
  expect(log).toEqual(["start", "pointermove"]);
});

test("a press on page content is the page's", () => {
  const main = document.createElement("main");
  document.body.append(main);
  pointer("pointerdown", 0.5, main, touch);
  expect(log).toEqual(["start"]);
  expect(scrollBlocked()).toBe(false);
});

test.each<[string, string, () => void]>([
  ["lifting", "pointerup", () => pointer("pointerup", 0.5, window, touch)],
  ["a browser cancel", "pointercancel", () => pointer("pointercancel", 0.5, window, touch)],
  ["touchend", "pointercancel", () => window.dispatchEvent(new TouchEvent("touchend"))],
  ["blur", "pointercancel", () => window.dispatchEvent(new Event("blur"))],
  ["a page swap", "pointercancel", () => document.dispatchEvent(new Event("astro:before-swap"))],
  ["reduced motion", "pointercancel stop", () => reduceMotion(true)],
  ["disconnecting", "pointercancel stop", () => backdrop.remove()],
])("a touch grabs the toy and blocks scrolling until %s", (_, heard, end) => {
  pointer("pointerdown", 0.5, document.body, touch);
  pointer("pointermove", 0.6, window, touch);
  pointer("pointerup", 0.6, window, { ...touch, pointerId: 8 });
  expect(scrollBlocked()).toBe(true);

  end();

  expect(scrollBlocked()).toBe(false);
  expect(document.documentElement.hasAttribute("data-backdrop-holding")).toBe(false);
  expect(log.join(" ")).toBe(`start pointerdown pointermove ${heard}`);
});
