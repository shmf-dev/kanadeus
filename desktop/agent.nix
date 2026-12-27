{
  lib,
  writeShellApplication,
  runCommand,
  kanadeus,
  bashInteractive,
  bubblewrap,
  cacert,
  chromium,
  coreutils,
  curl,
  diffutils,
  file,
  findutils,
  gawk,
  git,
  gnugrep,
  gnused,
  gnutar,
  gzip,
  iproute2,
  jq,
  nodejs_24,
  passt,
  python3,
  ripgrep,
  unzip,
  util-linux,
  which,
}:

let
  # A made-up /etc, so the agent learns nothing about this computer.
  etc = runCommand "kanadeus-agent-etc" { } ''
    mkdir -p $out/ssl/certs
    echo 'nameserver 198.18.0.1' > $out/resolv.conf
    echo '127.0.0.1 localhost kanadeus' > $out/hosts
    echo 'hosts: files dns' > $out/nsswitch.conf
    ln -s ${cacert}/etc/ssl/certs/ca-bundle.crt $out/ssl/certs/ca-certificates.crt
    ln -s ${cacert}/etc/ssl/certs/ca-bundle.crt $out/ssl/certs/ca-bundle.crt
    ln -s /run/localtime $out/localtime
    echo 'artist:x:1000:100:artist:/tmp:/bin/sh' > $out/passwd
    echo 'users:x:100:' > $out/group
  '';
  tools = [
    bashInteractive
    coreutils
    curl
    diffutils
    file
    findutils
    gawk
    git
    gnugrep
    gnused
    gnutar
    gzip
    jq
    nodejs_24
    python3
    ripgrep
    unzip
    which
  ];
in
writeShellApplication {
  name = "kanadeus-agent";
  text = ''
    CALLER_PATH=$PATH
    PATH=${
      lib.makeBinPath [
        bubblewrap
        coreutils
        iproute2
        jq
        passt
        util-linux
      ]
    }
    JAIL_SHELL=${lib.getExe bashInteractive}
    JAIL_ENV=${coreutils}/bin/env
    JAIL_ETC=${etc}
    JAIL_CERTS=${cacert}/etc/ssl/certs/ca-bundle.crt
    JAIL_PATH=${lib.makeBinPath tools}
    FONTCONFIG_FILE=${kanadeus.fonts}
    KANADEUS_BROWSER=${lib.getExe chromium}
  ''
  + builtins.readFile ./common.sh
  + builtins.readFile ./agent.sh;
  meta = {
    description = "Run a coding agent that only sees one Kanadeus commission";
    license = lib.licenses.asl20;
    platforms = lib.platforms.linux;
  };
}
