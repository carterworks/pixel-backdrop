import { multiplyOverlay, type Rgb } from "../lib/rgb.ts";
import { colourRgb } from "./colour.ts";

/** Every cell form, the default first. */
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

/** How the display draws its cells and their shadow, as the element's `data-*` attributes set it. */
export type Geometry = {
  /** Cell size and the space between cells, in CSS pixels. */
  scale: number;
  gap: number;
  shape: PixelShape;
  /**
   * The shadow's opacity (0–100, 0 for none), its offset in CSS pixels and, when
   * a palette sets one, the colour of an unlit pixel, which casts no shadow.
   */
  shadow: { opacity: number; x: number; y: number; unlit?: string };
};

/**
 * The echo is the shadow each pixel casts on an LCD's backplate, offset over
 * the display. It sits above the gap overlay so the shadow falls across the
 * gaps too; the host is a stacking context so that lift stays inside it, never
 * over the page or anything laid over the canvas.
 */
function echoStyle({ opacity, x, y }: Geometry["shadow"]) {
  if (opacity === 0) return "";
  return `
    :host {
      isolation: isolate;
    }
    .echo {
      inset: 0 auto auto 0;
      pointer-events: none;
      position: absolute;
      translate: ${x}px ${y}px;
      z-index: 1;
    }
  `;
}

const INK = "var(--emulated-canvas-gap-color, Canvas)";
const MATRIX = "#000";
const CELL = "var(--scale)";
const STRIDE = "var(--stride)";

/**
 * `inside` within `half` of the line through the tile's centre across
 * `angle`, `outside` beyond. Edges fade over one CSS pixel, as a hard stop
 * would alias.
 */
const band = (angle: string, half: string, inside: string, outside: string) =>
  `linear-gradient(${angle}, ${outside} calc(50% - ${half} - 0.5px), ${inside} calc(50% - ${half} + 0.5px) calc(50% + ${half} - 0.5px), ${outside} calc(50% + ${half} + 0.5px))`;

const disc = (x: string, radius: string) =>
  `radial-gradient(circle at ${x} 50%, #000 calc(${radius} - 0.5px), transparent calc(${radius} + 0.5px))`;

/** Ink beyond the corner at x, y of the tile, toward the quadrant that starts `from`. */
const corner = (from: number, x: string, y: string) =>
  `conic-gradient(from ${from}deg at calc(50% ${x}) calc(50% ${y}), ${INK} 0 90deg, transparent 0)`;

/**
 * The overlays' paint, which leaves each cell's shape clear: one overlay, but
 * two for a hex grid, one per row parity. Shapes are sized by the cell, which
 * the page may set in CSS, so they are gradients that read it, each in a tile
 * one stride square centred on its cell. Most are paint alone. Where no
 * gradients' ink adds up to a shape's outside, as a capsule's, the overlay is
 * masked instead, which never changes, so it costs once.
 */
