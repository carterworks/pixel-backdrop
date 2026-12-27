{
  lib,
  stdenv,
  fetchurl,
  autoPatchelfHook,
  makeWrapper,
  llvmPackages_latest,
  version,
  host,
}:

stdenv.mkDerivation {
  pname = "blood";
  inherit version;

  src = fetchurl {
    url = "https://github.com/anomalyco/blood/releases/download/v${version}/blood-${version}-${host.name}.tar.gz";
    inherit (host) hash;
  };
  sourceRoot = ".";

  nativeBuildInputs = [ makeWrapper ] ++ lib.optional stdenv.hostPlatform.isLinux autoPatchelfHook;
  buildInputs = lib.optional stdenv.hostPlatform.isLinux stdenv.cc.cc.lib;
  dontStrip = true;

  # `blood` looks for its std-store beside its own binary.
  installPhase = ''
    runHook preInstall
    mkdir -p $out/libexec $out/bin
    cp -a blood std-store $out/libexec
    makeWrapper $out/libexec/blood $out/bin/blood \
      --set-default BLOOD_TOOLCHAIN local \
      --set-default BLOOD_CC ${llvmPackages_latest.clang}/bin/clang \
      --set-default BLOOD_WASM_LD ${llvmPackages_latest.lld}/bin/wasm-ld
    runHook postInstall
  '';

  meta = {
    description = "A stupidly fast language for building anything";
    homepage = "https://github.com/anomalyco/blood";
    license = lib.licenses.mit;
    mainProgram = "blood";
    sourceProvenance = [ lib.sourceTypes.binaryNativeCode ];
  };
}
