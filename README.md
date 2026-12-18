<p align="center">
  <img src="assets/logo.png" alt="Gemini-chan" width="104" />
</p>

<h1 align="center">Gemini-chan &amp; Claude-chan for Google Antigravity</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/Code-MIT-7964bd?style=flat-square" alt="Code license MIT" /></a>
  <img src="https://img.shields.io/badge/Version-2.0.0-7964bd?style=flat-square" alt="Version 2.0.0" />
  <img src="https://img.shields.io/badge/Zero%20Context%20Tokens-7964bd?style=flat-square" alt="Zero Context Tokens" />
  <img src="https://img.shields.io/badge/macOS%20%C2%B7%20Windows%20%C2%B7%20Linux-7964bd?style=flat-square" alt="macOS · Windows · Linux" />
</p>

<p align="center">
  <strong>English</strong> · <a href="README.vi.md">Tiếng Việt</a>
</p>

<p align="center">
  Keep Gemini-chan or Claude-chan in your sidebar or on your desktop.<br />In Auto mode, switch models mid-task and watch them high-five as they hand off the work.
</p>

<p align="center">
  <a href="https://x.com/OrangeOrcaDraws/status/2133926590837092696"><img src="docs/images/x-demo-54s.webp" width="880" alt="Full Antigravity demo showing Gemini-chan and Claude-chan in the sidebar and on the desktop" /></a>
</p>

<p align="center">
  <a href="https://x.com/OrangeOrcaDraws/status/2133926590837092696">Watch with sound on X (54s)</a> · <a href="https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet/releases/tag/v2.0.0">Download v2.0.0</a>
</p>

## Highlights

- **Native sidebar + Antigravity IDE bridge + optional floating desktop pet.** Uses Antigravity’s official plugin format (`plugin.json`, six lifecycle hooks in `hooks.json`, and an auxiliary-pane sidecar), ships a zero-port Node IPC sidebar extension (`ide/`) for **Antigravity IDE**, plus an optional Electron desktop pet. With **Always on Top** off, the pet and both rings follow the active Antigravity app on macOS, Windows (Windows PowerShell), and Linux X11 (requires `xprop` and `_NET_ACTIVE_WINDOW`). Wayland and systems without a supported focus reader use normal window stacking. Enable **Always on Top** to keep them over other apps. Existing settings are preserved. Gemini-chan is an unofficial fan project.
- **Two companions, 37 actions.** In **Actions → Character** or the desktop right-click menu under **Character**, choose **Auto** to follow the model in your current conversation, or keep Gemini-chan or Claude-chan on screen. Each has her own lines and outfits. Claude-chan uses 14 core animations across the 37 actions.
- **Shared scenes.** Watch for a high five when you switch models, a handoff when a quota runs out, or a joint scene when Gemini and Claude work in separate conversations at the same time.
- **Four sidebar palettes.** Choose **Google** (default), **Native**, **Aurora**, or **Sakura** under **Settings → Sidebar → Color Theme**. The sidebar follows the host’s light or dark mode.
- **API-equivalent value.** Choose **Auto**, **Gemini**, or **Claude/GPT** independently of the quota ring. See estimated cost and cache savings for this conversation and the current quota cycle. Click the period label to switch between **Weekly** and **5h**.
- **Live Model Quota & Context (CTX) dual rings.** Tracks your native Gemini and Claude/GPT weekly & 5-hour quotas alongside live per-conversation context usage (`used / limit` & cache hit rate) with zero token cost. Click any quota row in the sidebar to bind the desktop Quota ring, and click either desktop ring to toggle its detail card.
- **Weekly quota segments and today’s floor.** In sidebar **Settings → General → Weekly quota segments**, choose **Weekly days**, **Custom segments**, or **Off**. Weekly days starts with all seven days selected. Toggle the days you use, and the bars and desktop Weekly ring will show one segment per selected day. The marker shows what to keep for the selected days still ahead. The reset day counts when the reset is at 6 a.m. or later in your local time. **Today** or **Over** appears when you are at least five percentage points from the floor. Custom segments lets you set 2–20 divisions.
- **Flexible display modes (including rings-only mode).** Independently toggle **Show Pet**, **Show Quota Ring**, and **Show Context Ring**. Drag the Quota and Context rings independently anywhere on the desktop. Hide the character to keep both rings visible, or hide the rings to keep only the character.
- **English, 简体中文, 繁體中文, and 日本語 built in.** Switch languages from either the sidebar or desktop menu for full UI, menus, meter details, and all 37 action quote pools.
- **Quiet rainbow-glow bubbles & gentle wind-chime SFX.** Unified dark slate bubbles with a soft Gemini rainbow border announce key task/quota moments without spamming your screen. Optional Web Audio SFX play subtle wind-chime / marimba tones tailored to headpats, work pokes, and task completions.
- **Interactive reactions & desk toys.** Pet her while idle, poke her while she is working for a quick “busy coding” reaction, or pull out a Feather Wand / Yarn Ball on the desktop. Pin any pose and click **↺ Auto** anytime to resume following Antigravity.
- **Zero prompt context & easy to extend.** All hook, quota, and context tracking stay local and out of your model prompt. Add custom quotes via `custom-quotes.json` (English, 简体中文, 繁體中文, 日本語) or add new actions in `actions.json`.

