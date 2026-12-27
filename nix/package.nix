{
  lib,
  stdenvNoCC,
  fetchPnpmDeps,
  pnpmConfigHook,
  pnpm,
  nodejs_24,
  blood,
}:

stdenvNoCC.mkDerivation (finalAttrs: {
  pname = "pixel-backdrop";
  inherit (lib.importJSON ../package.json) version;

  src = lib.cleanSourceWith {
    src = lib.cleanSource ../.;
    filter =
      path: _:
      !(lib.elem (baseNameOf path) [
        "node_modules"
        "dist"
        "nix"
        "wasm.ts"
        "custom-elements.json"
      ]);
  };

  pnpmDeps = fetchPnpmDeps {
    inherit (finalAttrs) pname version src;
    fetcherVersion = 4;
    hash = "sha256-hHwfR5fPG377VIcWCv61ObTIwaT+uNtUJQerIHS1Ht4=";
  };

  nativeBuildInputs = [
    blood
    nodejs_24
    pnpm
    pnpmConfigHook
  ];

  # The rest of `pnpm verify` is guard.mjs, which counts what git tracks, and git is not here.
  buildPhase = ''
    runHook preBuild
    export HOME=$TMPDIR
    pnpm build
    runHook postBuild
  '';

  doCheck = true;
  checkPhase = ''
    runHook preCheck
    pnpm exec tsc
    blood lint
    pnpm exec oxlint --deny-warnings
    pnpm test
    runHook postCheck
  '';

  installPhase = ''
    runHook preInstall
    mkdir -p $out
    cp -r dist package.json pixel-backdrop.css custom-elements.json README.md LICENSE $out
    runHook postInstall
  '';

  meta = {
    inherit (lib.importJSON ../package.json) description homepage;
    license = lib.licenses.mit;
  };
})
