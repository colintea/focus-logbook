# Test helpers (manual testing in the browser)

These snippets support the manual checks in [manual-test-checklist.md](manual-test-checklist.md). Paste them into the browser's DevTools Console on a Logbook tab (type `allow pasting` first if the browser asks). They only read or change Logbook's own data in this browser.

## Move the saved timer into the past (skip ahead)

Paste into the Console of the tab running the timer. It shifts every time in the saved timer back by N minutes and reloads; on reload the app replays the timer at the current time (D-64, D-86). Works with saved timer formats 1 to 3, because it only shifts times.

```js
// Logbook test helper: move the saved timer N minutes into the past, then reload.
(async (minutes) => {
  const ms = minutes * 60_000;
  const back = (iso) => new Date(Date.parse(iso) - ms).toISOString();
  const req = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  const db = await req(indexedDB.open('logbook'));
  const rec = await req(db.transaction('timer').objectStore('timer').get('current'));
  if (!rec) { console.log('No saved timer: press Start first.'); db.close(); return; }
  const c = rec.state.timer.countdown;
  for (const k of ['startedAt', 'runningSince', 'pausedAt']) if (c[k]) c[k] = back(c[k]);
  if (c.stretches) c.stretches = c.stretches.map((s) => ({ start: back(s.start), end: back(s.end) }));
  rec.savedAt = back(rec.savedAt);
  await req(db.transaction('timer', 'readwrite').objectStore('timer').put(rec, 'current'));
  db.close();
  location.reload();
})(26);
```

| To test | First | Shift |
|---|---|---|
| Completed session, break offered | Start a 25-min focus | 26 |
| Stop at 15+ min (saved, no prompt) | Start focus | 16, then Stop |
| Discard prompt | Start focus | none, press Stop |
| Auto-end after 60-min pause | Start, Pause | 61 |
| Break ends | Start a short break | 6 |
| Long break | Repeat "completed" 4 times | 26 each |

Notes: sessions created this way are real (they count in Today); delete the `logbook` database in DevTools to start clean (this deletes everything). Run it right after a button press, before pressing anything else. Keep shifts within today unless testing midnight rules. No chime or notification plays for a shifted end (the same as a timer that ended while the app was closed).

## Where things are in DevTools

- Edge and Chrome: Application > IndexedDB > `logbook`. Firefox: Storage > Indexed DB > origin > `logbook`.
- Database version 5 (since slice 10a). Stores: `sessions`, `meta`, `timer` (key `current`; format 3, with the chosen tag at `state.tagId`), `presets` (Pomodoro's ID is `33388577-12b5-4dfb-988c-96b3f9950429`), `tags` (deleted ones kept with `deleted: true`) and `settings` (one record per setting: Chime, Keyboard shortcuts).
- `await navigator.storage.persisted()` shows whether persistent storage was granted.

## Make a tab step aside (throwaway profile only)

Running `indexedDB.open('logbook', N)` in the Console of another tab on the same origin, with N one above the app's database version (so 6 while the app is at version 5), makes open Logbook tabs step aside as if a newer version had shipped: they show "Not saving", and the tab running the timer keeps it. This permanently moves that profile's database to version N, which the app can't open: use a throwaway profile, or delete the `logbook` database afterwards.

## Log the pop-out's size

Paste into the main Logbook tab's Console with the pop-out open, then press Show more and Show less several times without dragging the window. It logs each resize Logbook asks for and the size the window really ends up at. It changes nothing, and closing the pop-out removes it. The sizes must repeat round after round; Chrome and Edge may land a pixel off each target, and the first round in a new window may leave the closed window a pixel off, once (D-121).

```js
// Logbook: log the pop-out's size at each Show more / Show less.
(() => {
  const w = documentPictureInPicture.window;
  if (!w) { console.log('Open the pop-out first.'); return; }
  const size = () => `inner ${w.innerWidth}×${w.innerHeight} · outer ${w.outerWidth}×${w.outerHeight}`;
  console.log(`start: ${size()} · pixel ratio ${w.devicePixelRatio}`);
  for (const name of ['resizeBy', 'resizeTo']) {
    const real = w[name].bind(w);
    w[name] = (x, y) => { console.log(`asked ${name}(${x}, ${y}) at ${size()}`); real(x, y); };
  }
  w.addEventListener('resize', () => console.log(`now: ${size()}`));
})();
```

Measured before the PR #18 fix (Chrome 159, Windows, pixel ratio 1.2): every `resizeBy` landed 1–2 px larger than asked in both directions; `resizeTo` to the same size landed on the same size every time.
