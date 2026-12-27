# Server (server.js): config, routes, launch, backup, versions

> เอกสารย้ายมาจาก CLAUDE.md เดิม (ข้อความเดิม). ภาพรวม/กฎหลักอยู่ใน `CLAUDE.md`.

### server.js (console + launcher)
- `CONFIG` is loaded from `config.json` and every field is validated, with a default when invalid: `{ exePath: 'runtime\\LumivaraClient.exe', instancesDir: '.', instanceCount: 10, titles: {}, autoStart: [], hiddenFps: 0 }`.
  - `titles` maps a screen number to its name (control characters stripped, at most 60 chars). A name equal to the default `Lumivara #N` is not stored.
  - `autoStart` is a sorted list of screen numbers.
  - `hiddenFps` is one of `[0, 20, 10, 5]`, where 0 means no limit.
  - `dataDirs` is an optional override that maps a screen number to its own data folder (absolute, or relative to `__dirname`), for example `{"6": "D:\\Lumivara\\SAP"}`. It is empty for this user. `instanceDir(n)` resolves it, falling back to `<instancesDir>\InstanceN`, and launch and backup both use it. There is no UI for it. If you edit `config.json` by hand, stop the launcher first: it keeps the config in memory and would overwrite the file.
  - Renaming a screen never renames its folder. The page only *shows* the mapping (title → 📁 `InstanceN`).
  - `order` is the row order: a list of screen numbers. `screenOrder()` normalises it by dropping inactive numbers and duplicates, then appending any missing active screens in ascending order. It is display order only; screen N keeps its folder, port and title. `/tile-all`, `/status` and the page's open-all follow it.
  - `removed` is the sorted list of screens hidden with a row's "ลบจอ" button. `isActive(n)` = `1 ≤ n ≤ instanceCount` and not in `removed`; every per-screen route, `/damage/:n`, `/status`, auto-start and auto-AFK accept only active screens. Screens are never renumbered (N is tied to `InstanceN` and port 4400+N, so shifting numbers would swap characters between rows).
  - Relative paths resolve against `__dirname`. Every change goes through `updateConfig(patch)`, which merges and saves.
  - Constants: `PORT = 4321`, `CONTROL_BASE_PORT = 4400` (screen N uses 4400+N), `MAX_INSTANCES = 50`.
