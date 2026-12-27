# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

It is also a **complete rebuild spec**: given only this file and `docs/`, a Windows machine with Node.js, and the official Lumivara Online Windows client download, Claude Code can recreate the whole project (see "Building from scratch").

## Working rules (agreed with the user — follow these first)

1. **Running the game: only use screens 10 and 11.** Screen 10 is `testing_01` (`saved\Instance10`, control port 4410) and screen 11 is `testing_02` (`saved\Instance11`, control port 4411). They are the only screens to open, close, reopen, send keys to, or otherwise drive while testing. Never open, close or send anything to the other screens (1–9, 12 "Main", …); they hold the user's real guest characters and may be in the middle of play. Don't use scratch `--user-data-dir` profiles to run the game either; use these two screens.
2. **Don't push to GitHub by default.** Never `git push`, create or edit releases, or change anything on GitHub unless the user explicitly asks for it in that request. Committing locally is fine only when the user asks for a commit.
3. **Never call the game server's API without asking first.** No code in the launcher, client or injected scripts may send its own requests to `lumivaraonline.com` (`fetch`/XHR to `/api/...`, polling, and so on). Ask the user every time. Allowed: reading the page/DOM, reading messages the game already receives (damage meter), and clicking/pressing keys in the game UI like a player. (A 5-minute `/api/world-boss/mine` poll was added and then removed on 2026-12-19 for this reason.)

## What this is

