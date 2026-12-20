# Discord webhook alerts (launcher 1.10.0)

> แยกจาก docs/qol.md. Events also fire as browser notifications (see qol.md).

- `CONFIG.discordWebhook` (config.json only, matches `DISCORD_RE` = `https://discord.com|discordapp.com/api/webhooks/<id>/<token>`; never returned by `GET /config`, never logged). `alertWatchTick` (every 5 s, only when set) reads `/status` and queues the same events as the page notifications (bot running→stopped unless paused, dead, recovering, dungeon failure about ticket/Silver, screen closed by itself — `expectClosed` is set by the quit route, `/quit-all` and `/restart`) plus the stuck-bot failure. `flushAlerts` (1 s) sends one message per batch, waits 3 s to group events, at most 1 message/10 s, and honours 429 `retry_after` (the batch is kept and retried). Content is only "[time] จอ "name": event". The ☰ → ตั้งค่า dialog has a password field, save / ทดสอบส่ง / ลบ URL. Tested against a fake localhost webhook (never the real Discord). Create a webhook in Discord: channel settings → Integrations → Webhooks → New Webhook → Copy Webhook URL.
- Routes: `POST /discord` body `{url}` (empty = delete), `POST /discord-test`; `GET /config` returns `discordSet` only.
- Rule: Discord is not the game server, but send nothing except the alert text (no paths, config or personal data). Test only against a fake localhost webhook until the user pastes their own URL.

## Choosing events (1.10.0)
- `CONFIG.notifyEvents = {discord: [keys], browser: [keys]}`, validated by `cleanKeys` in `loadConfig` (unknown keys dropped; missing = `NOTIFY_DEFAULT`). Keys/labels live in `NOTIFY_EVENTS` in server.js and reach the page as `notifyEventList` in `GET /config`. Saved with `POST /settings {notifyEvents}` (400 on an unknown key).
- Events: botStop, dead, recover, dgTicket, closed, botStuck, dgDone, dgFail, wbOk, wbFail, farmFail, botFixed. Default on for all except wbOk and botFixed (they fire often).
- Server side (`alertWatchTick`, from `/state`, `dungeonLast`, `worldBossLast`, `farmLast`, `botWatchLast`): dgDone/dgFail/dgTicket only from the final dungeon result (not while `dgRuns[n]` exists; dgDone = ok message starting "ลงดันครบ"); wbOk = message starting "เข้ามิติ"; wbFail/farmFail = `ok:false` results. `queueAlert(n, text, key)` drops events whose key is not in `notifyEvents.discord`.
- The bell in the page always logs everything; the browser column only decides sound + `Notification` (`notify(text, key)`).
