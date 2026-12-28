# Test helpers (manual testing in the browser)

These snippets support the manual checks in [manual-test-checklist.md](manual-test-checklist.md). Paste them into the browser's DevTools Console on a Logbook tab (type `allow pasting` first if the browser asks). They only read or change Logbook's own data in this browser.

## Move the saved timer into the past (skip ahead)

Paste into the Console of the tab running the timer. It shifts every time in the saved timer back by N minutes and reloads; on reload the app replays the timer at the current time (D-64, D-86). Works with saved timer formats 1 to 5, because it only shifts times.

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
| Stop at 15+ min (saved, no message) | Start focus | 16, then Stop |
| Stop under 15 min, with Undo | Start focus | none, press Stop |
| Auto-end after 60-min pause | Start, Pause | 61 |
| Break ends | Start a short break | 6 |
| Long break | Repeat "completed" 4 times | 26 each |

Notes: sessions created this way are real (they count in Today); delete the `logbook` database in DevTools to start clean (this deletes everything). Run it right after a button press, before pressing anything else. Keep shifts within today unless testing midnight rules. No chime or notification plays for a shifted end (the same as a timer that ended while the app was closed).

## Seed a year of made-up sessions (throwaway profile only)

For checking History and the tag pages with realistic data. Paste into the Console of a Logbook tab on a **throwaway browser profile** where Logbook has been opened at least once. It writes about 870 counted sessions over the last 400 days, in this device's time zone: one to five on most weekdays and fewer at weekends, every day of the last two weeks (so a current streak shows), mostly 25-minute Pomodoros completed, some 50-minute ones, some stopped early, a few auto-ended, some with a pause. Each session gets a random tag in use 70% of the time (add a few tags first), otherwise no tag. Task names repeat in the order of the list in the snippet: one in eight sessions has none (it shows as "Focus"), and one name is long enough to wrap. Nothing ends after now and nothing overlaps, and every record passes the session checks (D-127), so no console warning should follow. It then sends the same data-free notice a save sends, so every open Logbook tab updates without a reload (D-135).

Options, in the last line: `days` (how far back) and `today: false`, which leaves today empty so the streak shows as at risk. With `today: true`, today's sessions are written only up to now (they start between 8 and 11 a.m.), so early in the morning the streak is at risk too. The pattern is the same every run; the IDs start with `5eed5eed`, so the removal snippet below takes out these sessions and nothing else. It refuses to run twice (remove first to start over), and it never creates or upgrades the database.

```js
// Logbook test helper: write made-up focus sessions for the last N days. Throwaway profile only.
(async ({ days = 400, today = true } = {}) => {
  const req = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  const done = (tx) => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
  const open = indexedDB.open('logbook');
  open.onupgradeneeded = () => open.transaction.abort(); // never create or upgrade the database here
  const db = await req(open).catch(() => null);
  if (!db || !db.objectStoreNames.contains('tags')) { db?.close(); console.log('Open Logbook in this browser first.'); return; }
  const seeded = IDBKeyRange.bound('5eed5eed', '5eed5eee', false, true); // the IDs this snippet writes
  if (await req(db.transaction('sessions').objectStore('sessions').count(seeded)) > 0) {
    db.close(); console.log('Already seeded: run the removal snippet first.'); return;
  }
  const tags = (await req(db.transaction('tags').objectStore('tags').getAll())).filter((t) => !t.deleted).map((t) => t.id);
  const names = [ // '' is a session without a name
    'Write landing page copy', 'Reply to emails', 'Read chapter 4', '', 'Fix the pop-out window', 'Plan the week',
    'Go through the practice questions again, and write down why each wrong answer was wrong', 'Study for AZ-104',
  ];
  let seed = 104; // the same pattern every run
  const rand = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const pick = (n) => Math.floor(rand() * n);
  const pad = (n) => String(n).padStart(2, '0');
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const now = Date.now();
  const base = new Date();
  const records = [];
  for (let back = days - 1; back >= (today ? 0 : 1); back--) {
    const day = new Date(base.getFullYear(), base.getMonth(), base.getDate() - back);
    const weekend = day.getDay() === 0 || day.getDay() === 6;
    if (back > 13 && rand() > (weekend ? 0.45 : 0.8)) continue; // a day off (none in the last two weeks, so a streak shows)
    let at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 8 + pick(3), 15 * pick(4)).getTime();
    for (let n = 1 + pick(weekend ? 3 : 6); n > 0; n--) {
      const planned = rand() < 0.8 ? 25 : 50;
      const r = rand();
      const outcome = r < 0.85 ? 'completed' : r < 0.97 ? 'stopped_early' : 'auto_ended';
      const focused = outcome === 'completed' ? planned : 15 + pick(planned - 15); // minutes
      const split = rand() < 0.2 ? 1 + pick(focused - 1) : focused; // some sessions have a pause
      const start = new Date(at);
      const stretches = [];
      let t = at;
      (split < focused ? [split, focused - split] : [focused]).forEach((minutes, i) => {
        if (i > 0) t += (2 + pick(5)) * 60_000;
        stretches.push({ start: new Date(t).toISOString(), end: new Date(t + minutes * 60_000).toISOString() });
        t += minutes * 60_000;
      });
      const end = outcome === 'auto_ended' ? t + 60 * 60_000 : t; // auto-ended: paused for 60 minutes
      if (end > now) break; // nothing ends after now
      records.push({
        id: '5eed5eed' + crypto.randomUUID().slice(8),
        taskName: names[records.length % names.length],
        tagId: tags.length > 0 && rand() < 0.7 ? tags[pick(tags.length)] : null,
        startedAt: start.toISOString(),
        endedAt: new Date(end).toISOString(),
        localDate: `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`,
        timeZone: zone,
        utcOffsetMinutes: -start.getTimezoneOffset(),
        plannedMinutes: planned,
        focusedSeconds: focused * 60,
        stretches,
        outcome,
      });
      at = end + (5 + pick(25)) * 60_000; // a break before the next one
    }
  }
  const tx = db.transaction('sessions', 'readwrite');
  for (const record of records) tx.objectStore('sessions').put(record);
  await done(tx);
  db.close();
  new BroadcastChannel('logbook').postMessage({ type: 'session_saved' }); // open Logbook tabs read the sessions again
  console.log(`Wrote ${records.length} sessions over the last ${days} days${today ? '' : ', none today'}.`);
})({ days: 400, today: true });
```

