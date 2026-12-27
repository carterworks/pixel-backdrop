import { hexRgb, multiplyOverlay, type Rgb } from "../lib/rgb.ts";
import type { BackdropDisplay } from "./display.ts";
import { type Look, TUNED_GRID, type Toy } from "../backdrop-toys/toy.ts";
import type { BackdropKnobs, KnobDefaults } from "./knobs.ts";

export type LookInput = {
  defaults: KnobDefaults;
  tweaks: Partial<BackdropKnobs>;
  toy: Toy;
  display: BackdropDisplay;
  columns: number;
};

export type ResolvedLook = {
  data: Record<string, string | undefined>;
  canvasStyle: Record<string, string | undefined>;
  hostStyle: Record<string, string | undefined>;
  hostFlags: Record<string, boolean>;
};

const displayed = ({ base, ink, look }: BackdropDisplay) => ({
  base,
  ink,
  ...(look && { gap: look.gap, noise: 0 }),
});

export const resolveKnobs = ({
  defaults,
  tweaks,
  toy,
  display,
}: Omit<LookInput, "columns">): BackdropKnobs => ({
  ...defaults,
  // A toy's look beats the site-wide default; a tweak is deliberate, so it beats everything.
  ...(toy.look satisfies Pick<BackdropKnobs, keyof Look> | undefined),
  ...displayed(display),
  ...tweaks,
});

const luma = (colour: string) => {
  const rgb = hexRgb(colour);
  return rgb && rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
};

const negative = (toy: Toy, base: string, ink: string) => {
  if (!toy.picture) return false;
  const [from, to] = [luma(base), luma(ink)];
  return from !== undefined && to !== undefined && to < from;
};

type PaletteScale = {
  ink: string;
  stops?: readonly string[];
  levels?: number;
  dither?: boolean;
  invert?: boolean;
};

function paletteScale(
  { toy, display: { look } }: LookInput,
  base: string,
  ink: string,
): PaletteScale | undefined {
  if (look?.color) {
    if (!toy.colors?.length) return undefined;
    return { ink: toy.colors.at(-1)!, stops: toy.colors.slice(0, -1) };
  }
  return {
    ink,
    stops: look?.stops,
    levels: look?.levels,
    dither: look?.dither,
    invert: negative(toy, base, ink),
  };
}

const text = (value?: number) =>
  value === undefined ? undefined : String(value);

export function resolveLook(input: LookInput): ResolvedLook {
  const knobs = resolveKnobs(input);
  const { tweaks, display, columns } = input;
  const look = display.look;
  const shadow = look?.shadow;
  const { base, ink } = knobs;
  const scale = paletteScale(input, base, ink);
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
      shadow: text(shadow?.opacity),
      shadowX: text(shadow?.x),
      shadowY: text(shadow?.y),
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

// Plain paint rather than a blend, which is re-blended on every present.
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

// Large viewport units, or the grid jumps as mobile toolbars slide.
const fit = (columns: number, gap: number) =>
  `max(1px, round(up, max(100lvw, 100lvh) / ${columns}, 1px) - ${gap}px)`;
