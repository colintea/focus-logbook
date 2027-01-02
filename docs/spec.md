# Wellspent — Specification

**App name:** Wellspent ("Time well spent.") · **Repo:** `focus-logbook` (public, GitHub) [D-38, D-146]
**Version:** 1.88
**Last updated:** 2027-01-02
**Status:** Phases 0, 1 and 2 complete (2026-12-08, 2026-12-19 and 2026-12-20), and the redesign is built (slices R1 to R17), and the README shows it (D-192). My own times from TickTick come next (D-200), then phase 3; phase status is tracked in section 13.
**Design:** `design/` in the repo: `wellspent-design-handoff.md` (called "the handoff" here), a working prototype and pictures of every screen. The same screens to click through: https://claude.ai/artifact/9GcZgvhuqmdRLCGAvpJvSp#page-final. The old canvas (https://claude.ai/artifact/LbW87gJySFaDAB9cd7ejDw) is kept as history.

**What decides what** [D-145]:
- **The handoff** decides what's on screen and how it behaves: layout, colors, sizes, motion and words. This spec doesn't repeat those; it names the handoff's section, like [handoff 4.3].
- **This spec** decides what you can't see: how time is kept, which sessions count, streaks, saving, sync, security, accessibility and tests.
- **The changes agreed while building** the design are written into the handoff, each with its decision number. The prototype and the pictures were redrawn on 2026-12-28, with D-191 and D-193 to D-195. They aren't redrawn for D-196 to D-199. Where one of them still differs from the handoff's text at a decision number, the text is right. [D-190]
- **The page at `/` is called Focus** [D-193]. In this spec, "Focus" alone can also be the kind of session, so the page is "the Focus page" wherever it could be read both ways. "Today" always means the day.
- If neither covers something, ask. Don't fill the gap.

Any change to a rule here must be recorded in the decisions log (decision numbers in brackets, e.g. [D-07]). A copy lives in the repo as `docs/spec.md` so Claude Code can read it; keep both in sync. **New decision numbers are assigned in the project copy first**, then copied into the repo, so the two never reuse a number.

---

## 1. Purpose

### 1.1 Product goal
A multi-user focus tracker. The Pomodoro timer is the main way to record focus sessions; **knowing where your focus time went is the heart of the app**: what you worked on, how much (today, this week, the last 7 days, this year, a grid of half a year at a time) and how steadily (streaks). Feature reference: TickTick's focus feature. Design reference: Things 3 principles (calm, uncluttered, strong keyboard shortcuts), with our own icons, palette and layout.

### 1.2 Portfolio goal
The app is a vehicle for demonstrating cloud administration, IAM and IT operations skills. How it is deployed, secured, monitored and operated is as important as its features. Every infrastructure and identity decision must be explainable in an interview.

---

## 2. Users and access

| Rule | Detail | Ref |
|---|---|---|
| Sign-up policy | Open self-service sign-up, with guardrails | D-03 |
| Email verification | Required during sign-up (External ID email + password flow) | D-03 |
| Account cap | Maximum **100** app accounts, enforced by the API. Configurable value. | D-03, D-06 |
| Over the cap | The identity account may exist, but the API refuses to create an app profile and the app shows "Wellspent is full right now" with Sign out. Signing out there doesn't clear the device, because its sessions were never added to an account. Raising the cap lets them in. | D-03, D-18, D-166 |
| Sign-in method | Email + password only (Microsoft Entra External ID, external tenant) | D-04 |
| Sign-in pages | Microsoft's own, which can carry our logo, background and text. The external tenant's name and sign-in domain say Wellspent, because people see both; the domain can't be changed after the tenant is created. | D-141, D-146 |
| MFA | **Step-up only**: an email one-time code is required before sensitive actions (delete account, export data, change email). Implemented with Conditional Access **authentication context**. Normal sign-in is password only. | D-05 |
| Step-up enforcement | The **API** checks that the access token carries the required authentication context claim before performing a sensitive action. The front end alone is never trusted. | D-05 |
| Anonymous use | Not supported. An account is required to use the timer. (Phases 1 and 2 and the redesign run locally without accounts; accounts arrive in phase 3.) At the first sign-in on a device that already has saved sessions, the app asks once whether to add them to the account or delete them from the device. Deleting them asks once more, because there's no other copy. | D-25, D-142, D-166 |
| Sign-in ran out | The timer keeps working, and a quiet line asks the person to sign in again to keep syncing. | D-166 |
| Recruiter / demo access | Recruiters sign up like any other user. No shared demo credentials, no demo mode in v1. README shows screenshots of a populated account. | D-23 |
| Admin accounts | Admin identities (Azure subscription and external tenant) require strong MFA; a break-glass account is set up. Details in phase 4. | — |

The account screens are drawn in handoff 4.16 and built in phase 3.

---

## 3. Focus sessions (core rules)

### 3.1 Definitions
- **Focus session:** one run of the focus timer, from start to end, possibly including pauses.
- **Focused time:** time the timer was actually running. Paused time is excluded. Summed across all pause/resume cycles in a session.
- **Counted session:** a session whose focused time is **at least 15 minutes** when it ends. Only counted sessions are saved. Shorter sessions are discarded and appear nowhere. [D-07]

### 3.2 Session lifecycle
```
idle → running ⇄ paused → ended
```
A session ends in one of three ways (stored as its `outcome`):
1. **completed:** the countdown reaches zero.
2. **stopped_early:** the user stops it.
3. **auto_ended:** it has been paused for **60 minutes**. [D-13]

On end: if focused time ≥ 15 min, save it; otherwise discard.

- **Stopping before 15 minutes** resets the timer at once and offers Undo (3.8), which brings the session back, paused where it was. The paused timer waits in memory only: a reload, another tab taking over, starting a new session, or an hour on pause (3.8) ends the chance. [D-149, D-174]
- **Running stretches:** a session is recorded as one or more running stretches (start and end in UTC), split by pauses. Focused time is the sum of the stretches. [D-63]
- **What is saved with it:** the task name and tag on the card when the session ends, and its note (3.7). A session, its note and the timer record are saved together or not at all. [D-09, D-86, D-147]
- **End time:** `completed` ends when the countdown actually reached zero, even if the device was asleep or the tab in the background at that moment; `stopped_early` ends when Stop was pressed; `auto_ended` ends when the 60-minute pause ran out. [D-64]
- **Reload or close mid-session:** the in-progress timer (focus or break) is kept in the browser and resumes when the app is reopened on that device. If it finished or auto-ended while the app was closed, it is recorded at the real moment (see End time). No chime or notification can play while the app is closed. [D-66]
  - **Restored:** a running or paused timer, an offered break, the session dots, the preset in use, the task name, tag and note on the card, and a one-off length once its timer has started. A name that still waits to be looked up (3.7) keeps waiting, and a break still knows which session it follows. [D-86, D-93, D-104, D-178]
  - **Not restored:** what was open (notes, presets, a menu, distraction-free), a one-off length set before Start, a new preset nobody touched, and Undo. [D-86, D-149, D-177, D-188]
  - An offered break that wasn't started is dropped if the local date has changed since the timer was last saved (normally when the break was offered; changing the break's length or Use here saves it again). [D-86]
  - The saved timer is checked before use. If it fails a check, it's deleted. If it can't be read at all, it isn't written over: nothing on the card is saved until the first Start, which reads it once more. If that works, its session ends at that Start and is saved if it had 15 minutes; if not, the new timer replaces it. Either way a fresh timer starts and the Focus page says "Couldn't restore your last timer." until the next Start. Saved sessions are unaffected. [D-87, D-162, D-176]
  - The card shows a timer only after the saved one has been read. If a database upgrade is waiting on an older tab, the card says "Close other Wellspent tabs to finish updating". [D-88, D-163] Known limitation: with several tabs waiting, only the first one says so, because the browser tells only that one. The others say "Loading your sessions", or offer Use here, and still carry on by themselves. [D-176]
