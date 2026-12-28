# Desktop prototype for NixOS

An experimental Electron window for the PC library. The Windows and Linux downloads do not use it. It needs Nix with flakes and unprivileged user namespaces, which NixOS enables by default. Other distributions are untested.

```sh
nix run .            # open the studio
nix run .#agent -- claude   # let an agent work on the waiting commission
nix run .#portable   # the same studio with its own Mesa driver, for other distributions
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

## Save an image or video

Open a rig, choose **Export**, then **Save image or video**. This is only in the desktop window.

| File | Use it for |
| --- | --- |
| PNG | The pose on screen, with a transparent background. |
| MP4 (H.264) | The ten second scene over a color you choose. Plays almost anywhere. |
| GIF | A small endless loop over the same color, up to 640 pixels at 20 frames per second. |
| WebM (VP9) | The same scene with a transparent background, for OBS and browsers. Many video editors ignore its transparency. |

**Export** also offers **Save layered PSD** when the painting came with its layers. It opens in GIMP and other editors that read PSD.

- Layers keep the painting's own pixels, names and positions. The rig sets their order and resting opacity.
- Closed eyelids and other alternate drawings are included but hidden.
- Irises and similar parts get an editable layer mask.
- The rig's motion is not in the file. A mouth painted open stays open, although the rig closes it at rest.

**Save Inochi2D puppet (experimental)** writes the rig as an `.inp` file for the open source [Inochi2D](https://inochi2d.com) tools. Inochi Session opens it as it is. For Inochi Creator, rename it to `.inx`.

- Parts, masks, depth order, parameters and hair springs are included. Parameters keep names such as `ParamAngleX`, and two that share a grid become one, such as `ParamAngleX + ParamAngleY`.
- Inochi2D has no warp grids, so their effect is baked into each part's mesh. One slider at a time matches the rig. Several at their limits can move small details such as lashes by a few pixels.
- Motions, expressions and hair chains are not included. Blinking and breathing need tracking or animation in Inochi2D.
- Connect the parameters to your face tracking in Inochi Session. The file has no tracking setup.
- This is not a Live2D file and does not convert to one.

Every frame is drawn by time, so a slow computer takes longer but drops nothing. The physics button on the desk also applies to the video. There is no sound. The encoder is part of Electron, so nothing leaves the jail.

## Run your agent in its own jail

`kanadeus-agent` starts Claude Code, Codex, pi, Hermes or another terminal agent with access to one commission. Install the agent with Nix so that it runs from `/nix/store`. Hermes has [its own flake](https://hermes-agent.nousresearch.com/docs/getting-started/nix-setup).

```sh
nix run .#agent -- codex setup       # sign in the first time, without a commission
nix run .#agent -- codex             # work on the waiting commission
nix run .#agent -- codex 1a2b        # choose one by the start of its ID
nix run .#agent -- codex -- --help   # pass arguments to the agent
```

In the studio, choose **Copy request**, start the agent and paste. The jail includes Node.js 24, Git, Python and Chromium for the kit.

| Resource | Access |
| --- | --- |
| The commission's `work` folder | Read and write |
| The agent's own home, `~/.local/share/kanadeus-agents/<agent>` | Read and write. Set `KANADEUS_AGENTS` to move it. |
| `/nix/store` | Read only |
| Internet over IPv4 | Yes |
| This computer's services, private address ranges and connected networks | Blocked |
| Your real home, `~/.claude`, `~/.codex`, SSH keys, other commissions, other agents | None |
| Your environment variables | None. To share an API key, name it: `KANADEUS_AGENT_ENV="OPENAI_API_KEY"`. |

Each agent signs in once inside its own home. It never sees your usual settings, so it cannot plant a hook there that would run later without a jail. Your usual skills and MCP servers are not available either. If a sign-in page cannot return to the terminal, use the device code or paste option.

This needs `/dev/net/tun`, which NixOS makes available to users.

## Limits of this prototype

- **The jail only applies when you use `kanadeus-agent`.** An agent started the usual way keeps all your permissions.
- An agent with internet access can still send out the commission and its own credentials.
- Networks you join after starting an agent are blocked only if they use private addresses. Restart the agent after changing networks.
- A local model server on this computer is out of reach by design.
- X11 lets any program in the session watch windows and keys. Prefer Wayland.
- The Nix store is readable by every program on the computer. Never keep secrets in it.
- The checks use software rendering. Try a detailed rig on your own GPU.

To check types, run `npm ci --ignore-scripts` and `npm run typecheck` in `desktop`.
