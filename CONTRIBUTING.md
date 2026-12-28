# Contributing to Kanadeus

If a blink looks off or a step in Kanade’s lesson leaves you guessing, that’s useful feedback. You can help without writing any code.

## Report a problem

[Open an issue](https://github.com/Linaqruf/kanadeus/issues) with your operating system, browser, beta version and workspace (ZIP or PC library). Include the smallest set of steps that shows the problem, what you expected and what you saw.

For a motion issue, mention the time, viewing size and whether physics was on. A short example like “The ribbon jumps at 1.4 seconds when I scrub backward in the side-by-side view” gives us somewhere to start.

Use Kanade’s lesson or a simple illustration you can share. Public issues and pull requests are visible to everyone. Keep private artwork, client notes, work folders, `.kanadeus` files, account details and local paths out of them. For a security issue, use [private reporting](https://github.com/Linaqruf/kanadeus/security) if available, or [contact Linaqruf](https://x.com/linaqruf_) privately.

## Make a change

1. Fork the repository and make a branch for one change. For a larger feature, a short issue describing the artist’s problem helps us agree on the approach first.
2. Follow the [build guide](docs/build.md). Use Node.js 24 with npm and a desktop installation of Chrome, Chromium or Edge. The tests use synthetic inputs and require no paid agent account.
3. Edit the source files. Keep build output, dependencies, generated characters and test recordings out of the pull request.
4. Describe the change and how you checked it. For a visual change, use the same framing before and after. For a bug fix, add a focused regression test when practical.

Run these commands from the repository root for a code change.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run build
npm test
```

For Edge, replace the last command with `npm test -- dist/windows msedge`. Without Chrome or Edge, set `KANADEUS_BROWSER` to the path of another Chromium browser. If a check was unavailable, say which one. For a documentation edit, checking the instructions and links is usually enough.

## Sharing your contribution

Only submit work you have permission to share and license. As described in section 5 of the [Apache License 2.0](LICENSE), contributions intentionally submitted for inclusion in the software are under that license unless you explicitly state otherwise. Keep third-party credits and license notices intact.

Kanade’s [character and media terms](ARTWORK.md) are separate. If you’d like to contribute artwork for the studio, please discuss the credit and permissions with us before sending files.
