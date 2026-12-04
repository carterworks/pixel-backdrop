import { expect, test } from "vitest";
import { TOYS } from "./index.ts";
import { prism } from "./prism.ts";

const files = import.meta.glob<Record<string, unknown>>(
  [
    "./*.ts",
    "!./*.test.ts",
    "!./{toy,line,index}.ts",
    // Not on the menu: /play starts it with a dropped picture.
    "!./image.ts",
  ],
  { eager: true },
);

test("toy ids are unique, and shimmer is the default", () => {
  const ids = TOYS.map((toy) => toy.id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids[0]).toBe("shimmer");
});

test("every toy file is in TOYS, and every toy in TOYS has a file", () => {
  const registered = (exports: Record<string, unknown>) =>
    TOYS.filter((toy) => Object.values(exports).includes(toy));
  const unregistered = Object.entries(files)
    .filter(([, exports]) => registered(exports).length === 0)
    .map(([file]) => file);
  expect(unregistered, "add these toys to TOYS").toEqual([]);
  expect(
    Object.values(files).flatMap(registered),
    "TOYS holds a toy from outside a toy file",
  ).toHaveLength(TOYS.length);
});

test.each(TOYS.filter((toy) => toy !== prism))(
  "$label, drawn in white, names hex colours to show in on a full-colour display",
  ({ colors }) => {
    expect(colors?.length).toBeGreaterThan(0);
    for (const color of colors ?? []) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  },
);

test("Prism draws its own colours, so it names none", () => {
  expect(prism.colors).toBeUndefined();
});
