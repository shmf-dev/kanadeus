# Desktop prototype for NixOS

An experimental Electron window for the PC library. The Windows download does not use it. It needs Nix with flakes and unprivileged user namespaces, which NixOS enables by default.

```sh
nix run .            # open the studio
nix run .#test       # run the isolation and workflow checks on a virtual display
nix develop          # Node.js 24, Electron and Chromium for the agent tools
```

## What the app can reach

The launcher starts everything inside [bubblewrap](../desktop/jail.sh).

| Resource | Access |
| --- | --- |
| Library, `~/.local/share/kanadeus` | Read and write. Set `KANADEUS_HOME` to move it. |
| Exchange folder, `~/Kanadeus` | Read and write. Set `KANADEUS_FILES` to move it. |
| `/nix/store`, graphics driver, time zone | Read only |
| GPU and the Wayland socket | Yes. X11 is used only without a Wayland session. |
| Sound | Off. The sound server also offers the microphone. Set `KANADEUS_AUDIO=1` to allow both. |
| The rest of your home, other processes, network, D-Bus | None |

Put an illustration in the exchange folder before you choose it. Saved files go to the same folder and never replace an existing one.

The page also keeps Chromium's own sandbox. It has no Node access, preload script or IPC. [main.ts](../desktop/main.ts) answers its requests over a private `kanadeus://` scheme instead of a local port.

## Limits of this prototype

- **Your coding agent is not isolated yet.** It runs outside this jail with your permissions. Only the studio is contained.
- X11 lets any program in the session watch windows and keys. Prefer Wayland.
- The Nix store is readable by every program on the computer. Never keep secrets in it.
- The checks use software rendering. Try a detailed rig on your own GPU.

To check types, run `npm ci --ignore-scripts` and `npm run typecheck` in `desktop`.
