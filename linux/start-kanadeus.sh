#!/bin/sh
# Follow links, so a shortcut to this file still finds the studio beside it.
self=$(readlink -f "$0")
cd "$(dirname "$self")" || exit 1

# Some file managers run scripts without a window. The studio needs one to
# show its address, report problems and be stopped.
if [ ! -t 0 ] && [ ! -t 1 ] && [ ! -t 2 ] &&
  [ -n "$DISPLAY$WAYLAND_DISPLAY" ] && [ "$KANADEUS_NO_OPEN" != 1 ]; then
  if [ "$KANADEUS_TERMINAL_TRIED" != 1 ]; then
    export KANADEUS_TERMINAL_TRIED=1
    command -v xdg-terminal-exec >/dev/null 2>&1 && exec xdg-terminal-exec "$self"
    for terminal in gnome-terminal kgx ptyxis; do
      command -v "$terminal" >/dev/null 2>&1 && exec "$terminal" -- "$self"
    done
    # Xfce parses -e as a command string. Keep the path as one argument.
    command -v xfce4-terminal >/dev/null 2>&1 && exec xfce4-terminal -x "$self"
    for terminal in x-terminal-emulator konsole xterm; do
      command -v "$terminal" >/dev/null 2>&1 && exec "$terminal" -e "$self"
    done
  fi
  hint='Open a terminal in the extracted folder and run ./start-kanadeus.sh.'
  echo "$hint" >&2
  command -v notify-send >/dev/null 2>&1 && notify-send Kanadeus "$hint"
  exit 1
fi

stop() {
  if [ -t 0 ]; then
    printf '\nPress Enter to close.'
    read -r _
  fi
  exit 1
}
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 24 ? 0 : 1)' 2>/dev/null; then
  echo 'Install Node.js 24 with npm from https://nodejs.org/en/download'
  echo 'Choose 24.x LTS from the version menu, then run this launcher again.'
  echo 'If you use a version manager such as nvm, run the launcher from your terminal.'
  echo 'You can open Studio.html directly to try the studio without Node.js.'
  stop
fi
if [ ! -f Studio.html ] || [ ! -f start.mjs ]; then
  echo 'Extract every file in the ZIP before running start-kanadeus.sh.'
  stop
fi
if ! node start.mjs --open; then
  echo
  echo 'Check if Kanadeus is already running. See START HERE.txt for help.'
  stop
fi