function cutOut(shape: PixelShape, gap: number, lead: number): string[] {
  const stripes = (direction: string, ink = INK) =>
    `repeating-linear-gradient(${direction}, ${ink} 0 ${lead}px, transparent 0 calc(${lead}px + ${CELL}), ${ink} 0 ${STRIDE})`;
  const gaps = gap > 0 ? [stripes("to right"), stripes("to bottom")] : [];
  // An odd gap leaves the cell half a pixel off the tile's centre.
  const offset = lead - gap / 2;
  const tile = (image: string, at = `${offset}px ${offset}px`) =>
    `${image} ${at} / ${STRIDE} ${STRIDE}`;
  const paint = (...layers: string[]) => [
    `background: ${layers.join(", ") || "none"};`,
  ];
  const opaque = (angle: string, half: string, at?: string) =>
    tile(band(angle, half, "#000", "transparent"), at);
  const outside = (angle: string, half: string) =>
    tile(band(angle, half, "transparent", INK));
  const thin = `max(1px, ${CELL} * 0.22)`;
  switch (shape) {
    case "square":
      return paint(...gaps);
    case "subpixel": {
      // A panel's stripes sit closer than its rows, so their gaps are thinner.
      // Its matrix is black whatever the page, as it is unlit, like a stripe
      // whose channel is off.
      const between = Math.max(1, Math.round(gap / 2));
      const third = `calc(${STRIDE} / 3)`;
      const columns = `repeating-linear-gradient(to right, ${MATRIX} 0 ${Math.floor(between / 2)}px, transparent 0 calc(${third} - ${Math.ceil(between / 2)}px), ${MATRIX} 0 ${third})`;
      return paint(...(gap > 0 ? [columns, stripes("to bottom", MATRIX)] : []));
    }
    case "circle":
      return paint(
        tile(
          `radial-gradient(circle calc(${CELL} / 2), transparent calc(100% - 0.5px), ${INK} calc(100% + 0.5px))`,
        ),
      );
    case "ring": {
      const outer = `calc(${CELL} / 2)`;
      const inner = `calc(${CELL} / 2 - max(1px, ${CELL} * 0.2))`;
      return paint(
        tile(
          `radial-gradient(circle, ${INK} calc(${inner} - 0.5px), transparent calc(${inner} + 0.5px) calc(${outer} - 0.5px), ${INK} calc(${outer} + 0.5px))`,
        ),
      );
    }
    case "diamond": {
      // Corner to corner 1.24 cells, as half diagonals of 0.62 / √2.
      const half = `calc(${CELL} * 0.4384)`;
      return paint(outside("45deg", half), outside("135deg", half));
    }
    case "slash":
      return paint(
        outside("135deg", `calc(${thin} / 2)`),
        outside("45deg", `calc(${CELL} * 0.7071)`),
      );
    case "cross": {
      const arm = `calc(${thin} / 2)`;
      return paint(
        ...gaps,
        tile(corner(0, `+ ${arm}`, `- ${arm}`)),
        tile(corner(90, `+ ${arm}`, `+ ${arm}`)),
        tile(corner(180, `- ${arm}`, `+ ${arm}`)),
        tile(corner(270, `- ${arm}`, `- ${arm}`)),
      );
    }
    case "dash": {
      const radius = `calc(${CELL} * 0.2)`;
      const reach = `calc(${CELL} * 0.3)`;
      return [
        `background: ${INK};
        mask:
          linear-gradient(#000 0 0) subtract,
          ${tile(disc(`calc(50% + ${reach})`, radius))} add,
          ${tile(disc(`calc(50% - ${reach})`, radius))} add,
          ${opaque("90deg", reach)} intersect,
          ${opaque("0deg", radius)};`,
      ];
    }
    case "hex": {
      // Pointy-top, its corners 1.02 / √3 cells out, so 0.51 from each side.
      // Each is clipped to its row's tile, where only that row's pixel shows.
      const apothem = `calc(${CELL} * 0.51)`;
      const rows = (odd: boolean) => {
        const at = odd
          ? `calc(${offset}px + ${STRIDE} / 2) calc(${offset}px + ${STRIDE})`
          : undefined;
        return `background: ${INK};
        mask:
          linear-gradient(#000 0 50%, transparent 0) 0 ${odd ? STRIDE : 0} / ${STRIDE} calc(2 * ${STRIDE}) subtract,
          ${opaque("150deg", apothem, at)} intersect,
          ${opaque("30deg", apothem, at)} intersect,
          ${opaque("90deg", apothem, at)};`;
      };
      return [rows(true), rows(false)];
    }
    case "triangle": {
      if (gap === 0) return paint();
      // The triangles' sides run along a lattice of 45° lines through the
      // midpoints of the row gaps, two strides apart along each row, each
      // inked 1.5 gaps wide across a row.
      const at = (centre: number, side: number, fade: number) =>
        `calc((${STRIDE} * ${centre} + ${side * 0.75 * gap}px) * 0.7071 + ${fade}px)`;
      const line = (centre: number) =>
        `transparent ${at(centre, -1, -0.5)}, ${INK} ${at(centre, -1, 0.5)} ${at(centre, 1, -0.5)}, transparent ${at(centre, 1, 0.5)}`;
      const lattice = (angle: string) =>
        `linear-gradient(${angle}, ${line(0.5)}, ${line(2.5)}) ${offset}px ${offset}px / calc(2 * ${STRIDE}) calc(2 * ${STRIDE})`;
      return paint(...gaps.slice(1), lattice("45deg"), lattice("135deg"));
    }
  }
}