A Windows-only local web console for running and controlling several Lumivara Online game windows (https://lumivaraonline.com/, a Phaser browser game) at once. Each game window is its own Electron process with its own `--user-data-dir`, so each one keeps its own login, including Guest accounts. README and UI strings are in Thai; keep user-facing text in Thai.

The window features (PiP, fullscreen, hide+mute, refresh, background-run shim, shortcuts) are ported from the official Lumivara Online 4.4.5 Electron client (its code is in `resources\app.asar` of the download). The official client's in-window toolbars, profile chooser, tray, i18n and auto-updater were left out because the web console replaces them.

**Hard rule:** never add anything that clears session data or deletes `Instance*/`. The user plays as a Guest, so losing a profile's data loses the character for good. This is why the official client's "clear login data" feature was removed on purpose.

## Layout

```
server.js            launcher logic + JSON API + static file server (Node core modules only, no npm deps)
public/index.html    console page markup, including <template id="rowTpl"> for one screen row
public/style.css     console styles (dark theme)
public/favicon.png   page icon (128 px, made from lumivara-emblem-1024.png)
public/logo.png      header logo (143×104 = 2× of 72×52, made from lumivara-logo-transparent-1387x1011.png; it contains the
                     "Lumivara Online" wordmark, so the header text is only "Multi-Launcher")
public/app.js        console behaviour: loads GET /config, builds rows, polls /status, sends commands
public/drops.json    static data for the "ดรอป" tab, copied from the official wiki (see docs/ui.md); never fetched at runtime
config.json          { exePath, instancesDir, instanceCount, titles, autoStart, autoAfk, worldBoss, paused, farm, hiddenFps, dataDirs, order, removed }
package.json         { "name": "lumivara-multi-launcher", "main": "server.js", "scripts": { "start": "node server.js" } }
start.bat            @echo off / title Lumivara Multi-Launcher / cd /d "%~dp0" / node server.js / pause
Lumivara Launcher.lnk  shortcut: target C:\Windows\System32\conhost.exe, args "--headless node server.js",
                       Start in = project folder, icon client\game.ico (runs node with no window; replaces the old
                       VBScript launcher because Windows is phasing VBScript out)
client/main.cjs      Electron main process: one game window per process
client/pip-bar.html  drag bar for the frameless PiP window
client/visibility-spoof.js  page shim injected before the game loads
client/damage-meter.js      read-only damage counter injected before the game loads (window.__lvDmg)
client/game.ico      window icon
runtime/             Electron runtime copied from the official client (not source)
saved/InstanceN/     Chromium profile per screen (user data, never delete) + lv-window.json (saved window bounds).
                     Folder names stay InstanceN and never follow the screen title (the user tried automatic
                     title-named folders and asked for that to be reverted). The user's instancesDir is "saved"
                     (code default ".").
backups/             <folder>-YYYYMMDD-HHMMSS copies made by the backup button (= InstanceN-…; cache folders skipped)
ocr-debug/           screenN-last.png/.txt written when an OCR automation can't find its text (gitignored)
```

## Running

```bash
node server.js
```

The console is at `http://127.0.0.1:4321` and the browser opens automatically. There is no build, lint or test setup.

**Testing game windows (see Working rule 1): use only screens 10 (`testing_01`) and 11 (`testing_02`).** Through the user's running launcher, use only the per-screen routes for those numbers (`/launch/10`, `/instance/11/...`, `/key/10`, …), never the all-screen routes (`/tile-all`, `/quit-all`, `/toggle-all`, `/mute-all`), because those touch every screen. When a test needs CDP (Chrome DevTools Protocol: `Runtime.evaluate`, `Page.crash`, `Network.emulateNetworkConditions`) to check the background shim or crash/hang/offline recovery, close screen 10 or 11 and start it directly with the same profile and port plus a debugging port, for example:

```bash
runtime/LumivaraClient.exe --user-data-dir=E:\Lumivara\saved\Instance10 --lv-instance=10 --lv-control-port=4410 --lv-title=testing_01 --remote-debugging-port=9379
curl -H "X-Lumivara: 1" http://127.0.0.1:4410/state
```

Close it again afterwards, then reopen it from the console if it was open before. Console or server changes (no game window needed) can still be tried on a copy of `server.js` run from a scratch folder, with `PORT` and `CONTROL_BASE_PORT` changed (for example 4398 and 4460), `openBrowser` turned into a no-op, and a scratch `config.json`. Don't launch game windows from that copy.

## Architecture (summary — details in `docs/`)

Three parts talk over localhost HTTP, no npm deps:
- **server.js** (launcher, port 4321): static page + JSON API. Keeps no process state: `/status` asks every screen's control port `GET /state` (closed = no answer). Config in `config.json`, every change through `updateConfig(patch)`.
- **client/main.cjs** (one Electron process per screen, control port 4400+N): `GET /state`, `GET /element?id=`, `GET /capture`, `POST /action/<name>`. `GAME_PROBE` (run every 5 s by the hang watchdog) reads game state into `/state`. Buttons without an id are reached via the fixed `ELEMENT_ALIASES` map. **No route may run arbitrary JavaScript**: only fixed read-only code or fixed actions.
- **public/** (console page): `app.js` loads `GET /config`, polls `/status` every 2 s, posts commands.
- **`CLIENT_VERSION`** in `server.js` must equal `CLIENT_VERSION` in `client/main.cjs`. Bump both whenever a game-window command (client code) is added or changed; open windows keep old code until closed and reopened (the page shows "⟳ ปิด-เปิดใหม่"). Bump `package.json` `version` for user-visible launcher changes.
- Game window state is read through `damage-meter.js` / `GAME_PROBE`; game element ids and facts are in the system docs below.
- Every endpoint must keep the Security checks (end of this file).

### UI style rules
Dark flat theme, one blue accent. **No purple, no background grid lines or glows, no glass blur, no monospace for Thai text, no text smaller than 13px.** All user-facing text in Thai. **No emoji in the UI:** use flat inline SVG icons (lucide-style, `currentColor`, `aria-hidden` plus a Thai `title`/`aria-label` on icon-only buttons) instead; this covers row badges, status text, notifications and Discord messages too (user rule, 2026-12-19). Details: `docs/ui.md`.

### Which doc to read (read only what the task touches)
| Working on | Read |
|---|---|
| config, routes, launch, backup, restart, versions | `docs/server.md` |
| game window, PiP, shim, recovery, capture, key, click | `docs/client.md` |
| console page, rows, ⋮ menu, tabs, look | `docs/ui.md` |
| AFK / battery saver, OCR | `docs/afk-ocr.md` |
| damage meter, kills, income, online count | `docs/damage.md` |
| World Boss | `docs/worldboss.md` |
| farm spot | `docs/farm.md` |
| dungeons | `docs/dungeon.md` |
| pause auto, notifications, bot alerts | `docs/qol.md` |
| Discord webhook alerts | `docs/discord.md` |

Rebuild spec: `CLAUDE.md` + all `docs/*.md` together replace the old single CLAUDE.md.

### Security (keep this when adding endpoints)
Both servers return 403 unless the `Host` header matches `127.0.0.1:<port>` or `localhost:<port>`, which blocks DNS rebinding. Every request on the console except the static files (`/`, `/app.js`, `/style.css`, `/favicon.png`, `/logo.png`, `/drops.json`) also needs the header `X-Lumivara: 1`. That custom header forces a CORS preflight, which is never answered, so other websites can't send commands. The page's `fetch` calls send this header.

## Repository and releases

The code is on GitHub at `gxx898c/lumivara-multi-launcher` (public, branch `main`). `.gitignore` keeps out `saved/`, `Instance*/`, `backups/` (player data, never commit), `runtime/` (too big: the exe is 235 MB, over GitHub's 100 MB limit), `config.json` (per machine) and `*.lnk` (contains a local path).

`runtime/` is published separately as the release asset `lumivara-runtime-win-x64.zip`, which unzips to a `runtime/` folder. To rebuild it, zip with Windows' own tar (`C:\Windows\System32\tar.exe -a -c -f <zip> -C <project> runtime`); Git Bash's tar treats `C:` as a remote host. It must keep `runtime/LICENSE` (Electron, MIT) and `runtime/LICENSES.chromium.html`. The latter comes from Electron's official `electron-v44.5.1-win32-x64.zip`, because the official game download's copy had been deleted. Commits use the repo-local git name `gxx898c`, and the active `gh` account must be `gxx898c` to push (`pongsathorn-t` has no access).

## Building from scratch

Users who only want to run it: clone the repo and unzip the release asset into the project folder (see README). The steps below rebuild everything from the official client instead.

1. Download and unzip the official **Lumivara Online Windows x64** client (version 4.4.5 was used; the folder is called `Lumivara-Online-Windows-x64`).
2. Copy that whole folder to `<project>\runtime`, then in the copy:
   - Delete `resources\app.asar`.
   - Rename `Lumivara Online.exe` to `LumivaraClient.exe`.
   - Optionally delete `Lumivara Online.ico`, `version`, `อ่านก่อนใช้.txt`, `Start-*.cmd`, and every file in `locales\` except `en-US.pak` and `th.pak`. Keep `LICENSE` and `LICENSES.chromium.html`; they are required if `runtime/` is ever redistributed.
   - Create `resources\app\package.json`: `{ "name": "lumivara-multi-client", "main": "../../../client/main.cjs" }`
3. Copy `Lumivara Online.ico` from the download to `client\game.ico`.
4. Write `client/visibility-spoof.js`, `client/pip-bar.html`, `client/main.cjs`, `server.js`, `public/index.html`, `public/style.css`, `public/app.js`, `config.json`, `package.json` and `start.bat` following the spec above. Each file starts with a short Thai comment explaining its purpose. Create `Lumivara Launcher.lnk` with PowerShell: `$l=(New-Object -ComObject WScript.Shell).CreateShortcut('<project>\Lumivara Launcher.lnk'); $l.TargetPath='C:\Windows\System32\conhost.exe'; $l.Arguments='--headless node server.js'; $l.WorkingDirectory='<project>'; $l.IconLocation='<project>\client\game.ico,0'; $l.Save()`
5. Run `node server.js` and test with a scratch profile as described under "Running".

Step 2 only works because the official exe's Electron fuse **OnlyLoadAppFromAsar is disabled**; otherwise Electron would ignore `resources\app\`. A future client version might change this. To check, find the sentinel `dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX` in the exe: the next byte is the fuse version, the byte after is the fuse count, and then comes one ASCII character per fuse. In 4.4.5 they read `101100011`, where index 5 (OnlyLoadAppFromAsar) is `'0'`, meaning disabled. If it reads `'1'`, use the official Electron build of the same version (found in the `version` file) from npm or GitHub instead.

To read the official app code (for example when porting a new feature from a newer client version), extract `app.asar` with Node. The archive starts with a 16-byte header: `UInt32LE` at offset 4 is the header pickle size, and `UInt32LE` at offset 12 is the JSON length. The JSON at offset 16 is a tree of `files`, where each file has `offset` (a string) and `size`. File data starts at `8 + headerPickleSize + offset`. The relevant files are `client.cjs` (window logic), `controller.cjs`, `pip-layout.cjs` and `visibility-spoof.js`.
