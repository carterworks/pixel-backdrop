import type { Pace, Shader, ShaderFrame, ShaderPass } from "./shader.ts";

const DRIFTING_FADE_MS = 1000;

export class Pipeline {
  readonly #shaders: readonly Shader[];
  readonly #data: DOMStringMap;
  #passes: ShaderPass[];
  readonly #wasActive = new Set<ShaderPass>();

  constructor(shaders: readonly Shader[], data: DOMStringMap) {
    this.#shaders = shaders;
    this.#data = data;
    this.#passes = this.#buildAll();
  }

  configure() {
    for (const pass of this.#passes) pass.configure(this.#data);
  }

  reset() {
    this.#passes = this.#buildAll();
    this.#wasActive.clear();
  }

  active() {
    let any = false;
    for (let index = 0; index < this.#passes.length; index += 1) {
      const pass = this.#passes[index];
      if (pass.active()) {
        this.#wasActive.add(pass);
        any = true;
      } else if (this.#wasActive.delete(pass)) {
        // Rebuilt when it goes off, so it comes back on the current frame rather than a stale one.
        this.#passes[index] = this.#build(index);
      }
    }
    return any;
  }

  apply(
    pixels: Uint8ClampedArray,
    frame: ShaderFrame,
    sinceDrawMs: number,
  ): Pace {
    let active = false;
    let idle = false;
    for (let index = 0; index < this.#passes.length; index += 1) {
      const pass = this.#passes[index];
      if (!pass.active()) continue;
      const pace = pass.apply(pixels, frame);
      active ||= pace === "active";
      idle ||= pace === "idle";
    }
    // A drifting frame keeps a fade from ever settling, which would otherwise hold full rate for good.
    if (active && (!idle || sinceDrawMs < DRIFTING_FADE_MS)) return "active";
    return active || idle ? "idle" : "still";
  }

  #buildAll() {
    return this.#shaders.map((_, index) => this.#build(index));
  }

  #build(index: number) {
    const pass = this.#shaders[index].create();
    pass.configure(this.#data);
    return pass;
  }
}
