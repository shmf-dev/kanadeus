# Run a coding agent that can only see one commission and its own private home.
# The Nix package adds the shell header, common.sh and the tools.
usage() {
  cat >&2 <<'EOF'
Usage: kanadeus-agent AGENT [COMMISSION | setup] [-- agent arguments]

  AGENT        claude, codex, pi, hermes, or another command installed with Nix
  COMMISSION   the commission folder's ID or the start of it. Without one, the
               commission waiting for an agent is used.
  setup        no commission. Use it to sign in the first time.
EOF
  exit 2
}
[ "$#" -gt 0 ] || usage
agent=$1
shift
[[ $agent =~ ^[a-z][a-z0-9_-]{0,40}$ ]] || usage
choice=
if [ "$#" -gt 0 ] && [ "$1" != -- ]; then choice=$1; shift; fi
if [ "$#" -gt 0 ]; then [ "$1" = -- ] || usage; shift; fi

# The jail shares the Nix store and nothing else that holds programs.
program=$(PATH=$CALLER_PATH type -P -- "$agent") || fail "$agent is not installed."
program=$(realpath -- "$program")
case "$program" in
  /nix/store/*) ;;
  *) fail "$agent runs from $program, which the jail cannot see. Install it with Nix." ;;
esac

state=$(realpath -m -- "${KANADEUS_AGENTS:-$data/kanadeus-agents}")
dedicated "$state"
apart "$state" "$library"
private=$state/$agent
mkdir -p -- "$private" "$state/.locks"
chmod 700 -- "$state" "$private"

if [ "$choice" = setup ]; then
  work=$state/.setup
  mkdir -p -- "$work"
else
  [ -z "$choice" ] || [[ $choice =~ ^[a-f0-9-]{4,36}$ ]] || usage
  found=() names=()
  for file in "$library"/*/state.json; do
    [ -f "$file" ] || continue
    id=$(basename -- "$(dirname -- "$file")")
    [[ $id =~ ^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$ ]] || continue
    [[ $id == "$choice"* ]] || continue
    ticket=$(jq -r '.ticket // empty' "$file") || continue
    [ -n "$ticket" ] || continue
    found+=("$id")
    names+=("$(jq -r '.title | gsub("[[:cntrl:]]"; "")' "$file")")
  done
  if [ "${#found[@]}" -eq 0 ]; then
    fail "no commission is waiting for an agent. Prepare a brief and choose Copy request first."
  elif [ "${#found[@]}" -gt 1 ]; then
    echo "Several commissions are waiting. Choose one:" >&2
    for i in "${!found[@]}"; do echo "  ${found[$i]}  ${names[$i]}" >&2; done
    exit 2
  fi
  work=$library/${found[0]}/work
  if [ ! -d "$work" ] || [ "$(realpath -- "$work")" != "$work" ]; then fail "unexpected work folder at $work."; fi
  exec 9>"$state/.locks/${found[0]}"
  flock --nonblock 9 || fail "another agent is already working on this commission."
  echo "Kanadeus: $agent can only see '${names[0]}'. Paste the copied request when it is ready." >&2
fi

args=(
  --unshare-user --uid 1000 --gid 100
  --unshare-pid --unshare-ipc --unshare-uts --unshare-cgroup-try --hostname kanadeus
  --die-with-parent --cap-drop ALL
  --proc /proc --dev /dev --tmpfs /tmp --perms 0700 --dir /tmp/run
  --ro-bind /nix/store /nix/store
  --symlink "$JAIL_SHELL" /bin/sh --symlink "$JAIL_ENV" /usr/bin/env
  --ro-bind "$JAIL_ETC" /etc
  --ro-bind-try /etc/localtime /run/localtime
  --bind "$private" "$private"
  --bind "$work" "$work"
  --remount-ro /
  --chdir "$work"
)
program_args=("$@")

# Keep only what a terminal program needs. Secrets in your shell stay there
# unless you name them in KANADEUS_AGENT_ENV.
read -ra extra <<<"${KANADEUS_AGENT_ENV:-}"
keep=" TERM COLORTERM LANG LC_ALL TZ ${extra[*]} "
bwrap=$(type -P bwrap) pasta=$(type -P pasta) ip=$(type -P ip) jq=$(type -P jq) script=$(type -P script)
mapfile -d '' -t exported < <(env -0)
[ "${#exported[@]}" -gt 0 ] || fail "could not read the environment."
for entry in "${exported[@]}"; do
  name=${entry%%=*}
  if [[ $name == BASH_FUNC_* ]]; then
    name=${name#BASH_FUNC_}
    unset -f "${name%\%\%}"
  elif [[ $keep != *" $name "* ]]; then
    export -n "${name?}" || fail "could not clear $name."
  fi
done
export HOME=$private PATH=$JAIL_PATH SHELL=$JAIL_SHELL USER=artist XDG_RUNTIME_DIR=/tmp/run
export SSL_CERT_FILE=$JAIL_CERTS NIX_SSL_CERT_FILE=$JAIL_CERTS NODE_EXTRA_CA_CERTS=$JAIL_CERTS
export FONTCONFIG_FILE KANADEUS_BROWSER

# pasta gives the jail its own network. The agent reaches the internet, but not
# services on this computer or on the networks it belongs to. IPv4 only for now.
# Very wide routes are skipped: a VPN uses them to carry all internet traffic.
routes=$({ "$ip" -json -4 route show table local type local; "$ip" -json -4 route show; } |
  "$jq" -r '.[].dst | select(. != "default") | select((split("/")[1] // "32" | tonumber) >= 8)') ||
  fail "could not read the network addresses to block."
blocked="0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 224.0.0.0/3 ${routes//$'\n'/ }"
# shellcheck disable=SC2016 # expanded by the inner shell
network='
  set -e
  ip=$1 blocked=$2; shift 2
  for range in $blocked; do "$ip" route replace unreachable "$range"; done
  exec "$@"
'
command=(
  "$pasta" --quiet --config-net --ipv4-only
  --address 198.18.0.2 --netmask 30 --gateway 198.18.0.1 --dns-forward 198.18.0.1 --no-map-gw
  --tcp-ports none --udp-ports none --tcp-ns none --udp-ns none
  -- "$JAIL_SHELL" -c "$network" kanadeus-network "$ip" "$blocked"
  "$bwrap" "${args[@]}" -- "$program" "${program_args[@]}"
)
# A separate terminal stops the agent from typing into yours after it exits.
# This shell keeps the commission locked until the agent is done.
status=0
if [ -t 0 ] && [ -t 1 ]; then
  "$script" --quiet --return --command "exec $(printf '%q ' "${command[@]}")" /dev/null 9>&- || status=$?
else
  "${command[@]}" 9>&- || status=$?
fi
exit "$status"
