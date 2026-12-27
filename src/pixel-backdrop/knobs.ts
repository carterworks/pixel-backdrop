import type { PixelShape } from "../emulated-canvas/element.ts";

const numeric = Number.parseFloat;
const flag = (css: string) => css === "true";
const shape = (css: string) => css as PixelShape;

// Each knob's default is its `--backdrop-*` property in pixel-backdrop.css.
export const KNOBS = {
  enabled: flag,
  autoFit: flag,
  scale: numeric,
  gap: numeric,
  shape,
  ghost: numeric,
  noise: numeric,
  noiseScale: numeric,
  noiseSpeed: numeric,
} satisfies Record<string, (css: string) => unknown>;

export type KnobDefaults = {
  [K in keyof typeof KNOBS]: ReturnType<(typeof KNOBS)[K]>;
};

export type BackdropKnobs = KnobDefaults & { base: string; ink: string };

export const property = (key: string) =>
  `--backdrop-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export function readDefaults(): KnobDefaults {
  const styles = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    Object.entries(KNOBS).map(([key, parse]) => [
      key,
      parse(styles.getPropertyValue(property(key)).trim()),
    ]),
  ) as KnobDefaults;
}
