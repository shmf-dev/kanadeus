# Shared by both jails: where things live, and folders that must never be shared.
umask 077
fail() { echo "Kanadeus: $*" >&2; exit 1; }
[ "$(id -u)" -ne 0 ] || fail "do not run this as root."
: "${HOME:?}" "${XDG_RUNTIME_DIR:=/run/user/$(id -u)}"
data=${XDG_DATA_HOME:-$HOME/.local/share}
home=$(realpath -- "$HOME")
library=$(realpath -m -- "${KANADEUS_HOME:-$data/kanadeus}")

# Sharing a home directory or one of its parents would undo the isolation.
dedicated() {
  case "$home/" in "${1%/}/"*) fail "$1 is too broad. Choose a dedicated folder." ;; esac
  case "$1/" in
    /nix/* | /proc/* | /sys/* | /dev/* | /etc/* | /run/* | /tmp/) fail "$1 is a system folder." ;;
  esac
}
apart() {
  case "$1/" in "$2/"*) fail "keep $1 outside $2." ;; esac
  case "$2/" in "$1/"*) fail "keep $2 outside $1." ;; esac
}
dedicated "$library"