/**
 * A canvas over the display, half a stride over, for a shape whose cells do
 * not line up with the display's pixels: each of its pixels shows the frame's
 * at `source`, a column of the same row, or none at -1.
 */
type Shifted = {
  name: string;
  columns: number;
  /** Strides per pixel, 1 unless set. */
  span?: number;
  /** How far right of the display, in strides. */
  offset: number;
  source: (column: number, row: number) => number;
  /** Lit by `shine` as a subpixel panel's stripes, under its glow. */
  shines?: boolean;
  /** Covers every cell, so the display under it is hidden and left undrawn. */
  covers?: boolean;
  mask?: string;
};

/**
 * A hex grid's odd rows sit half a cell right. A triangle grid's up and down
 * triangles are each two cells wide, half a cell either side of their own,
 * so each comes from a canvas of its own whose pixels are two cells wide,
 * half a cell left. Their sides are diagonal, so the down triangles' canvas
 * is masked to them over the up triangles': the one mask on a canvas, as no
 * pixel grid splits along a diagonal.
 */
const SHIFTED: Partial<Record<PixelShape, (columns: number) => Shifted[]>> = {
  hex: (columns) => [
    {
      name: "odd",
      columns,
      offset: 0.5,
      source: (column, row) => (row % 2 === 1 ? column : -1),
    },
  ],
  triangle: (columns) => [
    {
      name: "up",
      columns: columns + 1,
      offset: -0.5,
      source: (column, row) => column - ((column + row) % 2),
      covers: true,
    },
    {
      name: "down",
      columns: columns + 1,
      offset: -0.5,
      source: (column, row) => column - ((column + row + 1) % 2),
      mask: downTriangles(),
    },
  ],
  subpixel: (columns) => [
    {
      name: "rgb",
      columns: columns * 3,
      span: 1 / 3,
      offset: 0,
      source: (column) => Math.floor(column / 3),
      shines: true,
      covers: true,
    },
  ],
};

/**
 * Each down triangle, out to the middle of the gaps around it: a quarter
 * turn opening up from where its tip's gap lines cross, in a tile two
 * strides square, one per row parity. It is in the canvas's own place, half a
 * stride left of the cells.
 */
function downTriangles() {
  const wedge = `conic-gradient(from -45deg, #000 0 90deg, transparent 0)`;
  const size = `calc(2 * ${STRIDE}) calc(2 * ${STRIDE})`;
  return `${wedge} ${STRIDE} 0 / ${size}, ${wedge} calc(2 * ${STRIDE}) ${STRIDE} / ${size}`;
}

const glows = (shape: PixelShape) =>
  SHIFTED[shape]?.(0).some(({ shines }) => shines) ?? false;

/**
 * A camera sees a lit panel's light spread over its stripes and their matrix,
 * so the stripes blend back into the colour they split: the frame's colours
 * blurred by half a stride, added at this strength. A blur filter and an
 * additive blend over a canvas that changes every present cost software
 * rendering more than everything else on the page put together, so both are
 * worked out here at the bitmap's size instead, and the glow is laid over the
 * matrix as plain paint, smoothed by the browser's own upscaling.
 */
const GLOW = 0.8;

const GLOW_STYLE = `
    :host {
      isolation: isolate;
    }
    .glow {
      image-rendering: auto;
      inset: 0 auto auto 0;
      pointer-events: none;
      position: absolute;
      z-index: 1;
    }`;

