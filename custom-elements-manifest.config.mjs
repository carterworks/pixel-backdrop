export default {
  globs: ["src/pixel-backdrop/element.ts", "src/emulated-canvas/element.ts"],
  packagejson: false,
  plugins: [
    {
      // Drops #private members, and points at the shipped JavaScript rather than the source.
      name: "tidy",
      packageLinkPhase({ customElementsManifest }) {
        for (const { declarations = [] } of customElementsManifest.modules) {
          for (const declaration of declarations) {
            declaration.members &&= declaration.members.filter(
              ({ name }) => !name.startsWith("#"),
            );
          }
        }
        const shipped = JSON.parse(
          JSON.stringify(customElementsManifest.modules)
            .replace(/"src\/([^"]+)\.ts"/g, '"dist/$1.js"')
            .replace(/"(\.{1,2}\/[^"]+)\.ts"/g, '"$1.js"'),
        );
        customElementsManifest.modules = shipped;
      },
    },
  ],
};
