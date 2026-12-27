import { WASM } from "./wasm.ts";

type Slice = [address: number, length: number];
type Rect = [left: number, top: number, right: number, bottom: number];

type Exports = {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(size: number, align: number): number;
  blood_free(address: number, size: number): void;
  pb_toys(): void;
  pb_toy_new(kind: number, width: number, height: number, ...rest: [...Rect, clock: number]): bigint;
  pb_toy_first(kind: number): number;
  pb_toy_frame(kind: number, toy: bigint, now: number, clock: number, ...pixels: Slice): number;
  pb_toy_hear(kind: number, toy: bigint, what: number, x: number, y: number, touch: number, clock: number): number;
  pb_toy_fit(kind: number, toy: bigint, ...rect: Rect): number;
  pb_toy_delay(kind: number, toy: bigint): number;
  pb_clarify(width: number, ...pixels: Slice): void;
  pb_panel_new(columns: number, rows: number): bigint;
  pb_panel_configure(panel: bigint, ...wire: Slice): void;
  pb_panel_reset(panel: bigint): void;
  pb_panel_due(panel: bigint): number;
  pb_panel_run(panel: bigint, width: number, elapsed: number, sinceDraw: number, ...pixels: Slice): number;
  pb_panel_hold(panel: bigint, width: number, ...shown: Slice): void;
  pb_panel_dissolve(panel: bigint, now: number, ...pixels: Slice): number;
  pb_panel_layer(panel: bigint, at: number, ...slices: [...pixels: Slice, ...out: Slice]): void;
  pb_panel_shine(panel: bigint, ...slices: [...pixels: Slice, ...glow: Slice, ...stripes: Slice]): void;
  pb_panel_cast(panel: bigint, ...slices: [...pixels: Slice, ...shadow: Slice]): void;
  pb_look(...wire: Slice): void;
  pb_terrains(): void;
  pb_landscape(seed: number, level: number, relief: number, columns: number, rows: number, scale: number, ...cells: Slice): void;
  pb_crags(seed: number, columns: number, rows: number, scale: number, ...cells: Slice): void;
  pb_texture_new(seed: number): bigint;
  pb_texture_at(texture: bigint, x: number, y: number): number;
};

const packed = atob(WASM);
const bytes = new Uint8Array(packed.length);
// `Uint8Array.from` with a mapper takes twenty times as long.
for (let i = 0; i < bytes.length; i++) bytes[i] = packed.charCodeAt(i);
const compiled = new WebAssembly.Module(bytes);

export class Core {
  readonly run: Exports;
  #said: string[] = [];

  constructor() {
    const env = {
      page_random: () => Math.random(),
      page_randoms: (address: number, count: number) => {
        const into = new Float64Array(this.run.memory.buffer, address >>> 0, count);
        for (let i = 0; i < count; i++) into[i] = Math.random();
      },
      page_colour: (...css: Slice) => colour(this.#text(css)),
      page_say: (...words: Slice) => {
        this.#said.push(this.#text(words));
      },
    };
    this.run = new WebAssembly.Instance(compiled, { env }).exports as Exports;
    this.run.__wasm_call_ctors();
  }

  #text([address, length]: Slice) {
    return new TextDecoder().decode(
      new Uint8Array(this.run.memory.buffer, address >>> 0, length),
    );
  }

  answers(ask: (...wire: Slice) => void, values: Record<string, unknown> = {}) {
    const pairs = Object.entries(values).filter(([, value]) => value != null);
    const wire = new TextEncoder().encode(
      pairs.flat().map((part) => `${part}\0`).join(""),
    );
    const room = this.allocate(wire.length + 1);
    new Uint8Array(this.run.memory.buffer).set(wire, room[0]);
    this.#said = [];
    ask(room[0], wire.length);
    this.run.blood_free(...room);
    return this.#said;
  }

  hold({ width, height, data }: ImageData, bitmap?: Bitmap) {
    if (bitmap?.width === width && bitmap.height === height) {
      bitmap.image.data.set(data);
      return bitmap;
    }
    // Making room can move the memory, and with it an image that is already there.
    const kept = data.slice();
    bitmap?.free();
    const made = new Bitmap(this, width, height);
    made.image.data.set(kept);
    return made;
  }

  allocate(size: number): Slice {
    const address = this.run.blood_alloc(size, 16) >>> 0;
    if (address === 0) throw new RangeError(`No room for ${size} bytes`);
    new Uint8Array(this.run.memory.buffer, address, size).fill(0);
    return [address, size];
  }
}

export class Bitmap {
  readonly slice: Slice;
  readonly #core: Core;
  #image?: ImageData;

  constructor(
    core: Core,
    readonly width: number,
    readonly height: number,
  ) {
    this.#core = core;
    this.slice = core.allocate(width * height * 4);
  }

  get image() {
    const { buffer } = this.#core.run.memory;
    // The memory moves when it grows.
    if (this.#image?.data.buffer !== buffer) {
      const bytes = new Uint8ClampedArray(buffer, ...this.slice);
      this.#image = new ImageData(bytes, this.width, this.height);
    }
    return this.#image;
  }

  free() {
    this.#core.run.blood_free(...this.slice);
  }
}

let painter: CanvasRenderingContext2D | null | undefined;

function colour(css: string) {
  painter ??= document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });
  if (painter === null) return 0;
  painter.clearRect(0, 0, 1, 1);
  painter.fillStyle = css;
  painter.fillRect(0, 0, 1, 1);
  const [r, g, b] = painter.getImageData(0, 0, 1, 1).data;
  return (r << 16) | (g << 8) | b;
}