type Glowing = {
  context: CanvasRenderingContext2D;
  image: ImageData;
  /** Each pixel's red, green and blue light, then the glow it adds. */
  light: Float32Array;
  /** The light blurred along its row. */
  across: Float32Array;
};

/**
 * Lights the glow and the stripes under it from the frame's pixels. Plain
 * paint can only cover, never add, so the glow is each pixel's blurred light
 * at full brightness, as opaque as that light is bright: over the black
 * matrix, exactly the light. A stripe shows through the rest, so it is lit
 * brighter to make up the sum, its channel plus the glow, clipped at white.
 * A bright, saturated colour's glow can leave too little showing through for
 * its weaker stripes to reach that sum, and they fall short rather than dim
 * the matrix, which keeps the panel reading as the colour it shows. The
 * [1, 6, 1] / 8 kernel spreads as far as a blur of half a stride.
 */
function shine(
  pixels: Uint8ClampedArray,
  columns: number,
  rows: number,
  { image, light, across }: Glowing,
  stripes: Uint8ClampedArray,
) {
  for (let at = 0, i = 0; at < light.length; at += 3, i += 4) {
    const alpha = pixels[i + 3] / 255;
    light[at] = pixels[i] * alpha;
    light[at + 1] = pixels[i + 1] * alpha;
    light[at + 2] = pixels[i + 2] * alpha;
  }
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      const at = (row * columns + column) * 3;
      const left = column > 0 ? at - 3 : at;
      const right = column < columns - 1 ? at + 3 : at;
      for (let c = 0; c < 3; c += 1) {
        across[at + c] =
          (light[left + c] + 6 * light[at + c] + light[right + c]) / 8;
      }
    }
  }
  const glow = image.data;
  const line = columns * 3;
  for (let row = 0, pixel = 0; row < rows; row += 1) {
    const up = row > 0 ? -line : 0;
    const down = row < rows - 1 ? line : 0;
    for (let column = 0; column < columns; column += 1, pixel += 1) {
      const at = pixel * 3;
      const i = pixel * 4;
      let peak = 0;
      for (let c = 0; c < 3; c += 1) {
        const blurred =
          (across[at + up + c] + 6 * across[at + c] + across[at + down + c]) /
          8;
        light[at + c] = GLOW * blurred;
        peak = Math.max(peak, light[at + c]);
      }
      const cover = Math.round(peak);
      const shown = cover / 255;
      for (let c = 0; c < 3; c += 1) {
        glow[i + c] = cover === 0 ? 0 : Math.min(255, light[at + c] / shown);
      }
      glow[i + 3] = cover;
      for (let k = 0; k < 3; k += 1) {
        const stripe = (pixel * 3 + k) * 4;
        for (let c = 0; c < 3; c += 1) {
          const sum = Math.min(
            255,
            light[at + c] + (c === k ? pixels[i + c] : 0),
          );
          stripes[stripe + c] = (sum - shown * glow[i + c]) / (1 - shown);
        }
        stripes[stripe + 3] = pixels[i + 3];
      }
    }
  }
}

const covered = (shape: PixelShape) =>
  SHIFTED[shape]?.(0).some(({ covers }) => covers) ?? false;

function shiftedStyle({ name, columns, span = 1, offset, mask }: Shifted) {
  return `
    .${name} {
      inline-size: calc(${columns * span} * var(--stride));
      inset: 0 auto auto 0;
      ${mask ? `mask: ${mask};` : ""}
      pointer-events: none;
      position: absolute;
      ${offset === 0 ? "" : `translate: calc(var(--stride) / ${1 / offset});`}
    }`;
}

