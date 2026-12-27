import "../emulated-canvas/element.ts";
import type { EmulatedCanvas } from "../emulated-canvas/element.ts";
import { TOYS } from "../backdrop-toys/index.ts";
import type { Toy } from "../backdrop-toys/toy.ts";
import type { BackdropDisplay } from "./display.ts";
import { relayPointer } from "./pointer-relay.ts";
import {
  readDefaults,
  type BackdropKnobs,
  type KnobDefaults,
} from "./knobs.ts";
import { resolveKnobs, resolveLook } from "./look.ts";

export type { BackdropDisplay, DisplayLook } from "./display.ts";
export type { BackdropKnobs } from "./knobs.ts";
export type { Toy, ToyCanvas } from "../backdrop-toys/toy.ts";

const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

const PLAIN: BackdropDisplay = { base: "#ffffff", ink: "#000000" };

/**
 * @summary A fixed, viewport-filling pixel grid that runs an interactive canvas toy.
 * @cssprop [--backdrop-enabled=true] - Whether the backdrop renders at all.
 * @cssprop [--backdrop-auto-fit=true] - Size the cells to cover the viewport; when `false`, `--backdrop-scale` is used as is.
 * @cssprop [--backdrop-scale=7] - Cell size in CSS pixels, when auto-fit is off.
 * @cssprop [--backdrop-gap=2] - Space between cells, in CSS pixels.
 * @cssprop [--backdrop-shape=square] - Cell form, one of `<emulated-canvas>`'s `data-shape` values.
 * @cssprop [--backdrop-ghost=70%] - Share of each previous frame the panel keeps.
 * @cssprop [--backdrop-noise=18%] - Opacity of the drifting background noise.
 * @cssprop [--backdrop-noise-scale=15] - Feature size of the noise at an 80-pixel-wide canvas; it scales with the real one. Larger is softer.
 * @cssprop [--backdrop-noise-speed=5] - Drift speed of the noise, 0–100.
 * @cssprop [--backdrop-page-color=Canvas] - What shows behind the backdrop, which a plain display paints its gaps in.
 */
export class PixelBackdrop extends HTMLElement {
  #defaults?: KnobDefaults;
  #tweaks: Partial<BackdropKnobs> = {};
  #display = PLAIN;
  #canvas?: EmulatedCanvas;
  #canvasObserver = new MutationObserver(() => this.#attach());
  #chosen = TOYS[0];
  #stopToy?: () => void;

  constructor() {
    super();
    // Set before the element was defined, it is an own property that hides the accessor.
    if (Object.hasOwn(this, "display")) {
      const { display } = this;
      Reflect.deleteProperty(this, "display");
      this.display = display;
    }
  }

  get display(): BackdropDisplay {
    return this.#display;
  }

  set display(display: BackdropDisplay) {
    this.#display = display;
    this.#apply();
  }

  get toy(): string {
    return this.#chosen.id;
  }

  get knobs(): BackdropKnobs {
    return resolveKnobs(this.#state());
  }

  get tweaks(): Partial<BackdropKnobs> {
    return { ...this.#tweaks };
  }

  connectedCallback() {
    this.#attach();
  }

  #attach() {
    const canvas = this.querySelector("emulated-canvas");
    if (canvas === null) {
      this.#canvasObserver.observe(this, { childList: true, subtree: true });
      return;
    }
    this.#canvasObserver.disconnect();
    // Parents upgrade before children, so the child may still be a bare element.
    customElements.upgrade(canvas);
    this.#canvas = canvas;
    this.#defaults ??= readDefaults();
    this.#apply();
    reducedMotion.addEventListener("change", this.#onMotionChange);
    this.#start();
  }

  disconnectedCallback() {
    this.#canvasObserver.disconnect();
    this.#stop();
    reducedMotion.removeEventListener("change", this.#onMotionChange);
  }

  configure(partial: Partial<BackdropKnobs>) {
    this.#defaults ??= readDefaults();
    this.#tweaks = { ...this.#tweaks, ...partial };
    this.#repaint();
  }

  reset() {
    this.#defaults = readDefaults();
    this.#tweaks = {};
    this.#repaint();
  }

  #repaint() {
    this.#apply();
    if (this.knobs.enabled) this.#start();
    else this.#stop();
  }

  setToy(id: string) {
    const toy = TOYS.find((candidate) => candidate.id === id);
    if (toy !== undefined) this.play(toy);
  }

  play(toy: Toy) {
    if (toy === this.#chosen) return;
    this.#chosen = toy;
    if (this.#stopToy !== undefined) {
      this.#stopToy();
      this.#stopToy = undefined;
      this.#canvas?.transition();
    }
    this.#start();
  }

  #state() {
    return {
      defaults: this.#defaults ?? readDefaults(),
      tweaks: this.#tweaks,
      toy: this.#chosen,
      display: this.#display,
    };
  }

  #start() {
    const canvas = this.#canvas;
    if (canvas === undefined || this.#stopToy !== undefined) return;
    if (reducedMotion.matches || !this.knobs.enabled) return;
    this.#apply();
    delete canvas.dataset.manual;
    this.#stopToy = run(this.#chosen, canvas);
  }

  #stop() {
    this.#stopToy?.();
    this.#stopToy = undefined;
    if (this.#canvas !== undefined) this.#canvas.dataset.manual = "";
  }

  #apply() {
    const canvas = this.#canvas;
    if (canvas === undefined) return;
    const look = resolveLook({ ...this.#state(), columns: canvas.width });
    const { paletteBase } = canvas.dataset;
    for (const [key, value] of Object.entries(look.data)) {
      // Every write reconfigures the canvas's passes and re-presents it.
      if (canvas.dataset[key] === value) continue;
      if (value === undefined) delete canvas.dataset[key];
      else canvas.dataset[key] = value;
    }
    setStyles(canvas, look.canvasStyle);
    setStyles(this, look.hostStyle);
    for (const [name, on] of Object.entries(look.hostFlags)) {
      this.toggleAttribute(name, on);
    }
    // The ghost would cross-fade the old palette through grey, so a new unlit colour starts afresh.
    const unlit = look.data.paletteBase ?? resolveKnobs(this.#state()).base;
    if (paletteBase !== undefined && paletteBase !== unlit) canvas.reset();
  }

  #onMotionChange = () => {
    if (reducedMotion.matches) this.#stop();
    else this.#start();
  };
}

function run(toy: Toy, canvas: EmulatedCanvas) {
  const stopToy = toy.start(canvas);
  const stopRelay = relayPointer(canvas);
  return () => {
    stopRelay();
    stopToy();
  };
}

function setStyles(
  element: HTMLElement,
  styles: Record<string, string | undefined>,
) {
  for (const [name, value] of Object.entries(styles)) {
    if (element.style.getPropertyValue(name) === (value ?? "")) continue;
    if (value === undefined) element.style.removeProperty(name);
    else element.style.setProperty(name, value);
  }
}

if (!customElements.get("pixel-backdrop")) {
  customElements.define("pixel-backdrop", PixelBackdrop);
}

declare global {
  interface HTMLElementTagNameMap {
    "pixel-backdrop": PixelBackdrop;
  }
}
