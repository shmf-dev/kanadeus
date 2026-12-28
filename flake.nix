{
  description = "Kanadeus, an isolated desktop prototype for NixOS";

  inputs.nixpkgs.url = "https://channels.nixos.org/nixos-unstable/nixexprs.tar.xz";

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
      ];
      each = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      packages = each (pkgs: rec {
        kanadeus = pkgs.callPackage ./desktop/package.nix { };
        portable = kanadeus.override { driver = pkgs.mesa; };
        test = pkgs.callPackage ./desktop/test.nix { inherit kanadeus agent; };
        agent = pkgs.callPackage ./desktop/agent.nix { inherit kanadeus; };
        default = kanadeus;
      });

      devShells = each (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_24
            electron
            bubblewrap
            shellcheck
          ];
          # The kit and the browser tests look for Chrome in /opt otherwise.
          KANADEUS_BROWSER = pkgs.lib.getExe pkgs.chromium;
        };
      });

      formatter = each (pkgs: pkgs.nixfmt);
    };
}
