# Run a command that can only see its own library and one exchange folder.
# The Nix package adds the shell header and the tools. Usage: kanadeus-jail command [args]
umask 077
fail() { echo "Kanadeus: $*" >&2; exit 1; }
[ "$#" -gt 0 ] || fail "no command given."
[ "$(id -u)" -ne 0 ] || fail "do not run this as root."
: "${HOME:?}" "${XDG_RUNTIME_DIR:=/run/user/$(id -u)}"

library=${KANADEUS_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/kanadeus}
files=${KANADEUS_FILES:-$HOME/Kanadeus}
library=$(realpath -m -- "$library")
files=$(realpath -m -- "$files")
home=$(realpath -- "$HOME")
# Sharing a home directory or one of its parents would undo the isolation.
for dir in "$library" "$files"; do
  case "$home/" in "${dir%/}/"*) fail "$dir is too broad. Choose a dedicated folder." ;; esac
  case "$dir/" in
    /nix/* | /proc/* | /sys/* | /dev/* | /etc/* | /run/* | /tmp/) fail "$dir is a system folder." ;;
  esac
done
case "$library/" in "$files/"*) fail "keep the library outside the exchange folder." ;; esac
case "$files/" in "$library/"*) fail "keep the exchange folder outside the library." ;; esac
mkdir -p -- "$library" "$files"
chmod 700 -- "$library"

# Process locks inside separate jails cannot see each other. This one can.
exec 9>"$library/.lock"
flock --nonblock 9 || { echo "Kanadeus is already open with this library." >&2; exit 75; }

args=(
  --unshare-all --die-with-parent --new-session --cap-drop ALL --clearenv
  --hostname kanadeus
  --proc /proc --dev /dev --tmpfs /tmp --perms 0700 --dir /tmp/run --perms 0700 --dir /tmp/state
  --ro-bind /nix/store /nix/store
  --ro-bind-try /etc/localtime /etc/localtime
  --ro-bind-try /etc/zoneinfo /etc/zoneinfo
  --bind "$library" "$library"
  --bind "$files" "$files"
  --chdir "$files"
  --setenv HOME "$files"
  --setenv GSETTINGS_BACKEND keyfile
  --setenv XDG_RUNTIME_DIR /tmp/run
  --setenv XDG_CONFIG_HOME /tmp/state
  --setenv XDG_CACHE_HOME /tmp/state
  --setenv XDG_DATA_HOME /tmp/state
  --setenv XDG_STATE_HOME /tmp/state
  --setenv KANADEUS_HOME "$library"
  --setenv KANADEUS_FILES "$files"
  --setenv FONTCONFIG_FILE "${FONTCONFIG_FILE:-/etc/fonts/fonts.conf}"
)
for name in LANG LC_ALL TZ; do
  [ -z "${!name:-}" ] || args+=(--setenv "$name" "${!name}")
done

# Graphics devices and the driver chosen by NixOS. Nothing else from /dev or /sys.
args+=(--ro-bind-try /run/opengl-driver /run/opengl-driver --dev-bind-try /dev/dri /dev/dri)
for device in /dev/nvidia[0-9]* /dev/nvidiactl /dev/nvidia-modeset /dev/nvidia-uvm; do
  [ ! -e "$device" ] || args+=(--dev-bind "$device" "$device")
done
if [ -e /dev/dri ]; then
  args+=(--ro-bind-try /sys/dev/char /sys/dev/char --ro-bind-try /sys/devices /sys/devices)
fi

# Under Wayland the app gets only that socket. X11 lets programs watch each
# other's windows and keys, so it is used only when there is no Wayland session.
socket=${WAYLAND_DISPLAY:-}
[ -z "$socket" ] || [ "${socket#/}" != "$socket" ] || socket=$XDG_RUNTIME_DIR/$socket
if [ -n "$socket" ] && [ -S "$socket" ]; then
  args+=(--ro-bind "$socket" /tmp/run/wayland-0 --setenv WAYLAND_DISPLAY wayland-0 --setenv XDG_SESSION_TYPE wayland)
elif [ -n "${DISPLAY:-}" ]; then
  echo "Kanadeus: no Wayland session found. X11 weakens the isolation between windows." >&2
  number=${DISPLAY#*:}
  number=${number%%.*}
  args+=(--ro-bind "/tmp/.X11-unix/X$number" "/tmp/.X11-unix/X$number" --setenv DISPLAY ":$number")
  authority=${XAUTHORITY:-$HOME/.Xauthority}
  [ ! -f "$authority" ] || args+=(--ro-bind "$authority" /tmp/run/Xauthority --setenv XAUTHORITY /tmp/run/Xauthority)
fi

# The sound server also offers the microphone, so sound is opt-in.
if [ "${KANADEUS_AUDIO:-0}" = 1 ] && [ -S "$XDG_RUNTIME_DIR/pulse/native" ]; then
  args+=(--ro-bind "$XDG_RUNTIME_DIR/pulse/native" /tmp/run/pulse/native --setenv PULSE_SERVER unix:/tmp/run/pulse/native)
fi

# Open file dialogs in the exchange folder instead of the recent files list.
status=0
bwrap "${args[@]}" --perms 0600 --file 8 /tmp/state/glib-2.0/settings/keyfile -- "$@" 9>&- 8<<'EOF' || status=$?
[org/gtk/settings/file-chooser]
startup-mode='cwd'
EOF
exit "$status"
