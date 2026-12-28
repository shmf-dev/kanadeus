{
  lib,
  stdenvNoCC,
  importNpmLock,
  nodejs_24,
  writeShellApplication,
  makeDesktopItem,
  makeFontsConf,
  writeText,
  symlinkJoin,
  electron,
  bubblewrap,
  coreutils,
  util-linux,
  liberation_ttf,
  gyre-fonts,
  noto-fonts-cjk-sans,
  noto-fonts-color-emoji,
  adwaita-icon-theme,
  hicolor-icon-theme,
  # Graphics driver for systems other than NixOS.
  driver ? null,
}:

let
  root = ../.;
  version = (lib.importJSON ../package.json).version;

  # The bundle has no node_modules. Dependencies are only used to build it,
  # and their install scripts never run.
  app = stdenvNoCC.mkDerivation {
    pname = "kanadeus-app";
    inherit version;
    src = lib.fileset.toSource {
      inherit root;
      fileset = lib.fileset.unions (
        map (name: root + "/${name}") [
          "package.json"
          "package-lock.json"
          "LICENSE"
          "NOTICE"
          "IKI-LICENSE.txt"
          "ARTWORK.md"
          "desktop/main.ts"
          "docs/commission.svg"
          "kit"
          "linux"
          "local"
          "media"
          "scripts"
          "src"
          "windows"
        ]
      );
    };
    npmDeps = importNpmLock { npmRoot = root; };
    npmFlags = [ "--ignore-scripts" ];
    npmRebuildFlags = [ "--ignore-scripts" ];
    nativeBuildInputs = [
      nodejs_24
      importNpmLock.npmConfigHook
    ];
    buildPhase = ''
      runHook preBuild
      npm run build
      runHook postBuild
    '';
    installPhase = ''
      runHook preInstall
      mkdir -p $out/share/kanadeus
      cp dist/desktop/* $out/share/kanadeus/
      runHook postInstall
    '';
  };

  # The studio was laid out for Segoe UI and Palatino. These free fonts keep its
  # controls in place, whatever is installed on the system.
  fonts =
    let
      files = makeFontsConf {
        fontDirectories = [
          liberation_ttf
          gyre-fonts
          noto-fonts-cjk-sans
          noto-fonts-color-emoji
        ];
      };
      alias = from: to: ''
        <match target="pattern">
          <test name="family"><string>${from}</string></test>
          <edit name="family" mode="prepend" binding="strong"><string>${to}</string></edit>
        </match>
      '';
    in
    writeText "kanadeus-fonts.conf" ''
      <?xml version="1.0"?>
      <!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd">
      <fontconfig>
        <include>${files}</include>
        ${lib.concatMapStrings (name: alias name "Liberation Sans") [
          "Segoe UI"
          "system-ui"
          "sans-serif"
          "sans"
        ]}
        ${lib.concatMapStrings (name: alias name "TeX Gyre Pagella") [
          "Palatino Linotype"
          "Palatino"
          "Georgia"
          "serif"
        ]}
      </fontconfig>
    '';

  jail = writeShellApplication {
    name = "kanadeus-jail";
    runtimeInputs = [
      bubblewrap
      coreutils
      util-linux
    ];
    runtimeEnv.FONTCONFIG_FILE = fonts;
    # Icons for the file dialogs.
    runtimeEnv.KANADEUS_ICONS = lib.makeSearchPath "share" [
      adwaita-icon-theme
      hicolor-icon-theme
    ];
    runtimeEnv.KANADEUS_DRIVER = lib.optionalString (driver != null) "${driver}";
    text = builtins.readFile ./common.sh + builtins.readFile ./jail.sh;
  };

  launcher = writeShellApplication {
    name = "kanadeus";
    text = ''
      exec ${lib.getExe jail} ${lib.getExe electron} ${app}/share/kanadeus
    '';
  };

  menu = makeDesktopItem {
    name = "kanadeus";
    desktopName = "Kanadeus";
    comment = "Direct a character scene with your coding agent";
    exec = "kanadeus";
    categories = [ "Graphics" ];
  };
in
symlinkJoin {
  name = "kanadeus-${version}";
  paths = [
    launcher
    jail
    menu
  ];
  passthru = { inherit app jail fonts; };
  meta = {
    description = "Character studio for artists and coding agents";
    license = lib.licenses.asl20;
    platforms = lib.platforms.linux;
    mainProgram = "kanadeus";
  };
}
