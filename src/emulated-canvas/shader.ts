export type ShaderFrame = {
  width: number;
  height: number;
  elapsedMs: number;
  source: Uint32Array;
  // The first `count` name the pixels to redo. The rest still hold what the last frame showed.
  changed: Uint32Array;
  count: number;
};

export function redoAll(frame: ShaderFrame) {
  frame.count = frame.source.length;
  if (frame.changed.length !== frame.count) {
    frame.changed = new Uint32Array(frame.count);
  }
  for (let at = 0; at < frame.count; at += 1) frame.changed[at] = at;
}

// How soon a pass needs the next present: never, at about 8 fps, or on the next frame.
export type Pace = "still" | "idle" | "active";

export type ShaderPass = {
  configure(data: DOMStringMap): void;
  active(): boolean;
  // Redoes the changed pixels, and lists any others it changes.
  // Whole pixels, as one word costs a quarter of four bytes. Every browser runs little-endian.
  apply(words: Uint32Array, frame: ShaderFrame): Pace;
};

// To add an effect, write one in shaders/ and list it in SHADERS.
export type Shader = {
  attributes: readonly string[];
  create(): ShaderPass;
};
