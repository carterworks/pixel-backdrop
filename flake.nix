{
  description = "pixel-backdrop: canvas toys on an emulated LCD, written in Blood";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { self, nixpkgs }:
    let
      bloodVersion = "0.0.25";
      hosts = {
        x86_64-linux = {
          name = "linux-x86_64";
          hash = "sha256-DF6Qh37aKhdFANvgLzezWwxedxp+YJGbPrQstRf9foQ=";
        };
        aarch64-linux = {
          name = "linux-arm64";
          hash = "sha256-aKDdCfQ4buijnEEghX4BX8lK+hgwypg0G7eg+ylLIkk=";
        };
        aarch64-darwin = {
          name = "macos-arm64";
          hash = "sha256-1IDxPIBaEagpKX/V3MnLDO9x+8u6yuh3Jd0+2qvb5WY=";
        };
      };
      eachSystem =
        output:
        nixpkgs.lib.mapAttrs (
          system: _: output nixpkgs.legacyPackages.${system} self.packages.${system}
        ) hosts;
    in
    {
      packages = eachSystem (
        pkgs: packages: {
          default = pkgs.callPackage ./nix/package.nix { inherit (packages) blood; };
          blood = pkgs.callPackage ./nix/blood.nix {
            version = bloodVersion;
            host = hosts.${pkgs.stdenv.hostPlatform.system};
          };
        }
      );

      # Building the package runs its lints and tests.
      checks = eachSystem (_: packages: { inherit (packages) default; });

      devShells = eachSystem (
        pkgs: packages: {
          default = pkgs.mkShellNoCC {
            packages = [
              packages.blood
              pkgs.nodejs_24
              pkgs.pnpm
            ];
          };
        }
      );

      formatter = eachSystem (pkgs: _: pkgs.nixfmt-tree);
    };
}
