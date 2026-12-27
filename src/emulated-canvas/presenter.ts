import { Bitmap, type Core } from "../lib/core.ts";

type Drawn = { context: CanvasRenderingContext2D; bitmap: Bitmap };

const put = ({ context, bitmap }: Drawn) => context.putImageData(bitmap.image, 0, 0);

const drop = ({ context, bitmap }: Drawn) => {
  context.canvas.remove();
  bitmap.free();
};

export class Presenter {
  readonly #core: Core;
  readonly #panel: bigint;
  readonly #columns: number;
  readonly #rows: number;
  readonly #style = document.createElement("style");
  readonly #display = document.createElement("canvas");
  #context?: CanvasRenderingContext2D;
  #shown?: Bitmap;
  #readback?: Bitmap;
  #covered = false;
  #shape?: string;
  #layers: Drawn[] = [];
  #glow?: Drawn;
  #echo?: Drawn;
  #shadow = "";

  constructor(core: Core, panel: bigint, root: ShadowRoot, columns: number, rows: number) {
    this.#core = core;
    this.#panel = panel;
    this.#columns = columns;
    this.#rows = rows;
    this.#display.width = columns;
    this.#display.height = rows;
    root.append(this.#style, this.#display);
  }

  get needsPixels() {
    return this.#echo !== undefined || this.#layers.length > 0;
  }

  configure(attributes: Record<string, string | null>) {
    const [style, shadow, glow, covered, ...layers] = this.#core.answers(
      (...wire) => this.#core.run.pb_panel_configure(this.#panel, ...wire),
      attributes,
    );
    this.#cover(layers, glow, covered !== "");
    this.#showEcho(shadow);
    this.#style.textContent = style;
  }

  show(frame: Bitmap | OffscreenCanvas) {
    let context = this.#context;
    if (context === undefined) {
      const created = this.#display.getContext("2d");
      if (created === null) return false;
      // `copy` replaces the display outright, so no clear is needed.
      created.globalCompositeOperation = "copy";
      context = this.#context = created;
    }
    if (frame instanceof Bitmap) {
      if (!this.#covered) context.putImageData(frame.image, 0, 0);
      this.#shown = frame;
      this.#paintLayers();
    } else {
      if (!this.#covered) context.drawImage(frame, 0, 0);
      this.#shown = undefined;
    }
    this.#cast();
    return true;
  }

  #add(name: string, after: Element, columns = this.#columns): Drawn | undefined {
    const canvas = document.createElement("canvas");
    canvas.className = name;
    canvas.width = columns;
    canvas.height = this.#rows;
    const context = canvas.getContext("2d");
    if (context === null) return undefined;
    after.after(canvas);
    return { context, bitmap: new Bitmap(this.#core, columns, this.#rows) };
  }

  #cover(layers: string[], glow: string, covered: boolean) {
    const shape = layers.join();
    if (shape === this.#shape) return;
    this.#shape = shape;
    this.#covered = covered;
    this.#layers.forEach(drop);
    this.#layers = [];
    if (this.#glow) drop(this.#glow);
    let last: Element = this.#display;
    for (let at = 0; at < layers.length; at += 2) {
      const layer = this.#add(layers[at], last, Number(layers[at + 1]));
      if (layer === undefined) continue;
      this.#layers.push(layer);
      last = layer.context.canvas;
    }
    this.#glow = glow === "" ? undefined : this.#add(glow, last);
    this.#paintLayers();
  }

  #paintLayers() {
    if (this.#shown === undefined) return;
    const { slice } = this.#shown;
    const glow = this.#glow;
    this.#layers.forEach((layer, at) => {
      if (glow === undefined) {
        this.#core.run.pb_panel_layer(this.#panel, at, ...slice, ...layer.bitmap.slice);
      } else {
        this.#core.run.pb_panel_shine(this.#panel, ...slice, ...glow.bitmap.slice, ...layer.bitmap.slice);
        put(glow);
      }
      put(layer);
    });
  }

  #showEcho(shadow: string) {
    if (shadow === this.#shadow) return;
    this.#shadow = shadow;
    if (shadow === "") {
      if (this.#echo) drop(this.#echo);
      this.#echo = undefined;
      return;
    }
    this.#echo ??= this.#add("echo", this.#display.parentNode!.lastElementChild!);
    this.#readDisplay();
    this.#cast();
  }

  // A plain frame is shown without its pixels, which a new shadow needs.
  #readDisplay() {
    if (this.#shown !== undefined || this.#context === undefined) return;
    const { width, height } = this.#display;
    this.#readback = this.#core.hold(
      this.#context.getImageData(0, 0, width, height),
      this.#readback,
    );
    this.#shown = this.#readback;
  }

  #cast() {
    if (this.#echo === undefined) return;
    if (this.#shown === undefined) {
      this.#echo.context.clearRect(0, 0, this.#columns, this.#rows);
      return;
    }
    this.#core.run.pb_panel_cast(this.#panel, ...this.#shown.slice, ...this.#echo.bitmap.slice);
    put(this.#echo);
  }
}