## Remove the seeded sessions

Paste into the Console of a Logbook tab. It deletes only sessions whose ID starts with `5eed5eed`, says how many, and tells open Logbook tabs.

```js
// Logbook test helper: remove the sessions the seeding snippet wrote (IDs starting 5eed5eed).
(async () => {
  const req = (r) => new Promise((ok, fail) => { r.onsuccess = () => ok(r.result); r.onerror = () => fail(r.error); });
  const done = (tx) => new Promise((ok, fail) => { tx.oncomplete = ok; tx.onerror = tx.onabort = () => fail(tx.error); });
  const open = indexedDB.open('logbook');
  open.onupgradeneeded = () => open.transaction.abort(); // never create or upgrade the database here
  const db = await req(open).catch(() => null);
  if (!db) { console.log('No Logbook database in this browser.'); return; }
  const seeded = IDBKeyRange.bound('5eed5eed', '5eed5eee', false, true);
  const tx = db.transaction('sessions', 'readwrite');
  const count = await req(tx.objectStore('sessions').count(seeded));
  tx.objectStore('sessions').delete(seeded);
  await done(tx);
  db.close();
  new BroadcastChannel('logbook').postMessage({ type: 'session_saved' }); // open Logbook tabs read the sessions again
  console.log(`Removed ${count} seeded sessions.`);
})();
```

Checked on 2026-12-20 against `fake-indexeddb` and the app's own `checkSessionRecord`, in Toronto, Auckland and Kolkata time (both daylight saving changes inside the 400 days): 874 sessions, none failing a check, none overlapping, none ending after now; a second run refused; the removal left a real session in place; with no database, both snippets said so and created nothing. Checked again on 2026-12-22, with the task names: 862 to 867 sessions, none failing a check, none overlapping, none ending after now, and all removed again.

## Where things are in DevTools

- Edge and Chrome: Application > IndexedDB > `logbook`. Firefox: Storage > Indexed DB > origin > `logbook`.
- Database version 7 (since slice R6a). Stores: `sessions` (deleted ones kept with `deleted: true`), `meta`, `timer` (key `current`; format 5, with the tag at `state.tagId` and the task name at `state.taskName`), `presets` (Pomodoro's ID is `33388577-12b5-4dfb-988c-96b3f9950429`; `order` is the place in the list), `tags` (deleted ones kept with `deleted: true`), `settings` (one record per setting: Chime, Keyboard shortcuts) and `notes` (one living note per task name; an emptied one stays with empty text, and `copiedTo` is the session that has a copy of exactly this text).
- `await navigator.storage.persisted()` shows whether persistent storage was granted.

## Make a tab step aside (throwaway profile only)

Running `indexedDB.open('logbook', N)` in the Console of another tab on the same origin, with N one above the app's database version (so 8 while the app is at version 7), makes open Logbook tabs step aside as if a newer version had shipped: a tab without the timer says "Wellspent was updated in another tab", and the tab running the timer keeps it and says to reload, or to open a new tab once something there isn't saved (D-170). This permanently moves that profile's database to version N, which the app can't open: use a throwaway profile, or delete the `logbook` database afterwards.

## Make saving or loading fail (throwaway profile only)

For the trouble lines (spec 6.10). Paste into the Console of the tab you want to test. It only changes that tab, and a reload ends it.

```js
// Logbook test helper: make this tab's saves or reads fail.
window.fail = ((real) => (what) => {
  Object.assign(IDBObjectStore.prototype, real); // everything works again
  const broken = { saving: 'put', loading: 'getAll' }[what];
  if (broken) IDBObjectStore.prototype[broken] = () => { throw new DOMException('made up', 'UnknownError'); };
  return what ? `${what} fails until you run fail()` : 'works again';
})({ put: IDBObjectStore.prototype.put, getAll: IDBObjectStore.prototype.getAll });
```

| To see | Run |
|---|---|
| "Your sessions aren't being saved right now." | `fail('saving')`, then Start or Pause |
| "Your last session isn't saved yet. Keep this tab open." | `fail('saving')`, then finish a session of 15 minutes |
| "Your sessions can't be loaded right now." | `fail('loading')` in a tab without the timer, then finish a session in the one with it |
| "Presets can't be changed right now." | `fail('loading')` in a tab without the timer, then Use here, and open the presets |
| "Some settings can't be changed right now." | `fail('loading')`, then press a switch in Settings: it is saved, but can't be read back |
| Try again working | `fail()`, then press Try again |
| The browser clearing the database | `indexedDB.deleteDatabase('logbook')` in another tab (this deletes everything) |

## Log the pop-out's size

Paste into the main Logbook tab's Console with the pop-out open, then press its note icon several times without dragging the window, a second apart. It logs each resize Logbook asks for and the size the window really ends up at. It changes nothing, and closing the pop-out removes it. The sizes must repeat round after round; Chrome and Edge may land a pixel off each target, and the first round in a new window may leave the closed window a pixel off, once (D-121).

```js
// Logbook: log the pop-out's size each time its notes or presets open or close.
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
