<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/welcome.png">
  <img src="docs/welcome.gif" width="1200" alt="Kanadeus. Just as you drew her. Then she blinks. Kanade tips her green beret and winks.">
</picture>

> **Hi, I’m Kanade!** Welcome to our little studio. ♡  
> Someone’s knocking. See those ears on my beret? They missed their cue.  
> Want to direct my second take?

**[Try it in your browser](https://kanadeus.com/)** · **[Download the Windows or Linux beta](https://github.com/Linaqruf/kanadeus/releases)** · [Build from source](docs/build.md)

Direct a scene from one illustration. Your coding agent draws the layers and builds the rig. Pause on any frame to pin a note where you want a change.

## Try it with Kanade

The lesson runs offline with two prepared takes. You can try it without an account, an agent or your own art.

1. Extract the ZIP for your system into a new folder you can write to.
2. Open **Studio.html** in Chrome, Chromium or Edge. Choose **Learn with Kanade**, then **Play first take**.
3. After the knocks, pin an ear on her beret. Choose **Keep note**, then **Return with notes** to compare both takes.

![In the lesson, a pin marks Kanade’s beret. The note asks “Can her ears hear it first?”](docs/studio.png)

## Bring your own character

![Give your coding agent a PNG and a brief from Kanadeus. Bring the layers and rig back to Kanadeus for review.](docs/commission.svg)

On the [Node.js download page](https://nodejs.org/en/download), choose **24.x LTS** from the version menu and install it with npm. You’ll also need a coding agent that can see images, edit files and run commands. The first install can require internet access.

**Before you send anything**, make sure you can adapt the artwork and share it with your tools. Agree on AI use and credit with the artist or client. Your agent or image service can send files to its provider. Check privacy settings and fees. The time target does not cap charges.

**Beta limits** · The studio exports Iki models (`.iki`). It cannot export Cubism or VTube Studio models. Large turns and new hand poses can require another reference.

To share a review, use **Save project file** and check the artwork and notes before sending the `.kanadeus` file. The recipient chooses **Open project**. For a standalone `.iki`, open its commission in Studio.html or prepare a brief with the original PNG, then choose **Import take** during review.

### Describe one moment

Start with **Artist self-review**. One request covers the drawing and the rig. **Match illustration** keeps the full frame.

> She hears the last train pull in. Her eyes move first, then she turns. Let the ribbon settle after she stops. Keep her little smile.

| Artwork | What to check |
| --- | --- |
| **Redraw** (default) | The agent paints new editable layers from scratch. Compare the eyes, line weight and colors with your original. |
| **Keep pixels** (experimental) | The agent separates visible pixels and fills hidden areas. Look for gaps or double edges on turns. |

### Choose a workspace before you load your PNG

<details>
<summary><strong>Studio.html</strong> · I want to import the files myself</summary>

1. Choose your illustration. Describe the movement and the details to keep.
2. Choose **Prepare brief**, then **Download kit and brief**. Extract the ZIP.
3. In your agent, open the folder that contains `brief.txt`.
4. In Kanadeus, choose **Copy agent request**. Paste it into the agent chat.
5. Choose **Import take**. Select the `.layers.json` drawing and the `.iki` rig together or separately.

</details>

<details>
<summary><strong>PC library</strong> · I want Kanadeus to collect the files</summary>

1. On Windows, open **Start Kanadeus.cmd**. On Linux, open a terminal in the extracted folder and run `./start-kanadeus.sh`. Keep the terminal open.
2. Choose your illustration. Describe the movement. Choose **Prepare brief**.
3. In your agent, open the folder shown in the brief.
4. In Kanadeus, choose **Copy request**. Paste it into the agent chat.

The drawing and rig appear in your PC library automatically. If you close the browser tab, run the launcher again. Keep the original terminal open. If another program uses port 4317, set `KANADEUS_PORT` to a free port before starting Kanadeus.

If Linux reports “Permission denied”, run `chmod +x start-kanadeus.sh` in the extracted folder and try again.

</details>

<details>
<summary>Can I approve the drawing before rigging?</summary>

Yes. Under **Review**, choose **Check with me**. Select **View 10 stages** for the guided Redraw.

The first reply is a plan. In the ZIP workflow, select the director’s JSON file with **Load agent reply**. At step 4, compare the retouched drawing and **Approve drawing** or **Request changes**. Try the first rig at step 5. At step 9, approve the motion or return your notes to the specialist who can help.

</details>

### Review the take

Watch at the size you plan to use. Did the ribbon settle too early? Pause, pin the ribbon and choose **Keep note**. **Return with notes** prepares a revision. For a ZIP, extract it into your original work folder, beside `START.md`. Look for the new brief under `updates/`.

In the PC library, the bar shows the current phase. **Agent time** shows elapsed time against your target. To stop work or charges, stop the agent in your chat. **Stop waiting** only withdraws the request from the desk.

The artist can share a rough, close-ups, a full painting and playable motion. **Earlier updates** shows recent notes during the request. Choose a previous image to pause the canvas, then **Follow latest** to catch up. A detail can show just one eye or a sleeve. Use the full painting to compare with the reference. Progress previews stay in the PC library when you export.

At rest, supported rigs blink, breathe and follow your cursor across the green stage. If your device requests reduced motion, choose **Idle motion** to start. Playing a scene or adjusting a slider takes control of the pose.

Choose **Inspect rig** to try the character’s motions and expressions. Drag a slider to hold a pose, then adjust others. **Back to desk** restores your review without editing the rig. Supported rigs blink and breathe at rest unless reduced motion is enabled.

When you like the rig, choose **Accept & finish**, then **Export project** or **New commission**. Choose **Reopen review** to revisit your decision. **Save project file** downloads a portable `.kanadeus` project with your takes and notes. Back up the editable work folder separately.

When a painting came with its layers, **Export** also offers **Save layered PSD** for GIMP and other editors that read PSD. Closed eyelids and other alternate drawings are included but hidden. The rig’s motion is not in the file.

## A little note from Linaqruf

I started Kanadeus because I wanted to see a character I loved come to life. I hope you get to feel that too, even if it starts with a single blink.

If this little studio helps you make something, I’d love to see it. A credit, a bug report or a fix you share back with the community means a lot. ♡

## Credit and permissions

- **Your work** · Kanadeus claims no rights to your artwork, rigs or animations. Paid commissions are welcome. Crediting the studio for using the tools is optional.
- **Studio code and tools** · [Apache 2.0](LICENSE). Keep the [notices](NOTICE) and mark modified files when sharing code. [Iki](https://github.com/zeikar/iki) uses the [MIT license](IKI-LICENSE.txt). The HTML players include software notices.
- **Kanade** · Her [artwork terms](ARTWORK.md) welcome credited fan projects, indie goods and monetized videos. Ask first for corporate campaigns or products featuring her.

[Report a problem](https://github.com/Linaqruf/kanadeus/issues) · [Contribute](CONTRIBUTING.md) · [Drawing and motion checklist](kit/FINISH.md)

Keep private artwork, project files, local paths and account details out of public reports.
