import { type Bitmap, Core } from "../lib/core.ts";
import { Presenter } from "./presenter.ts";

export const SHAPES = [
  "square",
  "circle",
  "ring",
  "diamond",
  "hex",
  "triangle",
  "dash",
  "slash",
  "cross",
  "subpixel",
] as const;

export type PixelShape = (typeof SHAPES)[number];

function getInnerContext(
  canvas: OffscreenCanvas,
  contextId: OffscreenRenderingContextId,
  options?: unknown,
) {
  return (
    canvas.getContext as (id: string, options?: unknown) => object | null
  ).call(canvas, contextId, options);
}

const DEFAULT_WIDTH = 64;
const DEFAULT_HEIGHT = 64;

const SIXTY_HZ_FRAME_MS = 1000 / 60;

// What `pb_panel_due` finds to run, and how soon `pb_panel_run` needs the next present.
const PASSES = 1;
const DISSOLVING = 2;
const IDLE = 1;
const ACTIVE = 2;

const ATTRIBUTES = [
  "data-scale",
  "data-gap",
  "data-shape",
  "data-shadow",
  "data-shadow-x",
  "data-shadow-y",
  "data-palette-base",
  "data-palette-ink",
  "data-palette-stops",
  "data-palette-levels",
  "data-palette-dither",
  "data-palette-invert",
  "data-noise",
  "data-noise-scale",
  "data-noise-speed",
  "data-ghost",
  "data-ghost-rise",
  "data-ghost-fall",
  "data-manual",
];

/**
 * @summary A canvas stand-in that draws its bitmap as magnified cells through per-pixel passes.
 * @attr {number} [data-width=64] - The bitmap's width, in pixels.
 * @attr {number} [data-height=64] - The bitmap's height, in pixels.
 * @attr {number} [data-scale=1] - Cell size, in CSS pixels.
 * @attr {number} [data-gap=0] - Space between cells, in CSS pixels.
 * @attr {"square" | "circle" | "ring" | "diamond" | "hex" | "triangle" | "dash" | "slash" | "cross" | "subpixel"} [data-shape=square] - Cell form, inscribed in the cell.
 * @attr {number} [data-shadow=0] - Opacity, 0–100, of the shadow each pixel darker than unlit casts.
 * @attr {number} [data-shadow-x=0] - The shadow's horizontal offset, in whole CSS pixels.
 * @attr {number} [data-shadow-y=0] - The shadow's vertical offset, in whole CSS pixels.
 * @attr {string} data-palette-base - The palette's darkest colour; with `data-palette-ink`, recolours every pixel by its luma.
 * @attr {string} data-palette-ink - The palette's lightest colour.
 * @attr {string} data-palette-stops - Colours, separated by spaces, spaced evenly between base and ink.
 * @attr {number} data-palette-levels - Snaps each pixel to the nearest of this many shades, 2 or more.
 * @attr {boolean} data-palette-dither - With levels, mixes the shades either side of a pixel in an ordered pattern.
 * @attr {boolean} data-palette-invert - Runs the scale from light to the base for opaque pixels, so a picture keeps its tones on a dark ink.
 * @attr {number} [data-noise=0] - Intensity, 0–100, of a drifting noise field under the frame.
 * @attr {number} [data-noise-scale=8] - The noise's feature size, in pixels.
 * @attr {number} [data-noise-speed=0] - How fast the noise drifts, 0–100.
 * @attr {number} [data-ghost=0] - Share, 0–100, of the previous frame the panel keeps per 60 Hz frame.
 * @attr {number} data-ghost-rise - `data-ghost` for pixels getting brighter.
 * @attr {number} data-ghost-fall - `data-ghost` for pixels getting darker.
 * @attr {boolean} data-manual - The owner presents with `present()` itself.
 * @attr {"viewport"} data-fit - Tells a toy the canvas is a fixed layer larger than the viewport, so it fits its scene to the part on screen.
 * @cssprop --emulated-canvas-scale - A length that sizes the cells instead of `data-scale`, so they follow the viewport without script.
 * @cssprop [--emulated-canvas-gap-color=Canvas] - Paints the gaps and the rest of each cell outside its shape.
 */