- **One tab runs the timer** [D-81, D-163]: with the app open in several tabs on one device, only one tab runs the timer. In the others, a message takes the timer's place on the card, the pop-out and distraction-free buttons are hidden and the keys do nothing; everything else on the page works. [handoff 4.15]
  - **Use here** gives the timer to the tab where it was pressed. When the tab in charge closes, a waiting tab takes over. The lock is never taken by force: if the tab in charge doesn't answer within about 3 seconds, the card asks you to close it.
  - If the tab in charge can't save its timer at Use here (for example, it stepped aside for a newer database version), it sends the timer, any sessions and presets it couldn't save, and every unsaved name, note and other edit, what was written in a break included, in the hand-over message instead. The tab taking over checks them before use. With nothing unsaved it sends nothing, and the tab taking over reads the saved timer. [D-89, D-93, D-172]
  - **A tab that never read the saved timer** (its database couldn't be opened, the browser had already closed it, or the read failed and nothing could be saved since) doesn't put its own over it. If no session was started there, the saved timer is used. If one was, it carries on, and the saved one ends at the moment the new one started, saved if it had 15 minutes. The same goes for Try again when the database opens after all. [D-172] The card then moves as it is in that tab: its dots, preset and tag, not the saved ones. Its stand-in Pomodoro is never sent, so it can't replace the saved one. [D-173] In every other case Try again leaves the card alone, a one-off length and Undo included. [D-176]
  - A tab that is **out of date** (it stepped aside for a newer database version, or its database is newer than it can open) never takes the timer: it stops waiting, hides Use here and offers **Reload tab**. Use here requests carry the asking tab's database version, and the tab running the timer refuses to hand over to an older version. [D-95] One exception: a tab that was just handed a timer when it finds out keeps it until Use here, because that timer is stored nowhere else. [D-172]
  - **The tab running the timer goes out of date:** it keeps the timer until Use here is pressed in another tab, and one line says what to do. [handoff 4.15; D-170]
    - **Nothing there is waiting to be saved:** Reload tab. The timer carries on from its saved record, in this tab or in one that was waiting for it.
    - **Something couldn't be saved** (a start, pause, resume, stop or skip, a finished session, or a change to a name, note or preset): Open a new tab, where Use here takes the timer and everything unsaved. Until then, closing or reloading this tab asks first, with the browser's own message. The browser asks only if you've clicked or typed in the tab since it loaded; without that, the only thing that can be unsaved is a run that ended by itself, and the next tab records it at its real moment from the saved timer.
    - Changes to names, notes and presets, and to the sessions finished there since, are kept in memory for Use here instead of going back (6.10).
    - A one-off length set before Start doesn't count as unsaved, because neither a reload nor Use here keeps it. The same goes for a new preset nobody touched. [D-177] If the browser closed or cleared the database, the timer does count as unsaved. [D-172]
  - Where the browser has no tab lock (plain HTTP during development), or refuses it when the tab first asks (all site data blocked), tabs aren't coordinated, and the timer works. A refusal that comes later changes nothing, because another tab may have the timer. [D-88]
- **What comes next:** after a counted session that was completed or stopped early, the app offers the next break (short or long, started manually). After a counted session that was **auto-ended**, no break is offered: the 60-minute pause counts as the break that was due, and a fresh focus timer starts. After a discarded session, it goes straight back to a focus timer that hasn't started. If you stopped a session with a one-off length, that length stays (6.1). [D-61, D-65, D-177]

### 3.3 Timer bounds and validation
| Value | Allowed range | Ref |
|---|---|---|
| Focus length | **15–180 minutes** (every completed focus timer therefore counts) | D-14 |
| Short break | **1–30 minutes** | D-30, D-35 |
| Long break | **5–60 minutes** | D-30, D-35 |
| Long break after | **2–8 focus sessions** | D-30, D-35 |

- A session can never run past its planned length (countdown only), so a forgotten timer can't create a runaway session.
- Breaks are **not** focus time and are **not stored**. [D-07]
- Breaks start **manually** (no auto-start). A break can be ended early with **Skip break**. [D-30]
- A break can be paused; a break paused for 60 minutes simply ends. Breaks are never stored. [D-64]
- The remaining time is calculated from timestamps (start time, pause durations), not by counting ticks, so it stays accurate in background tabs where browsers throttle timers.

### 3.4 Long-break cycle
- The session dots count **counted sessions** (≥ 15 minutes focused, whatever the outcome: completed, stopped early or auto-ended). Discarded sessions don't count. [D-60]
- When the count reaches the preset's "long break after N sessions", the next break is a long break; otherwise it is a short break.
- **Skipping a short break** keeps the count. **Taking or skipping the long break** resets it to zero. [D-30, D-62]
- An auto-ended counted session fills a dot, and its 60-minute pause counts as the break that was due: if that was the long break, the count resets to zero. [D-65]
- The count also resets when the device's **local date changes**: each day starts with empty dots. A session that crosses midnight counts toward the day it started (D-11), so it fills a dot on that day. [D-62]

### 3.5 Changing a finished session [D-148]
- **What can never change:** its times, length, local date, time zone, running stretches and outcome. There is no adding sessions by hand. [D-08] One exception, for my own data only and outside the app: my focus times from TickTick come in once, by a script, through the same checks as every session. [D-200]
- **What can change, at any time:** its task name, its tag and its note. It can also be deleted. How: handoff 4.5.
- **Each change is for that one session.** A name that is emptied goes back to the old one. A new name counts when you finish typing it, a note as you type. [D-179]
- **Known limitation, accepted:** closing the tab in the middle of a new name loses that name, and so can a reload if the page comes back very fast. The session keeps the old one. The note isn't affected, because it's saved as you type. [D-190]
- **Saved together:** a changed session and what the change does to its task's living note, or neither. The rules below go by what is stored at that moment. A tab without the timer reads the name on the card from the saved timer. [D-179]
- **Renaming and the living note (3.7):** if no other session has the old name and it isn't on the card, the living note moves to the new name. It never replaces the note of a task that already has one.
- **Deleting** marks the session as deleted. It is hidden and counts nowhere: totals, bars, the grid, streaks and tags all follow. The dots on the card don't change. Deleting a task's last session deletes its living note too, unless that task is on the card. Undo (3.8) brings back both.
- **Other tabs:** editing, deleting or undoing sends the same data-free `session_saved` message as saving, so every tab reads the sessions again. [D-135]
- Deleting the whole account is the other way session data is removed (8.2).

### 3.6 Tags [D-09, D-42, D-100 to D-104, D-154]
- Optional, **one tag per session**, chosen before or during it, and changeable afterwards (3.5). A session is saved with the tag on the card when it ends, so all of its focused time counts toward that tag, even if the tag was changed partway through. [D-09, D-100]
- **The tag on the card carries over** to every following focus session (after a break, Stop, a discarded session, an auto-end, a reload or Use here, and on a new day). It changes when you pick another tag or "No tag", enter the name of an earlier task (3.7), use Start a session on a tag's page or Work on this again, or delete the tag. It is remembered per device, in the in-progress timer record, and doesn't sync. [D-100, D-104, D-147]
- Tags are added in the sidebar or from the list on the card and in an open session, and renamed and deleted on the tag's own page. [D-154]
- **Limits:** up to **30 tags**; names 1–24 characters (spaces at the ends are removed), unique per user ignoring upper and lower case, compared by the one name function (`names.ts`: Unicode NFC, ignoring case, accents count). Changing only the letter case of a tag's own name is allowed. **No tag colors in v1.** Tags are listed A–Z, ignoring case, numbers in order. Tags read from storage are checked before use; one that fails stays stored but hidden, with a console warning that never prints it. [D-42, D-102]
- **Unused for a month:** a tag with no session in the last 30 days, and not changed in the last 30 days either, moves under "Show more" in the sidebar. So a new tag stays in view for its first 30 days, even when its only session is an old one, and so does one you've just renamed. A session dated after today counts as a recent one. It goes by local dates: 30 days ago still counts, 31 doesn't. The tag on the card never tucks away, in the tab that has the timer. This is worked out, not stored. [D-154, D-169, D-171, D-184, D-186]
- **Renaming:** a new name counts when you finish it (Enter, or leaving the field), so the sidebar doesn't sort itself again at every letter. Esc puts the old one back. [D-186]
- **Deleting a tag** happens at once, with Undo (3.8). It is kept with a deleted flag (a tombstone), hidden and not counted, so the deletion can sync; its name is free again. Its sessions keep the tag ID, and everything that reads sessions treats a deleted or unknown tag as no tag. If the tag is on the card, it is dropped at once, even during a session. Undo clears the flag, so its sessions have the tag again, and puts it back on the card if nothing else was picked since, "No tag" included. That works from any tab. If its name was taken meanwhile, it comes back with a number, like "Reading 2". With 30 other tags it stays deleted, and the message is "You can have up to 30 tags." [D-102, D-103, D-152, D-186]
- **Changes from several tabs:** the limit and the unique name are checked inside the database transaction that saves the change (Undo included), so two tabs can't get past them; the other tabs are told and refresh their tags. [D-103]
- Breaks have no tag.

### 3.7 Task names and notes [D-147]
- **Task name:** optional, plain text, up to **120** characters. It stays on the card for the next session, through a reload and overnight. A session without a name shows as "Focus".
- **The name counts as you type it:** it's saved letter by letter, without the spaces at its ends, and a session that ends is saved with the name as it is at that moment. Only the matching below waits until you finish. [D-174]
- **In the name on the card,** Enter keeps it and Esc puts back the one from before you went into the field. Both move focus to the main button. [D-174]
- **Note:** optional, plain text, up to **5,000** characters, saved as you type. Lengths are counted in Unicode characters (code points), like tag names.
- **At the limit,** what you type or paste isn't taken, or only as much of it as fits. The end of the text is never cut off to make room. The same goes for every name: a task's, a tag's and a preset's. [D-178, D-190]
- **One living note per task name.** Names are compared as tag names are (3.6). Picking the task up again, on any day, starts with its latest note. A task that never had a living note, because its sessions were renamed to it, starts with the note of its newest session that has one. [D-178]
- **Matching happens when you finish typing the name** (Enter, leaving the field, or Start), never letter by letter, and only if it's another name than before. Another window coming to the front counts as leaving the field, and so does a reload in the middle of a name. [D-178] If an earlier task has that name, its last tag and its note come onto the card. If its last session had no tag, or one that's deleted, the tag on the card stays. A tag that comes back this way is read out, like a pick. [D-174] A note is never replaced or dropped by a change of name.
- **When the name changes,** the note on the card stays with the old name if that task has finished sessions, one that still waits to be saved included. If it has none, or the note was written without a name, it comes along to the new name, under the note that task already has. [D-147, D-178] Work on this again (3.5) is different: the note on the card always stays where it was, and the card gets that session's own tag, or none. [D-179] So is Start a session on a tag's page: it empties the name, and the note stays with its task. [D-186]
- **In a tab that can't read its sessions,** nothing is looked up: the name stays as typed, and the tag and the note on the card don't change. The lookup above, and the living note's rules in 3.5, run once the timer is in a tab that can read them, or once this one can. [D-172] That a name is waiting, and what was written meanwhile, is saved and handed over with the timer. A tab that couldn't read the notes never replaces or empties a stored one: its text is added to it. [D-178] Known limitation: when only the notes can't be read, nothing on screen says so, and the card shows no note until they can. What you type meanwhile is kept. Sessions and notes are in one database, so this should be very rare. [D-178]
- **Two notes for one task are both kept:** if something was written in the note after the name was entered, and the task already has another note, the earlier one comes first, then an empty line, then the new one. The same goes for a note changed in two tabs. A handed-over note replaces the stored one only if the stored one is still the version that tab started from. [D-172] If one of the two already holds all of the other, only the longer one stays. Together they can be over 5,000 characters: both are kept in full, and nothing can be added until the note is under 5,000 again. The stored limit, for living notes and sessions alike, is 100,000. [D-178]
- **An emptied or deleted living note** is kept as a record with empty text and counts as no note everywhere, so phase 3 can sync the change. [D-173]
- **Each finished session keeps its own copy** of the note as it is when the session ends, changed or not. With nothing in the note, the session has none. [D-196] Two exceptions: if another name is still being typed when the session ends, it gets none, because it isn't known yet whose note it is; and while a name waits to be looked up, it gets only what was written since. [D-172, D-196] The living note remembers which session got its last copy, and forgets it when its text changes. That is how the app knows, also after a reload, which session gets what you write in its break, and when a note without a name can be emptied. [D-178] Sessions from before D-196 had a copy only if the note had changed, and they aren't filled in.
- **Writing during the break** changes the task's note, and goes to the session that just ended, also when that one still waits to be saved. The session takes it only if it isn't deleted, still has that name, and its own note wasn't changed elsewhere meanwhile. [D-178]
- **No task name:** the session saves its note like any other. Once that note is saved with a session and the break is over, the next session without a name starts with an empty note. If the session was too short to save, the note stays on the card. [D-169] If you're typing in it when the break ends, it stays and still goes to that session until you leave it. It's emptied only once that session has exactly this text. [D-178]
- **Editing a note in a finished session** changes that session's copy. If it's the task's newest session and the living note still matched it, the living note changes too. The same goes for a session without a name while its break is on.
- Names and notes are shown as plain text, never as HTML, and never appear in logs, error reports, console warnings or notifications. [D-113, D-167, D-169]

### 3.8 Undo [D-149, D-152]
- **Offered after:** deleting a session, a tag or a preset; stopping before 15 minutes; and moving a session off a tag's page.
- **How long:** the message shows for 7 seconds. The countdown pauses while the pointer or keyboard focus is on it. Ctrl+Z (Cmd+Z) also works after the message has gone, until your next change (an edit, another deletion, or starting a session) or a reload. Changing a setting or the theme doesn't count as one. [D-187] In a text field, Ctrl+Z stays the field's own undo, and never changes another field: in Chrome, the browser's own undo would go on into the field you were in before. [D-178] Anywhere else it's only ever this Undo: the browser's own undo never runs there, also when there's nothing to undo [D-174]. The same goes for "Not saved" and Undo in the pop-out.
- **How long, after an early stop:** it also ends once the session has been paused for an hour, counted from the stop, or from the pause if it was already paused. An hour on pause ends any session (3.2), and one under 15 minutes isn't saved. [D-174]
- **What it does:** puts back only that one thing. Anything changed since then stays. A preset goes back to the same place, and in use if it was, unless another one was picked or a session has started since. If its name was taken meanwhile, it comes back with a number, like "Short 2". It works on every page and stays there. After a stop, Undo does nothing once a new session has started. [D-177]
- **After an early stop,** Undo works on every page and stays there too. The session is back, paused, and the sidebar shows its clock. [D-190]
- **Read out:** "Undone", whenever something came back, in the window where Undo was used. Often focus doesn't move, and then nothing else would say it. [D-190]
- **After deleting a session,** Undo works on every page and stays there. If it can't be saved, the message says "Couldn't save that. Try again." and keeps its Undo. [D-179] The same goes for a session that moved off a tag's page. [D-186]
- **After deleting a tag,** which takes you to the Focus page, Undo opens the tag's page again if you're still there. From any other page you stay where you are. If it can't be saved, it can be tried again, as for a session. [D-186]
- **In distraction-free** Undo stays there and brings back the same things. The page behind it stays the one you came from. [D-188]
- **In the pop-out** the button and Ctrl+Z are the same Undo, whatever it brings back, and the main window stays on its page. [D-189]
- **One at a time:** a new message replaces the last one, and adding a preset or tag clears it.
- **Not undoable, so they ask first:** deleting an account, and deleting a device's sessions at the first sign-in.

---

## 4. Days, time zones and streaks

| Rule | Detail | Ref |
|---|---|---|
| Timestamps | All timestamps stored in **UTC** | D-10 |
| A session's day | The **local date on the device when the session started**, stored with the session alongside the device's IANA time zone (e.g. `America/New_York`) and UTC offset at that moment. History never shifts when the user travels or changes time zone. | D-10 |
| Midnight crossing | A session that crosses midnight counts entirely toward the day it **started**, so it is listed under Yesterday even if it ends today. | D-11 |
| Day start | Midnight local time. Today's list starts empty then. | — |
| Week | **Sunday to Saturday.** "This week" and the grid's columns start on Sunday. | D-31 |
| Streak day | A day with **at least one counted session** (i.e. ≥ 15 minutes focused) that hasn't been deleted. | D-12, D-148 |
| Current streak | Number of consecutive local dates that are streak days, counted back from the latest one if that is today or yesterday (judged by the device's **current** local date). If the last streak day is yesterday, the streak is alive but "at risk". If older, the streak is 0. A streak day dated 1 or 2 days after today (a session saved before flying west) counts as today; one dated further ahead (a wrong clock) doesn't count toward the current streak. | D-12, D-127 |
| Showing the streak | From **2 days** up. While it is at risk, the Focus page says "3 days in a row. Focus today to keep it going." History has the reminder after its sentence: "50m this week, and 3 days in a row. Focus today to keep it going." The reminder goes away when a session dated today is saved, not while one is running. A tag's page never has it. | D-159, D-182, D-184 |
| Longest streak | The longest run of consecutive streak days ever, each on its own date; never shorter than the current streak. | D-127 |
| A tag's streak | On a tag's page, a streak day is a day with at least one counted session with that tag. Everywhere else, all sessions count. The rules above are the same: a streak up to yesterday stays in the tag's sentence, "25m this week, and 3 days in a row. 23h 20m in all.", until the day is over, and shows from 2 days up. There's no reminder, because you may already have focused today on something else. | D-125, D-154, D-184 |
| Known limitation | Flying west across the international date line can skip a calendar date locally and break a streak. Documented, not handled in v1 (a streak freeze on the later list would cover it). | — |

---

## 5. History and totals

What each page shows, in what order and in which words: handoff 4.5 to 4.7. This section is how the numbers are worked out.

- **Where numbers show:** today's total in the Focus page's header ("1h 55m today") and the sidebar (blank at zero, and hidden while sessions can't be read) and each tag's time today in the sidebar [D-82, D-159]; this week, the streak, the last 7 days, the grid, the year's line and every session by day in History [D-153]; this week, the streak, the total ever and the last 7 days on a tag's page [D-154].
- **Not shown, on purpose:** This month, All time (except on a tag's page), the completion rate, and sessions without a tag as a group. Each session's outcome is still stored, so a completion rate can come back. [D-153, D-154]
- **Format:** `45m`, `1h`, `1h 15m`, summed in seconds and rounded down; from 100 hours, hours only (`312h`); each with a spoken form ("312 hours"). The length of one session in a list is written the same way. [D-82, D-127, D-175]
- **Last 7 days:** a rolling 7 days ending today, with each day's time above its bar. Screen readers hear it as seven days with their times. The bars shrink to fit a narrow window. In one up to 560 px wide, a time with hours and minutes takes two lines above its bar, "1h" over "40m", because on one line two days would run into each other. [D-34, D-128, D-153, D-182]
- **The grid:** 26 weeks, one column a week, Sunday at the top, ending with the current week. The arrows move it by 26 weeks, back to the half year that holds the earliest session, and the list below starts at the end of the half year shown. The sentence and the bars stay on this week. With less than half a year of sessions there are no arrows. Opening History always starts at the latest. [D-153]
  - **Its heading** names two months, like "July to December 2026", or "July 2026 to January 2027" across a New Year. The first is the month of the first week's Saturday. The last is today's month, or, for an earlier half year, the month of its last Saturday. An arrow's tooltip names the half year it goes to in the same way. [D-182]
  - **An earlier half year** counts back from the current week, so at the start of a Sunday it moves on by a week too. [D-182]
  - **A month's name** stands over the week that holds its 1st, also while that day is still ahead. [D-182]
  - **Shading** by the day's focused time in whole minutes, rounded down (the number its tooltip shows): none, up to 30, 31–60, 61–120, over 120 minutes, the same for every half year. The darkest is at least 3:1 on the page. [D-124]
  - **Keyboard and screen readers:** one Tab stop; rows are weekdays and columns weeks. The arrow keys move a day (up, down: from a Sunday up to the Saturday before, from a Saturday down to the Sunday after) or a week (left, right), stop at the ends and do nothing onto a blank day; Home and End go to the first and last day that can be focused. Focus starts on today, or on the last day of an earlier half year, and a date change at midnight leaves it on the day that has it. When that day leaves the grid (at the start of a Sunday the oldest week does) or goes blank, focus moves to the day the grid starts on. When the arrows go, or the whole grid does, it moves to the page's title. [D-182] Each day is read as "Saturday, December 19, 2026, 1 hour 15 minutes" (or "no focus"). Its tooltip ("Dec 4, 50m", "Dec 5, no sessions") shows on hover and keyboard focus, one at a time, closes with Esc, stays while the pointer is on it, and keeps 16 px inside the window. The focus ring isn't covered by neighboring days. Clicking a day does nothing. [D-126]
  - **The arrows** beside the heading are greyed but focusable at the ends, with their reason as a tooltip ("No earlier sessions", "This is the latest"). A press keeps focus on the arrow, and the new heading is read out. [D-153]
- **The year's line** counts the calendar year the grid ends in: its focused time and its number of sessions. A year with no sessions says "Nothing yet this year.", or "Nothing in 2025." for a past one. The longest streak on it is always the longest ever. [D-153, D-182]
- **The list** has every session, newest first, grouped by day with each day's total, about a month at a time as you scroll. [D-153] A day in another year than today's has the year in its heading, like "Friday, January 1, 2027". [D-181] It starts at the end of the half year shown and goes on to the first session ever, past that half year's start. An arrow closes a row that is open. A session that finishes while History is open just appears, because there's no card for it to drop in from. [D-182]
  - **A month** is 30 days, counted back from the newest day not shown yet, so gaps are skipped. The next one loads before you reach the end, by scrolling or with Tab. What has loaded stays until you press an arrow or leave the page. [D-183]
  - **Under a half year with no sessions** it starts with the next older one. [D-183]
  - **"Last used"** on a tag's page has the year too when it isn't this year, like "last used December 14, 2026." [D-184]
  - **A day whose only session was deleted in another tab** while you're typing in it keeps its heading, without a total. [D-179, D-183]
- **Overlapping sessions** (two devices running at once): both are kept; totals, the bars and the grid count overlapping time only once, calculated from each session's running stretches, between sessions with the same local date (so time never moves to another day). Session counts ignore overlap. [D-15, D-63, D-127]
- **Days:** every number goes by each session's stored local date, compared with the device's current local date, using calendar arithmetic (DST days and February 29 are one day each). [D-10, D-127]
- **A session dated after today** (saved before flying west, or with a wrong clock) goes by its own date everywhere, and nothing explains it. [handoff 4.6; D-10, D-127, D-181]
  - **The list,** in History and on a tag's page: its day comes above Today, with its date as the heading and its own total, never "Tomorrow". It isn't in the list while an earlier half year is shown.
  - **The grid:** a day after today is blank and can't be focused, unless it has a session. Then its square works like any other. The grid still ends with the current week, so a session in a later week gets its square when that week starts. The grid's heading and the year on the year's line go by today, not by that square.
  - **Counted** in this week and in the year's line, if its date is in them. Never in the last 7 days, which end today.
  - **The streak:** 1 or 2 days ahead counts as today (section 4), so the reminder doesn't show.
  - **Its tag** counts as just used, however far ahead the session is. The tag's page has the sentence and the bars, never "last used" with a date still to come, and the tag doesn't tuck away (3.6). [D-184]
  - **On the Focus page,** the finished list, the total and the tags' times leave it out. When its date comes, it's under Today, and doesn't drop in.
- All numbers are **calculated from stored sessions**, never stored as running counters, so rule changes can be applied to existing history. Sessions read from storage are checked first (section 9); one that fails is left out of every number, and one marked deleted counts nowhere. [D-127, D-148]
- **One source:** every tab reads the sessions once and works out every number from that checked list, so the Focus page, the sidebar, History and tag pages can't disagree. A session saved, edited or deleted in any tab shows everywhere without a reload, and everything refreshes when the local date changes. [D-135]
- **A read that fails,** the first or a later one, hides the list and every number until a read works, because an old list could now be wrong. Nothing saved is lost, and the timer isn't affected. [D-162, D-171]
- **An out-of-date tab** hides its sessions instead of keeping the last list, because sessions can now change. If it is the tab running the timer, the Focus page still lists the ones finished there since, without a total. [D-135, D-163, D-170]
- Bars, grid and strips are drawn with the app's own HTML and SVG (no chart library). [D-128]

---

## 6. Screens and settings

Looks, words and behavior on screen are in the handoff. Each part below names its section, then gives the rules the handoff leaves to this spec, and the ones that need tests.

### 6.1 Presets [handoff 4.3; D-90, D-91, D-93, D-150, D-151, D-195]
- Each preset has a name, a focus length, a short break, a number of sessions, a long break, and a place in the order.
- Default preset **Pomodoro: 25 min focus / 5 min short break / 15 min long break after 4 sessions.** It has a fixed ID, `33388577-12b5-4dfb-988c-96b3f9950429`, the same on every device, and is added once, when the presets store is created; after that it is an ordinary preset that can be changed or deleted. [D-91]
- **Limits:** up to **12** presets; names 1–24 characters, with the rules and comparison of tag names (3.6); lengths as in 3.3. Any preset can be changed or deleted, except the last one. Deleted presets are kept with a deleted flag, hidden and not counted.
- **Checked when read:** one that fails stays stored but hidden, with a console warning. If no preset in use passes, Pomodoro is put back under its fixed ID and saved, replacing a broken Pomodoro record. [D-91]
- **If presets can't be read at all**, a stand-in Pomodoro is used in memory. The list is one line, "Presets can't be changed right now.", with no names and no numbers, and it is read out. "Just this once" still works. The stand-in is never saved, and the saved timer keeps naming the preset that was in use, so it's back once presets can be read. [D-91, D-177]
- **The list and its pencil:** a press on a row uses that preset. The pencil opens that preset in the same box, in use or not, without putting it in use. [D-195]
- **Changes count right away**, with no Save or Cancel. An emptied name goes back to the old one, and so does a name that's taken, with a message. A typed number outside its range is held to the nearest limit when you leave the field; anything that isn't a digit is ignored.
- **While you type a name**, it's saved letter by letter, but never while it's empty or taken: on the way to "Shorter" it can be "Short". Leaving the page, going back to the list or closing it finishes the name, like leaving the field. In the name and in the numbers, Enter keeps the change and moves focus to Back. Esc puts back what was there before you went into the field, and the cursor stays; with nothing to put back, it leads to the list. [D-177, D-195]
- **A change that can't be saved** stays and waits, because presets are saved together with the timer (6.10). [D-93, D-177]
- **When presets can change:** only before a session. Once one is running or paused, and during a break or while one is on offer, the preset's name isn't shown. The timer logic refuses these changes too, so no key, window or tab gets round the rule. [D-90, D-150]
- **Picking a preset** applies it at once: the timer takes its length and the dots keep their count (shown up to its number of sessions). Changing the numbers of the preset in use updates the timer the same way, unless a one-off length is set. Changing another one leaves the card as it is. [D-195]
- **Just this once:** a one-off length for one session or one break, in the ranges of 3.3, set before it starts. It never changes the preset. For a session it lasts until that session finishes or you pick a preset. [D-35, D-73, D-150]
  - So it stays when the preset in use is changed or deleted, and after a Stop under 15 minutes. An hour on pause ends it with the session. Typing the preset's own length ends it too: the preset's name is back on the card. [D-177]
  - Enter and clicking away keep it, and the click does what it's on: on Start focus, it starts. Esc puts back the length from before.
- **A new preset** starts at 25, 5, 4 and 15 and is picked at once. If nothing in it was changed, it goes away when you go back to the list, pick another or close the list, and the one you had is in use again, unless you picked another. Leaving the page, Use here in another tab and a reload close the list too. Until something in it changes it is never saved or handed over. The first change makes it yours, and so does starting a session with it, also when that press on the main button is what closes the list. [D-177, D-195]
- **Order:** a moved preset gets a number between its new neighbors, so only that one record changes. Presets from before version 6 of the database start in the order they were added. Dragging has a keyboard way: Alt with Up or Down while a row has focus. The order changes only in the list on the card, not in distraction-free's menu or in the pop-out. [D-75, D-151, D-195]
- **Dragging** saves the order once, when you let go. It picks nothing, and the list stays open. Esc, or anything that closes the list, puts the row back where it was. On a touchscreen, hold a row for 0.4 seconds, then drag; moving sooner scrolls. [D-177, D-195]
- **Known limitation, accepted:** presets can only be moved by dragging or with the keyboard. WCAG 2.5.7 also asks for a way with single presses, which matters most on a touchscreen. Only the order in the list depends on it. [D-195]
- **Deleting:** any preset but the last one, in use or not. Deleting the one in use puts the first in the list in use. Undo: 3.8. [D-195]
- **The preset in use** is remembered per device, in the in-progress timer record; it doesn't sync. A preset change and the timer record are saved together or not at all. [D-93]

### 6.2 The Focus page and the card [handoff 4.1, 4.2, 4.4, 4.5; D-145, D-147, D-149, D-193]
- The remaining time and the progress bar are worked out from timestamps (3.3). The bar fills left to right.
- **The stopwatch** beside Focus, in the sidebar and in the page's title, shows the part of the session or break that is left, worked out from the same numbers as the bar, so the two always agree. It's green from the moment a break is on offer. It's full and gold in a tab that doesn't have the timer, and until the saved timer has been read. [handoff 3.5, 4.1; D-193]
  - Screen readers skip it. The clock says the same in words, so nothing depends on seeing it. That is why its gold isn't in the contrast test, like the bars of the last 7 days: in light it's 2.6:1 on the page and 2.4:1 on the sidebar, and about 2:1 while they're quiet.
  - With reduced motion it still steps every second, like the clock and the bar. Only the fade between gold and green goes. A change of theme on the device shows at once in it, as everywhere (6.4).
- **Start moves nothing beside it** [D-195]: up to 560 px wide the buttons always have a line of their own. In a wider window the dots, the count, the preset's name and the buttons stay on one line, and a name there is no room for is cut shorter than 150 px. Known limitation, as designed: where the preset's name has a line of its own, that line goes at Start, and the buttons move up a little.
- **On a break**, "Short break" or "Long break" in words says so, not only the green. The dots stay as they were when the focus session ended, and update when the next session is offered. [D-33, D-67]
- **Browser tab title:** the remaining time while a timer is running or paused (`24:13 · Focus`, `Paused · 24:13 · Focus`); otherwise the page's name, like `Focus · Wellspent`. [D-68, D-164, D-193]
- **The finished list** shows today's sessions by local date (section 4), the newest start first, from the same checked list as History, so a session joins it once it's saved. A start time is in the time zone the session started in, so it doesn't move when you travel. A session that joins while the page is open drops in from the card, wherever it was finished. One that was changed since it was saved doesn't: it just appears, like one that comes back with Undo. [D-10, D-135, D-175, D-179]
- **A row you're typing in stays** until you leave its field, also when it has to go: at midnight, after a delete in another tab, or when the sessions can't be read. [D-179]
- **Going quiet:** on the Focus page and nowhere else, while the clock runs, these fade: the sidebar, the page's header, the finished list, and the line that says where sessions show up or that a streak needs you. The buttons at the top, the trouble lines (6.10) and a sidebar open as a panel don't. Pausing, pointing at a faded part or tabbing into it brings it back. When the system asks for more contrast, nothing gets see-through: the text only turns to the second-level color, which is still at least 4.5:1. [D-156, D-175] Known limitation: after a click on a link in the sidebar and then Space, the sidebar stays bright until focus moves, because focus is still in it. [D-175]
- **Distraction-free** shows only the timer: 6.11.

### 6.3 Visual design and accessibility [handoff 3; D-145, D-165]
Colors, type, sizes, motion and icons are in handoff 3.1 to 3.5. Colors are design tokens (CSS variables) in both themes; components never use hard-coded colors. Inter is **self-hosted** (bundled with the app; no third-party font requests) [D-55]. Icons are our own inline SVGs; no icon library. The app's own icon is one file, `public/favicon.svg`, shown in the browser's tab and beside the name in the sidebar, where screen readers skip it. [D-199]

**Accessibility rules:**
- **Contrast,** checked by an automated test in CI for every token pair, in both themes, hover included: text at least 4.5:1; progress bars against their track, outlines, switch parts and greyed-out controls at least 3:1. [D-58, D-165] The keys listed in Settings count as greyed out while shortcuts are off. [D-187]
  - **Known limitation, accepted:** the chosen theme is only about 1.2:1 against the rest of its control in light and 1.9:1 in dark. When the system asks for more contrast, it gets an outline. Screen readers hear which one is chosen. [D-187]
- **The system's own high-contrast colors** (`forced-colors: active`): the browser replaces every background and drops every shadow and gradient, so what is only a background or a shadow gets an edge or a fill in the system's colors, and nothing moves for it. [D-190]
  - **An edge:** the card and the papers under it, an open row, the pop-out's card, every list, menu and tooltip, the message at the bottom, the sidebar, the main button, and the tag on the card and in an open row [D-191], also when it's only the symbol [D-194].
  - **A fill:** the progress bar on its track, the last 7 days, and the strip that shows a preset's round.
  - **What is chosen or highlighted:** the page you're on in the sidebar, and the highlighted row of the tag list. The preset in use has its tick, and the row with focus its outline. [D-195] A switch still shows whether it's on, off or can't be changed, and the theme control which theme is chosen. [D-116, D-187]
  - **Known limitation, accepted:** icons and dots keep the colors of the theme picked in Settings. With Dark picked and a light high-contrast theme they are faint (1.8 to 2.4:1). The words and edges aren't, and with Auto it doesn't happen. [D-190]
  - **The grid:** a square is empty for a day without focus, and filled from the bottom by a quarter, half, three quarters or all of it for the four levels.
  - **Nothing is see-through,** as with `prefers-contrast: more`: the page doesn't go quiet, and the buttons in distraction-free don't fade. [D-156, D-188]
- **Quiet text** is the one exception to 4.5:1: at least 3:1, only while the clock runs. The test checks it by mixing the text into the background at the quiet opacity. The quiet opacity is 1 with `prefers-contrast: more`, and with the system's high-contrast colors. [D-156, D-190]
- **Press areas:** on a touchscreen (`pointer: coarse`) at least 44 px. With a mouse, controls can be smaller, never under 24 px. [D-161] Known limitation: in an open finished session in a window up to 560 px wide, two lines share 52 px, so the name takes presses over 34 px and the tag over 36, so neither takes the other's. [D-191] The trash can there takes its full 44 px, over the length, which isn't a button, and 6 px of the paper's empty edge. [D-198]
- **A session's trash can waits half a second** [D-201]: for the first 500 ms after its row opens, a press on it by mouse or touch does nothing and doesn't move focus to it, and the row stays open. It comes where the row was pressed, so the second press of a double-click lands on it. The keyboard always works.
- **Pointing at something** [D-197]: a button with only a symbol gets a stronger color, and its symbol grows by a tenth, but not with reduced motion. A box behind it means only "open" or "you're here". A greyed-out one doesn't change, and nothing does on a touchscreen. The text cursor shows only in fields you can type in. Text anywhere can still be selected.
- **Color is never the only signal** for a state. One accepted exception: in the pop-out, and in distraction-free with the notes closed, the blue note icon is the only sign on screen that there's a note. Screen readers hear "Notes, has a note". [D-33, D-157, D-188]
- **Names:** every control's spoken name includes the words on screen. A name that is cut short is still whole for screen readers. [D-108, D-109] The Notes button is "Notes, has a note" when there is one. [D-178] A button with only a symbol is called "Stop", "Skip break", "Add a tag", "Delete this session" or "Delete this preset". [D-194] In the presets, the pencil is "Change Short", and the arrow "Back to your presets". [D-195]
- **No sideways scrolling** at 320 px wide (WCAG 1.4.10), even with a 24-character name without spaces, or with a tooltip showing. A message at the bottom shows whole, except one with a long task name, which stops after two lines. In a window under 796 px it can be as wide as the window, less 16 px on each side. [D-179] Menus stay at least 16 px from each edge of the window. [D-109, D-160]
- **Tooltips** are only where they tell you something you can't see [D-180]: the grid's days, names that are cut short, the grid's arrows (with their reason when greyed), and buttons with only an icon. Buttons and fields with words on them have none; their keys are in Settings.
  - They are the app's own, not the browser's, show on hover and keyboard focus, close with Esc and stay while the pointer is on them (WCAG 1.4.13). [D-126]
  - With the mouse one waits 0.6 seconds, also with reduced motion, and goes when you press the button, until the pointer leaves it. With the keyboard it shows at once. The grid's days don't wait, because you read along them. [D-180]
  - Taking a tooltip away changes nothing that a screen reader hears.
  - A tag's name has one in the sidebar and in the title of its page, while it is cut short and the cursor isn't in it. [D-186]
  - An icon's tooltip has its key too, unless shortcuts are off: "Distraction-free (D)", "Notes (N)", "Stop (S)", "Skip break (S)" and, on the card, "Add a tag (T)". In an open row it says "Add a tag" without the key, because T opens the list on the card. A tooltip in the pop-out stays whole inside its window, and off its clock and its other buttons. On the card the empty tag's is at its right. [D-188, D-189, D-194]
  - In the list of presets the pencil's is beside the list, or over its own row where there's no room for that, and never over another row's pencil. [D-195]
- **Time limits:** a message with Undo can be held and outlasted (3.8, WCAG 2.2.1). [D-152]
- **Reduced motion:** nothing moves when the system asks for less motion. [handoff 3.4]
- Real buttons, links and inputs; visible keyboard focus; switches use `role="switch"`; single-key shortcuts can be turned off (6.8).

### 6.4 Themes [D-36, D-53, D-155]
- **Light, Dark or Auto**, picked in Settings. **Auto** is the default and follows the device's setting live.
- **Remembered per device:** Light or Dark is stored in the browser's **localStorage** on that device only; Auto means nothing is stored. It is not synced and not in the database. An invalid stored value counts as Auto. If the browser blocks localStorage, a pick lasts until the page is reloaded.
- **Each open tab keeps its own theme** until it's reloaded: the one it opened with, or the one picked in it. Its Settings shows that one. [D-187]
- **Picking a theme** fades the colors over 0.35 seconds, but not with reduced motion. A change that comes from the device shows at once. [D-187]
- **No flash of the wrong theme:** a small script **file** (not an inline script) runs before the app loads and sets the theme, so a reload never shows the wrong theme first. [D-53]

### 6.5 Pop-out window [handoff 4.12; D-71, D-119, D-120, D-122, D-157, D-189]
- The card on its own in a small **always-on-top window**, using the browser's Document Picture-in-Picture feature. Opened and closed by the button at the top right of every page. **Supported:** Chrome and Edge 116+, Firefox 151+. It needs a secure context (HTTPS, or `localhost` during development). The button is hidden where the window can't open, in a tab that doesn't have the timer, and in one that is out of date. [D-170]
- **One timer:** the main tab draws the window's content, so both show the same session at every moment, task name and note text included. What is open (notes, presets) is separate. [D-120] It's the same timer as on the card, so every rule for the name, the notes, Stop and a session that ends while you type holds here too (3.7, 3.8, 6.8). Closing the window counts as leaving the field you're in. [D-189]
- **Size and place:** it opens at 380 by 110 px in the browser's default place every time, with nothing open. [D-122, D-157] Known limitation: near the bottom of the screen the window moves up to grow and stays there when it shrinks, because a page can't move it.
- **Layouts:** small, or tall from 245 px high, and less of it in a narrow or low window. [handoff 4.12] While notes or presets are open, and until the window is back at its own size, it's the small one, at the top of the window. In a window too low for it the clock gets smaller, never under 36 px (48 in the tall layout), so nothing is cut off. [D-189]
- **Resizing:** a page can resize this window only from a click or key press, once for each, so only opening and closing notes or presets does. Opening makes it grow first, closing slides first. Each size is worked out from its own size, the one it had with nothing open (from when it opened or you last dragged it, read once the drag is over), never as an amount added to the current size, so it doesn't creep. [D-121, D-157]
  - **How tall:** what slides out takes up to 251 px, which is 10 lines of a note, so 361 px in all at the usual size. Anything longer scrolls under the card, which stays in view. Typing doesn't resize the window. A note opens where the cursor is, at its end. A page can make this window a quarter of the screen's area at most, so a very wide one can get narrower while a long note is open. [D-189]
  - **When it can't shrink then,** as after Esc, which browsers don't count as a key press for this: it does at the next click or key in it. Until then the card stays small at the top, with empty paper under it. If that press opens something, it makes only that one change. [D-189]
  - **Dragged while something is open,** closing gives back only what opening added, and never makes it lower than 110 px. Dragged while it still has to shrink, that is its own size from then on. [D-121, D-189]
  - **Where the browser can't resize it at all,** it scrolls, and everything can be reached. [D-121]
- **Presets:** before a session the preset's name, or E, slides the presets out, with the same rows as the list on the card: a tick, the name and "4 × 25 min". More than five show five and a half and scroll. They open with focus on the preset in use, and closing them leads to the main button (6.8). Picking one uses it and closes them. That also ends a one-off length, with the preset in use too. While one is set, the preset's name says "Just this once" and no row has the tick. Changing one, New preset, the order and "Just this once" itself are only in the main window. [D-195] Closing the presets, or the pop-out, leaves a new preset nobody touched there alone. If presets can't be read, their one line shows (6.1). [D-157, D-189]
- **Keys:** Space, S, E, N, Esc and Undo work in it and act on it, with the same guards and on/off setting as the main window. T and D do nothing there, and Esc does nothing with nothing open. [D-157, D-158, D-189]
- **Keyboard focus** follows 6.8 inside the window, and it has its own status region for announcements. [D-120] When Undo goes while it has focus, focus moves to the main button. A press in one window never moves focus in the other. [D-189]
- **Messages:** an early stop, in either window, shows "Not saved" with Undo in the pop-out and the usual message in the main one. It is one message: holding it in one window holds it in both. In a window under 300 px wide only Undo shows. If a new session starts while they show, Stop needs the room: then "Not saved" goes under 360 px and Undo, which does nothing any more, under 290. Every other message, and every line about trouble, shows in the main window only. [D-157, D-189]
- **Closing** it leaves the timer running. It closes when the main tab closes or reloads, when another tab takes the timer, and when this tab goes out of date. While it is open no end-of-session notification shows; the chime still plays. [D-120]
- It links the app's own stylesheets (never inline style text), so a strict Content Security Policy needs no exception. [D-120]
- The phase 6 desktop app remains the full version: its own window frame with small pin, minimize and close controls, and it runs with the browser closed. [D-117]

### 6.6 Tags in the sidebar and tag pages [handoff 4.1, 4.7; D-154]
- Rules and limits: 3.6. Numbers: section 5. Undo: 3.8.
- An emptied name goes back to the old one. So does a taken one, with a message; adding a name that exists goes to that tag instead.
- A tag's page has its ID in the address, so renaming it doesn't break a bookmark. A deleted tag's address shows the "Nothing here" page. [D-164] After a delete, Back doesn't lead there. [D-186]
- **While the options menu is open,** no key reaches the timer, as while the tag list is open. [D-190]
- **New tag** is a field in the sidebar's list. Enter adds the tag and opens its page, leaving the field adds it and stays where you are, and Esc adds nothing. Another window coming to the front leaves the field as it is. If the tag can't be saved, the field and what you typed stay. [D-186]
- **"Show 8 more"** starts closed, and opens by itself when you go to the page of a tag that is tucked away. [D-186]
- **The title is a field:** Enter and Esc leave it for the title itself, so the next key isn't typed into the name. In a window up to 560 px wide, Start a session has a row of its own under it. [D-186]
- **A tag's page stays while you're typing its name,** also when the tag is deleted in another tab or the tags can't be read any more. Once you leave the field, the page shows what is true by then. The same goes for a finished row with its tag list open: it stays like a row you're typing in (6.2). A tag's page stays with such a row too. [D-179, D-186]
- **The list on the card and in an open session:** your tags A–Z with a check on the current one, then "No tag" if there is a tag to take off. Tags unused for a month show only when you type, all but the current one. With nothing typed and no arrow key pressed, Enter closes the list and changes nothing. While typing, tags whose name starts with the text come first, then the others that contain it, both A–Z [D-191], and the highlight is on the first of them, or on the row that adds the tag when nothing matches. Up and Down move it, from the current tag on, and Enter then picks the highlighted row; Esc, Tab or a click outside closes the list with no change. It is an ARIA combobox. A pick is read out, even when it changes nothing. A change made in another tab refreshes the open list. If the timer moves to a new step while it's open on the card, it closes with no change. [D-101, D-107, D-186]
  - **Where it opens:** under the tag, or above it when there's no room below. Above, its field stays in place while you type. Where neither side has room, it takes the bigger one and scrolls inside. [D-186]
  - **With more than five rows** it's five and a half rows high, with a mouse and on a touchscreen, and scrolls. So half a row says that there's more. [D-191]
  - **The highlight** is the hover color, never on two rows at once. Known limitation, accepted: it's faint, about 1.1:1 in light and 1.3:1 in dark. Screen readers hear the highlighted row. [D-186]
  - **Adding:** the field takes up to 24 characters. If the tag can't be added, the list stays with what you typed, and the message at the bottom says why. [D-186]
  - **Opening it** closes the list of presets, on the card and in an open session. [D-195] **In an open session** it works in every state of the timer, on a break too, and a timer step doesn't close it. While it's open, no key reaches the timer. [D-186]
- **Start a session** on a tag's page puts the tag on the card, empties the task name and puts the cursor in it. On a break, on offer or under way, it skips the break first, as Skip break does (3.4). The tag is read out. [D-186] It is hidden while a session is under way and while tags can't be read. In a tab that doesn't have the timer, it is always hidden, and so is **Work on this again** in an open row. [D-172]
- **The sidebar while sessions can't be loaded** leaves out the tags and New tag. A tab that went out of date keeps the tags it last read, listed as they were, tucked away or not, without their times and without New tag. A tab waiting for an update has never read them, so it shows none (the `updating` picture does). [D-106, D-170]
- **While tags can't be read:** the tag on the card stays, with the name it was last read with; it says "Tag" if its name was never read, and is the symbol with none chosen. The pill and T open a list of one line, "Tags can't be changed right now.", with no field and no tags, and it is read out. T again, Esc, Tab or a click outside closes it. The tag in a finished row works the same. A tag's page can't be renamed or deleted, and has no options button. The names last read are only shown, never used to check or change anything. [D-103, D-106, D-170]

### 6.7 Settings [handoff 4.8; D-114, D-116, D-155, D-185]
- One page: Alerts, Appearance, Keyboard, Your data.
- **Chime** (on by default) and **Keyboard shortcuts** (on by default) are saved at once, sync in phase 3, and show in every tab without a reload. Off for Chime is mute; Play works even then. [D-112, D-114]
- **Notifications** has no switch, because the browser holds the permission. The row shows its state (on, not asked, blocked, not available) and follows a change made in the browser without a reload. [D-113] When the browser's answer takes the Turn on button away, focus moves to the word in its place, "On" or "Blocked". [D-187]
- **The list of keys** under Shortcuts also has Undo: Ctrl+Z, or ⌘Z on Apple devices. With shortcuts off the list fades, all but Esc and Undo, because those two still work. [D-187]
- **A change that can't be saved** (6.10) says so at the bottom also when you've left Settings by then. [D-185, D-187]
- **Your data:** until phase 3 it says "Saved in this browser" and "Clearing your browser's data erases it.", with no buttons. **There is no Import**, and Export arrives with accounts (8.2). [D-168] My own times from TickTick come in by a script, not through the app. [D-200]
- **Stored settings are checked:** a record with an unknown name, a value that isn't true or false, or a change time that isn't whole-second UTC is ignored and the default used; the record is kept and never logged. [D-114]
- **While settings can't be read,** the last values read stay in effect, or the defaults if there are none. A value this tab has just saved counts as read, also when reading it back fails. Chime and Keyboard shortcuts turn into outlines and can't be changed. Play, Notifications, the theme and the list of keys work as usual. [D-114, D-185]
  - **The two switches** stay in the Tab order (`aria-disabled`), and the line under the title describes them. A press, Enter or Space on one does nothing, and Space doesn't start the timer either. [D-116]
  - **One line** under the title says why, the first of these that applies: the tab with the timer is out of date (the same line as on the Focus page), this tab is out of date, an older tab is holding up an update, the settings are loading, they can't be read. Lines about sessions or saving don't show here.
  - **Try again** does what it does on the Focus page (6.10), but says "Loading your settings". One pressed on another page while the settings could be read shows nothing here. [D-187]
  - **When the page opens,** only its title shows until the settings are read, for half a second at most. After that the whole page shows, with "Loading your settings" and the outlines. If it's already known that they can't be read, the line shows at once.
  - **Known limitation, accepted:** in a tab that has never read the settings, the keys work and can't be turned off (WCAG 2.1.4). It takes a broken database, or a browser that blocks all site data.

### 6.8 Keys, keyboard focus and announcements [handoff 4.10; D-75 to D-77, D-158]
- **Keys:** Space, S, E, T, N, D, Esc and Ctrl+Z (Cmd+Z), as listed in handoff 4.10, on every page. In distraction-free: 6.11.
- **On a page other than Focus** [D-158, D-190]:
  - **Space, S and D** work where you are, and the page and its scroll position stay. Focus doesn't move.
  - **E, T and N** open the Focus page first, and only when they would do something there: E before a session, T not on a break. Otherwise you stay where you are. T opens the tag list and puts the cursor in it. N always opens the notes, with the cursor in them, also when they were already open under the card. E opens the list of presets with focus on the one in use, as it does on the page itself. So Space picks that one, and the Space after it starts. [D-195]
  - **What you type right after one of them** goes where it leads: the page has to be there before the next key is handled, however slow the device is.
  - **The same guards** and the same tab: a tab that doesn't have the timer hears no key.
- **Ignored:** while typing in a field; with Ctrl, Alt or Cmd held (so the browser's own shortcuts keep working), except Ctrl+Z (Cmd+Z), which outside a field is only ever the app's Undo (3.8), and Alt with Up or Down on a row of the list of presets; and on key auto-repeat. A key that does nothing in the current state is ignored. Space on a focused button presses that button, never both, and never scrolls the page. On a minus or plus at its limit, or a greyed arrow in History, it does nothing: it doesn't start the timer. [D-75, D-177, D-190]
- **Off switch** in Settings, because speech-control users can trigger single keys by accident (WCAG 2.1.4). Off turns off all six letter and Space keys, in the pop-out too. Esc, Undo, and keys that belong to the focused control still work. [D-76, D-115]
- **After each timer step** (Stop, Skip break, a timer reaching zero, a one-off length kept with Enter) focus moves to the main button **if it was on the timer's own controls**: the clock, its length box, the main button, Stop or Skip break, or the tag pill. So the next Space always starts or pauses. **It never leaves a field you're typing in**, the task name and the note included, or anything else on the page. The same goes for the pop-out. [D-77, D-120] When a session starts, the preset's name and its list go, so focus on either of them moves to the main button too. [D-177]
- **A session that ends while you're typing its name:** the rest of the card turns into the break, but the field stays until you leave it. Only then does "Short break" or "Long break" take its place. [D-174]
- **In a note:** N, and the Notes button, open the note under the card with the cursor in it. Opening it closes the list of presets, but opening that list leaves the note open. [D-195] Esc leaves the note for the main button, and a second Esc closes the paper. The Notes button isn't one of the timer's own controls. [D-178]
- **In a finished row:** Esc leaves a field for the row, and a second Esc closes it, with focus on the row. In the name, Enter keeps the change and Esc drops it; both go back to the row. Work on this again moves focus to the main button. [D-179]
- **After a pick:** picking a tag on the card, or a preset anywhere, moves focus to the main button, so the next Space starts. So does Undo of a deleted preset, unless the list is open. Esc returns focus to what opened the thing it closed. [D-101, D-177] Picking a tag in a finished row puts focus back on that row's tag. If the session leaves the page with it, focus goes on as after a delete. Enter with nothing typed puts focus where a pick does. [D-186]
- **In the list of presets** [D-195]: it opens with focus on the preset in use. Up, Down, Home and End move and stop at the ends, Enter or Space picks, and Tab goes to the row's pencil. Moving a row, by dragging or with the keyboard, keeps focus on it. The pencil leads to Back, and Back or Esc to that preset's row again. A new preset has the cursor in its name. Enter in the name or in a number leads to Back. After a delete, focus goes to the row of the preset in use. Tab past either end closes the list and goes on, so it never covers what has focus (WCAG 2.4.11). N closes it also when it closes the notes, with focus on the main button then. With a row of a session open too, Esc closes the list first. When the list is closed with E, Esc or the preset's name, focus goes to the main button, so the next Space starts. A press beside the list closes it and does what it's on.
- **Focus is never lost:** after deleting a session or a tag it goes to the next item in that list, else the previous one, else the page's title. After Undo it goes to what came back. [D-169] The list a tag is in is the sidebar's. In a narrow window, where it's closed, focus goes to the page's title instead. After Undo of a tag it goes to the title of its page, or, if you stay on another page, to the tag in the sidebar. When a delete couldn't be saved, it goes back to what opened the menu. [D-186] When Try again was pressed from the keyboard, focus waits on the line, then goes back to Try again if it didn't work, or to the page's title if it did. When Use here gets no answer, its button goes and focus moves to the page's title. [D-176] A session that comes back with Undo but isn't in the list shown gives focus to the page's title. [D-183] So does the clock at the top of a narrow window, when it goes while focus is on it. [D-190] Known limitation, accepted: Shift+Tab within about 0.3 seconds after the sidebar starts to close in a narrow window loses focus. [D-190]
- **Pressing the page you're on in the sidebar** goes to its top, with focus on the link. History also starts over: the latest half year, the first month, and no open row. [D-183] So does the list on a tag's page. [D-186]
- **Announcements** go through a polite status region that reads a repeated message again. The timer's own is there on every page, and each thing is said once, also when it happens on one page and shows on another [D-190]: timer steps, tag and preset picks, a preset you moved ("Short, 2 of 4"), "Notes closed" when N or Esc closes the notes [D-178], "Undone" (3.8), every message at the bottom, the trouble lines of 6.7 and 6.10, the grid's new heading, and distraction-free going on or off (6.11). Numbers aren't announced when they change, except the one you've just changed with minus or plus ("30 minutes"). [D-107, D-109, D-177]

### 6.9 End-of-session alerts [D-41, D-111 to D-113]
- When a focus session's or a break's countdown reaches zero, the tab running the timer plays a soft chime and, if you are in another window, shows a desktop notification. Only when the end is noticed within **2 minutes** of when it happened: no alert for Stop, Skip break, an auto-end, a timer that ended while the app was closed, or an end noticed later (a laptop waking from sleep). The end is caught by its own timer, set whenever a countdown starts or resumes, so a background tab isn't late. [D-111]
- **Chime:** a short wooden marimba, three notes falling when focus ends and rising when a break ends, made in code with Web Audio (no audio file), at one soft volume. The prototype's sound is a placeholder. It can play only after a click or key press on the page (a browser rule): Start, Resume, Play in Settings, or the first click or key after a reload. [D-112]
- **Notification:** the browser's permission is asked the first time you start a focus session or a break on a device (never on page load), once; after that only from Settings (**Turn on**). Pressing Turn on counts as that one time, and if the app can't tell whether it has asked, Start doesn't ask. Shown only when the tab isn't focused and the pop-out isn't open; silent; no tag and no task name: "Focus session complete" / "25 min. Time for a short break." and "Break's over" / "Up next: Focus · Session 3 · 25:00". Clicking it brings the tab forward; it closes when you come back or press Start. [D-113, D-147]

### 6.10 Messages, empty pages and trouble [handoff 4.11, 4.13; D-105, D-162]
- One quiet line at a time, in the same place on each page. If several apply, the first of these shows: this tab is out of date, the last session isn't saved, nothing can be saved, the sessions can't be loaded, the timer couldn't be restored, a session ended after an hour on pause, loading, and then the first-visit line or the streak reminder. [D-162, D-176] On History the line is above the sentence, and only the reminder goes; the sentence stays. [D-182] Settings has its own lines (6.7). [D-185] In distraction-free none shows (6.11). [D-188]
- **What each one means:**
  - "Your last session isn't saved yet" shows while a finished session waits to be saved. That session isn't in the list or in any total until it is.
  - "Your sessions aren't being saved right now" shows when the database can't be opened or was closed by the browser, and after a save that failed with no session waiting, such as a pause. It goes once a save works or nothing is left to save, not when the next save starts.
  - Only the tab with the timer talks about saving. The others say only that sessions are loading or can't be loaded.
  - The line about an hour on pause also shows when the end is found on opening the app. An hour or more reads "1 hour 15 minutes are saved." Where the line shows, it's the only thing read out about it. Anywhere else, or when another line takes its place, the timer says it in its own words. [D-190]
- **Try again** says "Saving" or "Loading your sessions" for at least half a second, so you see that it tried, and the line is read out again if it didn't work. [D-176]
- **The timer works in every one of these states.** Sessions finished while the rest can't be loaded or saved are kept in memory and saved at the next timer step, or with **Try again**, which opens the database again. If the page closes first, they are lost, except one that ended by itself in a tab nobody touched (3.2). [D-85, D-170]
- **A change that can't be saved** goes back to what it was, and the message says "Couldn't save that. Try again." In a text field, what was typed stays. There are three exceptions:
  - **Presets** are saved together with the timer. A change to one stays, "Your sessions aren't being saved right now." says so, and the next timer step or Try again saves it. [D-93, D-177]
  - **The task name, tag and note on the card** are saved together with the timer too, so they stay and wait the same way. [D-178]
  - **The tab running the timer once it's out of date:** its own line takes the place of every other, and changes to names, notes and presets are kept for Use here (3.2). [D-162, D-170]
- **In a finished row,** a name, note or deletion that can't be saved shows that message. What you typed stays in its field, also after the row is closed and opened again, until it's saved or the page reloads. [D-179] A name you're still typing: 3.5.
- Loading shows words only after half a second, so a normal load never flashes a line.

### 6.11 Distraction-free [handoff 3.4, 4.9; D-156, D-158, D-188]
- **What it is:** only the timer, over the whole window: the task name (or which break it is), the clock, the bar, the dots and the buttons, with the notes below. It's the same timer as on the card, and every rule for the name, the notes, Stop and a session that ends while you type holds here too (3.7, 3.8, 6.8).
- **A heading for screen readers,** "Current session", because the title of the page behind it can't be reached then. It isn't visible. [D-191]
- **In and out:** D or the icon at the top right, from any page. The same again brings everything back, and so does Esc once nothing else is open. The sidebar's panel has to be closed first, as for every letter.
- **Where:** only in the tab that has the timer, once the saved timer has been read, also when that tab is out of date. In any other the icon is hidden and D does nothing.
- **What else ends it:** another tab taking the timer, going to another page (Back, say), and a reload. The address and the tab's title stay those of the page behind it.
- **What's hidden** can't be clicked, focused or read, and hears no key: Esc never closes a row behind it.
- **Going in** closes the presets, "Just this once", the tag list and menus. With the tag list open on the card, a press on the icon only closes the list, like any press beside it. [D-78] Notes stay as they are, open or closed, there and under the card. So does the pop-out, but its button goes.
- **Coming back,** the page is as you left it: scrolled to the same place, with the same half year, months and open row. A session that finished meanwhile is in the list and doesn't drop in.
- **Keys:** Space, S, E, N, D, Esc and Undo work, whichever page is behind it. T does nothing.
- **Keyboard focus:** after D, or the icon pressed with the mouse or a finger, focus is on the timer as a whole ("Current session"), without a ring: Space starts or pauses, and Tab goes to the first thing in it. Pressing the icon from the keyboard keeps focus on it. Coming back, focus goes to what had it before, else to the main button on the Focus page and to the page's title elsewhere. Undo moves focus only if it was on Undo: then to the main button.
- **The buttons fade** 3 seconds after the last mouse movement, tap or start, only while the clock runs: the icon at the top right, and Notes, the main button and Stop or Skip break. Moving the mouse, a tap, and anything that stops the clock bring them back. A group stays while something in it shows keyboard focus. With more contrast or high-contrast colors they don't fade. The name, the clock, the bar, the dots and the notes never fade.
- **On a touchscreen** a tap on a faded button only brings the buttons back. It presses nothing.
- **The clock** is as large as in the handoff, but never wider than the window less 12 px on each side: from 100 minutes up it gets smaller in a very narrow window.
- **The menu,** before a session, with E or a press on the clock: the same rows as the list on the card, pencils included, then "Just this once" and New preset. [D-195] On a break a press on the clock opens only "Just this once", and E does nothing.
  - **Focus** goes to the preset in use, or to the number while a one-off length is set. Up, Down, Home and End move between the presets. When the menu closes, focus goes back to what had it, and after a pick to the main button.
  - **Picking a preset** uses it, is read out, and ends a one-off length, also when it's the preset in use already. With a one-off length set, none has the tick.
  - **Closing it:** Esc puts back the length from before. E, Enter in the number, and a press beside the menu keep it, and a press beside it does what it's on. With the cursor in the number E does nothing, as in any field.
  - **A pencil and New preset** leave distraction-free and open that preset under the card on the Focus page, a new one with the cursor in its name. At 12 presets New preset goes. [D-195]
  - **Presets that can't be read:** their one line (6.1) and "Just this once", and nothing else.
  - **Size:** under the bar, 16 px from the bottom of the window. If it's longer all of it scrolls, not the rows by themselves, and it is never lower than 200 px high: with less room than that it moves up. A name that is cut short has a tooltip.
- **Trouble** doesn't show here. The lines of 6.10 show once you leave, and screen readers hear them when they appear. Known limitation, accepted: closing the tab from here can lose a session that couldn't be saved. The messages at the bottom do show, with their Undo.
- **Read out:** "Distraction-free on" or "Distraction-free off" after D or Esc, and everything the timer says on the Focus page.
- **Motion:** the parts that both have fly to their new place, and are never see-through on the way. With reduced motion it switches at once.

---

## 7. Offline use and sync

| Rule | Detail | Ref |
|---|---|---|
| Offline-first | Finished sessions and edits are saved on the device first, then uploaded when online. The timer never waits for the network. | D-17 |
| Offline scope (v1) | The timer keeps working if the connection drops **while the app is open**. Opening the app with no connection (service worker / PWA) comes in phase 7. | D-17 |
| Local durability | After a session is saved, the app asks the browser for **persistent storage** so saved sessions aren't cleared when disk space runs low (never on page load; if not granted, at most once every 30 days). Until sync, the browser holds the only copy. | D-83 |
| Idempotent upload | Each session has a UUID created on the device. Re-uploading the same session never creates a duplicate, never undoes an edit and never brings back a deleted session. | D-16, D-148 |
| Session conflicts | None for its times, length, day, stretches and outcome: they never change. For its task name, tag, note and deletion, the most recent change wins, per session. | D-08, D-148 |
| Living notes | The most recent change wins, per task name. | D-16, D-147 |
| Settings, preset and tag conflicts | **Most recent change wins, per item**, including a preset's place in the order. Deleted tags and presets are kept as "tombstones" so the deletion syncs to other devices. | D-16, D-151 |
| What "most recent" means | The order in which changes reach the **server**, by its clock, not device clocks. | D-16 |
| Known limitation | A note edited on two devices while one is offline keeps only the later version. | D-148 |
| Sign-out | Upload everything that hasn't synced first (sessions, edits, living notes, tags, presets, settings), then clear all local data from the device. If something can't be uploaded, the app says so and offers **Sign out anyway**, which loses it. | D-18, D-166 |
| Live timer sync | Not in v1 (later list). The task name and tag on the card stay on their device. | — |

---

## 8. Privacy and data

### 8.1 Data inventory [D-22, D-167]
| Where | What is stored |
|---|---|
| External ID (identity) | Email address, password (managed by Microsoft; the app never sees it). No name or other profile fields. |
| App database | Anonymous user ID from the token (Entra object ID), sessions with their **task names and notes**, living notes, tags, presets, settings. **No email, no name.** Task names and notes are personal text and are stored **as typed**, for now: Azure SQL's built-in encryption covers the files and backups, but anyone who can query the database, or has an exported copy, can read them. To be looked at again at the start of phase 4, before the app is public. [D-167] |
| Browser storage (device) | **IndexedDB:** sessions, living notes, the in-progress timer (versioned, checked before use) [D-66, D-87, D-104], presets and tags (deleted ones kept with a deleted flag) [D-91, D-102], settings [D-114], and when persistent storage and notification permission were last asked for [D-83, D-113]. **localStorage:** the theme choice only [D-53]. Cleared on sign-out (the theme choice may stay), except from the "full" page [D-18]. |
| Logs (Application Insights) | Anonymous user ID only. Never emails, tokens, passwords, **task names or notes**. Client IP addresses are not stored (Application Insights default IP masking kept on). |

A session under 15 minutes is never stored, but a note written during it stays with its task.

### 8.2 User rights
- **Export** (phase 3, step-up MFA required): one button downloads both files, a CSV of sessions and a JSON of everything (sessions, living notes, tags, presets, settings). Both include task names and notes. In the CSV, a name or note that starts with `=`, `+`, `-` or `@` gets a `'` in front, so a spreadsheet doesn't run it as a formula. [D-21, D-168]
- **Account deletion** (step-up MFA required, a line suggesting to export first, type "delete" to confirm): [D-19, D-166]
  - App data is hard-deleted immediately.
  - The identity account is deleted via Microsoft Graph. Entra keeps it in deleted users for 30 days, after which it is purged automatically.
  - Data in Azure SQL automatic backups expires with the backup retention window (typically 7 days; confirm in phase 4).
- **Changing the email** (step-up MFA required): still to be designed and planned (section 15).
- **Inactive accounts:** not deleted automatically in v1. [D-20]

### 8.3 Privacy page
A plain-language privacy page in the app describing 8.1 and 8.2, including the 30-day identity purge and backup retention. It says that task names and notes are stored as you type them. The words in the design are a draft: check them against 8.1 and 8.2 before anyone signs up. [D-166, D-167]

---

## 9. Security requirements

- **Authorization:** every API query is scoped to the user ID taken from the validated access token, never from the request body or URL. Users can only ever read or change their own data. Automated tests must prove this.
- **Token validation:** the API validates signature, issuer, audience and expiry on every request.
- **Step-up:** sensitive endpoints require the authentication context claim (section 2).
- **Least privilege for user deletion:** the API's identity uses the Microsoft Graph application permission **User.DeleteRestore.All** (not User.ReadWrite.All) in the external tenant. Exact credential approach (managed identity / workload identity federation vs. certificate in Key Vault) is designed in phase 3/4. Changing a person's sign-in email through Graph needs a further permission, **User.ManageIdentities.All**; whether to grant it is part of designing Change email (section 15).
- **Secrets:** none in code. Key Vault + managed identities. `.gitignore` covers secrets, `.env` files, Terraform state and real `.tfvars` from day one.
- **Repository:** public; secret scanning, push protection and Dependabot alerts on. Maintainer account uses two-factor authentication; commits use the GitHub noreply email. [D-40, D-44]
- **Protected `main`:** a repository ruleset with **no bypass, including for admins**: changes reach `main` only through squash-merged pull requests whose `ci` check passes (lint, typecheck, tests, build); linear history; no force pushes or deletion. [D-45, D-48, D-49]
- **CI supply chain:** workflows use a read-only token and only the `pull_request` trigger; only GitHub-created actions are allowed, pinned to full commit SHAs (enforced by repo setting); fork workflows from first-time outside contributors need approval; Dependabot proposes monthly grouped updates, reviewed and never auto-merged. [D-48, D-50, D-51]
- **Content Security Policy readiness:** the web app uses no inline scripts and loads nothing from third-party hosts (fonts are self-hosted), so phase 4 can serve a strict CSP header (scripts, styles and fonts from the app's own origin only). [D-53, D-55]
- **Azure access:** RBAC with least privilege; admin roles assigned to specific identities only; break-glass account documented.
- **Free text is untrusted:** task names and notes are shown as plain text, never as HTML, in the app and in anything made from them. In the exported CSV they can't run as formulas (8.2). They never reach logs, error reports, console warnings or notifications. [D-147, D-167, D-169]
- **Stored browser data is untrusted:** the saved timer record, presets, tags, settings, living notes and sessions read from storage, and a timer, sessions or edits handed over from another tab, are checked like API input before use; anything that fails is discarded (a timer with a notice; a preset, tag or living note stays stored but hidden; a setting falls back to its default; a session stays stored but is left out of every number). A message from another tab that tags, settings or sessions changed carries no data: each tab reads them from the database itself. Sessions saved before the redesign have no name, note or deleted flag and still pass. [D-87, D-89, D-91, D-102, D-103, D-114, D-127, D-148]
- **Input validation:** the API re-checks every timer, preset, tag and setting value against sections 3.3, 3.6, 6.1 and 6.7, and every task name (up to 120 characters) and note, whatever the client sends. A note is up to 5,000 characters as typed, but up to 100,000 pass, because two can be kept as one (3.7) [D-178]. Session records are checked too: focused time at most the planned length, stretches inside the session's start and end, not overlapping each other, and summing to the focused time [D-63]; a tag ID, if present, must be one of the user's own tags, deleted or not [D-102]. An edit to an uploaded session can change only its name, tag, note and deleted flag; the API refuses any other change to it. [D-148, D-169]
- **Account cap and email verification** limit abuse that could exhaust the free database allowance.

---

## 10. Architecture and tech stack

Every client (web, then desktop, phone, watch) talks to the same Azure-hosted API.

| Component | Choice |
|---|---|
| Web front end | **React + TypeScript, built with Vite** [D-39] |
| Routing | **React Router**, clean URLs (`/`, `/history`, `/tag/ID`, `/settings`, `/privacy`); `/stats` and `/tags` redirect [D-54, D-164] |
| Font | **Inter** via Fontsource, bundled with the app [D-55] |
| Browser storage | **IndexedDB** through the small `idb` library, one versioned database (localStorage for the theme choice only) [D-39, D-53, D-84, D-85] |
| Front-end tests | **Vitest** for logic; screens stay thin (display only) and are checked with a smoke render test and a manual checklist; browser-level smoke tests run against the deployed app from phase 4; storage tests use `fake-indexeddb`, an in-memory IndexedDB [D-39, D-52, D-69, D-84] |
| Linter | **Oxlint** (create-vite default), React hooks rules on [D-47] |
| Node.js | **26 LTS**, major version pinned in `.nvmrc` [D-43] |
| API language | **TypeScript on Node.js 26**, in the same repository, sharing the client's record checks (spec 9) rather than a second copy [D-139] |
| Database for development and CI | **SQL Server 2025 Developer edition in a container** (Docker Desktop locally, a fresh service container for each CI run), using only what Azure SQL Database supports [D-140] |
| API framework | **Fastify**, with its request validation (shape only; the shared checks decide validity) and structured JSON logs that leave out tokens, emails and request bodies [D-143] |
| Database migrations | Numbered `.sql` files applied in order by a small runner, one transaction each, recorded in a `schema_migrations` table with a checksum; applied files are never edited [D-144] |
| Hosting | Azure Container Apps (consumption plan, scale to zero) |
| Authentication | Microsoft Entra External ID (external tenant) |
| Database | Azure SQL Database (free offer, auto-pause when limits reached), from phase 4, with Entra-only authentication [D-140] |
| Secrets | Azure Key Vault + managed identities |
| Access control | Azure RBAC, least privilege |
| Infrastructure as code | Terraform |
| CI/CD | GitHub Actions: required `ci` check on every pull request; feature branches + squash-merged pull requests; Dependabot version updates [D-45, D-48, D-51] |
| Monitoring | Application Insights + Azure Monitor alerts, daily log cap |
| Source control | GitHub, public repo `focus-logbook`, MIT license, SHA-1 object format, `main` protected by ruleset [D-40, D-46, D-49] |

### 10.1 Conceptual data model
Exact server schema is designed in phase 3. The browser stores the same shapes in IndexedDB: one database, `logbook`, one store per kind of record, each added by a tested versioned upgrade; sessions keyed by their UUID with an index on the local date [D-85]. **The redesign brings database version 6 and saved timer format 4** (slice R1), **then version 7 and format 5** (slice R6a).

- **User:** internal ID, Entra object ID (unique), created at (UTC).
- **Session:** ID (device-generated UUID), user ID.
  - **Never changes:** started at (UTC), ended at (UTC), local date, IANA time zone, UTC offset at start, planned length, focused seconds, running stretches (list of start/end UTC pairs; sum = focused seconds) [D-63], outcome (`completed` / `stopped_early` / `auto_ended`), received at (server UTC).
  - **Can change** [D-148]: task name (optional), tag ID (optional; may name a deleted tag, which reads as no tag [D-102]), note (optional), deleted flag, and when any of these last changed (server UTC once synced). Sessions from before version 6 have only the tag, and stay valid.
  - Phase 3 stores the stretches as a child table or JSON column.
- **Living note** [D-147]: user ID, task name, the name as the comparison function reads it (unique per user), text, the session that has a copy of exactly this text (or none) [D-178], updated at (server UTC). In the browser, one more can exist for sessions without a name; it is emptied once it has been saved with a session and the break is over (3.7). An emptied or deleted one is kept with empty text, with no deleted flag [D-173].
- **Tag:** ID (UUID), user ID, name, deleted flag (tombstone), updated at (server UTC). Listed A–Z, so no order is stored. Never hard-deleted while sessions point at it, except when the account is deleted [D-102].
- **Preset:** ID (UUID), user ID, name, focus length, short break, long break, long break after N sessions, place in the order [D-151], deleted flag, created at (UTC), updated at (server UTC).
- **Settings:** user ID and one item per setting, Chime on/off (off = mute) and Keyboard shortcuts on/off [D-76], each with its value and updated at (server UTC). The browser stores one record per setting, keyed by its name, with the device's change time [D-114].
- **In-progress timer (this device only, never synced):** one record with a format version, the timer state and when it was saved [D-86, D-87]. It names the preset in use [D-93] and the tag on the card [D-104]; **format version 4 adds the task name** [D-147]. A version 3 record is read as a timer with no name; versions 2 and 1 are still read. **Format version 5 adds** whose note is on the card, what was written while a name waits to be looked up, and which session a break follows; the text of a living note stays in its own record. A version 4 record is read as one with no name waiting. [D-178] A new format version always comes with a database upgrade (an empty step if nothing else changes), so tabs compare only the database version [D-95].

---

## 11. Operations

- **Cold starts accepted.** After idle periods the API scales to zero and the database auto-pauses; the first request can be slow. If the device already has something to show, the app opens right away and syncs behind it. Only when there is nothing to show yet does it say "Waking up the server". No always-on instance. [D-24, D-166]
- **Single-page app fallback:** the web server must return `index.html` for unknown paths, so a reload or bookmark of `/history` works. Vite's dev server does this automatically; the phase 4 container configuration must do it too. [D-54]
- **Always the newest version:** the web server tells the browser to check for a newer `index.html`, and any other file without a hash in its name, every time (`Cache-Control: no-cache`). Files with a hash in their name can be kept for good. Otherwise Reload tab and Open a new tab could load the old version again. Part of the phase 4 container configuration. [D-95, D-170]
- Application Insights with a daily ingestion cap; Azure Monitor alerts (budget, error rate, details in phase 4).
- **Post-deployment smoke test** (phase 4): after each deployment, a browser-level test opens the live URL and checks that the Focus page loads and a timer can start. [D-69]
- Practice incident and write-up in phase 5.

---

## 12. Cost rules

- Stay within Azure free tiers wherever possible.
- **A budget alert must exist before any other Azure resource is created.**
- Any resource or setting that could cost money is flagged with an estimate before it is added.
- Tear down unused resources.

### 12.1 Known costs (all deferred, none in phases 1–5)
| Item | Approx. cost | When |
|---|---|---|
| Apple Developer Program (covers Mac signing/notarization, iPhone App Store and Apple Watch; one membership) | ~$99/year | Mac desktop app, native iPhone or Apple Watch |
| Windows code signing (e.g. Azure's signing service) | ~$10/month (confirm at the time) | Phase 6, only if distributing to others |
| SMS MFA in External ID | Per-message add-on | Not planned |
| Always-on API instance | A few dollars/month (estimate) | Not planned (D-24) |

GitHub: public repo, GitHub Actions on standard hosted runners, rulesets, secret scanning and Dependabot are free for public repositories.

---

## 13. Platforms and roadmap

| Phase | Scope | Status |
|---|---|---|
| 0 | Interview, spec, design mockups | **Done** (2026-12-08) |
| 1 | Core timer and settings, running locally (both themes) | **Done** (2026-12-19; slices 1–11b, 2026-12-08 to 2026-12-19: repo, CI, protected `main`, app shell, timer logic, timer screen, time edit popover and keyboard shortcuts, blue palette, saving sessions and Today's total, resume after reload and one tab in charge, presets, tags with the picker and the Tags page, settings, alerts and the pop-out mini timer). Includes the pop-out mini timer (D-71). The README rewrite and screenshots moved, in the end to just before phase 3 (D-129, D-138, D-192). |
| 2 | Streaks and heat map (Stats page) | **Done** (2026-12-20; slices 13–16, planned 2026-12-19, D-123 to D-137: stats logic, the Stats page, the heat map, the streak in the footer and the pop-out's numbers). The wrap-up slice was dropped: the manual test checklist moved to phase 5 (D-138), and the README to just before phase 3 (D-192). |
| Redesign | The new design from `design/`: the Focus page, History, tag pages, task names and notes, and the new name (D-145 to D-165, D-168 to D-191), in slices R1 to R12 and one small PR after them. Then three changes to it: Focus and its stopwatch, symbols, and the list of presets (D-193 to D-195, slices R13 to R15), and two small ones from using it: what the mouse shows, the trash can and the icon (D-197 to D-199 and D-201, slice R16), and a note with every session (D-196, slice R17) | R1 to R15 **built** (December 2026), R16 and R17 **built** (January 2027). Not live until phase 4 |
| My TickTick times | A script of my own, run once, outside the public repo (D-200) | After the README, before phase 3's first sign-in |
| 3 | Accounts and database (sync), with the account screens from handoff 4.16 (D-166) | **Planned** (approved 2026-12-21), after the redesign. Runs locally against a SQL Server container (D-140); starts with the budget alert, then the external tenant and app registrations, set up by hand with a runbook (D-141) |
| 4 | Azure deployment: Terraform, GitHub Actions, Key Vault, RBAC, monitoring | Starts by looking again at how task names and notes are protected (D-167). The budget alert is already there from phase 3 (D-141) |
| 5 | Ops polish: the README's architecture diagram, `docs/manual-test-checklist.md`, security write-up, practice incident | The README's text and screenshots are done, before phase 3 (D-192) |
| 6 | Desktop app wrapping the web front end, with pinned always-on-top mini timer | **Windows first**, macOS later [D-26] |
| 7 | Phone: installable web app (PWA) first, native only if needed | **iPhone** [D-27] |
| 8 | Watch app | **Apple Watch** (native, requires Mac + Xcode) [D-28] |

Platform notes:
- A cross-platform desktop wrapper builds Windows and macOS from the same code; the extra work for macOS is mostly testing and Apple signing (cost). Wrapper choice is made in phase 6.
- On iPhone, a web app in the background can't reliably sound an alarm when the timer ends. This may push toward a native iPhone app in phase 7.
- The desktop, phone and watch apps each get their own design later. So do the other formats of the app's icon that they need (D-199). The redesign covers the web app in any window size.

---

## 14. Test priorities (logic that's easy to get wrong)

**Timer and sessions**
- 15-minute threshold: 14:59 discarded, 15:00 saved; focused time summed across pauses.
- Pause auto-end at exactly 60 minutes; save vs. discard depending on focused time.
- Timer and preset validation: focus 15–180, short break 1–30, long break 5–60, sessions 2–8; the app holds a typed number to the nearest limit, and the API rejects one outside it.
- Long break comes after the configured number of counted sessions; a stopped-early session with 15+ minutes counts, a discarded one doesn't; skipping a short break keeps the count; taking or skipping the long break resets it; the count resets when the local date changes (a 23:55 session fills a dot on its start day). [D-60, D-62]
- After Stop: 15+ minutes focused → break offered; under 15 → fresh focus timer. [D-61]
- After auto-end with 15+ minutes focused: saved, fills a dot, no break offered, fresh focus timer; if that dot made a long break due, the count resets. [D-65]
- End times: a session that reaches zero while the device sleeps ends at the moment it reached zero; auto-ended ends 60 minutes after the pause began; a paused break ends after 60 minutes. [D-64]
- Running stretches: one per running period, inside the session's start/end, non-overlapping, summing exactly to focused time. [D-63]
- Progress bar and remaining time calculated from timestamps (correct after a background tab or a pause).
- Stop and Undo: at 14:59 focused, Stop resets the timer, saves nothing and offers Undo, which brings the session back paused with the same time left; at 15:00 it saves, fills a dot and offers the break, with no message; Undo does nothing after a new session has started, and is gone after a reload, Use here or an hour on pause (59:59 after the stop it still works; a session paused 50 minutes before the stop has 10 left); Skip break never asks. [D-149, D-174]
- Just this once: 14, 15, 180 and 181 for focus, 0, 1, 30 and 31 for a short break, 4, 5, 60 and 61 for a long one, held to the limits; only before a start; changes that run only, not the preset; the saved session's planned length is that value; it lasts until the session finishes or a preset is picked: it is still there after a Stop at 14:59, after the preset in use was changed (also past the same number) or deleted, and gone after 15:00, after an hour on pause, after a reload before Start, and once the preset's own length is typed; Esc puts the length back; a click on Start focus keeps it and starts. [D-35, D-150, D-177]
- Resume after reload: a running or paused timer continues; one that finished or auto-ended while the app was closed is recorded at the real moment; the task name and tag come back; what was open, a one-off length set before Start and Undo don't; an offered break is dropped on a later local date; a session, its note and the timer record are saved together or not at all. [D-66, D-86]

**Task names and notes** [D-147]
- Names of 0, 120 and 121 characters; notes of 0, 5,000 and 5,001; counted in Unicode characters. A letter typed in the middle of a full name or note isn't taken, and its last letters stay; a paste is taken as far as it fits. A stored note of 100,000 passes, one of 100,001 doesn't. [D-178]
- Matching ignores capitals and spaces at the ends, and happens only on Enter, leaving the field or Start, and not when the name is the same as before: typing "Reply to emails from Dana" when "Reply to emails" exists keeps the tag and the note already written.
- The name is saved as it's typed: a reload keeps it, and a session that ends keeps it as it was at that moment. Enter keeps it and Esc puts the old one back, both with focus on the main button, and that Enter doesn't press it. [D-174]
- Entering an earlier task's name brings back its last tag and its living note, on a break too; one whose last session had no tag, or a deleted one, leaves the card's tag; renaming a task with no finished sessions takes its note along; no change of name ever drops or replaces a note. A note written without a name, or under one with no finished sessions, ends up under the note of the task you enter; one under a name whose only session just ended, or still waits to be saved, stays with that name. [D-178]
- Every finished session with a name gets a copy of the note as it is when the session ends [D-196]: four in a row without typing have the same one; so does one after a session of another task, after a reload, on the next day, and one that ended while the app was closed. With an empty note, or only spaces, it gets none, and neither does one that ends while another name is being typed. While a name waits, each session gets what was written since. Sessions from before keep what they have. Writing during the break goes to the session that just ended, also after a reload, and not to one that was deleted, renamed or changed elsewhere meanwhile. Editing an older session's copy changes neither the card's note nor the copy the next session gets. [D-178, D-196]
- No task name: the session keeps its note, and the next one without a name starts empty after the break; after a session too short to save, the note is still on the card. Typing in it as the break ends keeps it there until you leave it, and its last words are saved with that session. [D-178]
- Editing the newest session's note changes the living note only if the two matched; editing an older session's never does.
- In a tab that can't read its sessions, entering an earlier task's name changes neither the tag nor the note. After the hand-over, or once the sessions can be read, that task's tag and note come back; text written after the name was entered is added under its note, once; with nothing written, the old task keeps its own note. A note only that tab changed replaces the stored one; one changed in another tab meanwhile keeps both texts. [D-172] The same after a reload, after Use here and after both, while the name still waits. Two notes of 5,000 are kept whole, the session that gets them passes its check and stays in every total, and no letter can be added until it's under 5,000 again. A text that is already in the other isn't added twice. [D-178]
- Random runs of all of this, with reloads, two tabs, Use here, reads and saves that fail and work again, midnight, renames and deletes: every word that was typed and not deleted is in a note somewhere. [D-178]
- Names and notes show as plain text (`<b>`, `<script>`) and never appear in a console warning, log or notification.

**Changing finished sessions** [D-148]
- Renaming, retagging or deleting changes only that session; its times, length, day and outcome can't change, in the app or through the storage layer.
- The living note moves with a rename only when no other session has the old name, it isn't on the card, and the new name has no note.
- Deleting updates today's total, the bars, the grid, the streaks, the year's line and tag pages, and leaves the dots; deleting the only session of a day can break a streak, and Undo restores it.
- Deleting a task's last session deletes its living note unless the task is on the card; Undo brings back both.
- An edit in one tab shows in the others without a reload.
- Work on this again: the card gets that session's own tag, or none, also on a break; the note that was on the card stays with its own task, with no finished sessions too, and one without a name stays without one. [D-179]
- A session and its living note change together or not at all, also when the save fails halfway. A delete right after typing in the row waits for the last letters, so Undo brings those back too. [D-179]
- A row that comes back with Undo doesn't drop in, and one that just finished does. A row with the cursor in it survives midnight, a delete in another tab and a read that fails, and the letters typed then don't run as shortcuts. [D-179]
- Undo: puts back only that one thing and keeps later changes; the countdown pauses on hover and on keyboard focus; Ctrl+Z works after the message has gone until the next change, and not in a text field; outside one, the browser's own undo never runs, so a second or held Ctrl+Z leaves the task name alone; in one, more Ctrl+Z than there is to undo changes no other field and doesn't move the cursor [D-178]; a new message replaces it. [D-152, D-174]

**Presets** [D-91, D-150, D-151]
- At most 12 (deleted ones not counted); names 0/1/24/25 characters, a letter typed in the middle of a full one isn't taken [D-190], spaces at the ends removed, unique ignoring case; an emptied or taken name goes back; the last preset can't be deleted; Pomodoro has the fixed ID on every device and is added only when the store is created; a preset that fails a check is left out, and the record is never logged.
- Changes are refused while a session or break is running or paused and while a break is on offer; picking one changes the length and drops a one-off length, and the dots keep their count; changing the one in use updates the timer unless a one-off length is set.
- Order: existing presets keep the order they were added; moving one changes only its record; Alt with Up or Down moves the row with focus, which keeps it; it survives a reload. A drag saves once, on letting go, picks nothing, leaves the list open with focus on the row, and Esc puts it back; near an edge a long list scrolls; on a touchscreen a swipe over the rows scrolls, and only a hold lifts one. In distraction-free's menu and in the pop-out neither moves anything. [D-151, D-177, D-195]
- The list [D-195]: opens with focus on the preset in use, by the name, by E, and by E from another page; Space right after E closes it and changes nothing but a one-off length, which it ends, and the next Space starts; Up, Down, Home and End stop at the ends; with "Just this once" set no row has the tick, and picking any row ends it. With notes open it opens too and they stay; N, T, a session's tag list, Start focus and going to another page close it, and a press on Start focus starts at once. Tab past the last button and Shift+Tab before the first close it, with focus on what comes next. With a session's row open too, the first Esc closes the list and the second the row.
- Opening it [D-195]: near the bottom of the window it opens above the name, whole, and stays on that side while one preset is changed. With 6 presets or more, half of the sixth row shows, with a mouse and on a touchscreen, and the one in use is in sight. "E", Space and Space pressed in one go on another page, on a slowed-down CPU: the session runs.
- Start with the list open [D-195]: with Deep work (50 minutes) in use, New preset and then a press on Start focus starts 25 minutes, and the new preset is stored. From 561 px up, the dots and the main button are where they were before, with 4 and 8 sessions, "Pomodoro" and 24 × "W"; from 390 to 560 px they are with "Pomodoro" and 4 sessions.
- Changing one that isn't in use [D-195]: the clock, the dots and the preset in use stay as they are, and the change survives a reload. Deleting it leaves the one in use, and Undo brings it back in its place, not in use. Esc in a number puts it back, the next one leads to the list, and the one after closes it. Enter in a number or in the name leads to Back, and a held Enter goes no further.
- A new preset nobody touched goes away, and going back to the list or closing it brings back the one before, also when another page opens, on a reload and at Use here; it is never stored, never handed over, and doesn't count as unsaved in an out-of-date tab; the first change stores it, and so does Start. [D-177]
- Deleting the one in use picks the first. Undo puts it back in its place and in use; only in its place after another pick or a start; with a number when its name was taken meanwhile; not after a reload or Use here. [D-152, D-177]
- A name on its way through a taken or an empty one is never stored that way; left like that, the old name is back, also when the page is left. [D-177]
- Presets that can't be read: one line in the list, nothing there changes a preset, the stored ones stay as they are (Pomodoro too), and the preset in use is back after a reload or Try again. A change that can't be saved stays on screen, and the next step or Try again saves it once. [D-91, D-177]

**Tags** [D-42, D-102, D-103, D-154]
- Tags: at most 30 (deleted ones not counted); names 0/1/24/25 characters, spaces at the ends removed, unique ignoring case ("az-104 study" clashes with "AZ-104 Study"; a deleted tag's name is free again); listed A–Z ignoring case, numbers in order; a tag read from storage that fails a check is left out, and the record is never logged; two tabs adding the same name, or the 31st tag, at once: one succeeds, the other gets the message (checked inside the transaction). [D-42, D-102, D-103]
- Tag on the card: kept after a break, Stop, a discarded session, an auto-end, a reload, Use here and a date change; a session is saved with the tag on the card when it ends; deleted in this tab or another, it is dropped at once, even during a session; Undo puts it back unless another was picked; if tags can't be read, it is kept. [D-100, D-103]
- The list: T and the pill open it before and during a session, never on a break or in distraction-free; typing filters and finds tucked tags; the row that adds a tag shows only when none matches exactly, and at 30 says the limit; Enter picks the highlighted row; Esc, Tab and a click outside change nothing; a pick is read out, again when repeated; an add that can't be saved changes nothing. [D-101, D-107] T and then Enter with nothing typed changes nothing, with a tag on the card and without one; "No tag" is there only when there is one to take off; a tucked tag that is the current one is in the list. In a row: the session gets the tag and the card doesn't; focus is back on the row's tag; on a tag's page the session goes, "Moved to Reading." or "Tag removed.", and Undo brings it back there; with the list open, the row survives midnight and a delete in another tab. [D-186]
- The list, in detail [D-186]: nothing is highlighted until you type or press an arrow key, nor once the field is empty again; the limit shows only when nothing matches; near the bottom of the window it opens above the tag, whole, and its field doesn't move while you type; opening it closes the list of presets. In a row: a session that ends, a break and Stop leave it open with the cursor in it; T, Space, S, E and N do nothing to the timer, also while it is one line, where T closes it; a pick in a session deleted elsewhere is saved without a message; a pick that can't be saved leaves the old tag.
- The list while you type [D-191]: with Design, Garden, Reading and Writing, "g" gives Garden, Design, Reading, Writing and Add "g", with the highlight on Garden, and Enter picks it. "GAR" and " gar" find Garden; "app" finds "Wellspent app". A name that is exactly the text comes first. With six rows or more, half of the sixth shows, with a mouse and on a touchscreen.
- Typing in a row on a tag's page, or with its tag list open, when that tag is deleted in another tab: the page, the row and the cursor stay, and every letter is saved. Once you leave it, the page shows "Nothing here", with focus on its title. When the tags can't be read any more, an open list closes, with focus on the row's tag. [D-179, D-186]
- Sidebar and tag pages: A–Z; each tag's time today, blank if none; a tag with no session and no change in the last 30 days tucks away and comes back when used; one added or renamed today stays, even when its only session is 31 days old; adding a name that exists goes to that tag; New tag is gone at 30; renaming keeps the ID and the address; deleting leaves its sessions in History without a tag. [D-154, D-171] Last used or changed 30 days ago it stays, 31 days ago it tucks away; the one on the card stays; an out-of-date tab tucks none away and brings none back. [D-186]
- New tag [D-186]: Enter opens the new tag's page, leaving the field stays, Esc adds nothing, and so does an empty field; "reading " goes to Reading; another window in front changes nothing; Enter adds it once, not again as the field goes; a name that can't be saved stays in the field, and Enter tries again; in a narrow window Esc closes the field before the sidebar.
- The name in a tag's title [D-186]: the sidebar follows when you finish it; an emptied, a taken and an unchanged one go back; Enter and Esc leave focus on the title, and the next letter isn't typed into the name. A delete in another tab, midnight and tags that can't be read leave the page and the cursor there until you leave the field.
- Deleting a tag and Undo [D-186]: from the Focus page it opens the tag's page, from History it stays; the tag is back on the card, also in the middle of a session and when both were done in a tab without the timer, but not after another tag or "No tag" was picked; "Reading 2" when the name was taken; with 30 others it says the limit; a session that ended in between keeps no tag.
- Start a session [D-186]: before a session, and with a break on offer, running or paused; the break is skipped, a long one starts the round over, and no chime plays; the name is empty with the cursor in it, the tag is on the card, and the old task keeps its note.
- A tag's sentence [D-184]:
  - Today is Monday, December 21, with 25 minutes on each of Friday, Saturday and Sunday: "25m this week, and 3 days in a row. 1h 15m in all.", an empty bar for today and no reminder, also when another tag already has a session today. A session with this tag today makes it 4 days. Without one, the streak is gone at midnight, and "25m this week, 1h 15m in all." is left.
  - Today is Sunday, December 20, with sessions on Thursday to Saturday: "Nothing yet this week, and 3 days in a row." With only Saturday's: "Nothing yet this week, 25m in all."
  - On December 21, a tag last used on December 15 still has its bars, and one last used on December 14 says "last used December 14." and has none. On January 2, 2027 that one says "last used December 14, 2026."
  - Today is Monday, December 21, and its only session is dated Tuesday: "25m this week, 25m in all." with seven empty bars. Dated three weeks ahead, or today is Saturday and it's dated Sunday: "Nothing yet this week, 25m in all." Neither says "last used", and neither tag tucks away, even when it was added and changed more than 30 days ago.
- While tags can't be read: the tag on the card keeps its name, says "Tag" if the name was never read and is the symbol with none chosen; the pill and T open one line with no field and no tags, on the card and in a finished row, and nothing there changes a tag; T again, Esc, Tab and a click outside close it; a session that ends keeps its tag, and so does the timer at Use here; a tag's page can't be renamed or deleted; an out-of-date tab's sidebar keeps its tags, with no times and no New tag; a tab waiting for an update shows none; Start a session is hidden then, and in a tab without the timer, where Work on this again is hidden too. [D-103, D-106, D-170, D-172]

**History and numbers**
- Today's total: only saved sessions with today's local date; seconds summed before rounding down (two 15:30 sessions = 31m); a session started at 23:55 counts toward its start day; blank at zero; refreshes when the date changes; hidden while sessions can't be read; overlapping time counts once. [D-82, D-135]
- Today's finished list: only saved sessions with today's local date, the newest start first; "Focus" without a name; no tag when it was deleted; a start time in the session's own time zone, also after travelling; 59 minutes read `59m`, 60 `1h` and 90 `1h 30m`. A session that joins while the page is open drops in once, and a second read of the sessions doesn't cut that short; none does when the page opens. At midnight the list, its heading and the total go, also in a tab where nothing runs. [D-175]
- Midnight crossing: session started 23:55 counts toward the start day.
- Time zones: local date stored from the device's zone; DST days (23/25 hours); travel between zones.
- Week boundary: "this week" runs Sunday 00:00 to Saturday 23:59 local; a Saturday-night session counts toward that week.
- Last 7 days: rolling window ending today, including days with zero focus.
- Streaks: alive today, at risk (last day yesterday), broken (two+ days ago); shown from 2 days; a streak that includes yesterday shows the reminder at 00:00, not 0; the reminder stays until a session dated today is saved (one started at 23:50 and saved at 00:20 doesn't clear it); a streak day 1 or 2 days after today counts as today, and one 3 or more days ahead doesn't count toward the current streak; the longest streak is never shorter than the current one; on a tag's page, only that tag's sessions make streak days. [D-127, D-154, D-159]
- Overlapping sessions counted once in totals, the bars and the grid, from their running stretches, only between sessions with the same local date; session counts ignore overlap. [D-127]
- Periods: a session at 23:55 on a Saturday counts in that week; one at 23:55 on December 31 counts in that year, not the next; February 29 (2028) and DST days are one day each. [D-127]
- The grid: 26 columns ending with the current week, Sunday at the top; shading boundaries at 0, 30, 31, 60, 61, 120 and 121 minutes, from whole minutes rounded down (30 min 59 s is the first step); arrows move 26 weeks and move the list, not the sentence or the bars; no arrows under half a year of sessions; greyed but focusable at the ends, with their reason; the year's line counts the year the grid ends in, across a New Year too; the darkest shade passes 3:1 in both themes; History opens on the latest. [D-124, D-153]
- The grid's heading and the year's line [D-182]: on December 26, 2026 "July to December 2026", and one step back "January to June 2026" with "this year"; on January 2, 2027 "July 2026 to January 2027", and one step back "January to July 2026" with "in 2026". With no sessions in a year, "Nothing yet this year." and "Nothing in 2025.", each with the longest streak after it, and 1 session reads "1 session".
- History's sentence [D-182]: a streak of 1 isn't mentioned, going or at risk; at risk from 2 days it ends with "Focus today to keep it going.", also after "Nothing yet this week, and 3 days in a row."; with a line about trouble the reminder goes and the rest stays.
- The bars' times [D-182]: seven neighbors of 1h 40m and of 10h 45m don't touch at 390 and 320 px, and take one line from 561 px up.
- The grid by keyboard: one Tab stop; arrows move a day or a week (Down from a Saturday reaches the Sunday after, Up from a Sunday the Saturday before), stop at the ends and do nothing onto a blank day; Home and End; focus starts on today or the last day of an earlier half year; each day's name gives the date and the time (or "no focus"); the tooltip shows on hover and keyboard focus, closes with Esc and stays while the pointer is on it; a date change at midnight leaves the Tab stop on the day that has focus; the focus ring isn't covered; a click changes nothing. [D-126] Focus is never lost: from a day in the oldest week at the start of a Sunday, and from a day dated ahead whose session is deleted, it goes to the day the grid starts on; when the arrows, the numbers or every session go, to the page's title. [D-182]
- A session dated after today [D-181]:
  - Today is Monday, December 21, and it's dated Tuesday: its day is above Today, headed "Tuesday, December 22", with its total. It has a square, a tooltip and a spoken day, and End goes to it; the days after it stay blank. It counts in this week, in the year and as today for the streak. It has no bar, and isn't in today's list, today's total or the tags' times.
  - With nothing finished today and the latest other session yesterday, no reminder shows, on the Focus page or in History.
  - Today is Saturday and it's dated Sunday, or today is Friday and it's dated Sunday: only in the list, and not in this week. At the start of Sunday the grid moves on, and it has its square.
  - Dated three weeks ahead: only in the list, and in the year's line if its date is in that year. It isn't in the current streak, and it can be deleted there.
  - Today is December 31 and it's dated January 1: its day is headed "Friday, January 1, 2027", it has a square and counts in this week, and the grid's heading and the year's line stay on 2026 without it. At midnight both move to 2027.
  - An earlier half year's list leaves it out.
  - Its date comes while the page is open: it's under Today, with nothing dropping in, and a row that is open there stays open with the cursor where it was.
- Day headings: "Today", "Yesterday" (across New Year too), then the weekday and date, with the year only when it isn't this year: on January 2, 2027 "Thursday, December 31, 2026", and on December 31, 2026 "Wednesday, December 31, 2025". [D-181]
- History's list [D-182, D-183]: every session once, newest day first, the newest start first within a day, each day's total with overlap counted once; the next month loads by scrolling and with Tab held down, past gaps of more than a month, until the first session ever; under a half year with no sessions it starts with the next older one; an arrow closes an open row, keeps its new name and starts the list over; pressing History starts it over at the top. A row you're typing in stays, with its day, also when it was that day's only session. After a delete, focus goes to the next row, also in the next day, and Undo brings back the row, its day and the focus. Work on this again goes to the Focus page, with focus on the main button. With 6,000 sessions saved and 1,500 rows loaded, no letter in a row, no second of a running timer and no new month blocks the page for more than 50 ms.
- The new History gives the same totals as the old Stats page for the same sessions (slice R7).
- Number format: 99h 59m, then 100h; spoken forms ("1 hour 15 minutes", "312 hours"). [D-127]
- Stored sessions: one that fails the session checks is left out of every stat, stays stored and is never logged; a read that fails, the first or a later one, hides the list and every number, says "Your sessions can't be loaded right now." with Try again, and warns once in the console, "Couldn't read the saved sessions.", until a read works again, while the timer carries on; a tab reads them again when it takes the timer. [D-127, D-135, D-171]

**Screens, keys and accessibility**
- The page's name [D-193]: its title, its row in the sidebar, the browser tab with no timer running and "Go to Focus" say Focus. No page, button or title says Today, on screen or read out; the headings of the day's sessions, the last bar and "Focus today to keep it going." still do. The header says "1h 55m today", read as "1 hour 55 minutes today", and the list's heading "Finished today".
- The stopwatch [D-193]: full and gold before a session, in a tab without the timer and before the saved timer has been read; half of it left at half the time, for 25 minutes, a one-off 40 and both breaks; waits while paused; full and green while a break is on offer, and gold again after it, skipped or not. The sidebar's and the title's always show the same. With reduced motion there's no fade between the colors, and a theme that changes on the device shows at once.
- Symbols [D-194]: Notes, Stop, Skip break, an empty tag and both trash cans have no words on screen, their spoken names are those of 6.3, and each has its tooltip, with the key where 6.3 has one and without it while shortcuts are off. The same in distraction-free and in the pop-out. At 320 px the note, Stop or Skip break, and the main button are on one line, before, during and after a session and on every kind of break. In the pop-out no tooltip covers the clock or another button, at 290, 320, 380 and 520 by 110 px and in a tall window.
- Pointing [D-197]: every button with only a symbol changes color and grows by a tenth, and has no box: from 20 to 22 px, or from 18 to 19.8 px for the ones drawn at 18 (all of them in the pop-out; in the app Settings, the pencil, Back, minus and plus, and History's arrows). With reduced motion only the color changes, and a greyed-out one doesn't change. A box of 32 px (28 in the pop-out) is behind the open notes, an open sidebar, pop-out and menu, and Settings while you're on it, and nowhere else. The blue note icon gets the stronger blue. The text cursor shows over fields and over nothing else, on every page.
- The trash can of a session [D-198]: only in an open row, left of the start time, or up to 560 px at the right of the second line. Opening and closing a row moves neither the time nor the length. Up to 560 px the row stays as high as it was (24 × "W" as the tag can take one more line on a phone, at 320 or 375 px, say), and its note icon is gone while it's open. Tab goes from the tag to the trash can to the note. Its tooltip is above it and whole, down to 320 px. At 320 px nothing scrolls sideways, and a press on the first word of the note doesn't delete.
- A double-click on a closed row [D-201], where its trash can comes: with presses 60 to 400 ms apart, by mouse and by touch, nothing is deleted, the row stays open, and Space right after it doesn't delete either. 700 ms apart, the second one deletes. The same once the row was closed and opened again. By keyboard, Enter on the trash can right after the row opens deletes.
- The app's icon [D-199]: beside the name in the sidebar and in the browser's tab, the same file, and not read out.
- Keys: each key does the right thing in each timer state and on each page, and nothing where it doesn't apply; E, T and N go to the Focus page first; ignored in text fields, with Ctrl/Cmd/Alt held (except Undo and moving a preset) and on auto-repeat; Space never acts twice and never scrolls; Esc closes one thing at a time; all six off with the setting, in the pop-out too, while Esc and Undo still work; the setting applies in other tabs without a reload. [D-75, D-76, D-115, D-158]
- Keys on the other pages [D-190], from History, a tag's page, Settings and "Nothing here", before a session, during one, paused, and on a break:
  - Space starts, pauses and resumes, S stops or skips, and the page, its scroll position and focus stay. Space on a button, a switch or an open row presses that and nothing else, and on an outlined switch or a greyed arrow in History it does nothing. With shortcuts off all of them are the browser's again.
  - E opens the Focus page with the list of presets and focus on the one in use, T with the tag list and the cursor in it, N with the notes and the cursor in them, also when the notes were open already. On a break T leaves the page as it is, and so does E there and once a session has started.
  - "nstudy" typed in one go, on a slowed-down CPU, with 600 rows loaded in History: the note says "study", and the session still runs. The same for T and a tag's name.
  - A held N types nothing into the note.
  - In a field, with the tag page's menu open and in a tab without the timer they do nothing.
  - The pop-out: S in the main window moves no focus there.
- What is read out [D-190]: a start, a pause, a stop and a session that ends are said once on every page; so is the tag after Start a session and Work on this again. "Undone" once after each kind of Undo, in the window it was used in, and not when nothing came back. An hour on pause once: on the Focus page and in distraction-free over it with the line's words, elsewhere with the timer's, live and when it's found on opening the app.
- Undo after a stop at 14:59 [D-190], by the button and by Ctrl+Z, on every page, also when the stop was on the Focus page: the page stays, the session is back and paused, and focus is on something that is there.
- High-contrast colors [D-190], in a light and a dark system theme: every edge, fill and mark of 6.3 shows; the five kinds of squares can be told apart; nothing moves by a pixel against the page without them; nothing is see-through.
- Keyboard focus: after Stop, Skip break or a timer reaching zero with focus on the timer's controls, the next Space starts or pauses; with the cursor in the task name or a note, in the main window or the pop-out, a session ending leaves it there and the next letters are typed, not run as shortcuts, and the name's field goes only once you leave it [D-174]; after a delete or Undo, focus is on something sensible, never lost; after picking a preset, or closing the list with Esc or E, the next Space starts, and Space on a minus at its limit never does. [D-77, D-120, D-177]
- Tooltips: only the kinds in 6.3 have one; with the mouse it isn't there at 0.5 seconds and is at 0.7, also with reduced motion; not after a press until the pointer has left; at once with keyboard focus; Esc closes it and still does what it does otherwise; none after a tap on a touchscreen. [D-126, D-180]
- Contrast test: every text pair at least 4.5:1, progress, outline, switch and greyed-out pairs at least 3:1, and quiet text at least 3:1 at its opacity, in both themes, hover included; the quiet opacity is 1 with `prefers-contrast: more`. [D-58, D-156, D-165]
- Going quiet: only on the Focus page, and only while the clock runs, on a break too; pausing, pointing or tabbing brings a part back; the buttons at the top, the trouble lines and an open sidebar panel never fade; nothing goes quiet when another tab's clock runs. In distraction-free, hidden parts can't be focused, and a focused button doesn't fade. [D-156]
- Distraction-free [D-188]:
  - There's exactly one heading that a screen reader can reach, "Current session", before a session, during one and on a break. Leaving it, the page's own title is the only one again. [D-191]
  - From the Focus page, History, a tag's page, Settings and "Nothing here", with D and with the icon, before a session, during one and on every kind of break. D, the icon and Esc go back. With shortcuts off D does nothing, and the icon and Esc still work. In a tab without the timer there's no icon, and D does nothing.
  - From History, scrolled down to the third month with a row open: one Esc brings it all back, with the row still open. A row with a session that finished meanwhile is there and doesn't drop in.
  - Another tab takes the timer: the page behind it shows, with focus on something that is there. Back leaves it and goes back a page.
  - Space starts right after D, and right after a mouse press on the icon. After the icon was pressed with Enter, another Enter goes back.
  - The buttons are there at 2.9 seconds and gone at 3.1, only while the clock runs; a paused clock brings them back without the mouse; a mouse press on Start doesn't keep them there, and Tab onto one does. On a touchscreen a tap on the faded Stop changes nothing, and a second tap stops.
  - Undo after a stop at 14:59, from History: the session is back, paused, still in distraction-free. The same for a deleted session, tag and preset, with the page behind unchanged.
  - The menu: a pick, the preset in use while 40 minutes is set, Esc after typing 40, a click beside it after typing 40, E from a preset and E in the number, New preset and a pencil from History, 12 presets, presets that can't be read; at 1280 by 860, 844 by 390 and 320 by 640 all of it can be reached and nothing leaves the window.
  - 180:00 at 320 px: nothing scrolls sideways, also with a scrollbar.
  - A session that couldn't be saved: no line there, the line on the Focus page after leaving, and it was read out.
- Narrow windows: under 796 px the sidebar is a panel; opening it moves focus in and makes the page behind inert; Esc, a click beside it or picking a page closes it and returns focus. [D-160]
- Up to 560 px [D-191]: a finished session has its name and length on the first line, and its start time, tag and note icon (the trash can while it's open [D-198]) under them, on the Focus page, in History and on a tag's page; at 561 px everything is on one line where it fits. A press on the name goes into the name, on the tag opens its list, on the trash can deletes, and anywhere else opens or closes the row.
- At 320 px, with a 24-character name without spaces in every place a tag or preset name shows and a 120-character task name, nothing scrolls sideways and menus keep 16 px to both sides. So does the message at the bottom, and it shows whole, unless it names a task and takes more than two lines. [D-179] On a touchscreen every press area is at least 44 px, but for the exceptions in 6.3. [D-109, D-161]
- Themes: the first visit follows the device; Light or Dark wins over it and survives a reload with no flash; Auto removes the stored choice and follows the device live; an invalid stored value counts as Auto. [D-53, D-155] Each of the three shows as chosen after a reload. With localStorage blocked, Dark stays until a reload, also when the device changes meanwhile. A pick in one tab changes neither the theme nor the control in another. With reduced motion the new colors are there at once. [D-187]
- Addresses: `/stats` goes to `/history` and `/tags` to `/`; a renamed tag's address still works; a deleted tag's and an unknown one show "Nothing here"; tab titles as in handoff 4.17. [D-164]
- Pop-out: the button is hidden where the window can't open and in a tab without the timer; both windows show the same session, name and note text, while what's open is separate; it opens at 380 by 110 with nothing open every time; opening and closing notes or presets ten times leaves it the same size, even when the browser lands each resize a pixel or two off; it is never resized without a click or key press; Space, S, E and N act on it, T and D do nothing; closing it leaves the timer running; Use here in another tab, or this tab going out of date, closes it; no notification while it is open; "Not saved" and Undo show in it. [D-120 to D-122, D-157]
- Pop-out, in detail [D-189]:
  - The size: notes with 3, 10 and 30 lines, 12 presets and 24 × "W"; from notes to presets and back; Esc, Esc, then a click, N, E or a drag; opened and closed again within the 0.4 seconds; dragged to 420 by 130, to 300 high, and smaller while something is open; one quick drag, with nothing open and with a note open, in a browser that changes the page's size first and the size with the frame a step later; a browser that refuses every resize.
  - No step makes it go through the tall layout, and the buttons don't move while something slides out or in.
  - At 380 by 110, 600 by 110, 1000 by 245, 240 by 110 and 240 by 52 nothing is cut off, covered or scrolls, before a session, during one, on a break and with "Not saved".
  - Typing in both windows in turn: the name and the note are the same in both, bullets come in the window you type in, and Ctrl+Z in a field changes only that one.
  - A session that ends with the cursor in the pop-out's name or note leaves it there, and the letters after that are typed. Closing the pop-out, or Use here in another tab, in the middle of a name keeps it.
  - Stop at 14:59 with the main window on History: Undo in the pop-out brings the session back, paused, and History stays. The pointer or focus on Undo holds it in both windows. Ctrl+Z works after it has gone.
  - A new preset nobody touched in the main window is still there after the pop-out's names were opened and closed, and gone after a pick there. A pick of the preset in use ends 40 minutes set for just this once.
- Alerts: the chime and the notification fire once when a countdown reaches zero (focus and break), only in the tab running the timer, and only when noticed within 2 minutes of the real end (exactly 2:00 late alerts, later doesn't); none for Stop, Skip break, an auto-end, or a timer that ended while the app was closed; the end timer is set at Start, Resume and a restored running timer, and cleared at Pause, Stop, Skip break and a hand-over; focus done and break over play different sounds; Chime off silences the chime only; the notification shows only when the tab isn't focused and the pop-out isn't open, is silent and names no tag or task; permission is asked once, at the first Start, never on page load, and after that only from Settings (a Turn on press counts as the one time; an unknown "asked" state means Start doesn't ask); blocked or unsupported notifications don't affect the timer. [D-111 to D-113]
- Settings: Chime and Keyboard shortcuts start on; a stored record with an unknown name, a value that isn't true or false, or a time that isn't whole-second UTC is ignored (the default is used, the record kept and never logged); a change survives a reload and shows in another tab; a failed save puts the switch back and says so at the bottom; Play works with the chime off; the notifications row shows each state and follows a change made in the browser. [D-113, D-114, D-185] A save that fails after you've left the page still says so. After Turn on, focus is on "On" or "Blocked", and after a dismissed question still on Turn on. With shortcuts off, every key in the list fades but Esc and Undo. Undo of a deleted session still works after a switch and the theme were changed. With the system's high-contrast colors every state of a switch and the chosen theme can be told apart. [D-187]
- While settings can't be read [D-185]:
  - Each of the four cases (can't be read, this tab is out of date, an older tab in the way, the tab with the timer out of date) shows its own line and button, one at a time. With settings that can be read there's no line, also when sessions can't be loaded or saved.
  - Both switches keep the last values read, or are on if there are none, and the chime and the keys go by those values. A press, Enter or Space on one changes and saves nothing and doesn't start the timer. Tab reaches them, and the line is in their description. Play, Turn on and the theme work.
  - A change that is saved but can't be read back stays: the switch keeps it, the keys or the chime follow it, and the line shows. The same when the database closes right after the save.
  - Try again says "Loading your settings" for at least half a second. When it works, the line goes and the switches show what is stored; when it doesn't, the same line is back and read out again. With settings that can be read, a Try again pressed on the Focus page shows no line here. [D-187]
  - Opening the page: a read that takes 0.4 seconds shows only the title and then the page, with no line at any moment. One that takes 0.6 shows "Loading your settings" from half a second on, and one that fails at once shows its line then too. Opening Settings later, with the failure known, shows it at once.

**Saving, upgrades and tabs**
- Database version 7 and saved timer format 5 [D-178]: upgrading a version 6 database changes no record; a running format 4 timer, stored or handed over, carries on with its name and no name waiting; a version 6 tab asking for the timer gets the reload reply. [D-95]
- Database version 6: upgrading a version 5 database keeps every record, gives presets their order, and adds an empty store for living notes; sessions without the new fields still pass the checks and show as "Focus" with their tag; a version 5 tab asking for the timer gets the reload reply. [D-95, D-127, D-147]
- Saved timer format 4: the task name survives a break and a reload; a version 3 record, stored or handed over, is a timer with no name; versions 2 and 1 are still read. [D-104, D-147]
- Saved timer format: version 2 names the selected preset and restores it after a reload; a version 1 record (slice 7b), stored or handed over by a 7b tab, restores as Pomodoro; a record naming a deleted or missing preset keeps a run in progress and then selects the first remaining preset; a preset change and the timer record are saved together or not at all. [D-93]
- Saved timer format v3 and database v4: the chosen tag survives a break and a reload; a version 2 or version 1 record, stored or handed over by an older tab, restores with its focus run's tag (or none) and is saved as version 3 at the next step; a tag that isn't a UUID or null fails the record (and a session's tag ID gets the same check); upgrading a version 3 database keeps sessions, meta, the timer record and presets unchanged and adds an empty tags store. [D-104]
- Database version 5: upgrading a version 4 database keeps sessions, meta, the timer record, presets and tags unchanged and adds an empty settings store; a tab from slice 9c (version 4) asking for the timer gets the reload reply. [D-95, D-114]
- Two tabs: only one runs the timer; **Use here** hands it over cleanly; with three or more tabs, the timer goes to the tab where Use here was pressed; closing the tab in charge lets a waiting tab take over; the lock is never taken by force; the keys do nothing in a tab without the timer. [D-81, D-163]
- Hand-over from a tab that can't save: a timer paused or stopped after the tab stopped saving arrives exactly as it was, with its task name; unsaved sessions, notes and edits are saved once; anything that fails a check isn't used; the stored record is never read before the hand-over message arrives. [D-89]
- Out-of-date tabs: a tab that stepped aside, or whose database is newer than it can open, stops waiting for the timer and never takes it, even when the tab running the timer closes or reloads; a tab running the timer when it finds out keeps it, hands it over at Use here, then shows the reload message; a Use here request from an older database version (no version counts as 3) is refused with a reload reply, nothing is handed over, and the asking tab lets go of the handover lock; a request from the same or a newer version hands over as before; a request whose version isn't a whole number is ignored. [D-95]
- The tab running the timer goes out of date [D-170]:
  - Everything saved: it offers Reload tab, and the timer carries on after the reload, there or in a tab that was waiting for it. A save already under way when the tab steps aside still counts as saved.
  - A start, pause, resume, stop or skip, a session that finishes or auto-ends, or a change to a name, note or preset changes the line to Open a new tab. A one-off length set before Start doesn't. When Try again finds a newer database, the line goes by what is unsaved there: Reload tab if nothing is, Open a new tab if something is or the browser had closed or cleared the database. [D-172]
  - Use here in the new tab brings the timer, the task name, every changed note, the changed presets, and the sessions finished there with their edits, each saved once; one deleted there stays deleted.
  - Closing asks first only while something is unsaved, and not after the hand-over. In a tab nobody touched since it loaded, a session that reaches zero is still saved once, at its real end, by the next tab.
  - Its line replaces every other: a session that auto-ends there never says it's saved. It is read out when it appears and when it changes, shows on History, tag pages and Settings too, and doesn't fade.
  - The Focus page lists only the sessions finished there since, with no total; the pop-out closes and its button goes; distraction-free and all the keys still work.
- A tab that never read the saved timer [D-172]: with no session started there, Use here in another tab, and Try again when the database opens, bring back the saved timer, a running session included. With a session started there, that one carries on and the saved one ends when it started: saved at 15:00, not at 14:59. One that had already ended by itself is recorded at its real end. Each is saved once, and so is a session finished there. The card keeps that tab's dots, preset and tag, and a saved Pomodoro that was changed or deleted stays as it was. [D-173]
- Saved timer record: a wrong version, a missing field, a value outside spec 3.3, a task name over 120 characters, an unparsable or impossible timestamp (a time more than 5 minutes in the future, focused time over the planned length, stretches outside the session or overlapping) → deleted, fresh focus timer, "Couldn't restore your last timer." until the next Start, saved sessions unchanged; the record itself is never logged. [D-87]
- Start-up: no timer is shown before the saved one is read (a click can't start a duplicate); a blocked upgrade shows the close-other-tabs message and continues once the old tab closes; with no Web Locks, or when the first request for the lock is refused, the tab runs uncoordinated and never says the app is open in another tab; with no database a fresh timer and the line under the card. [D-88, D-162]
- Local storage: a counted session is saved once, keyed by its UUID (saving it twice leaves one record); a discarded session never reaches storage; a failed save leaves the timer running, says so and is retried at the next step and by Try again; each schema upgrade keeps existing data; an open older tab closes its connection when a newer version upgrades, and its timer keeps running. [D-85]
- Persistent storage: requested only right after a saved session, never on page load; not requested when already granted; if refused, not again for 30 days. [D-83]
- Trouble lines: each one shows for its cause only, one at a time, in the order of 6.10, on the Focus page, History and tag pages; the two about the timer only on the Focus page; a tab without the timer never talks about saving; "Loading your sessions" only after half a second; sessions finished meanwhile join the list and the total once they're saved, not before. [D-162, D-176]
- Try again: saves everything that waited, once each, also after pressing it twice or after a step made while it tries; opens the database again when the browser closed or cleared it; keeps a one-off length and Undo; a try that fails brings the same line back, read out again, and forgets nothing. [D-162, D-172, D-176]
- The saved timer can't be read, though the database opens: a letter, a tag or a preset change before the first Start leaves it as it is, and a reload finds it; at the first Start it is read again and its session ends there, saved at 15:00 and not at 14:59, once, also when that save fails and is retried; when it still can't be read, the new timer is saved. [D-176]

**Accounts and sync (phase 3)**
- Idempotent upload: the same session uploaded twice → one record; a second upload never undoes an edit or brings back a deleted session. [D-148]
- The most recent change wins by server time for each session's name, tag, note and deletion, each living note, tag, preset (its order included) and setting; tombstones sync. [D-16]
- An edit that tries to change a session's times, length or day is refused by the API. [D-148]
- Sign-out: waits for every unsynced change, not only sessions; Sign out anyway says what is lost; signing out from the "full" page leaves the device's data. [D-18, D-166]
- Export: both files include names and notes; a name starting with `=`, `+`, `-` or `@` can't run as a formula. [D-21]
- **Authorization:** user A can never read, export or delete user B's data.
- Step-up: sensitive endpoints reject tokens without the authentication context claim.
- Account cap: user 101 gets "Wellspent is full right now".

---

## 15. Open questions

**To be designed**, before the slice that needs it [D-145]:
4. Change email: where the new address is entered and confirmed (8.2). Needed in phase 3, with the choice about the extra Graph permission (section 9).

**To be decided:**
5. Should deleting a session also erase its task name and note from the database, once Undo is no longer possible? As written, the session is only hidden, so its name and note stay stored until the account is deleted. The same goes for the task name in an emptied living note [D-173]. It weighs more since every session has a copy of its note [D-196], so the same words are stored several times. Needed by the session sync slice in phase 3.
6. How task names and notes are protected in the cloud, again at the start of phase 4 [D-167].

Resolved: the API language is TypeScript on Node.js (D-139, 2026-12-20). The grid uses fixed shading steps (D-124, 2026-12-19). The name is Wellspent (D-146, 2026-12-22). The tab running the timer going out of date, and tags that can't be read, are drawn (D-170, 2026-12-22). So are a session dated after today (D-181, 2026-12-24), a tag's own streak at risk (D-184, 2026-12-26) and Settings while settings can't be read (D-185, 2026-12-26). Two notes kept for one task can be over 5,000 characters: both stay in full (D-178, 2026-12-23).

---

## 16. Later list (not in scope until explicitly moved)

- Sign in with Microsoft / Google
- Sign in with Apple (needs Apple Developer account)
- Identity-level sign-up cap via custom authentication extension
- Adding sessions by hand, and changing a session's time or length (my TickTick times are the one exception, D-200)
- Edit the time while a session is paused (e.g. to extend a session)
- Tag colors
- Streak freezes or rest days
- Custom day start (e.g. 4 am)
- Live timer sync across devices (Azure SignalR, has a free tier)
- "Timer already running on another device" warning
- Opening the app with no connection (service worker) — phase 7
- Inactive-account cleanup (12 months) with warning email (needs an email service, small cost)
- In-browser demo mode with sample data
- Anonymous local-only use
- macOS desktop app (after Windows)
- Signed commits required on `main` (SSH commit signing, "Verified" badge)
- GitHub Actions workflow lockfile (`actions.lock`), which also pins actions used inside other actions
- Automated accessibility audit in CI (e.g. axe) beyond the token contrast test
- Theme change applied to other open tabs without a reload
- Remappable keyboard shortcuts (beyond the on/off setting, D-76)
- Number keys to switch presets
- Sync the selected preset across devices (D-93)
- A choice of chime sounds, or a volume control (D-112)
- An on/off switch in the app for desktop notifications, besides the browser's permission (D-113)
- Buttons inside the notification (such as "Start break"): need a service worker, so phase 7 (D-113)
- A daily focus goal (like TickTick's "Daily Pomo Goal")
- Chime and today's numbers in the pop-out (D-157)
- A completion rate (each session's outcome is still stored, D-153)
- The app's icon in other formats: for the phone, the desktop apps and the sign-in page (D-199)
- Encrypting task names and notes in the API with a key in Key Vault (D-167; looked at again at the start of phase 4)
