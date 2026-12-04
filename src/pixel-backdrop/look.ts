import { hexRgb, multiplyOverlay, type Rgb } from "../lib/rgb.ts";
import type { BackdropDisplay } from "./display.ts";
import { type Look, TUNED_GRID, type Toy } from "../backdrop-toys/toy.ts";
import type { BackdropKnobs, KnobDefaults } from "./knobs.ts";

export type LookInput = {
  /** The knobs' defaults, from the `--backdrop-*` custom properties. */
  defaults: KnobDefaults;
  /** Knobs set through `configure` since the last `reset`. */
  tweaks: Partial<BackdropKnobs>;
  toy: Toy;
  display: BackdropDisplay;
  /** The canvas bitmap's width: the noise's feature size and the fit scale with it. */
  columns: number;
};

/** Everything `<pixel-backdrop>` writes for a look; an undefined value is absent. */
export type ResolvedLook = {
  /** The canvas's `data-*` attributes, by `dataset` key. */
  data: Record<string, string | undefined>;
  /** Custom properties on the canvas. */
  canvasStyle: Record<string, string | undefined>;
  /** Custom properties on the backdrop, which its stylesheet reads. */
  hostStyle: Record<string, string | undefined>;
  /** Boolean attributes on the backdrop. */
  hostFlags: Record<string, boolean>;
};

/**
 * A display's palette, and a panel's gap. A panel stops the noise, so a
 * screen stays a plain grid whatever toy runs on it. Its ghost is its rise and
 * fall, which `resolveLook` writes beside the knob.
 */
const displayed = ({ base, ink, look }: BackdropDisplay) => ({
  base,
  ink,
  ...(look && { gap: look.gap, noise: 0 }),
});

/**
 * The knobs in effect: a tweak, the display's, the toy's look, the default.
 * A toy's look is tuned to it, so it beats the site-wide default, while a
 * tweak is someone deliberately trying a value.
 */
export const resolveKnobs = ({
  defaults,
  tweaks,
  toy,
  display,
}: Omit<LookInput, "columns">): BackdropKnobs => ({
  ...defaults,
  // A key that is not a knob, or not of its type, would be spread in and never read.
  ...(toy.look satisfies Pick<BackdropKnobs, keyof Look> | undefined),
  ...displayed(display),
  ...tweaks,
});

const luma = (colour: string) => {
  const rgb = hexRgb(colour);
  return rgb && rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
};

/** Whether `toy` would show as a negative, ink being the darker colour. */
const negative = (toy: Toy, base: string, ink: string) => {
  if (!toy.picture) return false;
  const [from, to] = [luma(base), luma(ink)];
  return from !== undefined && to !== undefined && to < from;
};

/**
 * What the palette runs a toy through up from the base: the display's, or on
 * a full-colour display the toy's own colours. Without one, the toy shows in
 * the colours it draws.
 */
type PaletteScale = {
  ink: string;
  stops?: readonly string[];
  levels?: number;
  dither?: boolean;
  invert?: boolean;
};

const text = (value?: number) =>
  value === undefined ? undefined : String(value);

export function resolveLook(input: LookInput): ResolvedLook {
  const knobs = resolveKnobs(input);
  const { tweaks, display, columns } = input;
  const look = display.look;
  const { base, ink } = knobs;
  const scale: PaletteScale | undefined = !look?.color
    ? {
        ink,
        stops: look?.stops,
        levels: look?.levels,
        dither: look?.dither,
        invert: negative(input.toy, base, ink),
      }
    : input.toy.colors?.length
      ? {
          ink: input.toy.colors.at(-1)!,
          stops: input.toy.colors.slice(0, -1),
        }
      : undefined;
  // A tweaked ghost sets both responses itself.
  const ghostOf = Object.hasOwn(tweaks, "ghost") ? undefined : look;
  return {
    data: {
      gap: String(knobs.gap),
      shape: knobs.shape,
      scale: String(knobs.scale),
      noiseScale: String((knobs.noiseScale * columns) / TUNED_GRID),
      noiseSpeed: String(knobs.noiseSpeed),
      ghost: String(knobs.ghost),
      ghostRise: text(ghostOf?.ghostRise),
      ghostFall: text(ghostOf?.ghostFall),
      noise: String(knobs.noise),
      shadow: text(look?.shadow?.opacity),
      shadowX: text(look?.shadow?.x),
      shadowY: text(look?.shadow?.y),
      paletteBase: scale && base,
      paletteInk: scale?.ink,
      paletteStops: scale?.stops?.join(" ") || undefined,
      paletteLevels: text(scale?.levels),
      paletteDither: scale?.dither ? "" : undefined,
      paletteInvert: scale?.invert ? "" : undefined,
    },
    canvasStyle: {
      "--emulated-canvas-scale": knobs.autoFit
        ? fit(columns, knobs.gap)
        : undefined,
    },
    hostStyle: {
      // A subpixel panel's matrix is black, out past its last cell too.
      "--backdrop-display-screen":
        knobs.shape === "subpixel" ? "#000" : look && base,
      "--backdrop-display-grid": look?.grid,
      "--backdrop-display-vignette":
        look?.vignette && vignette(look.vignette, base),
    },
    hostFlags: {
      "data-disabled": !knobs.enabled,
      "data-vignette": look?.vignette !== undefined,
    },
  };
}

/**
 * The display's tuned vignette multiplies the screen, but a blend over the
 * canvas is re-blended on every present, which costs software rendering more
 * than all else on the page. Plain paint is exact over the screen colour,
 * which most of the screen shows; see `multiplyOverlay`. Gradients mix
 * premultiplied, so every stop between matches the multiply too.
 */
function vignette(vignette: { clear: number; edge: string }, base: string) {
  const screen = hexRgb(base);
  const edge = hexRgb(vignette.edge);
  if (screen === undefined || edge === undefined) return undefined;
  const paint: Rgb = [0, 0, 0];
  const alpha = multiplyOverlay(
    screen,
    edge.map((channel) => channel / 255) as Rgb,
    paint,
  );
  const [r, g, b] = paint.map(Math.round);
  return `radial-gradient(farthest-corner, transparent ${vignette.clear}%, rgb(${r} ${g} ${b} / ${Number(alpha.toFixed(3))}))`;
}

/**
 * The cell size that makes the square grid cover the viewport, as CSS so it
 * tracks resizes without script. It measures the large viewport: mobile
 * toolbars sliding in and out would otherwise change the cell size, and the
 * grid would jump while scrolling.
 *
 * Whole strides tile the viewport, so the box can fall one gap short of it:
 * the edge cells' outer half gaps then land outside the box, where the page
 * shows through in the same colour the gaps are painted. Fitting cells
 * instead would make a 1440 px screen round a 9 px stride up to 10.
 */
const fit = (columns: number, gap: number) =>
  `max(1px, round(up, max(100lvw, 100lvh) / ${columns}, 1px) - ${gap}px)`;
