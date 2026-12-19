# AFK (battery saver) และ OCR

> ย้ายมาจาก CLAUDE.md เดิม. ปุ่ม/route ฝั่ง server: ดู `docs/server.md`; capture ฝั่ง client: `docs/client.md`.

## Routes และ monitor
- `POST /autoafk/:n`, body `{on}`: adds the screen to or removes it from `CONFIG.autoAfk` (the Automation sidebar that had its 🔁 checkbox was removed at the user's request in 1.2.0, so there is no UI for it now: the monitor still runs for the screens already in `config.json` `autoAfk`; edit that list with the launcher stopped).
  - **Auto-AFK monitor:** `setInterval(autoAfkTick, 5000)` checks each `autoAfk` screen's `/state`.
  - When `loads` rises above `afkSeen[n]`, it schedules `runAfk` `AUTO_AFK_DELAY` (15 s) later, skipped if `saver` is already true. 8 s was too early: the click landed but the game wasn't ready.
  - Screens seen for the first time are only recorded, so restarting the launcher never disturbs screens being played. The exception is `afkJustLaunched`: `launchInstance` adds the screen there **and deletes `afkSeen[n]`**. A new window starts at `loads` 1 again, so without that deletion a restart that falls between two ticks would never count as a reload.
  - Results go to `autoAfkLast[n]`, which `/status` attaches as `autoAfkLast`; the page shows "AFK✗" with the reason in a tooltip.
- **`runAfk` (button method):** returns early (`already`) if `#battery-saver` is visible, because B does nothing on the saver screen. After clicking it polls `#battery-saver` for up to 10 s and retries the whole open-and-click once. It only reports success when the saver screen is really showing.

- `POST /afk/:n`: the "AFK" automation (`runAfk`), which opens the game's battery-saver screen. It returns `{ok, method: 'button'|'ocr', found, x, y, pressedB, conf?}`, or `{ok:false, error}`.
  - **Main method (`button`, about 1 s):** the button is real HTML, `<button id="bot-battery-saver">`, in the Bot Settings panel that B opens.
    1. Ask the screen for `GET /element?id=bot-battery-saver`. The button only counts if its text contains "battery", in case the ID is ever reused.
    2. If it's hidden (panel closed), press `b` and poll every 200 ms, for up to about 3 s, until it's visible.
    3. Click its centre. B is never pressed when the panel is already open, because B toggles the panel closed.
  - **Fallback (`ocr`, about 6–9 s):** used only when the page has no such button (for example if the developer renames the ID).
    1. OCR for `AFK_PHRASE` ("Battery saver screen"); if not found, press `b` and retry up to 3 times.
    2. On failure, `saveOcrDebug` writes `ocr-debug/screen<N>-last.png` (normal capture), `-last-white.png` (white-text capture) and `-last.txt` (the words each mode read). The folder is gitignored.
  - **Why the button method:** OCR proved fragile. It needed retuning for small windows and for the button's colour change, and it still failed on the user's small "Running"-state panel (2026-10-11), where neither mode read the button text.
- **OCR helpers:**
  - `TESSERACT` is `C:\Program Files\Tesseract-OCR\tesseract.exe` (or the x86 path, falling back to `tesseract` on PATH). The installer doesn't add it to PATH. The user has v5.5.3 with eng and tha.
  - `captureScreen(n, mode)` fetches the screen's `GET /capture[?mode=white]` PNG and its `X-Scale`.
  - `ocrWords(png)` pipes the PNG to `tesseract stdin stdout -l eng --psm 11 tsv` and parses the word boxes.
  - `findPhrase(words, phrase)` matches each phrase word case- and punctuation-insensitively, allowing one character error for words of 5+ letters. Each next word must be to the right on the same row (vertical overlap) within 3 word-heights. It returns the centre of the combined box.
  - `ocrFind` tries both `mode=white` and the normal image, starting with whichever found the phrase last time (`lastOcrMode`, initially white; it lives in launcher memory only). It converts the image-pixel centre to page pixels by dividing by `scale`.
  - **Game UI history:** originally the panel was "Auto Play · Bot Settings" with a dark navy "Battery saver screen" button lower right, readable only through `mode=white`. On 2026-10-11 the developer changed it to "Bot Settings" with a **blue** "☽ Battery saver screen" button under "Start Auto Play". The normal image reads that one (86–95%, including small 2×2 windows) and `mode=white` doesn't, hence `lastOcrMode`. The battery-saver screen itself looks unchanged. If AFK breaks after another UI update, capture test screen 10 after pressing B and compare both modes.
  - Measured on the Auto Play panel: the normal image does **not** find the white-on-dark button text in any page-segmentation mode; `mode=white` does (see Capture for the tuned values). When an automation fails, `ocr-debug/screenN-last.png` is the *normal* capture. To reproduce a failure, size test screen 10 like the failing window (for example `POST 4410/action/tile?i=0&n=4` for a 2×2 grid cell) and compare `GET /capture` with `GET /capture?mode=white` there.
