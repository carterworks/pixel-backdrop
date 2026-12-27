export type ShaderFrame = {
  width: number;
  height: number;
  elapsedMs: number;
};

// How soon a pass needs the next present: never, at about 8 fps, or on the next frame.
export type Pace = "still" | "idle" | "active";

export type ShaderPass = {
  configure(data: DOMStringMap): void;
  active(): boolean;
  apply(pixels: Uint8ClampedArray, frame: ShaderFrame): Pace;
};

// To add an effect, write one in shaders/ and list it in SHADERS.
export type Shader = {
  attributes: readonly string[];
  create(): ShaderPass;
};