export class EmulatedCanvas extends HTMLElement {
  static readonly observedAttributes = ATTRIBUTES;

  #innerCanvas?: OffscreenCanvas;
  readonly #core = new Core();
  #panel?: bigint;
  #presenter?: Presenter;
  #readback?: OffscreenCanvasRenderingContext2D | null;
  #watched?: OffscreenCanvasRenderingContext2D;
  #source?: Bitmap;
  #output?: Bitmap;
  #drawn = false;
  #presentQueued = false;
  #presentedFrameAt = -Infinity;
  #drewAt = -Infinity;
  #presentedAt?: number;
  #nextFrame?: number;
  #idleTimer?: number;
  #shownImage = false;

  connectedCallback() {
    this.#initialize();
    this.#requestPresent();
  }

  attributeChangedCallback(name: string) {
    if (name === "data-manual") this.#cancelNext();
    else this.#configure();
    this.#requestPresent();
  }

  disconnectedCallback() {
    this.#cancelNext();
  }

  getContext(contextId: "2d"): OffscreenCanvasRenderingContext2D | null;
  getContext(
    contextId: OffscreenRenderingContextId,
    options?: unknown,
  ): object | null;
  getContext(contextId: OffscreenRenderingContextId, options?: unknown) {
    const context = getInnerContext(this.#bitmap(), contextId, options);
    if (contextId === "2d" && context !== null) {
      this.#watch(context as OffscreenCanvasRenderingContext2D);
    }
    return context;
  }

  get width() {
    return this.#innerCanvas?.width ?? this.#integer("width", DEFAULT_WIDTH, 1);
  }

  get height() {
    return (
      this.#innerCanvas?.height ?? this.#integer("height", DEFAULT_HEIGHT, 1)
    );
  }

  present() {
    return this.#blit() !== undefined;
  }

  transition() {
    if (this.#panel === undefined || this.#presentedAt === undefined) return;
    const shown = this.#shownImage ? this.#output : this.#read();
    if (shown === undefined) return;
    this.#core.run.pb_panel_hold(this.#panel, shown.width, ...shown.slice);
    if (shown !== this.#output) shown.free();
    this.#requestPresent();
  }

  reset() {
    if (this.#panel !== undefined) this.#core.run.pb_panel_reset(this.#panel);
  }

  #bitmap() {
    return (this.#innerCanvas ??= new OffscreenCanvas(this.width, this.height));
  }

  // Wrapping only the writers as own properties keeps the native context: drawing costs what it costs on any canvas.
  #watch(context: OffscreenCanvasRenderingContext2D) {
    if (this.#watched === context) return;
    this.#watched = context;
    const owner = context as unknown as Record<string, unknown>;
    const changed = this.#changed;
    for (const name of PIXEL_WRITERS) {
      const write = owner[name];
      if (typeof write !== "function") continue;
      Object.defineProperty(owner, name, {
        configurable: true,
        value: function (this: unknown) {
          const result = write.apply(context, arguments);
          changed(name, arguments);
          return result;
        },
      });
    }
  }

  #changed = (name: string, args: IArguments) => {
    const image = args[0] as ImageData;
    const whole =
      name === "putImageData" &&
      args.length === 3 &&
      args[1] === 0 &&
      args[2] === 0 &&
      image.width === this.width &&
      image.height === this.height;
    // The passes get these pixels directly, sparing a read-back.
    if (whole) this.#source = this.#core.hold(image, this.#source);
    this.#drawn = !whole;
    this.#drewAt = performance.now();
    this.#requestPresent();
  };

  #requestPresent() {
    if (this.#presentQueued || !this.#presents()) return;
    this.#presentQueued = true;
    queueMicrotask(() => {
      this.#presentQueued = false;
      if (!this.#presents()) return;
      if (this.#presentedThisFrame()) {
        this.#cancelNext();
        this.#nextFrame = requestAnimationFrame(this.#next);
      } else {
        this.#follow(this.#blit());
      }
    });
  }

  #presentedThisFrame() {
    // The frame timestamp is the start of the frame, so half a 60 Hz frame later that frame is over.
    return performance.now() - this.#presentedFrameAt < SIXTY_HZ_FRAME_MS / 2;
  }

  #presents() {
    return (
      this.#watched !== undefined &&
      this.isConnected &&
      this.dataset.manual === undefined
    );
  }

  #follow(pace: number | undefined) {
    this.#cancelNext();
    if (pace === ACTIVE) {
      this.#nextFrame = requestAnimationFrame(this.#next);
    } else if (pace === IDLE) {
      this.#idleTimer = window.setTimeout(this.#next, IDLE_FRAME_MS);
    }
  }

  #next = (frameAt?: number) => {
    this.#nextFrame = this.#idleTimer = undefined;
    if (frameAt !== undefined) this.#presentedFrameAt = frameAt;
    this.#follow(this.#blit());
  };

