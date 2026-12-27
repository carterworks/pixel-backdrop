// Colours are hex: any other form is parsed through a helper canvas.
export type DisplayLook = {
  grid?: string;
  vignette?: { clear: number; edge: string };
  color?: boolean;
  stops?: string[];
  levels?: number;
  dither?: boolean;
  gap: number;
  ghostRise: number;
  ghostFall: number;
  shadow?: { opacity: number; x: number; y: number };
};

export type BackdropDisplay = {
  base: string;
  ink: string;
  look?: DisplayLook;
};
