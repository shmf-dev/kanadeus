# Building Kanadeus

The repository contains the browser studio, the local library service, the editable Kanadeus tools and the two rendered media files used in the lesson. The build needs Node.js 24 and npm. The integration tests also need Chrome, Chromium or Edge.

## From a fresh checkout

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

Run these commands in the repository root. One lockfile supplies the studio and the work folders it generates. The lesson media is included for offline playback. No account, character rig or generation service is needed to build or test the studio.

The build writes both ZIPs and their SHA-256 checksums to `dist/`. Open `Studio.html` in `dist/windows/` or `dist/linux/` for the offline workflow. For the PC library, `npm start` opens the same installation as your platform's launcher. Run `npm test` for the native package. For Edge on Windows use `npm test -- dist/windows msedge`. For another Chromium browser, set `KANADEUS_BROWSER` to its executable path and run `npm test`.

**Upgrading an earlier Linux source checkout?** Previous builds used `dist/windows/library` on Linux. Stop the old server and back up that folder. To keep using it in place, run `KANADEUS_HOME="$PWD/dist/windows/library" npm start` from the repository root. Use the same absolute `KANADEUS_HOME` with `./dist/linux/start-kanadeus.sh`. Without that setting, both now use `dist/linux/library`. No files are moved automatically.

## Where to make changes

| Path | Responsibility |
| --- | --- |
| [studio.js](../src/studio.js) | Owns the current commission, selection and review actions |
| [intake.js](../src/intake.js) and [brief.js](../src/brief.js) | Turn form choices into an assignment for the client to share |
| [stage.js](../src/stage.js) and [inspect.js](../src/inspect.js) | Play a take, place a pin and compare painting details |
| [rig-preview.js](../src/rig-preview.js) | Play idle motion and let clients try gestures, expressions and poses without editing a take |
| [psd.js](../src/psd.js) | Write a painting's layers as a PSD, stacked and masked like its rig |
| [progress.js](../src/progress.js) | Show the reported phase or guided role and the PC library’s elapsed agent time |
| [review.js](../src/review.js) | Show the current step, next action and history for the chosen workspace |
| [previews.js](../src/previews.js) | Show agent previews on the stage without creating takes or moving review pins |
| [project.js](../src/project.js) | Validate projects, read artwork and restore the offline working copy |
| [library.js](../src/library.js) | Save a PC project, track one active request and collect the result |
| [studio.js in the kit](../kit/src/studio.js) | Decide whose turn it is and validate the reply. Both workspaces use these rules. |
| [local](../local/) | Loopback server, saved library and assignment handoff |
| [kit](../kit/) | Drawing, rigging, physics, animation and review tools copied into a commission |
| [Kanadeus skill](../kit/skills/kanadeus/SKILL.md) | Instructions the agent reads in the commission folder. Both workspaces include it automatically. |
| [kit/files.json](../kit/files.json) | Explicit list of files shared with each commission |
| [commission.svg](commission.svg) | Shows what the client and agent exchange. The build embeds the README diagram in the offline setup guide. |
| [local/worker](../local/worker/) | The ticket runner added to PC orders |
| [scripts/build.mjs](../scripts/build.mjs) | Bundles the studio and the server, then packages the Windows and Linux files and notices |
| [scripts/start.mjs](../scripts/start.mjs) | Starts the package built for this system for `npm start` |
| [windows](../windows/) and [linux](../linux/) | The launcher and START HERE.txt for each system. Keep the guide sections from YOUR FIRST COMMISSION to TROUBLESHOOTING identical. |
| [tests/beta.mjs](../tests/beta.mjs) | Runs both workspaces against synthetic inputs in a temporary test library |

The build removes the `.in` suffix from the two agent instruction templates when preparing a work folder. Keep the opening of [kit/README.md](../kit/README.md) in sync with [kit/START.md](../kit/START.md). The PC library substitutes [its own setup steps](../kit/LOCAL.md) there.

To add a tool, list its path in the manifest and any npm command in [kit/scripts.json](../kit/scripts.json). Keep demonstration art, client data and credentials outside the kit. Rebuild before running the browser tests.

## Follow a commission

In both workspaces, the browser owns the current review. A take has its own ID so two revisions with identical pixels can have different notes. Each note refers to that ID, a moment and a crop. Opening a portable file checks its checksum first. All three sources of projects then pass through `validateProject`.

**Offline ZIP.** The browser keeps one working copy in IndexedDB. All tabs share it, so a tab pauses autosave when another one has saved a newer copy. The client downloads an assignment and imports the result. A portable project carries the artwork and review history. The artist keeps editable source files in the work folder.

**PC library.** The browser sends the brief to the local server. The server writes a ticket and prepares a work folder. The client gives the ticket to their agent. The worker can share a PNG or an embedded Iki rig with a status update. The browser checks for updates while the review is open. Previews stay in the library. The studio never starts a paid agent on its own.

**Client approval.** A delivery opens for review, including after artist self-review. Acceptance saves the chosen rig ID with the project. Reopening clears that choice and keeps takes and notes. Portable projects retain the decision. The journey test in [beta.mjs](../tests/beta.mjs) exercises preview isolation, withdrawal, approval and starting again.

The library checks the project version before replacing the saved state. On delivery it records the new take and retires the ticket in one state update. If a save fails, keep the earlier review available for retry. When changing this flow, run the interrupted delivery test in [beta.mjs](../tests/beta.mjs) and the stale edit checks in [storage.mjs](../tests/storage.mjs) with `npm test`.

## Check a release

Keep [LICENSE](../LICENSE), [NOTICE](../NOTICE), [Iki's license](../IKI-LICENSE.txt) and the [Kanade media terms](../ARTWORK.md) with each download. Both commission workflows copy the software notices into the work folder. Each standalone HTML player carries the software notices in its source. Kanade's lesson stays in the studio.

1. Run the build on a fresh checkout. Compare the archive with a second build using the same lockfile.
2. Extract each ZIP into an empty folder on its own system. Use a writable path with spaces. Run `npm test -- "path to extracted folder"` and `npm test -- "path to extracted folder" msedge`.
3. Try the launcher. Check that Kanade's lesson plays, a request can be copied and an earlier review opens with both its original notes and its takes. Stop the local server with Ctrl+C.
4. Attach only the ZIPs and their matching SHA-256 files to the GitHub release. The generated folder can contain test libraries or personal work.

Use PowerShell to check a downloaded ZIP. On Linux, run `sha256sum -c Kanadeus-v0.1.1-beta-Linux.zip.sha256` beside it.

```powershell
Get-FileHash -Algorithm SHA256 .\Kanadeus-v0.1.1-beta-Windows.zip
```

Compare the displayed hash with the value in the release's `.sha256` file. Back up your working folders before replacing an earlier version.
