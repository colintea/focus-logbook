# Additions to the decisions log

**These are in `docs/decisions-log.md` now**, with every answer filled in (December 22, 2026). The log is the master from here on; this file is the redesign's record. Written against the log up to D-144 and spec 1.50.

- **Part 1:** the new entries, D-145 to D-169.
- **Part 2:** what happens to the older decisions. The ones it doesn't list don't change.

The details of each one are in `wellspent-design-handoff.md`. The section is in brackets, like [4.3].

---

# Part 1: new entries

## 2026-12-22 — Redesign

### D-145 New design: today's session is a card on top of today's list
- **What:** The Timer page becomes Today: the session is a card, with the day's finished sessions listed under it. Every page shares one 640 px column. Rules, prototype and pictures are in `design/`. For anything on screen, and how it behaves, `design/` wins over the spec and this log, except where an entry below says it changes the handoff (D-147, D-152, D-168). The spec still decides what you can't see: how time is kept, which sessions count, streaks, saving, accessibility and tests. If neither covers something, it's asked, not filled in. The old design canvas is kept as history. Built in slices R1 to R12, before phase 3.
- **Why:** You see what you're doing and what you've done in one place. It follows Things 3 more closely: the work itself is on the page, not controls and numbers around it.
- **Alternatives:** B, Stage: a centered clock with the room changing around it. C, Day: sessions land on a timeline of the day, colored by tag.
- **Not drawn yet** (to be designed before the slice that needs it): the tab running the timer goes out of date (D-85, D-95); the tag pill and its list while tags can't be read (D-106); Settings while settings can't be read (D-114); a tag's streak at risk (D-131); a session dated after today (D-127); entering a new address for Change email (D-05, phase 3).