## Quick Install

Use the **Antigravity desktop app** with sidecar support, **Node.js 22.12 or later**, and a signed-in **[Antigravity CLI](https://antigravity.google/docs/cli-plugins) (`v1.5.22` or later, for `agy usage` quota checks)** on your PATH. Windows users: Use Option 3 (`.\scripts\install.ps1`) below — `agy plugin install` keeps the POSIX `./scripts/run-hook.sh` hook runner, whereas the Windows installer configures `hooks.json` for node.

### 1. Install with the CLI · macOS and Linux

```sh
agy plugin install https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet
```

Restart Antigravity. In the conversation’s Overview panel, open **Plugins → Gemini-chan** to launch her in the side panel. If the plugin is disabled, run `agy plugin enable gemini-chan` and restart the app.

### 2. Ask your Antigravity agent · macOS and Linux

Copy this into an Antigravity conversation and approve the terminal command when prompted.

```text
Install Gemini-chan by running agy plugin install https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet, then tell me where to open her panel.
```

### 3. Install from the release ZIP or a local clone

For **v2.0.0**, extract `gemini-chan-antigravity-pet-v2.0.0.zip` and open a terminal in the extracted folder containing `plugin.json`. Skip the Git commands below and run the installer for your platform. Quit Antigravity and the desktop pet before upgrading. Your preferences, quotes, and custom skins stay in the separate data folder.

To work from the repository instead, clone it first.

```sh
git clone https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet.git
cd gemini-chan-antigravity-pet
```

**macOS and Linux**

```sh
chmod +x scripts/run-hook.sh
sh scripts/install.sh
```

**Windows PowerShell**

```powershell
.\scripts\install.ps1
```

If Windows blocks the script under your execution policy, you can run it with a policy override for that process only.

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install.ps1
```

The scripts copy the native plugin to `~/.gemini/config/plugins/gemini-chan/` on macOS and Linux, or `%USERPROFILE%\.gemini\config\plugins\gemini-chan\` on Windows. To update, extract the new ZIP or pull the latest changes in your clone, then rerun the installer. Restart Antigravity after installing or updating.

### 4. Antigravity IDE Sidebar Extension

Because native `sidecar.json` auxiliary-pane views run in the standalone Antigravity desktop app, this repository also ships a lightweight VS Code WebviewView bridge (`ide/`) that embeds the full Gemini-chan & Claude-chan `v2.0` sidebar directly inside **Antigravity IDE** over zero-port Node IPC.

**macOS and Linux**

```sh
./scripts/install-ide.sh
```

**Windows PowerShell**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\install-ide.ps1
```

After the installer completes, press **Ctrl+Shift+P** (**⌘⇧P** on macOS) in Antigravity IDE, run **Developer: Reload Window**, and click the **✦ Gemini-chan** icon on the Activity Bar or bottom Status Bar.

### Update reminders

Gemini-chan checks the public GitHub Releases API for a newer stable version. This read-only request uses zero credentials, and the shared local cache limits automatic checks to once every 24 hours. Use **Settings → Sidebar → Check for updates** to turn off automatic checks and hide the banner. **Check now** bypasses the cache, including when automatic checks are off.

The banner lets you copy the update command, open the release notes, or ignore the displayed version until a higher version is released. On Windows, run the copied command in PowerShell from the original repository checkout.

### Troubleshooting

If Gemini-chan stays still on Windows, system **Animation effects** may be off (`prefers-reduced-motion: reduce`). In Gemini-chan’s sidebar, turn on **Settings → General → Ignore Reduced Motion** to enable WebM playback.

## Desktop Floating Pet (Electron)

Use **Copy desktop install command** in the sidebar when Electron is missing. Paste the command into a terminal to install Electron in `~/.antigravity-gemini-chan/desktop-runtime/`. For a source checkout, run this from the repository root with Node.js 22.12 or later and npm.

```sh
node scripts/setup-desktop.mjs
```

### Headless CLI & ACP Hosts (e.g. `agy` CLI, T3 Code)

You can also run the desktop pet without opening the Antigravity IDE sidebar — for example with `agy` CLI in a terminal or headless ACP clients such as **T3 Code**:

- **Hook registration**: `./scripts/install.sh` (or `node scripts/install.mjs`) automatically merges `gemini-chan` into any existing T3 Code Antigravity provider `plugins.json` without duplicating assets (leaving machines without `~/.t3` untouched). For custom ACP config directories, run `node scripts/install.mjs --register-config /path/to/config`.
- **Command-line control**: Run `node scripts/start-desktop.mjs` (`start | stop | toggle | status`, or `npm run desktop`) to launch or stop the floating pet from a terminal, or enable **Auto-Start with Antigravity** in the right-click menu.

### Controls & Shortcuts

- Click **Desktop Pet** (**桌宠** in Chinese) in the Gemini-chan sidebar to pause or restore the desktop overlay. If only the rings are visible, the first click shows Gemini-chan alongside the rings.
- **Actions** shows the current companion’s own animations in the sidebar and desktop menu (14 for Claude-chan, 37 for Gemini-chan). Automatic events can still reuse related animations.
- **Auto-Start with Antigravity** is opt-in (off by default). Enable it in **Settings → Desktop Display** or the desktop right-click menu to launch the desktop pet on session start or when the sidebar opens; the pet is bound to the Antigravity process and exits with it. **Close All Desktop Windows** pauses auto-start until the next session or an Antigravity restart.
- Press **⌘⇧G** on macOS or **Ctrl+Shift+G** on Windows/Linux to toggle visibility while running, or use the system tray menu to hide, show, or quit.
- A desktop pet launched from the sidebar exits automatically when Antigravity closes. For local development, run `npm install` inside `desktop/`. If the Electron binary is missing, run `node node_modules/electron/install.js`, then start with `npm start`.
- The pet and both rings save independent positions in `unified-config.json` under the shared runtime directory. On Linux, use a composited X11 session or XWayland with a system tray.

### Display Modes & Dual Rings

- Open **Settings → Desktop Display** or the desktop right-click menu to independently toggle **Show Pet**, **Show Quota Ring**, and **Show Context Ring** in any combination (including rings-only or sidebar-only mode). Enabling any desktop item starts Electron automatically; turning all three off exits it.
- The first item in each overlay’s right-click menu hides that element only. **Hide Gemini-chan** or **Hide Claude-chan** leaves both enabled rings visible, including rings set to **Click to Show**. Use **Close All Desktop Windows** at the bottom of any right-click menu or the tray menu to exit Electron. The sidebar and desktop share settings via `unified-config.json`.
- Each ring starts docked beside Gemini-chan and follows her until you drag it. Drag either ring anywhere on the desktop. Choose **Reset Desktop Positions** from the right-click or system tray menu to restore the startup position and dock the rings again. **Settings → Layout Side** moves bubbles and docked rings to the other side. In the sidebar, click the status dropdown to pin any pose, and click **↺ Auto** anytime to resume following Antigravity.
- Set either ring to **Click to Show** to toggle it with a headpat. When the pet is off, enabled rings stay visible. Gemini-chan can reach either horizontal edge at the default **Edge Inset** of zero. Increase **Edge Inset** to add space at the left and right edges. This gap scales with the desktop size. **Show Dock / Taskbar Icon** controls the app icon.

### Reading the sidebar

| Reading | What it covers |
| --- | --- |
| **This conversation** | Auto includes all recorded calls in this chat. Select Gemini or Claude/GPT on the API card to filter both rows and the details. |
| **Current cycle** | Calls across local conversations for the selected group (Auto follows the current model). The period defaults to **Weekly** and remembers your last choice, including **5h**. |
| **Cache hit / Saved** | The left side shows cached input tokens. The right side estimates how much more those reads would have cost at the regular input rate. |
| **Context** | The active context window. Its cache hit percentage describes the last call. |

The amounts use [public text API rates](scripts/api-value.mjs) and local usage records. Your actual bill and subscription balance may differ from these estimates. Calls without a matching price still count toward tokens and are flagged. Storage fees are excluded. Claude cache writes use the five-minute rate.

**Model Quotas** follows the current model. Click a group name to preview the other group, or enable **Settings → Sidebar → Show all model quotas**. Click a weekly or five-hour **meter** to bind the desktop ring. Changing the API period or previewing a group leaves the ring alone.

### Live Model Quotas & Context (CTX)

Both rings are 52 CSS pixels across at normal size. Each shows one main reading above a short localized label. Opening a detail card closes the other ring’s card.

- **Quota Ring:** Click any weekly or 5-hour row in the sidebar's **Model Quotas** card (or pick a group and period under **Quota Ring** in the desktop menu) to bind the desktop ring. The sidecar reads quota for the account signed in to the Antigravity CLI via `agy usage --json`, with `agy -p /usage --output-format json` for older CLIs that reject the usage subcommand. Click the ring to open the model quota card and refresh. It also refreshes on startup, when a turn stops, on manual refresh, and every 15 minutes. If a refresh fails, the last successful reading stays visible for up to 20 minutes after it was fetched. The sidecar checks the [default CLI install location](https://antigravity.google/docs/cli/tutorial/) first, followed by absolute directories on its `PATH`, and finally `%USERPROFILE%\.gemini\bin\agy.exe` on Windows.
- **Context (CTX) Ring:** The sidebar **Context** card shows the current model, category breakdown, cache hit rate, and capacity, with a **CTX** toggle for the desktop ring. Choose percentage or tokens as the main Context reading in **Settings**. Its detail card and tooltip show the token count and limit, percentage, cache hit rate, and four colored categories. CTX tracks the active sidebar conversation locally (including empty sessions at `0 / 512k`) and falls back to the latest local transcript until a sidebar reports one. Use **Settings → Sidebar** to hide either card or all desktop overlay controls independently.

### Interactions, Toys & Idle Rhythm

- **Touch & reactions:** Left-click for a headpat, drag her or either ring to move (she dangles while dragged and peeks out near screen edges), or choose **Feed Tokens** from the right-click menu. Three quick taps while working or five taps within six seconds while idle trigger a pout-turn reaction. When sleeping, she mumbles on the first tap and wakes on a double-tap or new task. Click any speech bubble to pop it.
- **One-shot playback:** Click reactions, welcomes, turn rewards, token snacks and toy bursts stay on screen through one complete clip. Both renderers advance on the video end event (or after the PNG fallback sequence) and use a 12-second recovery timeout for missing completion receipts. An error, a tap streak that triggers a pout, or an explicit action change can take priority. Each toy approach triggers one burst, with a cooldown before the next approach.
- **Desk toys:** Open **Actions → Play Toy** (sidebar) or **Play Toy** (desktop menu) to bring out the **Feather Wand** or **Yarn Ball**. Move your cursor near her to guide the feather or click the ball to nudge it; choose **Put Away** or double-click the pet to finish.
- **Auto mode:** Install and enable the native plugin, then restart Antigravity so hooks keep poses synced even with the sidebar closed (without Antigravity, the desktop app still supports manual poses, headpats, and toys; both respect an absolute `GEMINI_CHAN_DATA_DIR`). In Auto, Gemini-chan brings out her holographic desk while coding, swipes floating panels during work, and waits 6–11 seconds between idle mini-actions (including **360° Spin** and **Wave Hi** under **Chill & Vibes**, each returning after its clip or 5.5 seconds).
- **Local routines:** Morning starts at 06:00, daytime at 11:00, evening at 17:00, and late night at 22:00. Local time shapes idle actions and greetings. Work and manual poses keep priority.

### Outfits & Custom Skin Packs

**Starlight Pajamas** is included for Gemini-chan—open **Outfit** in sidebar settings or the desktop menu to switch between **Auto** (wears pajamas automatically during late night from 22:00), **Default**, and **Starlight Pajamas**. To add your own custom skin pack, place its folder in `~/.antigravity-gemini-chan/packs/skins/` (or `packs/skins/` inside your custom data directory) and restart. In `pack.json`, set `"characterId": "claude"` for Claude-chan. Older packs without this field stay with Gemini-chan.

## Animation States

![All 37 Gemini-chan animated states in a seven-column, six-row grid](docs/images/states-showcase.png)

*One representative frame from each of Gemini-chan’s 37 animations.*

| State | When you’ll see it in Auto |
| --- | --- |
| `idle` | Gemini-chan is ready for the next task. |
| `thinking` | The agent starts working out what to do. |
| `coding` | The agent writes or edits files. |
| `holo_desk` | Gemini-chan types at her holographic desk during coding. |
| `holo_panels` | Gemini-chan swipes through floating panels during work. |
| `reading` | The agent reads files or lists directories. |
| `wrench` | A terminal command is running. |
| `notes` | Taking notes while thinking, reading, searching, running commands, or idling. |
| `brainstorm` | A flash of inspiration during thinking time. |
| `dangling` | The pet is being dragged. |
| `eat_tokens` | Feed Tokens or a completed turn that adds at least 15,000 context tokens. |
| `edge_peek` | Idle peek, favored near the sides of the screen. |
| `running` | Playtime with the feather wand or yarn ball. |
| `done` | A short turn finishes successfully. |
| `error` | A tool fails or the turn stops early. |
| `low_quota` | An occasional one-shot reminder while idle and awake when the bound model pool is below 20%. |
| `petting` | You left-click Gemini-chan. |
| `pout_turn` | Three quick taps while she works, or five within six seconds while she is idle. |
| `reset_hype` | A previously low model pool refills to 90% or more. |
| `searching` | The agent uses a search, find, grep, query, or MCP lookup tool. |
| `sweat` | A brief Crunching reaction after a tool error while work continues, or when you tap her while she is busy. |
| `sleeping` | The pane has been idle for five minutes without agent activity or interaction. |
| `proud` | A successful turn took at least 20 seconds. |
| `spin` | A successful turn used four or more tools. |
| `wave` | Gemini-chan greets you at session start. |
| `coffee`, `music`, `waiting`, `magic` | Short poses during quiet breaks or relevant work phases. |
| `morning_stretch` | A morning stretch during idle time or on waking up. |
| `noon_wrist_stretch` | A wrist break favored around lunchtime. |
| `evening_lamp` | Gemini-chan lights her moon lamp as evening settles in. |
| `bedtime_blanket` | She pulls up her star blanket at bedtime. |
| `planet_flick` | She flicks a tiny orbiting planet during a quiet break. |
| `pet_nuzzle` | She nuzzles your hand as a headpat reaction. |
| `head_tilt_wait` | She tilts her head and listens while waiting. |
| `quota_half` | She checks the star jar while the bound pool is at 20%–50% (inclusive). |

The sidebar and desktop pet cycle through related poses about every five seconds during sustained thinking, searching, reading, coding, or terminal work. Repeated calls in the same category keep the cycle going silently. During automatic switches, an active pose finishes its current video loop before the latest pose takes over. Work can start immediately from plain idle, or after the current idle mini-action finishes. Errors, outfit changes, and manual interactions can switch the visual immediately. After a completion clip, the work rotation starts fresh. After a tool error, Crunching has a five-second recovery window before work resumes.

When you take out the Feather Wand, move the cursor near Gemini-chan to get her attention, then bring it closer or flick it for a pounce and a bell chime when sound is enabled.

**Quiet Bubbles** is on by default and spaces idle remarks about 90–150 seconds apart. Automatic task and quota announcements are deduplicated per conversation, and each bubble gets five seconds on screen before another automatic bubble can replace it. Petting and toy reactions can still respond immediately. Turn off **Automatic Bubbles** to mute announcements and idle remarks. Click either desktop ring to open or close its details, or click the other ring to switch.

## Privacy & Scope

The plugin reads local Antigravity conversation logs to calculate context usage, API estimates, and cache savings. Quota checks use your signed-in Antigravity CLI. The plugin keeps these calculations on your machine and does not send conversation contents to GitHub. You can disable GitHub release checks in **Settings → Sidebar**.

The project stays focused on being a lightweight WebM companion—it will not take over sending messages, starting chats, intercepting tool approvals, or bundle 3D/Live2D runtimes. For a heavier mini control center, feel free to fork this MIT repo.

## Roadmap

- **Local voice lines:** Optional pre-recorded short clips with independent volume, cooldowns, and custom voice packs.
- **More WebM animations:** Expanded daily-life, idle, emotional, and quota-tier poses.

## Adding Your Own Quotes

Create `custom-quotes.json` in `~/.antigravity-gemini-chan/` on macOS or Linux, or in `%USERPROFILE%\.antigravity-gemini-chan\` on Windows. If you set `GEMINI_CHAN_DATA_DIR` to an absolute path, use that folder. Each `states` key is an action ID. Bubbles draw from the corresponding state when an event or interaction triggers one.

```json
{
  "states": {
    "coffee": ["One espresso. Then we ship."],
    "petting": ["Okay, one more headpat."]
  }
}
```

The original `states` and `ambient` entries extend the English pools. Add the same shape under `languages.zh`, `languages["zh-TW"]`, or `languages.ja` for Simplified Chinese, Traditional Chinese, or Japanese lines. Both views skip duplicates and blank entries. Reopen the pane or restart the desktop app to load your edits.

## Adding Your Own States

1. Put two transparent PNGs in [`assets/states/`](assets/states/), ideally on matching 512 × 512 canvases so the pose stays aligned. For video playback, add a transparent VP9 clip named `<action-id>.webm` to `assets/videos/`.
2. Add an object to [`sidecars/gemini_chan/actions.json`](sidecars/gemini_chan/actions.json). Use a unique `id`, a menu `label`, a `work`, `reaction`, or `vibe` group, an `icon`, the frame delay in milliseconds (`frameMs`), and two filenames in `frames`. Set `bubbleStyle` to `speech`, `thought`, `burst`, or `love`. Add `"idleAmbient": true` to include the pose in idle rotation.
3. Add lines under the new ID in `custom-quotes.json` or in the bundled [`quotes.json`](sidecars/gemini_chan/quotes.json). Map the new action to a Claude-chan animation in [character-registry.mjs](scripts/character-registry.mjs).
4. Reinstall from your local copy and restart Antigravity. Pick your new state in the right-click menu.

## Series Links

| Companion | Where she lives |
| --- | --- |
| [dsh-pet](https://github.com/OrangeOrcaDraws/dsh-pet) | DeepSeek Harness |
| [GPT-chan](https://github.com/OrangeOrcaDraws/gpt-chan-codex-pet) | Codex Desktop |
| [Gemini-chan](https://github.com/OrangeOrcaDraws/gemini-chan-antigravity-pet) | Google Antigravity |

Character art and updates from [@OrangeOrcaDraws on X](https://x.com/OrangeOrcaDraws).

## License

Code is [MIT](LICENSE) © 2026 OrangeOrcaDraws. Original character art and previews are available for non-commercial use with credit to @OrangeOrcaDraws. See [LICENSE](LICENSE) for details.

Character concept inspired by ZipZipPipe & the LLM-chan community (CC BY-NC-SA 4.0).
