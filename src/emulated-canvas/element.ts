import {
  makeNoise2D,
  NOISE_OFFSET_X,
  NOISE_OFFSET_Y,
  NOISE_SEED,
} from "../lib/backdrop-noise.ts";
import { Pipeline } from "./pipeline.ts";
import { type PixelShape, Presenter, SHAPES } from "./presenter.ts";
import { type Pace, redoAll, type ShaderFrame } from "./shader.ts";
import { ghost } from "./shaders/ghost.ts";
import { noise } from "./shaders/noise.ts";
import { palette } from "./shaders/palette.ts";

export { SHAPES, type PixelShape } from "./presenter.ts";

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
  #output?: ImageData;
  #drawn = false;
  #stale = true;
  #presentQueued = false;
  #presentedFrameAt = -Infinity;
  #drewAt = -Infinity;
  #pipeline = new Pipeline(SHADERS, this.dataset);
  #frame: ShaderFrame = {
    width: 0,
    height: 0,
    elapsedMs: 0,
    source: new Uint32Array(0),
    changed: new Uint32Array(0),
    count: 0,
  };
  #presentedAt?: number;
  #nextFrame?: number;
  #idleTimer?: number;
  #shownImage = false;
  #dissolveFrom?: Uint32Array;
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
      this.#stale = true;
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
    const context = this.#bitmap().getContext(contextId as "2d", options!);
    if (contextId === "2d" && context !== null) this.#watch(context);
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
    const shown = this.#shownImage ? this.#output : this.#read(this.#bitmap());
    if (shown === undefined) return;
    this.#dissolveFrom = wordsOf(shown).slice();
    if (this.#threshold.length !== this.#dissolveFrom.length) {
      this.#threshold = dissolveThreshold(this.width, this.height);
    }
    this.#dissolveStart = undefined;
    this.#dissolving = this.#stale = true;
    this.#requestPresent();
  }

  reset() {
    this.#pipeline.reset();
    this.#stale = true;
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
    if (whole) this.#take(image);
    this.#drawn = !whole;
    this.#drewAt = performance.now();
    this.#requestPresent();
  };

  #take(image: ImageData) {
    const words = wordsOf(image);
    const frame = this.#frame;
    this.#stale ||= frame.count > 0 || frame.source.length !== words.length;
    if (this.#stale) {
      if (frame.source.length === words.length) frame.source.set(words);
      else frame.source = words.slice();
      return;
    }
    const { source, changed } = frame;
    let count = 0;
    for (let at = 0; at < words.length; at += 1) {
      if (words[at] === source[at]) continue;
      source[at] = words[at];
      changed[count++] = at;
    }
    frame.count = count;
  }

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
    const root = this.attachShadow({ mode: "closed" });
    this.#presenter = new Presenter(root, width, height);
    // The browser hands a canvas it lost back blank.
    const repaint = () => {
      this.#stale = true;
      this.#requestPresent();
    };
    root.addEventListener("contextrestored", repaint, { capture: true });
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

  #integer(name: string, fallback: number, min: number) {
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
        ? this.#pipeline.apply(wordsOf(image), frame, now - this.#drewAt)
        : "still";

    const dissolving =
      this.#dissolving &&
      (image ??= this.#pixels(innerCanvas)) !== undefined &&
      this.#dissolve(wordsOf(image), now);

    this.#shownImage = image !== undefined;
    // Even what the passes left alone, as the screen may hold a dissolve, or nothing.
    if (this.#stale && image !== undefined) redoAll(frame);
    if (!presenter.show(image ?? innerCanvas, frame)) return "still";
    frame.count = 0;
    this.#stale = dissolving || image === undefined;
    return dissolving ? "active" : pace;
  }

  #dissolve(words: Uint32Array, now: number) {
    const from = this.#dissolveFrom!;
    this.#dissolveStart ??= now;
    const progress = (now - this.#dissolveStart) / DISSOLVE_MS;
    if (progress >= 1) {
      this.#dissolving = false;
      return false;
    }
    const threshold = this.#threshold;
    for (let at = 0; at < threshold.length; at += 1) {
      if (threshold[at] >= progress) words[at] = from[at];
    }
    return true;
  }

  #pixels(innerCanvas: OffscreenCanvas) {
    if (this.#drawn || this.#frame.source.length === 0) {
      const image = this.#read(innerCanvas);
      if (image === undefined) return undefined;
      this.#drawn = false;
      this.#take(image);
    }
    const frame = this.#frame;
    const { width, height } = innerCanvas;
    if (this.#output?.width !== width || this.#output.height !== height) {
      this.#output = new ImageData(width, height);
      this.#stale = true;
    }
    if (this.#stale) redoAll(frame);
    const words = wordsOf(this.#output);
    const { source, changed, count } = frame;
    if (count === words.length) words.set(source);
    else
      for (let k = 0; k < count; k += 1) words[changed[k]] = source[changed[k]];
    return this.#output;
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

// A page's own ImageData may start anywhere in its buffer.
const wordsOf = ({ data }: ImageData) =>
  data.byteOffset % 4 === 0
    ? new Uint32Array(data.buffer, data.byteOffset, data.length / 4)
    : new Uint32Array(data.slice().buffer);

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
