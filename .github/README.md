# Kanadeus Desktop for Linux

An unofficial fork of [Kanadeus](https://github.com/Linaqruf/kanadeus) by [Linaqruf](https://github.com/Linaqruf), the studio where you direct a character scene from one illustration and your coding agent draws the layers and builds the rig.

This version runs the studio in its own window, inside a sandbox, on NixOS. It also adds more ways to export your work.

![In the lesson, a pin marks Kanade’s beret. The note asks “Can her ears hear it first?”](../docs/studio.png)

*Kanade from [Kanadeus](https://github.com/Linaqruf/kanadeus), by Linaqruf.*

> [!NOTE]
> Use the [original](https://github.com/Linaqruf/kanadeus) if you are on Windows, on another Linux distribution, or happy to run the studio in your browser. This fork is experimental. It has been tried on NixOS with an x86_64 computer. Other distributions and ARM are untested.

## What is different

| | Original | This fork |
| --- | --- | --- |
| Studio | Your browser and a local server | Its own window, with no server and no network |
| Files the studio can reach | What your browser and Node.js can | Its library and one exchange folder |
| Your coding agent | Runs with your permissions | Can run in its own sandbox, limited to one commission |
| Export | `.iki` rigs, drawings and project files | Also PNG, MP4, GIF, transparent WebM, layered PSD and, as an experiment, Inochi2D (`.inp`) |

[The desktop guide](../docs/desktop.md) lists exactly what each sandbox can reach, and its limits.

## Try it

You need [Nix](https://nixos.org) with [flakes](https://wiki.nixos.org/wiki/Flakes) turned on.

```sh
nix run github:shmf-dev/kanadeus/desktop
```

The first start downloads Electron and builds the studio, so it takes a while. Then choose **Learn with Kanade** for the lesson. It needs no account, agent or art of your own.

### On other distributions

Untested so far. Install Nix, then use the portable version. It brings its own Mesa graphics driver, about 900 MB more, because Nix programs cannot use the one from your distribution.

```sh
nix run github:shmf-dev/kanadeus/desktop#portable
```

- Mesa covers Intel and AMD graphics. NVIDIA's own driver is not supported here.
- The sandbox needs unprivileged user namespaces. Recent Ubuntu versions restrict them by default.
- Agents must be installed with Nix too.

If you try it, [tell us how it went](https://github.com/shmf-dev/kanadeus/issues).

## Install it on NixOS

Add the fork to the inputs of your system flake.

```nix
inputs.kanadeus.url = "github:shmf-dev/kanadeus/desktop";
```

Then add both programs to your packages. `inputs` has to reach your modules, for example through `specialArgs`.

```nix
environment.systemPackages = with inputs.kanadeus.packages.${pkgs.stdenv.hostPlatform.system}; [
  kanadeus
  agent
];
```

This gives you **Kanadeus** in your application menu, and the `kanadeus` and `kanadeus-agent` commands.

To update, run `nix flake update kanadeus` beside your system flake and rebuild. Electron includes a whole browser engine, so update often to get its security fixes.

## Bring your own character

1. Put your illustration in `~/Kanadeus`. It is the only folder of yours the studio can open.
2. Open Kanadeus and choose the illustration. Describe the movement, then choose **Prepare brief**.
3. Choose **Copy request**.
4. Start your agent in its sandbox and paste the request. It is made for Claude Code, Codex, pi, Hermes and other terminal agents, and they must be installed with Nix.

   ```sh
   kanadeus-agent claude setup   # sign in, only the first time
   kanadeus-agent claude         # work on the waiting commission
   ```

5. Review the takes as they arrive. Choose **Export** when you like one.

Without installing, use `nix run github:shmf-dev/kanadeus/desktop#agent -- claude` instead of `kanadeus-agent claude`.

**Before you send anything**, make sure you can adapt the artwork and share it with your agent, which can send files to its provider. The sandbox protects the rest of your computer. It does not keep the commission private from the agent.

Your projects live in `~/.local/share/kanadeus`. Back up that folder. The [original README](../README.md) explains briefs, reviews and notes in detail. Skip its download and launcher steps.

## Report a problem

- **The window, a sandbox, Nix or the added exports** · [Open an issue here](https://github.com/shmf-dev/kanadeus/issues). Please do not send these to the original project.
- **Anything that also happens in the original** · [Report it there](https://github.com/Linaqruf/kanadeus/issues).

Include your system, graphics card, desktop and the steps. Keep private artwork, project files, local paths and account details out of reports.

## Work on it

```sh
git clone -b desktop https://github.com/shmf-dev/kanadeus
cd kanadeus
nix run .         # open the studio
nix run .#test    # check the sandboxes and the desktop workflow
nix develop       # Node.js 24, Electron and Chromium
```

`main` is a copy of the original project. This fork's changes are in `desktop`, mostly under [desktop](../desktop/) and in the export files of [src](../src/). It was built with Claude Code.

## Credit

Kanadeus and Kanade are by Linaqruf. The rigs use [Iki](https://github.com/zeikar/iki) by Zeikar. The code is under [Apache 2.0](../LICENSE), with its [notices](../NOTICE) and [Iki's MIT license](../IKI-LICENSE.txt). Kanade has [separate artwork terms](../ARTWORK.md). Kanadeus claims no rights to the work you make with it.