### D-146 The name becomes Wellspent
- **What:** Wellspent, as in time well spent. Only words on screen change. The repo (`focus-logbook`), the database (`logbook`) and the names of storage keys, locks and channels stay, because a renamed database would leave everyone's sessions behind. The name is kept in one place in the code. The sign-in tenant's name and domain count as words on screen (D-141).
- **Why:** It says what the app is for.
- **Alternatives:** Keep Logbook (D-38); pick another name.
- **Checked:** an iPhone app called Wellspent already exists, from a company with the same name, Wellspent GmbH (https://apps.apple.com/us/app/id1643980844). It's about cutting screen time, and this app is about tracking focus time, so the name is kept.

### D-147 Sessions have a task name and a note
- **What:** A session can have a task name (up to 120 characters) and a note (plain text, up to 5,000). A task has one living note, found by its name with the same comparison as tags and presets. Each finished session keeps its own copy if the note changed. The name and tag stay on the card for the next session, through a reload and overnight, as the tag already does (D-100). [4.2, 4.4]
- **Changes the handoff (2026-12-22):**
  - **No task name:** the session saves its note like any other, and the next session without a name starts with an empty note.
  - **Matching a name:** the card looks for an earlier task with that name only when you finish typing it (Enter, leaving the field, or Start), never letter by letter.
- **Why:** A list of tags can't tell you what you did. Your note is there when you pick the task up again, and History stays true to the day. The two changes stop lost text: in the prototype, a note without a task name never reached its session, and typing "Reply to emails from Dana" passed through an earlier task, "Reply to emails", which switched the tag and dropped the note already written.
- **Alternatives:** A notes box that's always open on the card; notes that disappear with the session; showing every note in History instead of an icon.
- **Found by:** checking the design against this log, by running the prototype's own rules.

### D-148 What happened stays fixed; what you called it can change
- **What:** A session's times, length, day, running stretches and ending never change. Its task name, tag and note can change at any time, and a session can be deleted (kept as a tombstone). There's still no adding sessions by hand and no changing times. [4.5]
- **Why:** A note written in the break already changes a finished session, so sessions can't be strictly append-only any more. Fixing a wrong name or tag makes History truer, and moves no time.
- **Alternatives:** Keep D-08 as it was, with notes only while the session runs; allow changing times too, which would make History less trustworthy.
- **Sync:** the changeable part syncs like a tag (D-16): the most recent change wins, per session, by server time. Uploading the same session twice still never makes a duplicate, and must not undo an edit or bring back a deleted session.
- **Known limitation:** a note edited on two devices while one is offline keeps only the later version. The other version's text is lost.

### D-149 Stopping early offers Undo instead of asking first
- **What:** Under 15 minutes, Stop resets the timer at once and says "Sessions under 15 minutes aren't saved." with Undo, which brings the session back, paused. The paused timer waits in memory only, so a reload or another tab taking over ends the chance. How long Undo lasts is in D-152; it does nothing once a new session has started. In the pop-out, "Not saved" and Undo take the place of the dots. From 15 minutes on, Stop works as before: the session is saved, fills a dot and offers the break. [4.2, 4.12]
- **Why:** The same rule as deleting (D-152), and a stray S still costs nothing. Nothing was saved, so Undo only has to put the paused timer back.
- **Alternatives:** Keep the question (D-74); offer Undo after 15 minutes too, which would mean un-saving a session and taking back a break.

### D-150 Presets live under the card
- **What:** The preset's name is on the card. Clicking it, or E, slides the presets out from under it: their names in a row, the four numbers of the one in use, and a strip that shows one round. Changes count right away. A number outside its range is held to the nearest limit when you leave the field. Clicking the clock sets one session or one break, "Just this once", in the ranges of spec 3.3. [4.3]
- **Why:** You pick a preset right as you start, and it works the way notes do.
- **Alternatives:** Presets as rows in Settings; buttons above the card; a page where each preset reads like a sentence; a page where presets share a timeline.

### D-151 Up to 12 presets, in your own order
- **What:** 12 instead of 8. Drag a name to move it, or Alt with the arrow keys. The order is saved and syncs. At 12 the plus goes away. Pomodoro keeps its fixed ID and its rules (D-91).
- **Why:** 12 names fit in three rows, which is where it starts to feel crowded.
- **Alternatives:** 8, in the order they were added; no limit.

### D-152 Deleting happens at once, with Undo
- **What:** Tags, presets and sessions go right away, with a message and Undo. Undo puts back only that one thing. Two things still ask first, because they can't be undone: deleting an account, and deleting a device's sessions at the first sign-in. [4.11]
- **Changes the handoff (2026-12-22):** the message still shows for 7 seconds, but the countdown pauses while the pointer or keyboard focus is on it, and Ctrl+Z (Cmd+Z) keeps working after it has gone, until your next change. This also covers Undo after an early stop (D-149) and after moving a session off a tag's page. Nothing looks different.
- **Why:** Faster than asking, and tombstones (D-16) already make it possible. For a deleted session, Undo is the only way back, and 7 seconds is too short for some people: WCAG 2.2.1 (level A) says a time limit must be possible to extend or avoid.
- **Alternatives:** Ask first, with the safe answer focused; a fixed 7 seconds, as first designed.

### D-153 History replaces Stats
- **What:** A sentence (this week, the streak), the last 7 days, a grid of half a year with arrows that also move the list below, one line with this year's time, its sessions and the longest streak, then every session by day. Gone from the page on purpose: This month, All time, the completion rate, the full-year view, the legend and the weekday labels. How each session ended is still stored, so a completion rate can come back. [4.6]
- **Why:** You look back to see what you did, not only how much. Bigger squares are easier to read and fit the 640 px column.
- **Alternatives:** Keep the row of totals and the full-year heat map on an 826 px column.

### D-154 Tags live in the sidebar, and each has its own page
- **What:** The sidebar lists your tags with their time today, and New tag is at the bottom. Clicking one opens its page: this week, its streak, its total, the last 7 days and its sessions. You rename it in its title. Tags unused for a month tuck under "Show more". Tags stay in A to Z order (D-102): the pictures show them in the order they were added, but tags store nothing to sort that by. [4.7]
- **Why:** One less page to visit, and a tag's numbers and sessions are one click away.
- **Alternatives:** Keep the Tags page; keep a tag filter on History. With the filter go the "No tag" view and a tag's month, year, longest streak and grid.

### D-155 Settings is one short page, and the theme moves there
- **What:** Alerts, Appearance, Keyboard and Your data on one page, behind an icon at the bottom of the sidebar. The theme is Light, Dark or Auto. Auto follows the device and is the default. It's still saved per device and applied before the page draws (D-53). What Your data shows before accounts is in D-168. [4.8]
- **Why:** You change these rarely, so they don't need room in the main menu.
- **Alternatives:** Settings in the main menu; a theme button in the sidebar.

### D-156 Distraction-free, and a page that goes quiet
- **What:** D shows only the task name, clock, bar, dots and buttons. Everywhere else, everything but the card fades while the clock runs, and comes back when you pause, point at it or tab into it. Quiet text drops to about 3:1 while the clock runs, which is below our 4.5:1 rule (D-58) on purpose. Nothing fades for people whose system asks for more contrast. [3.1, 4.2, 4.9]
- **Why:** Focus without hiding the rest.
- **Alternatives:** Distraction-free that keeps the card; fading nothing.

### D-157 The pop-out is the card on its own
- **What:** 380 by 110 px: task name, clock, dots, buttons and bar. Notes and preset names slide out from under it. Dragged taller it becomes the distraction-free layout; dragged smaller it drops the least useful things first. No Chime button and no numbers, for now. [4.12]
- **Why:** Nothing new to learn, and it holds only what you need during a session.
- **Alternatives:** Keep the slim bar and its expanded section (D-117, D-118) in the new colors.
- **Accepted exception (2026-12-22):** in the pop-out, the note icon turning blue is the only sign that there's a note, and the blue and the grey are almost equally bright (about 1.1:1). That goes against our rule that color is never the only signal (D-33, WCAG 1.4.1). Kept as designed: opening the note shows it, and on the main card the paper's edge shows too. Alternative: an empty page icon without a note, and lines on it with one.

### D-158 Keys work on every page
- **What:** Space, S, E, T, N (notes) and D (distraction-free) work everywhere; E, T and N go to Today first. E now opens presets instead of editing the time. Esc closes what's on top, one thing at a time. The guards in D-75 stay, and the switch in Settings turns off all six (D-76). Keys are listed in Settings and in tooltips. [4.10]
- **Why:** The timer runs whatever page you're on.
- **Alternatives:** The Timer page only (D-75).

### D-159 No footer; the streak is in History, with a reminder until the day's first session
- **What:** Today's total is in the page's header and beside Today in the sidebar. The streak is in History, from 2 days up. Until a session dated today is saved, Today and History say "3 days in a row. Focus today to keep it going." [4.6, 4.13]
- **Why:** It nudges you once, then gets out of the way.
- **Alternatives:** Keep Today, Streak and the keys in a footer (D-137).

### D-160 In a narrow window the sidebar slides over the page
- **What:** Under 796 px wide it tucks behind a button at the top left. Down to 320 px, nothing scrolls sideways. [4.14]
- **Why:** The card gets the room, and tags need their names.
- **Alternatives:** The strip of icons (D-56).

### D-161 The 44 px rule is for touchscreens
- **What:** On a touchscreen (`pointer: coarse`) every control has a press area of at least 44 px. With a mouse, rows can be shorter: 37 px in the sidebar, 42 px in lists. [3.3]
- **Why:** The rule is about fingers. WCAG 2.2 asks for 24 px at level AA (2.5.8); 44 px is level AAA (2.5.5).
- **Alternatives:** 44 px everywhere, which makes the sidebar and every list longer.

### D-162 One quiet line says when something is wrong or empty
- **What:** It's always in the same place: under the card on Today, under the title on other pages. Where trying again can help, it has a Try again button. A change that can't be saved goes back, and the message at the bottom says so. Empty pages get one line too, and there's no welcome tour. The timer works in every one of these. [4.13]
- **Why:** One place to look, and nothing shifts.
- **Alternatives:** "Not saving" in the sidebar (D-85); boxed notices (D-134); a message beside each control (D-105).

### D-163 When this tab doesn't have the timer, the card says so
- **What:** Open in another tab, out of date, or waiting for an update: the message and its button take the timer's place on the card. The lock, the handover and the checks behind it don't change (D-81, D-88, D-89, D-95), apart from what the handover carries (D-89). [4.15]
- **Why:** The rest of the page keeps working around it.
- **Alternatives:** A page of its own for the notice.

### D-164 New addresses
- **What:** `/` is Today, `/history`, `/tag/ID`, `/settings`, `/privacy`. `/stats` goes to `/history`, and `/tags` goes to `/`. [4.17]
- **Why:** Old bookmarks keep working.
- **Alternatives:** Keep the old addresses under new page names.

### D-165 New colors and type
- **What:** White and dark grey pages, blue for focus, green for breaks, amber and teal for the two page icons. The clock is 60 px semibold on the card. Every text pair passes 4.5:1 and every progress, outline and greyed-out pair passes 3:1, in both themes. Quiet text is the one exception (D-156). [3.1, 3.2]
- **Why:** The card needs a page that's quieter than it is.
- **Alternatives:** Keep the D-79 palette.

### D-166 The account screens are designed before phase 3 builds them
- **What:** Signed out, waking up, beta is full, adding a device's sessions, account settings, deleting an account, and privacy. They belong to phase 3's slices, not the redesign's. [4.16]
- **Why:** So nothing has to be made up while building sign-in and sync.
- **Alternatives:** Design them as phase 3 reaches them.

### D-167 Task names and notes are stored like everything else, for now
- **What:** Names and notes go into the database as typed, with no encryption of our own. Azure SQL's built-in encryption (on by default) covers the database files and backups. The privacy page says that names and notes are stored as you type them. They never go in logs, error reports, console warnings or notifications.
- **Why:** Nothing extra to build, and no key to look after or lose. Until the app is public, the only names and notes in it are mine.
- **Alternatives:** The API encrypts both before storing them, with a key in Key Vault that only its managed identity can use, so a copy of the database alone doesn't show them (stronger; more code, and losing the key loses every name and note). Keep notes on the device and don't sync them (names would still be in the cloud, notes wouldn't reach other devices, and signing out would erase them, D-18).
- **Known gap:** anyone who can query the database, or gets an exported copy, can read names and notes, and they can say who someone is. D-22 no longer holds for them.
- **Revisit:** at the start of phase 4, before the app is public. Key Vault arrives then, and mine would be the only data to convert. Encryption in the API would also need a keyed fingerprint of each task name, because the server matches living notes by name.

### D-168 Export waits for phase 3, and there's no Import
- **What:** Export is built in phase 3, as already planned (D-21), behind the emailed code (D-05). Import isn't built at all. This changes the handoff: slice R9 leaves both out, and until phase 3 the Your data section says only "Saved in this browser" and "Clearing your browser's data erases it.", with no buttons. [4.8, 4.16]
- **Why:** Import would only be useful until accounts exist: after that, sessions come from the server, and a device's own sessions are added at the first sign-in (D-142). Export matters once other people's data is stored, and most of it would be redone in phase 3, when the data comes from the server.
- **Alternatives:** Build both in R9 (a backup sooner, but Import needs its own rules for clashing tags, limits and notes, and would then be deleted); build only Export in R9 (a safety copy with no button to load it back).
- **Known limitation:** until sync works, the browser holds the only copy of the sessions (D-83). A Console snippet saves a copy to a file before R1 changes the database.

### D-169 Small rules the design leaves open: focus, tucked tags, short sessions without a name, plain text
- **What:**
  - **Keyboard focus:** after a delete it goes to the next item in that list, else the previous one, else the page's title. After Undo it goes to what came back. After picking a preset in the panel it stays on that preset's name, because the panel stays open. In the pop-out, where the names close, it goes to the main button.
  - **Tucked-away tags (D-154):** "unused for a month" means no session in the last 30 days. A tag with no sessions counts from when it was last changed, so a new one doesn't tuck away at once.
  - **A session under 15 minutes with no task name:** the session isn't saved, but its note stays on the card. With a name, the note stays with the task (D-147).
  - **Free text:** task names and notes are always shown as plain text, never as HTML. The API lets an edit change only a session's name, tag, note and deleted flag, and refuses anything else (D-148).
- **Why:** Neither the design nor the spec covered these. Without them, someone on a keyboard or a screen reader loses their place after a delete, a tag vanishes the moment it's added, a note is lost with a stopped session, and a note could carry a script. The API can't trust that a changed session came from our own app.
- **Alternatives:** Settle each one in the slice that meets it (they'd be decided while coding).

---

# Part 2: what happens to older decisions

## Replaced

Each has a "Superseded by" line in the log, and its rules are out of the spec.

| Decision | Superseded by |
|---|---|
| D-29 design direction | D-145, D-165 |
| D-34, D-37 chart and page sizes | D-153 (still 7 days ending today) |
| D-36 theme button | D-155 (still per device) |
| D-38 Logbook | D-146 |
| D-56 icon rail | D-160 |
| D-57 status line in the sidebar | D-155, D-162 |
| D-59, D-72, D-79 colors | D-165 |
| D-74 asking before discarding | D-149 |
| D-78, D-80 time popover | D-150, D-161 |
| D-92, D-96, D-97, D-98, D-99 preset chips and editor | D-150, D-151, D-152 |
| D-94 presets in the order added | D-151 |
| D-110 Tags page | D-154 |
| D-117, D-118, D-121, D-133 the slim pop-out and its section | D-157 |
| D-123, D-132, D-136 the calendar-year heat map | D-153 |
| D-125, D-130 the tag filter | D-154 (a tag's own streak still counts only that tag's sessions) |
| D-131, D-137 the streak in the footer and pop-out | D-159 |
| D-134 Stats page details | D-153, D-162 |

## Changed

The rest of each decision still applies.

| Decision | What changes | By |
|---|---|---|
| D-08, D-09 | Names, tags and notes can change after a session, and a session can be deleted. Times can't change | D-148 |
| D-16 | Covers a session's name, tag, note and deletion, and living notes | D-148 |
| D-19, D-24, D-142 | Now drawn. Deleting a device's sessions asks once more, because there's no other copy | D-166 |
| D-21 | One button for both files | D-166 |
| D-22 | Names and notes are personal text | D-167 |
| D-30, D-35, D-73 | Same ranges and same "this one only" rule. New way to type them, and a number out of range is held to the limit | D-150 |
| D-32, D-33, D-70 | The bar is on the card and still fills left to right. Breaks are still green and named in words. New color values | D-145, D-165 |
| D-54, D-68 | New addresses, and new titles when no timer runs | D-164 |
| D-58 | One more tier: quiet text at 3:1 | D-156 |
| D-71, D-119, D-120 | The icon is on every page. E and N work in the pop-out. Everything else about one timer, focus, announcements and closing stays | D-157 |
| D-75, D-76, D-115 | Every page, two more keys, and E opens presets | D-158 |
| D-81, D-88, D-95 | Only how it looks | D-163 |
| D-82 | Only where Today's total is shown | D-159 |
| D-85, D-87, D-105, D-106, D-114, D-128 | Only where and how it's said | D-162 |
| D-90 | Presets also can't change while a break is on offer | D-150 |
| D-91 | 12 presets | D-151 |
| D-100, D-104 | The task name stays on the card like the tag. Saved timer format version 4 | D-147 |
| D-101, D-107 | New look and words for the pill and the picker. Behavior stays, apart from what's in the log | D-154 |
| D-102 | Deleting doesn't ask. Tombstones and "a deleted tag reads as no tag" stay | D-152 |
| D-113 | Notifications leave out the task name, as well as the tag | D-147 |
| D-116 | New layout. The rules for switches stay | D-155 |
| D-124, D-126, D-127 | Same steps, same keyboard grid, same math. 26 weeks instead of a year, no legend, fewer numbers shown | D-153 |
| D-135 | Editing or deleting a session sends the same message as saving one, so every tab reads again | D-148 |

### Found when checking against the log, December 22, 2026

The full wording is in the log's "Changed by" lines.

| Decision | What changes | By |
|---|---|---|
| D-18 | "Sign out anyway" can lose what hasn't synced, on purpose. Signing out from the "full" page doesn't clear the device | D-166 |
| D-52 | The smoke test looks for "Wellspent" | D-146 |
| D-89 | The hand-over between tabs also carries the task name, the note and unsaved edits | D-147, D-148 |
| D-108 | The Up next line names the task, so its wrapping rule goes. The empty pill reads "Add a tag" | D-145, D-154 |
| D-109 | Presets, sidebar tags and the task name on the card are cut short instead of wrapping | D-150, D-154 |
| D-120 | In the pop-out too, focus never leaves a field you're typing in | D-157 |
| D-122 | The pop-out's size is 380 by 110 | D-157 |
| D-141 | The sign-in tenant's name and domain say Wellspent | D-146 |
| D-82, D-85, D-90, D-100, D-101, D-106, D-107, D-128, D-135 | More changes than the table above says | See the log |
| D-96, D-121 | Replaced, but one rule of each stays: 3:1 for greyed-out controls, and how the pop-out is resized | D-165, D-157 |

## Kept, and easy to break by accident

| Rule | From |
|---|---|
| 15 minutes counts, however the session ended. It fills a dot and offers the break | D-07, D-60, D-61 |
| A session paused for an hour ends by itself, and no break is offered | D-13, D-64, D-65 |
| A session belongs to the day it started. Dots start over each day and hold still during a break | D-10, D-11, D-62, D-67 |
| Weeks start on Sunday. Overlapping time counts once. Rounded down. From 100 hours, hours only | D-31, D-127 |
| Focus 15 to 180, short break 1 to 30, long break 5 to 60, sessions 2 to 8 | D-14, D-35 |
| Names of tags and presets: 1 to 24 characters, no two the same, 30 tags | D-42, D-91 |
| Pomodoro's fixed ID. "Pomodoro" in the design is that preset. "Short", "Deep work" and all the tags, tasks and sessions in the prototype are made up | D-91 |
| What a reload brings back. A one-off length you set but didn't start isn't kept | D-66, D-86 |
| The app asks the browser to keep its data after a saved session, never on page load | D-83 |
| Tag limits and names are checked in the database, so two tabs can't both add the same one. Session edits need the same care | D-103 |
| After each step, focus moves to the main button, in the main window and in the pop-out, but never out of a field you're typing in | D-77, D-120 |
| One tab has the timer, and a tab that can't save hands it over | D-81, D-89, D-95 |
| The chime, when alerts play, and asking for notifications once | D-41, D-111 to D-113 |
| The theme is applied before the page draws | D-53 |
| The pop-out opens at its own size every time. Only a click or key press can resize it, and it always goes back to the size it had with nothing open, so it never creeps | D-121, D-122 |
| Spoken names include the words on screen. A message that repeats is read out again. Nothing scrolls sideways at 320 px, and menus stay 16 px inside the window | D-108, D-109 |

## The later list

These come off it: reordering presets, the System theme option, and editing and deleting sessions (names, tags and notes only; adding by hand stays on the list).