  #cancelNext() {
    cancelAnimationFrame(this.#nextFrame ?? 0);
    clearTimeout(this.#idleTimer);
    this.#nextFrame = this.#idleTimer = undefined;
  }

  #initialize() {
    if (this.#presenter !== undefined) return;
    const { width, height } = this.#bitmap();
    const panel = (this.#panel = this.#core.run.pb_panel_new(width, height));
    this.#presenter = new Presenter(
      this.#core,
      panel,
      this.attachShadow({ mode: "closed" }),
      width,
      height,
    );
    this.#configure();
  }

  #configure() {
    this.#presenter?.configure(
      Object.fromEntries(ATTRIBUTES.map((name) => [name, this.getAttribute(name)])),
    );
  }

  #integer(name: "width" | "height", fallback: number, min: number) {
    const parsed = Number.parseInt(this.dataset[name] ?? "");
    return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
  }

  #blit(): typeof IDLE | typeof ACTIVE | undefined {
    const presenter = this.#presenter;
    const panel = this.#panel;
    if (presenter === undefined || panel === undefined) return undefined;
    const innerCanvas = this.#bitmap();
    const now = performance.now();
    const elapsed = now - (this.#presentedAt ?? now);
    this.#presentedAt = now;

    const due = this.#core.run.pb_panel_due(panel);
    const frame = due || presenter.needsPixels ? this.#pixels() : undefined;
    let pace = 0;
    if (frame !== undefined && due & PASSES) {
      pace = this.#core.run.pb_panel_run(panel, frame.width, elapsed, now - this.#drewAt, ...frame.slice);
    }
    if (frame !== undefined && due & DISSOLVING) {
      if (this.#core.run.pb_panel_dissolve(panel, now, ...frame.slice)) pace = ACTIVE;
    }

    this.#shownImage = frame !== undefined;
    if (!presenter.show(frame ?? innerCanvas)) return undefined;
    return pace === ACTIVE || pace === IDLE ? pace : undefined;
  }

  #pixels() {
    if (this.#drawn || this.#source === undefined) {
      this.#drawn = false;
      this.#source = this.#read(this.#source);
    }
    const source = this.#source;
    return source && (this.#output = this.#core.hold(source.image, this.#output));
  }

  // Read back through a CPU canvas: the context may not be 2D, and reading a GPU-backed one could force it off the GPU.
  #read(into?: Bitmap) {
    const source = this.#bitmap();
    if (this.#readback === undefined) {
      this.#readback = new OffscreenCanvas(
        source.width,
        source.height,
      ).getContext("2d", { willReadFrequently: true });
      if (this.#readback !== null) {
        this.#readback.globalCompositeOperation = "copy";
      }
    }
    const readback = this.#readback;
    if (readback === null) return undefined;
    readback.drawImage(source, 0, 0);
    return this.#core.hold(readback.getImageData(0, 0, source.width, source.height), into);
  }
}

const IDLE_FRAME_MS = 1000 / 8;

const PIXEL_WRITERS = [
  "clearRect",
  "fillRect",
  "strokeRect",
  "fill",
  "stroke",
  "fillText",
  "strokeText",
  "drawImage",
  "putImageData",
  "reset",
];

if (!customElements.get("emulated-canvas")) {
  customElements.define("emulated-canvas", EmulatedCanvas);
}

declare global {
  interface HTMLElementTagNameMap {
    "emulated-canvas": EmulatedCanvas;
  }
}
