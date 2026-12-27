# Runs the real app inside the real jail, on a virtual display.
{
  lib,
  writeShellApplication,
  kanadeus,
  electron,
  nodejs_24,
  xvfb-run,
  importNpmLock,
}:

let
  modules = importNpmLock.buildNodeModules {
    npmRoot = ../.;
    nodejs = nodejs_24;
    derivationArgs.npmFlags = [ "--ignore-scripts" ];
    derivationArgs.npmRebuildFlags = [ "--ignore-scripts" ];
  };
in
writeShellApplication {
  name = "kanadeus-test";
  runtimeInputs = [
    xvfb-run
    nodejs_24
  ];
  text = ''
    base=$(mktemp -d "''${KANADEUS_TEST_DIR:-$HOME}/kanadeus-test-XXXXXX")
    trap 'rm -rf -- "$base"' EXIT
    export KANADEUS_HOME=$base/library KANADEUS_FILES=$base/files
    mkdir -p "$KANADEUS_FILES"
    echo private > "$base/private.txt"
    ln -s "$base/private.txt" "$KANADEUS_FILES/link.txt"
    cp ${../tests/desktop.mjs} "$KANADEUS_FILES/desktop.mjs"
    unset WAYLAND_DISPLAY
    xvfb-run -a ${lib.getExe kanadeus.jail} ${lib.getExe nodejs_24} "$KANADEUS_FILES/desktop.mjs" \
      ${lib.getExe electron} ${kanadeus.app}/share/kanadeus ${modules}/node_modules/playwright-core "$base" "$HOME"
  '';
}