- **Client code version:** `CLIENT_VERSION` in `server.js` must equal `CLIENT_VERSION` in `client/main.cjs`. **Bump both whenever you add or change a game-window command.** Running windows keep their old code until they are closed and reopened. `/state` includes `ver` (missing = 1, older than capture/click). The page shows a clickable "⟳ ปิด-เปิดใหม่" (close and reopen) `.update-btn` in the stats of any open screen whose `ver` is below `cfg.clientVersion`. Clicking it asks for confirmation, then posts `/restart/:n` (`restartInstance`): quit, poll `/state` until the screen is closed (up to about 10 s), wait 1 s for the process to release its profile, then launch again, in PiP if it was in PiP. While that runs, the row shows "⟳ กำลังปิด-เปิดใหม่…" (the page's `restarting` Set). `runAfk` rejects such screens with the `OUTDATED` message, and `captureScreen` maps a 404 to the same message.
- **Version display:** `LAUNCHER_VERSION` = `{version, build}`, read once at startup.
  - `version` comes from `package.json` (1.0.0 = the GitHub release v1.0.0; 1.1.0 = OCR/AFK, button method, restart and versioning; 1.2.0 = damage meter; 1.3.0 = damage side panel with kill stats, console redesign, per-row "ลบจอ"; 1.4.0 = income: EXP/hour and silver/minute; 1.5.0 = damage sources (combo blasts, cards), server-wide online count, numbers fit their cards; 1.5.1 = online count in the top bar, compact screen rows with a ⋮ menu; 1.6.0 = auto-join World Boss; 1.7.0 = farm spot: travel to a chosen map and point, then Auto Play there; 1.7.1 = farm spot map list read from the game; 1.8.0 = auto dungeons; 1.8.1 = dungeon runs left today, farm leaves event maps alone; 1.9.0 = per-screen pause + browser notifications; 1.10.0 = auto-fix stuck bot + Discord webhook alerts; 1.9.0 = per-screen "หยุด auto" pause + browser notifications).
  - `build` = `git rev-parse --short HEAD`, plus `+modified` when `git status --porcelain` isn't empty (empty if git is unavailable).
  - `configView()` returns it as `launcher`. The page header (`#appVersion`) shows "Launcher v… · build … · client v<CLIENT_VERSION>", and each open row shows its screen's `v<ver>` in `.ver` right of the name, orange (`.old`) when below `clientVersion`.
  - Bump `package.json` `version` for user-visible launcher changes.
  - **Game window title bar** (client v5+): `windowTitle()` = "<screen name> — Launcher <launcher-version> · client v<CLIENT_VERSION>", for example "Main — Launcher v1.1.0 · build a7de5d4 · client v5". The launcher passes its own string as `--lv-launcher-version=v<version> · build <build>`. The client part is the window's own code version, so it is always accurate. It is used for the normal window, PiP and renames; the PiP drag bar shows only the name.
- **It keeps no process state.** `/status` sends `GET /state` to every screen's control port (800 ms timeout); a screen that doesn't answer is closed (`null`). Because of this, restarting the launcher doesn't lose track of open screens.
- **Launch** spawns `exePath` detached, with `stdio: 'ignore'` and `cwd` set to the exe's folder. Arguments: `--user-data-dir=<instancesDir>\InstanceN --lv-instance=N --lv-control-port=4400+N --lv-launcher-port=4321 --lv-title=<titles[N] or "Lumivara #N"> --lv-hidden-fps=<hiddenFps>`, plus `--lv-pip` when "เปิดเป็น PiP" is ticked. It refuses while that screen is being backed up.
- **Startup:** `listen` → open the browser → `autoStartScreens()`, which launches the `autoStart` screens that aren't already open, 1 s apart. On `EADDRINUSE` (the launcher is already running), it opens the browser at the existing launcher and exits.
- **Backup** (`/backup/:n`): only works while the screen is closed (`/state` doesn't answer). It runs `fs.promises.cp` from `instanceDir(n)` to `backups/<folder basename>-YYYYMMDD-HHMMSS` with `errorOnExist`, skipping folders whose lowercase basename is in `CACHE_DIRS` (cache, code cache, gpucache, dawn*, grshadercache, shadercache, gpupersistentcache, scriptcache). A profile is about 140 MB but the backup is about 1 MB. Nothing is ever deleted, and there is no restore button on purpose.
- Routes (all POSTs read a JSON body; errors return `{ok:false,error}`):
  - `GET /`, `/app.js`, `/style.css`, `/favicon.png`, `/logo.png`: static files (query string ignored for the lookup) from `public/`, served only through the `STATIC_FILES` whitelist (no path traversal, `Cache-Control: no-cache`). These are the only routes that don't need the `X-Lumivara` header.
  - `GET /config`: `configView()` returns `CONFIG` plus `dirs` (each screen's data folder relative to `__dirname`), `maxInstances` and `fpsChoices`. The page builds itself from this.
  - `GET /status`
  - `GET /displays`: asks the first open screen for its `/displays`.
  - `GET /damage/:n[?since=<seq>]`: forwards to the screen's `GET /damage` (needs client v8, otherwise the `OUTDATED` message). See **Damage meter**.
  - `POST /launch/:n`, body `{pip}`
  - `POST /title/:n`, body `{title}`: saves the name and forwards `title?t=` to the screen if it is open. Returns `{ok, title}`.
  - `POST /restart/:n`: close the screen and open it again (see Client code version). Fails if the screen isn't open. The page's "⟳ อัปเดตจอที่เก่า (N)" button (`#updateAll`, shown only when a screen is outdated, `restartOutdated()`) calls it for every outdated screen, one at a time in row order.
  - **Hidden FPS measurements** (screen 10, Windows process CPU time, 20–30 s): hidden with no cap about 34–48% of one core; 10 FPS about 12–25%; 5 FPS no better than 10; the saver screen alone about 45% (the game still runs underneath). The user's global setting is still "no limit", and the recommendation is 10. Changing the global setting pushes it to every screen, so leave that to the user.
  - `POST /autostart/:n`, body `{on}`
  - `POST /key/:n`, body `{key}`: presses one key in that screen's game page. The server checks `key` against `^([a-z0-9]|Space|Enter|Escape|Tab|Arrow(Up|Down|Left|Right))$` (case-insensitive), then forwards `key?k=`. Returns the screen's `{ok, state}`, or `{ok:false}` if the screen is closed. There is deliberately no route that runs arbitrary JavaScript.
  - `POST /backup/:n`
  - `POST /instance/:n/:action`: forwards to the screen's `/action/:action`. Allowed actions: `pip fullscreen refresh mute focus hide show toggleHide quit`.
  - `POST /toggle-all`: hides every open screen if any is visible, otherwise shows them all.
  - `POST /mute-all`: mutes every open screen if any is unmuted, otherwise unmutes them all (via `muteSet?on=`).
  - `POST /tile-all`, body `{display}`: sends each open, non-hidden screen (sorted by number) `tile?i=&n=&d=`.
  - `POST /quit-all`
  - `POST /add-screen`: brings back the smallest number in `removed` if any, otherwise increments `instanceCount`. Returns `{ok, n}`; the page appends that row at the bottom.
  - `POST /remove/:n` (the row's "ลบจอ" button, after a `confirm()` that says the data folder is kept): refuses while the screen is open or being backed up, or if it is the last active screen. Adds n to `removed` and drops it from `order`, `autoStart` and `autoAfk`. It only hides the row: the data folder, title and backups are untouched (Hard rule). The old "− ลดจอ" button and `/remove-screen` were removed at the user's request (they could only drop the highest number).
  - `POST /order`, body `{order}`: must be a permutation of the active screens, otherwise 400.
  - `POST /config`, body `{exePath, instancesDir}`
  - `POST /settings`, body `{hiddenFps}` and/or `{botWatchMin}` (0/3/5/10/15): `hiddenFps` is saved and pushed as `fps?v=` to every open screen; `botWatchMin` see docs/qol.md.
  - `POST /discord` body `{url}` (empty = delete; must match `DISCORD_RE`) and `POST /discord-test`: Discord webhook, see docs/discord.md. `GET /config` never returns the URL, only `discordSet`.
  - `POST /shutdown`

**Escape in the game (2026-12-23):** Escape closes the topmost open window, and with none open it toggles the game's Settings window. Many windows close themselves (the dungeon window closes the moment enter is clicked), so never send Escape blindly: use `escWindow(n, id)`, which presses it only while that window is visible.
