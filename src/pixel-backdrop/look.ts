import { Core } from "../lib/core.ts";
import type { Look, Toy } from "../backdrop-toys/toy.ts";
import type { BackdropDisplay } from "./display.ts";
import type { BackdropKnobs, KnobDefaults } from "./knobs.ts";

export type LookInput = {
  defaults: KnobDefaults;
  tweaks: Partial<BackdropKnobs>;
  toy: Toy;
  display: BackdropDisplay;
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
}: LookInput): BackdropKnobs => ({
  ...defaults,
  // A toy's look beats the site-wide default; a tweak is deliberate, so it beats everything.
  ...(toy.look satisfies Pick<BackdropKnobs, keyof Look> | undefined),
  ...displayed(display),
  ...tweaks,
});

const core = new Core();

const flag = (on: unknown) => (on ? "" : undefined);

export function applyLook(
  input: LookInput,
  host: HTMLElement,
  canvas: HTMLElement & { width: number },
) {
  const { tweaks, toy, display } = input;
  const { look } = display;
  const knobs = resolveKnobs(input);
  const said = core.answers(core.run.pb_look, {
    ...knobs,
    enabled: flag(knobs.enabled),
    autoFit: flag(knobs.autoFit),
    columns: canvas.width,
    picture: flag(toy.picture),
    toyInk: toy.colors?.at(-1),
    toyStops: toy.colors?.slice(0, -1).join(" "),
    tweakedGhost: flag(Object.hasOwn(tweaks, "ghost")),
    look: flag(look),
    color: flag(look?.color),
    grid: look?.grid,
    stops: look?.stops?.join(" "),
    levels: look?.levels,
    dither: flag(look?.dither),
    ghostRise: look?.ghostRise,
    ghostFall: look?.ghostFall,
    shadow: look?.shadow?.opacity,
    shadowX: look?.shadow?.x,
    shadowY: look?.shadow?.y,
    vignetteClear: look?.vignette?.clear,
    vignetteEdge: look?.vignette?.edge,
  });
  for (let at = 0; at < said.length; at += 3) {
    const [on, name, value] = said.slice(at, at + 3);
    const set = name.startsWith("--") ? setStyle : setAttribute;
    set(on === "canvas" ? canvas : host, name, value === "" ? undefined : value.slice(1));
  }
}

function setAttribute(element: HTMLElement, name: string, value?: string) {
  // Every write reconfigures the canvas's passes and re-presents it.
  if (element.getAttribute(name) === (value ?? null)) return;
  if (value === undefined) element.removeAttribute(name);
  else element.setAttribute(name, value);
}

function setStyle(element: HTMLElement, name: string, value?: string) {
  if (element.style.getPropertyValue(name) === (value ?? "")) return;
  if (value === undefined) element.style.removeProperty(name);
  else element.style.setProperty(name, value);
}
