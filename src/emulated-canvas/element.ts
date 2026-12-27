import {
  makeNoise2D,
  NOISE_OFFSET_X,
  NOISE_OFFSET_Y,
  NOISE_SEED,
} from "../lib/backdrop-noise.ts";
import { Pipeline } from "./pipeline.ts";
import { type PixelShape, Presenter, SHAPES } from "./presenter.ts";
import type { Pace, ShaderFrame } from "./shader.ts";
import { ghost } from "./shaders/ghost.ts";
import { noise } from "./shaders/noise.ts";
import { palette } from "./shaders/palette.ts";

export { SHAPES, type PixelShape } from "./presenter.ts";

function getInnerContext(
  canvas: OffscreenCanvas,
  contextId: OffscreenRenderingContextId,
  options?: unknown,
) {
  return (
    canvas.getContext as (id: string, options?: unknown) => object | null
  ).call(canvas, contextId, options);
}

const SHADERS = [noise, palette, ghost];

const DEFAULT_WIDTH = 64;
const DEFAULT_HEIGHT = 64;
const DEFAULT_SCALE = 1;
const DEFAULT_GAP = 0;

const SIXTY_HZ_FRAME_MS = 1000 / 60;

const ATTRIBUTES = [
  "data-scale",
  "data-gap",
  "data-shape",
  "data-shadow",
  "data-shadow-x",
  "data-shadow-y",
  "data-palette-base",
  "data-palette-ink",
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
  static readonly observedAttributes = [
    ...new Set([
      ...ATTRIBUTES,
      ...SHADERS.flatMap((shader) => shader.attributes),
    ]),
  ];

  #innerCanvas?: OffscreenCanvas;
  #presenter?: Presenter;
  #readback?: OffscreenCanvasRenderingContext2D | null;
  #watched?: OffscreenCanvasRenderingContext2D;
  #source?: ImageData;
  #output?: ImageData;
  #drawn = false;
  #presentQueued = false;
  #presentedFrameAt = -Infinity;
  #drewAt = -Infinity;
  #pipeline = new Pipeline(SHADERS, this.dataset);
  #frame: ShaderFrame = {
    width: 0,
    height: 0,
    elapsedMs: 0,
  };
  #presentedAt?: number;
  #nextFrame?: number;
  #idleTimer?: number;
  #shownImage = false;
  #dissolveFrom?: Uint8ClampedArray;
  #dissolveStart?: number;
  #threshold = new Float32Array(0);
  #dissolving = false;

  connectedCallback() {
    this.#initialize();
    this.#requestPresent();
  }

  attributeChangedCallback(name: string) {
    if (name === "data-manual") this.#cancelNext();
    else {
      this.#configure();
      this.#pipeline.configure();
    }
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
    return this.#blit() !== "still";
  }

  transition() {
    if (this.#presentedAt === undefined) return;
    const shown = this.#shownImage
      ? this.#output?.data
      : this.#read(this.#bitmap())?.data;
    if (shown === undefined) return;
    if (this.#dissolveFrom?.length !== shown.length) {
      this.#dissolveFrom = new Uint8ClampedArray(shown.length);
      this.#threshold = dissolveThreshold(this.width, this.height);
    }
    this.#dissolveFrom.set(shown);
    this.#dissolveStart = undefined;
    this.#dissolving = true;
    this.#requestPresent();
  }

  reset() {
    this.#pipeline.reset();
    this.#dissolving = false;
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
    if (whole) {
      this.#source = this.#fit(this.#source, image);
      this.#source.data.set(image.data);
    }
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

  #follow(pace: Pace) {
    this.#cancelNext();
    if (pace === "active") {
      this.#nextFrame = requestAnimationFrame(this.#next);
    } else if (pace === "idle") {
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
    this.#presenter = new Presenter(
      this.attachShadow({ mode: "closed" }),
      width,
      height,
    );
    this.#configure();
  }

  #configure() {
    const presenter = this.#presenter;
    if (presenter === undefined) return;
    const { paletteBase, paletteInk } = this.dataset;
    const palette = paletteBase !== undefined && paletteInk !== undefined;
    presenter.configure({
      scale: this.#integer("scale", DEFAULT_SCALE, 1),
      gap: this.#integer("gap", DEFAULT_GAP, 0),
      shape: SHAPES.includes(this.dataset.shape as PixelShape)
        ? (this.dataset.shape as PixelShape)
        : SHAPES[0],
      shadow: {
        opacity: Math.min(this.#integer("shadow", 0, 0), 100),
        x: this.#integer("shadowX", 0, -Infinity),
        y: this.#integer("shadowY", 0, -Infinity),
        unlit: palette ? paletteBase : undefined,
      },
    });
  }

  #integer(
    name:
      | "width"
      | "height"
      | "scale"
      | "gap"
      | "shadow"
      | "shadowX"
      | "shadowY",
    fallback: number,
    min: number,
  ) {
    const parsed = Number.parseInt(this.dataset[name] ?? "");
    return Number.isFinite(parsed) && parsed >= min ? parsed : fallback;
  }

  #blit(): Pace {
    const presenter = this.#presenter;
    if (presenter === undefined) return "still";
    const innerCanvas = this.#bitmap();

    const frame = this.#frame;
    const now = performance.now();
    frame.width = innerCanvas.width;
    frame.height = innerCanvas.height;
    frame.elapsedMs = now - (this.#presentedAt ?? now);
    this.#presentedAt = now;

    const active = this.#pipeline.active();
    let image =
      active || presenter.needsPixels ? this.#pixels(innerCanvas) : undefined;
    const pace =
      active && image !== undefined
        ? this.#pipeline.apply(image.data, frame, now - this.#drewAt)
        : "still";

    const dissolving =
      this.#dissolving &&
      (image ??= this.#pixels(innerCanvas)) !== undefined &&
      this.#dissolve(image.data, now);

    this.#shownImage = image !== undefined;
    if (!presenter.show(image ?? innerCanvas)) return "still";
    return dissolving ? "active" : pace;
  }

  #dissolve(pixels: Uint8ClampedArray, now: number) {
    const from = this.#dissolveFrom!;
    this.#dissolveStart ??= now;
    const progress = (now - this.#dissolveStart) / DISSOLVE_MS;
    if (progress >= 1) {
      this.#dissolving = false;
      return false;
    }
    const threshold = this.#threshold;
    for (let cell = 0, i = 0; cell < threshold.length; cell += 1, i += 4) {
      if (threshold[cell] >= progress) {
        pixels[i] = from[i];
        pixels[i + 1] = from[i + 1];
        pixels[i + 2] = from[i + 2];
        pixels[i + 3] = from[i + 3];
      }
    }
    return true;
  }

  #pixels(innerCanvas: OffscreenCanvas) {
    if (this.#drawn || this.#source === undefined) {
      this.#drawn = false;
      this.#source = this.#read(innerCanvas);
    }
    const source = this.#source;
    if (source === undefined) return undefined;
    const output = (this.#output = this.#fit(this.#output, source));
    output.data.set(source.data);
    return output;
  }

  #fit(image: ImageData | undefined, like: ImageData) {
    return image?.width === like.width && image.height === like.height
      ? image
      : new ImageData(like.width, like.height);
  }

  // Read back through a CPU canvas: the context may not be 2D, and reading a GPU-backed one could force it off the GPU.
  #read(source: OffscreenCanvas) {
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
    return readback.getImageData(0, 0, source.width, source.height);
  }
}

const DISSOLVE_MS = 800;

const DISSOLVE_BLOBS = 8;

function dissolveThreshold(width: number, height: number) {
  const noise = makeNoise2D(NOISE_SEED);
  const threshold = new Float32Array(width * height);
  const frequency = DISSOLVE_BLOBS / width;
  let low = Infinity;
  let high = -Infinity;
  for (let y = 0, i = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1, i += 1) {
      const value = noise(
        x * frequency + NOISE_OFFSET_X,
        y * frequency + NOISE_OFFSET_Y,
      );
      threshold[i] = value;
      low = Math.min(low, threshold[i]);
      high = Math.max(high, threshold[i]);
    }
  }
  const span = Math.max(high - low, Number.EPSILON);
  for (let i = 0; i < threshold.length; i += 1) {
    threshold[i] = (threshold[i] - low) / span;
  }
  return threshold;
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