/**
 * Cells are enlarged and cut out in CSS, so the display's backing store stays
 * the bitmap's size and a frame costs one tiny copy instead of a full-screen
 * repaint. Each logical pixel is stretched over a whole stride (cell + gap) and
 * a static overlay paints the gaps (and a circle's corners) over it in
 * `--emulated-canvas-gap-color`. A mask would cut the same shapes, but the
 * compositor re-applies a mask to content that changes every frame, while the
 * overlay never changes, so it is rasterised once and reused.
 *
 * The canvas is shifted back by half a gap so each pixel's edges fall inside
 * the gaps around its cell: at a fractional devicePixelRatio the browser rounds
 * the canvas's pixel edges and the overlay's edges differently, and an edge on
 * the cell boundary would show a sliver of the neighbouring cell. The margins
 * also take the leftover half gaps out of layout, so the box ends at the last
 * cell, and the host clips the half gaps that overhang it.
 *
 * The canvas is inline rather than block so those negative margins can't
 * collapse through a block-level host and change its height.
 */
function displayStyle(
  columns: number,
  rows: number,
  { scale, gap, shape, shadow }: Geometry,
) {
  const lead = Math.floor(gap / 2);
  const overhang = `${-lead}px ${lead - gap}px ${lead - gap}px ${-lead}px`;

  return `
    :host {
      --scale: var(--emulated-canvas-scale, ${scale}px);
      --stride: calc(var(--scale) + ${gap}px);
      display: inline-block;
      line-height: 0;
      overflow: clip;
      position: relative;
    }
    canvas {
      image-rendering: pixelated;
      inline-size: calc(${columns} * var(--stride));
      block-size: calc(${rows} * var(--stride));
      margin: ${overhang};
      vertical-align: top;
    }
    ${cutOut(shape, gap, lead)
      .map(
        (paint, at) => `
    :host::${at === 0 ? "after" : "before"} {
      ${paint}
      content: "";
      inset: ${overhang};
      pointer-events: none;
      position: absolute;
    }`,
      )
      .join("")}
    ${(SHIFTED[shape]?.(columns) ?? []).map(shiftedStyle).join("")}
    ${covered(shape) ? "canvas:not([class]) { visibility: hidden; }" : ""}
    ${glows(shape) ? GLOW_STYLE : ""}
    ${echoStyle(shadow)}`;
}

/**
 * Puts a bitmap-sized frame on screen: a real `<canvas>` (the display) in the
 * given shadow root, the stylesheet that draws its pixels as cells, and the
 * echo that casts their shadow.
 */
