import { Core } from "../lib/core.ts";
import { listen, visibleCells, type Toy } from "./toy.ts";

export function imageToy(source: ImageBitmap): Toy {
  return {
    id: "image",
    label: "Image",
    picture: true,
    look: { ghost: 0, noise: 0 },
    start(canvas) {
      const context = canvas.getContext("2d");
      const draw = () => {
        if (context === null) return;
        const { left, top, right, bottom } = visibleCells(canvas);
        const scale = Math.min(
          (right - left) / source.width,
          (bottom - top) / source.height,
        );
        const width = Math.round(source.width * scale);
        const height = Math.round(source.height * scale);
        const x = Math.round(left + (right - left - width) / 2);
        const y = Math.round(top + (bottom - top - height) / 2);
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.imageSmoothingQuality = "high";
        context.drawImage(source, x, y, width, height);
        if (width === 0 || height === 0) return;
        const core = new Core();
        const bitmap = core.hold(context.getImageData(x, y, width, height));
        core.run.pb_clarify(width, ...bitmap.slice);
        context.putImageData(bitmap.image, x, y);
      };
      draw();
      return listen(canvas, { resize: draw });
    },
  };
}
