export type Rows = { top: number; bottom: number };

export type Layer = {
  context: CanvasRenderingContext2D;
  image: ImageData;
  words: Uint32Array;
};

export function makeLayer(name: string, columns: number, rows: number) {
  const canvas = document.createElement("canvas");
  canvas.className = name;
  canvas.width = columns;
  canvas.height = rows;
  const context = canvas.getContext("2d");
  if (context === null) return undefined;
  const image = new ImageData(columns, rows);
  return { context, image, words: new Uint32Array(image.data.buffer) };
}

export function put({ context, image }: Omit<Layer, "words">, rows: Rows) {
  const height = rows.bottom - rows.top;
  context.putImageData(image, 0, 0, 0, rows.top, image.width, height);
}