export class Presenter {
  readonly #columns: number;
  readonly #rows: number;
  readonly #style: HTMLStyleElement;
  readonly #display: HTMLCanvasElement;
  #context?: CanvasRenderingContext2D;
  #echo?: {
    context: CanvasRenderingContext2D;
    shadow: ImageData;
    words: Uint32Array;
  };
  #opacity = 0;
  /** The unlit colour as configured, so only a change of it is parsed and recast. */
  #unlitColour?: string;
  #unlit: Rgb = WHITE;
  /** The last frame shown as pixels, to recast when the shadow changes. */
  #shown?: ImageData;
  /** The same pixels a word each, kept while the frame keeps its buffer. */
  #shownWords?: Uint32Array;
  #shiftedShape?: PixelShape;
  /** Made only for a subpixel panel, so no other shape pays for it. */
  #glow?: Glowing;
  /** The display is hidden under shifted canvases, so drawing it would be wasted. */
  #covered = false;
  #shifted: {
    context: CanvasRenderingContext2D;
    image: ImageData;
    words: Uint32Array;
    /** For each pixel, the index of the frame's pixel it shows, or -1 for none. */
    from: Int32Array;
    shines: boolean;
  }[] = [];
  readonly #factor: Rgb = [1, 1, 1];
  readonly #paint: Rgb = [0, 0, 0];

  constructor(root: ShadowRoot, columns: number, rows: number) {
    this.#columns = columns;
    this.#rows = rows;
    this.#display = document.createElement("canvas");
    this.#display.width = columns;
    this.#display.height = rows;
    this.#style = document.createElement("style");
    root.append(this.#style, this.#display);
  }

  /** A shadow and a shifted canvas are drawn from the frame's pixels, so while one is on, `show` must be given them. */
  get needsPixels() {
    return this.#echo !== undefined || this.#shifted.length > 0;
  }

  /** Rewrites the stylesheet, so it belongs to attribute changes, never to a present. */
  configure(geometry: Geometry) {
    // A subpixel panel is backlit, with no backplate to cast a shadow on.
    this.#showEcho(
      geometry.shape === "subpixel"
        ? { ...geometry.shadow, opacity: 0 }
        : geometry.shadow,
    );
    this.#shift(geometry.shape);
    this.#showGlow(glows(geometry.shape));
    this.#style.textContent = displayStyle(this.#columns, this.#rows, geometry);
  }

  /** Remade only when the shape changes, so other attributes keep the canvases. */
  #shift(shape: PixelShape) {
    if (shape === this.#shiftedShape) return;
    this.#shiftedShape = shape;
    this.#covered = covered(shape);
    for (const { context } of this.#shifted) context.canvas.remove();
    let last: Element = this.#display;
    this.#shifted = (SHIFTED[shape]?.(this.#columns) ?? []).flatMap(
      (shifted) => {
        const canvas = document.createElement("canvas");
        canvas.className = shifted.name;
        canvas.width = shifted.columns;
        canvas.height = this.#rows;
        const context = canvas.getContext("2d");
        if (context === null) return [];
        last.after(canvas);
        last = canvas;
        const image = new ImageData(shifted.columns, this.#rows);
        const from = new Int32Array(shifted.columns * this.#rows);
        for (let row = 0, at = 0; row < this.#rows; row += 1) {
          for (let column = 0; column < shifted.columns; column += 1, at += 1) {
            const source = shifted.source(column, row);
            from[at] =
              source >= 0 && source < this.#columns
                ? row * this.#columns + source
                : -1;
          }
        }
        return [
          {
            context,
            image,
            words: new Uint32Array(image.data.buffer),
            from,
            shines: shifted.shines ?? false,
          },
        ];
      },
    );
    this.#showShifted();
  }

  #showGlow(on: boolean) {
    if (on === (this.#glow !== undefined)) return;
    this.#glow?.context.canvas.remove();
    this.#glow = undefined;
    if (!on) return;
    const canvas = document.createElement("canvas");
    canvas.className = "glow";
    canvas.width = this.#columns;
    canvas.height = this.#rows;
    const context = canvas.getContext("2d");
    if (context === null) return;
    (this.#shifted.at(-1)?.context.canvas ?? this.#display).after(canvas);
    const length = this.#columns * this.#rows * 3;
    this.#glow = {
      context,
      image: new ImageData(this.#columns, this.#rows),
      light: new Float32Array(length),
      across: new Float32Array(length),
    };
    this.#showShifted();
  }

  #showShifted() {
    const words = this.#shownWords;
    const shown = this.#shown;
    if (shown === undefined || words === undefined) return;
    const glow = this.#glow;
    for (const shifted of this.#shifted) {
      const { from } = shifted;
      if (shifted.shines) {
        if (glow === undefined) continue;
        shine(shown.data, this.#columns, this.#rows, glow, shifted.image.data);
        glow.context.putImageData(glow.image, 0, 0);
      } else {
        for (let at = 0; at < from.length; at += 1) {
          shifted.words[at] = from[at] < 0 ? 0 : words[from[at]];
        }
      }
      shifted.context.putImageData(shifted.image, 0, 0);
    }
  }

  /** Shows the frame: image data as its pixels, a bitmap as drawn. False when the display cannot draw. */
  show(frame: ImageData | OffscreenCanvas) {
    let context = this.#context;
    if (context === undefined) {
      const created = this.#display.getContext("2d");
      if (created === null) return false;
      // `copy` replaces the display outright, so no clear is needed first.
      created.globalCompositeOperation = "copy";
      context = this.#context = created;
    }
    if (frame instanceof ImageData) {
      if (!this.#covered) context.putImageData(frame, 0, 0);
      this.#shown = frame;
      if (this.#shownWords?.buffer !== frame.data.buffer) {
        this.#shownWords = new Uint32Array(frame.data.buffer);
      }
      this.#showShifted();
    } else {
      if (!this.#covered) context.drawImage(frame, 0, 0);
      this.#shown = undefined;
    }
    this.#cast();
    return true;
  }

  /** Created only once a shadow is wanted, so a canvas without one pays nothing. */
  #showEcho({ opacity, unlit }: Geometry["shadow"]) {
    if (opacity === 0) {
      this.#echo?.context.canvas.remove();
      this.#echo = undefined;
      return;
    }
    const created = this.#echo === undefined;
    const recast =
      created || opacity / 100 !== this.#opacity || unlit !== this.#unlitColour;
    this.#echo ??= this.#createEcho();
    if (created) this.#readShownBitmap();
    if (!recast) return;
    this.#opacity = opacity / 100;
    this.#unlitColour = unlit;
    this.#unlit = unlit === undefined ? WHITE : colourRgb(unlit);
    this.#cast();
  }

  /**
   * A bitmap shown before the shadow was on left its pixels only on the
   * display, so they are read back from it once, as the shadow turns on:
   * never per frame, as every frame after brings its own.
   */
  #readShownBitmap() {
    const context = this.#context;
    if (this.#echo === undefined || context === undefined) return;
    if (this.#shown !== undefined) return;
    const shown = context.getImageData(0, 0, this.#columns, this.#rows);
    this.#shown = shown;
    this.#shownWords = new Uint32Array(shown.data.buffer);
  }

  #createEcho() {
    const echo = document.createElement("canvas");
    echo.className = "echo";
    echo.width = this.#columns;
    echo.height = this.#rows;
    const context = echo.getContext("2d");
    if (context === null) return undefined;
    this.#display.parentNode?.append(echo);
    const shadow = new ImageData(this.#columns, this.#rows);
    return { context, shadow, words: new Uint32Array(shadow.data.buffer) };
  }

  /**
   * An LCD's shadow multiplies what it falls on by each pixel's darkening
   * from unlit, but a multiply blend re-blends the whole viewport on every
   * present, which costs software rendering more than all else on the page.
   * Plain paint cast here from the pixels already in hand is exact wherever
   * it falls on unlit, which is most of the screen; see `multiplyOverlay`.
   * A frame is mostly runs of one colour, so a pixel the same as the one
   * before copies its shadow, which cuts the cast to a tenth.
   */
  #cast() {
    const echo = this.#echo;
    if (echo === undefined) return;
    const frame = this.#shown;
    const words = this.#shownWords;
    if (frame === undefined || words === undefined) {
      echo.context.clearRect(0, 0, this.#columns, this.#rows);
      return;
    }
    const pixels = frame.data;
    const shadow = echo.shadow.data;
    const shadowWords = echo.words;
    const unlit = this.#unlit;
    const factor = this.#factor;
    const paint = this.#paint;
    for (let at = 0, i = 0; at < words.length; at += 1, i += 4) {
      if (at > 0 && words[at] === words[at - 1]) {
        shadowWords[at] = shadowWords[at - 1];
        continue;
      }
      const strength = (this.#opacity * pixels[i + 3]) / 255;
      for (let c = 0; c < 3; c += 1) {
        factor[c] = 1 - strength * darkening(pixels[i + c], unlit[c]);
      }
      const alpha = multiplyOverlay(unlit, factor, paint);
      shadow[i] = paint[0];
      shadow[i + 1] = paint[1];
      shadow[i + 2] = paint[2];
      shadow[i + 3] = alpha * 255;
    }
    echo.context.putImageData(echo.shadow, 0, 0);
  }
}

/** Without a palette, white is unlit, so a pixel darkens by how far it is from white. */
const WHITE: Rgb = [255, 255, 255];

/** How much darker than unlit a channel is, 0–1; nothing is darker than a channel of zero. */
const darkening = (value: number, unlit: number) =>
  unlit === 0 ? 0 : Math.max(0, 1 - value / unlit);
