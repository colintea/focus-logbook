# Decisions Log

Format: what we chose, why, alternatives considered. Numbers match references in spec.md. A copy lives in the repo as `docs/decisions-log.md`.

**This file starts at D-145, the redesign.** D-01 to D-144 are in [decisions-log-before-redesign.md](decisions-log-before-redesign.md).

---

## 2026-12-22 — Redesign

### D-145 New design: today's session is a card on top of today's list
- **What:** The Timer page becomes Today: the session is a card, with the day's finished sessions listed under it. Every page shares one 640 px column. Rules, prototype and pictures are in `design/`. For anything on screen, and how it behaves, `design/` wins over the spec and this log, except where an entry below says it changes the handoff (D-147, D-152, D-168). The spec still decides what you can't see: how time is kept, which sessions count, streaks, saving, accessibility and tests. If neither covers something, it's asked, not filled in. The old design canvas is kept as history. Built in slices R1 to R12, before phase 3.
- **Why:** You see what you're doing and what you've done in one place. It follows Things 3 more closely: the work itself is on the page, not controls and numbers around it.
- **Alternatives:** B, Stage: a centered clock with the room changing around it. C, Day: sessions land on a timeline of the day, colored by tag.
- **Not drawn yet** (to be designed before the slice that needs it): the tab running the timer goes out of date (D-85, D-95); the tag pill and its list while tags can't be read (D-106); Settings while settings can't be read (D-114); a tag's streak at risk (D-131); a session dated after today (D-127); entering a new address for Change email (D-05, phase 3).
- **Drawn since:** all but the last one. The tab running the timer going out of date, and the tag and its list while tags can't be read (D-170); a session dated after today (D-181); a tag's streak at risk (D-184); Settings while settings can't be read (D-185).
- **Also changes the handoff:** when "Start a session" and "Work on this again" are hidden (D-172), what the task name's field does on Enter, on Esc and when a session ends (D-174), what happens to a preset change that can't be saved (D-177), what Enter does in the tag list before you type (D-186), which keys Settings lists (D-187), touch, a wide clock and a long menu in distraction-free (D-188), and how tall the pop-out gets and what it does in a low or narrow window (D-189).
- **Since D-190,** the changes to the handoff are written into the handoff itself, each with its number, so there is no list of exceptions any more.
- **Changed by D-193:** the page is called Focus. Where an entry before D-193, here or in the older log, says Today for the page, it means Focus. Today as the day stays.

### D-146 The name becomes Wellspent
- **What:** Wellspent, as in time well spent. Only words on screen change. The repo (`focus-logbook`), the database (`logbook`) and the names of storage keys, locks and channels stay, because a renamed database would leave everyone's sessions behind. The name is kept in one place in the code. The sign-in tenant's name and domain count as words on screen (D-141).
- **Why:** It says what the app is for.
- **Alternatives:** Keep Logbook (D-38); pick another name.
- **Checked:** an iPhone app called Wellspent already exists, from a company with the same name, Wellspent GmbH (https://apps.apple.com/us/app/id1643980844). It's about cutting screen time, and this app is about tracking focus time, so the name is kept.
- **Extended by D-199:** the app has an icon of its own.

### D-147 Sessions have a task name and a note
- **What:** A session can have a task name (up to 120 characters) and a note (plain text, up to 5,000). A task has one living note, found by its name with the same comparison as tags and presets. Each finished session keeps its own copy if the note changed. The name and tag stay on the card for the next session, through a reload and overnight, as the tag already does (D-100). [4.2, 4.4]
- **Changes the handoff (2026-12-22):**
  - **No task name:** the session saves its note like any other, and the next session without a name starts with an empty note.
  - **Matching a name:** the card looks for an earlier task with that name only when you finish typing it (Enter, leaving the field, or Start), never letter by letter.
- **Why:** A list of tags can't tell you what you did. Your note is there when you pick the task up again, and History stays true to the day. The two changes stop lost text: in the prototype, a note without a task name never reached its session, and typing "Reply to emails from Dana" passed through an earlier task, "Reply to emails", which switched the tag and dropped the note already written.
- **Alternatives:** A notes box that's always open on the card; notes that disappear with the session; showing every note in History instead of an icon.
- **Found by:** checking the design against this log, by running the prototype's own rules.
- **Extended by D-172:** what happens to the name, tag and note in a tab that can't read its sessions, and when one task ends up with two notes.
- **Extended by D-174:** Enter and Esc in the name, a session that ends while you're typing it, and what's saved as you type.
- **Extended by D-178:** the limit when two notes are kept, a name that waits to be looked up, a note written without a name, and what a session takes in its break.
- **Changed by D-196:** every session gets a copy of the note, also when it didn't change.

### D-148 What happened stays fixed; what you called it can change
- **What:** A session's times, length, day, running stretches and ending never change. Its task name, tag and note can change at any time, and a session can be deleted (kept as a tombstone). There's still no adding sessions by hand and no changing times. [4.5]
- **Why:** A note written in the break already changes a finished session, so sessions can't be strictly append-only any more. Fixing a wrong name or tag makes History truer, and moves no time.
- **Alternatives:** Keep D-08 as it was, with notes only while the session runs; allow changing times too, which would make History less trustworthy.
- **Sync:** the changeable part syncs like a tag (D-16): the most recent change wins, per session, by server time. Uploading the same session twice still never makes a duplicate, and must not undo an edit or bring back a deleted session.
- **Known limitation:** a note edited on two devices while one is offline keeps only the later version. The other version's text is lost.
- **Extended by D-179:** when a rename counts, what is saved together, and a row you're typing in.
- **One exception, D-200:** my own focus times from TickTick come in once, by a script.

### D-149 Stopping early offers Undo instead of asking first
- **What:** Under 15 minutes, Stop resets the timer at once and says "Sessions under 15 minutes aren't saved." with Undo, which brings the session back, paused. The paused timer waits in memory only, so a reload or another tab taking over ends the chance. How long Undo lasts is in D-152; it does nothing once a new session has started. In the pop-out, "Not saved" and Undo take the place of the dots. From 15 minutes on, Stop works as before: the session is saved, fills a dot and offers the break. [4.2, 4.12]
- **Why:** The same rule as deleting (D-152), and a stray S still costs nothing. Nothing was saved, so Undo only has to put the paused timer back.
- **Alternatives:** Keep the question (D-74); offer Undo after 15 minutes too, which would mean un-saving a session and taking back a break.
- **Extended by D-174:** Undo ends once the session has been paused for an hour.
- **Extended by D-190:** Undo leaves you on the page you're on.

### D-150 Presets live under the card
- **What:** The preset's name is on the card. Clicking it, or E, slides the presets out from under it: their names in a row, the four numbers of the one in use, and a strip that shows one round. Changes count right away. A number outside its range is held to the nearest limit when you leave the field. Clicking the clock sets one session or one break, "Just this once", in the ranges of spec 3.3. [4.3]
- **Why:** You pick a preset right as you start, and it works the way notes do.
- **Alternatives:** Presets as rows in Settings; buttons above the card; a page where each preset reads like a sentence; a page where presets share a timeline.
- **Extended by D-177:** "Just this once", new presets, focus, and presets that can't be saved or read.
- **Changed by D-195:** a small list takes the place of the panel, and the preset's name sits beside the dots. "Just this once" stays as it is.

### D-151 Up to 12 presets, in your own order
- **What:** 12 instead of 8. Drag a name to move it, or Alt with the arrow keys. The order is saved and syncs. At 12 the plus goes away. Pomodoro keeps its fixed ID and its rules (D-91).
- **Why:** 12 names fit in three rows, which is where it starts to feel crowded.
- **Alternatives:** 8, in the order they were added; no limit.
- **Extended by D-177:** dragging on a touchscreen, and what is read out after a move.
- **Changed by D-195:** a row is dragged up or down in the list, or moved with Alt and Up or Down.

### D-152 Deleting happens at once, with Undo
- **What:** Tags, presets and sessions go right away, with a message and Undo. Undo puts back only that one thing. Two things still ask first, because they can't be undone: deleting an account, and deleting a device's sessions at the first sign-in. [4.11]
- **Changes the handoff (2026-12-22):** the message still shows for 7 seconds, but the countdown pauses while the pointer or keyboard focus is on it, and Ctrl+Z (Cmd+Z) keeps working after it has gone, until your next change. This also covers Undo after an early stop (D-149) and after moving a session off a tag's page. Nothing looks different.
- **Why:** Faster than asking, and tombstones (D-16) already make it possible. For a deleted session, Undo is the only way back, and 7 seconds is too short for some people: WCAG 2.2.1 (level A) says a time limit must be possible to extend or avoid.
- **Alternatives:** Ask first, with the safe answer focused; a fixed 7 seconds, as first designed.
- **Extended by D-177:** what Undo brings back for a preset after other changes.
- **Extended by D-179:** Undo of a deleted session on every page, and when it can't be saved.
- **Extended by D-186:** where Undo of a deleted tag takes you, and what it brings back.
- **Extended by D-188:** Undo in distraction-free stays there.
- **Extended by D-189:** Undo in the pop-out.
- **Extended by D-190:** "Undone" is read out, and Undo after an early stop stays on the page.

### D-153 History replaces Stats
- **What:** A sentence (this week, the streak), the last 7 days, a grid of half a year with arrows that also move the list below, one line with this year's time, its sessions and the longest streak, then every session by day. Gone from the page on purpose: This month, All time, the completion rate, the full-year view, the legend and the weekday labels. How each session ended is still stored, so a completion rate can come back. [4.6]
- **Why:** You look back to see what you did, not only how much. Bigger squares are easier to read and fit the 640 px column.
- **Alternatives:** Keep the row of totals and the full-year heat map on an 826 px column.
- **Extended by D-181:** a session dated after today, and the year in a day's heading.
- **Extended by D-182:** the grid's heading, a year with nothing in it, and the times above the bars in a narrow window.
- **Extended by D-183:** the list under an empty half year, and how it loads.

### D-154 Tags live in the sidebar, and each has its own page
- **What:** The sidebar lists your tags with their time today, and New tag is at the bottom. Clicking one opens its page: this week, its streak, its total, the last 7 days and its sessions. You rename it in its title. Tags unused for a month tuck under "Show more". Tags stay in A to Z order (D-102): the pictures show them in the order they were added, but tags store nothing to sort that by. [4.7]
- **Why:** One less page to visit, and a tag's numbers and sessions are one click away.
- **Alternatives:** Keep the Tags page; keep a tag filter on History. With the filter go the "No tag" view and a tag's month, year, longest streak and grid.
- **Extended by D-169 and D-171:** when a tag counts as unused for a month.
- **Extended by D-184:** a tag's streak while today isn't in it yet, and a tag with a session dated after today.
- **Extended by D-186:** adding, renaming and deleting in detail, Start a session, and the tag's list.

### D-155 Settings is one short page, and the theme moves there
- **What:** Alerts, Appearance, Keyboard and Your data on one page, behind an icon at the bottom of the sidebar. The theme is Light, Dark or Auto. Auto follows the device and is the default. It's still saved per device and applied before the page draws (D-53). What Your data shows before accounts is in D-168. [4.8]
- **Why:** You change these rarely, so they don't need room in the main menu.
- **Alternatives:** Settings in the main menu; a theme button in the sidebar.
- **Extended by D-185:** the page while settings can't be read.
- **Extended by D-187:** the list of keys, the chosen theme, and focus after Turn on.

### D-156 Distraction-free, and a page that goes quiet
- **What:** D shows only the task name, clock, bar, dots and buttons. Everywhere else, everything but the card fades while the clock runs, and comes back when you pause, point at it or tab into it. Quiet text drops to about 3:1 while the clock runs, which is below our 4.5:1 rule (D-58) on purpose. Nothing fades for people whose system asks for more contrast. [3.1, 4.2, 4.9]
- **Why:** Focus without hiding the rest.
- **Alternatives:** Distraction-free that keeps the card; fading nothing.
- **Clarified by D-175:** which parts fade, only on Today, and what happens with more contrast.
- **Extended by D-188:** distraction-free in detail.
- **Extended by D-190:** the system's high-contrast colors count as more contrast.

### D-157 The pop-out is the card on its own
- **What:** 380 by 110 px: task name, clock, dots, buttons and bar. Notes and preset names slide out from under it. Dragged taller it becomes the distraction-free layout; dragged smaller it drops the least useful things first. No Chime button and no numbers, for now. [4.12]
- **Why:** Nothing new to learn, and it holds only what you need during a session.
- **Alternatives:** Keep the slim bar and its expanded section (D-117, D-118) in the new colors.
- **Accepted exception (2026-12-22):** in the pop-out, the note icon turning blue is the only sign that there's a note, and the blue and the grey are almost equally bright (about 1.1:1). That goes against our rule that color is never the only signal (D-33, WCAG 1.4.1). Kept as designed: opening the note shows it, and on the main card the paper's edge shows too. Alternative: an empty page icon without a note, and lines on it with one.
- **Extended by D-189:** how tall it gets, Esc, low and narrow windows, and Undo.
- **Changed by D-194 and D-195:** its buttons are symbols too, and its presets are the rows of the list.

### D-158 Keys work on every page
- **What:** Space, S, E, T, N (notes) and D (distraction-free) work everywhere; E, T and N go to Today first. E now opens presets instead of editing the time. Esc closes what's on top, one thing at a time. The guards in D-75 stay, and the switch in Settings turns off all six (D-76). Keys are listed in Settings and in tooltips. [4.10]
- **Why:** The timer runs whatever page you're on.
- **Alternatives:** The Timer page only (D-75).
- **Extended by D-188:** D works on every page from R10 on, the others from R12.
- **Extended by D-190:** what each key does on the other pages.
- **Changed by D-195:** E opens the list with focus in it.

### D-159 No footer; the streak is in History, with a reminder until the day's first session
- **What:** Today's total is in the page's header and beside Today in the sidebar. The streak is in History, from 2 days up. Until a session dated today is saved, Today and History say "3 days in a row. Focus today to keep it going." [4.6, 4.13]
- **Why:** It nudges you once, then gets out of the way.
- **Alternatives:** Keep Today, Streak and the keys in a footer (D-137).
- **Extended by D-184:** a tag's page shows that tag's streak without the reminder.

### D-160 In a narrow window the sidebar slides over the page
- **What:** Under 796 px wide it tucks behind a button at the top left. Down to 320 px, nothing scrolls sideways. [4.14]
- **Why:** The card gets the room, and tags need their names.
- **Alternatives:** The strip of icons (D-56).
- **Extended by D-191:** up to 560 px, finished sessions have two lines, and Skip break says "Skip".
- **Changed by D-194:** Skip break is a symbol at every width, so "Skip" goes.

### D-161 The 44 px rule is for touchscreens
- **What:** On a touchscreen (`pointer: coarse`) every control has a press area of at least 44 px. With a mouse, rows can be shorter: 37 px in the sidebar, 42 px in lists. [3.3]
- **Why:** The rule is about fingers. WCAG 2.2 asks for 24 px at level AA (2.5.8); 44 px is level AAA (2.5.5).
- **Alternatives:** 44 px everywhere, which makes the sidebar and every list longer.
- **Known limitation (PR #32 review):** in a 320 px window, a tag long enough to push the preset onto its own row leaves both of them 37 to 38 px high for a press, not 44. The rows are 2 px apart in the design. At 375 px and up, only 24 very wide letters do that.
- **Changed by D-195:** the preset's name isn't beside the tag any more, so this case goes.

### D-162 One quiet line says when something is wrong or empty
- **What:** It's always in the same place: under the card on Today, under the title on other pages. Where trying again can help, it has a Try again button. A change that can't be saved goes back, and the message at the bottom says so. Empty pages get one line too, and there's no welcome tour. The timer works in every one of these. [4.13]
- **Why:** One place to look, and nothing shifts.
- **Alternatives:** "Not saving" in the sidebar (D-85); boxed notices (D-134); a message beside each control (D-105).
- **Changed by D-170:** in the tab running the timer, once it's out of date, one line takes the place of every other, and changes to names, notes and presets are kept for Use here instead of going back.
- **Extended by D-176:** which line shows when several apply, what each one means, and what Try again does.
- **Extended by D-188:** no line shows in distraction-free.
- **Changed by D-177:** a preset change that can't be saved doesn't go back. It waits with the timer.

### D-163 When this tab doesn't have the timer, the card says so
- **What:** Open in another tab, out of date, or waiting for an update: the message and its button take the timer's place on the card. The lock, the handover and the checks behind it don't change (D-81, D-88, D-89, D-95), apart from what the handover carries (D-89). [4.15]
- **Why:** The rest of the page keeps working around it.
- **Alternatives:** A page of its own for the notice.

### D-164 New addresses
- **What:** `/` is Today, `/history`, `/tag/ID`, `/settings`, `/privacy`. `/stats` goes to `/history`, and `/tags` goes to `/`. [4.17]
- **Why:** Old bookmarks keep working.
- **Alternatives:** Keep the old addresses under new page names.
- **Changed by D-193:** `/` is Focus, and its tab says "Focus · Wellspent".

### D-165 New colors and type
- **What:** White and dark grey pages, blue for focus, green for breaks, amber and teal for the two page icons. The clock is 60 px semibold on the card. Every text pair passes 4.5:1 and every progress, outline and greyed-out pair passes 3:1, in both themes. Quiet text is the one exception (D-156). [3.1, 3.2]
- **Why:** The card needs a page that's quieter than it is.
- **Alternatives:** Keep the D-79 palette.
- **Changed by D-193:** amber is the stopwatch's color now. On a break it's green.
- **Changed by D-197:** one more color, a stronger blue for the note icon while you point at it.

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
- **One exception, D-200:** my own focus times from TickTick come in once, by a script. The app still has no Import.

### D-169 Small rules the design leaves open: focus, tucked tags, short sessions without a name, plain text
- **What:**
  - **Keyboard focus:** after a delete it goes to the next item in that list, else the previous one, else the page's title. After Undo it goes to what came back. After picking a preset in the panel it stays on that preset's name, because the panel stays open. In the pop-out, where the names close, it goes to the main button.
  - **Tucked-away tags (D-154):** "unused for a month" means no session in the last 30 days. A tag with no sessions counts from when it was last changed, so a new one doesn't tuck away at once.
  - **A session under 15 minutes with no task name:** the session isn't saved, but its note stays on the card. With a name, the note stays with the task (D-147).
  - **Free text:** task names and notes are always shown as plain text, never as HTML. The API lets an edit change only a session's name, tag, note and deleted flag, and refuses anything else (D-148).
- **Why:** Neither the design nor the spec covered these. Without them, someone on a keyboard or a screen reader loses their place after a delete, a tag vanishes the moment it's added, a note is lost with a stopped session, and a note could carry a script. The API can't trust that a changed session came from our own app.
- **Alternatives:** Settle each one in the slice that meets it (they'd be decided while coding).
- **Changed by D-171:** a tag that was changed in the last 30 days doesn't tuck away either, whatever its sessions.
- **Changed by D-177:** after picking or deleting a preset, or Undo of that, focus goes to the main button.
- **Extended by D-178:** a note without a task name that you're still typing in when the break ends.
- **Changed by D-195:** after deleting a preset, focus goes to the row of the one in use.

### D-170 The tab with the timer goes out of date, and tags that can't be read
- **What:** The last two screens slice R4 was waiting for. [4.7, 4.13, 4.15]
  - **The tab with the timer goes out of date** (a newer version in another tab upgraded the database, D-85): it keeps the timer, and the card stays as it is. One line shows under the card, and under the title on History and tag pages. It takes the place of every other line (D-162) and doesn't fade while the clock runs.
    - Nothing here is waiting to be saved: "Wellspent was updated. Reload this tab and your timer carries on." with **Reload tab**. If another tab was waiting for the timer, that one takes it, and this one offers Use here.
    - Something here couldn't be saved (a start, pause, stop or finished session, or a change to a name, note or preset): "This tab can't save your time. Press Use here in a new one." with **Open a new tab**, which opens Wellspent in a new tab. Use here there takes the timer and everything unsaved (D-89). Until then, closing or reloading this tab asks first, with the browser's own message.
  - **What waits there:** changes to a name, note or preset, and to the sessions finished in that tab since, don't go back like other changes that can't be saved (D-162). They stay in memory for Use here.
  - **The rest of that tab:** Today hides its total and its list, except the sessions finished in it since. The pop-out closes and its button goes. Distraction-free and all the keys still work.
  - **The sidebar of any out-of-date tab** keeps the tags it last read, without their times and without New tag.
  - **While tags can't be read,** in any tab: the tag on the card stays, with the name it was last read with. It says "Tag" if its name was never read, and "Add a tag" with none chosen. Its list is one line, "Tags can't be changed right now.", with no field and no tags, on the card and in a finished row. A tag's own page can't be renamed or deleted, and its options button goes.
- **Why:** The two cases need opposite advice. With everything saved, a reload is the quickest way on. With something unsaved, a reload loses it, and only Use here carries it over. Until now the tab said to reload in both.
- **Alternatives:** Reload by itself (loses whatever isn't saved, D-85); one line for both cases (tells you to reload just when that costs you something). For the tag: hide it, or show the last list without letting you pick from it (D-106).
- **Checked against D-89, D-93, D-95 and the code (2026-12-22):** all of it can work. What to know when building it:
  - The browser asks before closing only if you've clicked or typed in the tab since it loaded. Without that, the only thing that can be unsaved is a run that ended by itself, and the next tab records it at its real moment from the saved timer (D-66). On a phone the question can't be relied on.
  - As with any reload, a one-off length set before Start and Undo don't come back (D-86, D-149).
  - Both buttons only help if the page they load is the new version, so phase 4 has to serve `index.html` in a way that makes the browser check for a newer one every time.
  - A tab waiting for an update has never read the tags, so its sidebar shows none. The `updating` picture shows them.
- **Found by:** listing what the spec lets a person see that the design didn't show (D-145).
- **Refined by D-172:** which line shows when Try again finds a newer database, and what counts as unsaved.
- **Extended by D-185:** the line of the tab with the timer shows on Settings too.
- **Changed by D-194:** with no tag chosen it's the symbol, not the words.

### D-171 Two small rules: a read that fails later, and when a tag tucks away
- **What:** Two places where the documents disagreed.
  - **Sessions that can't be read later on:** when a read fails after the sessions have already shown, the tab looks as it does when they can't be loaded at all. The list and every number go, and the line says "Your sessions can't be loaded right now." with Try again. The next read that works brings everything back. Nothing saved is lost, and the timer isn't affected. [4.13]
  - **Tucked-away tags (D-154, D-169):** a tag moves under "Show more" when it has no session in the last 30 days and hasn't been changed in the last 30 days either. So a new tag stays in view for its first 30 days, even when its only session is an old one. [4.7]
- **Why:** Keeping the last list (D-135) relied on sessions never changing. Now they can (D-148), so an old list could show a deleted session or an old name. The design says a new tag stays in view for 30 days; tags don't store when they were added, so the last change stands in for it.
- **Alternatives:** Keep the last list and numbers beside the line (nothing disappears, but they could be wrong with no sign of it). For tags: store when each one was added (exact, but one more field to add and sync); count only sessions, as in D-169 (a tag you've just made vanishes at once if you put it on an old session).
- **Side effect:** renaming a tag, or undoing its deletion, keeps it in view for another 30 days.
- **Found by:** Claude Code, PR #25.
- **Extended by D-184:** a session dated after today counts as a recent one.
- **Extended by D-186:** the tag on the card never tucks away, and 30 days ago still counts.

### D-172 What a tab hands over, and what it can't know while it can't read
- **What:** The answers to three questions from PR #26.
  - **Only something unsaved is handed over (D-89, D-170).** At Use here, a tab sends its timer only if something there is unsaved. Otherwise the tab taking over reads the saved timer itself. The line in an out-of-date tab goes by the same rule, also when Try again finds a newer database.
    - **A tab that never read the saved timer** (its database couldn't be opened): if no session was started there, the saved timer is used. If one was, it carries on, and the saved one ends at the moment the new one started, saved if it had 15 minutes. The same goes for Try again when the database opens after all.
    - **If the browser closed or cleared the database,** the timer in that tab counts as unsaved.
    - **A one-off length set before Start** doesn't count as unsaved, because neither a reload nor Use here keeps it.
  - **Buttons that can't work are hidden.** "Start a session" on a tag's page is hidden while tags can't be read. In a tab that doesn't have the timer, it and "Work on this again" are both hidden. This changes the handoff. [4.5, 4.7]
  - **Task names in a tab that can't read its sessions:** nothing is looked up. The name stays as typed, and the tag and the note on the card don't change. The lookup, and the rules for a living note when a session is renamed or deleted (D-148), run once the timer is in a tab that can read them, or once this one can. Then the task's last tag and its note come onto the card as usual (D-147).
  - **Two notes for one task are both kept.** If something was written in the note after the name was entered, and the task already has another note, the earlier one comes first and the new one under it, after an empty line. The same goes for a note that was changed in two tabs. A handed-over note replaces the stored one only if the stored one is still the version that tab started from.
- **Why:** "I couldn't read it" and "there is nothing" are different answers, and only the second may be written over what is saved. In today's code, a tab whose database never opened hands over an empty timer, and Use here saves it over a session that is still running. Notes follow D-147: a change of name never replaces or drops a note.
- **Alternatives:** For the timer: always hand it over (as built since slice 7b; loses a running session), or drop the saved one when a session was started in the other tab (loses real focus time). For the buttons: leave them, and do nothing when pressed. For notes: the later one wins, as between devices (D-148; simpler, but text is lost on one device with no sign of it).
- **Settled in D-178:** two notes that are over 5,000 characters together, and how a name that waits to be looked up survives a reload and Use here.
- **Known limitation:** without the tab lock (plain HTTP during development, D-88), a new tab has no Use here, so "Open a new tab" doesn't help there.
- **Found by:** Claude Code, trying to prove D-170 wrong (PR #26). It reproduced the lost session.
- **Built in:** the hand-over fix in R1; the line and the buttons in R4 and R8; the notes in R6.
- **Extended by D-173:** what the card shows afterwards, and the stand-in Pomodoro.
- **Extended by D-176:** the same care for a tab that can save but couldn't read the saved timer, and Try again leaves the card alone in every other case.
- **Extended by D-186:** Start a session on a break.
- **As built (PR #27 review, 2026-12-22):** three cases the text above didn't name.
  - **The saved timer couldn't be read, though the database opened, and nothing could be saved there since:** the tab counts as one that never read it. The saved timer is ended, not lost.
  - **The browser had closed the database before the tab had the timer:** the same. "The timer counts as unsaved" is for a tab that had it before the database closed.
  - **A tab was just handed a timer, and its database turns out to be newer than it can open:** it keeps the timer until Use here, because that timer is stored nowhere else. This is the one exception to "an out-of-date tab never takes the timer" (D-95), and it removes part of D-95's known limitation.

### D-173 An emptied note stays as an empty record, and the card moves as it is
- **What:** Two rules slice R1 needed.
  - **An emptied or deleted living note** is kept as a record with empty text, its task name and the time it changed. It counts as no note everywhere, and there's no deleted flag. Undo holds the text in memory (D-152).
  - **After a session from a tab that never read the saved timer (D-172),** the card moves as it is in that tab: its dots, preset and tag, not the saved ones. The saved timer only gives its own session, ended when the new one started.
  - **That tab's stand-in Pomodoro is never sent,** changed or not, so it can't replace the saved one. Presets added there are sent. This follows from D-172: what couldn't be read is never written over.
- **Why:** The text you delete is really gone from the device, and the change time is enough for phase 3 to sync the deletion (D-16). For the card, moving it as it is means one rule, for a case that needs a database to fail in one tab and open in another. No focus time is lost.
- **Alternatives:** For the note: a deleted flag with the text kept, as tags have (deleted text stays stored); removing the record (another device could bring the note back). For the card: add up the dots of both; also bring the saved preset and tag back (the running session would get that tag).
- **Known limitations:** the task name stays in an emptied note's record (spec 15, question 5). The dots can be short that day, so the long break comes later, and you pick your preset and tag again.
- **Found by:** slice R1 planning, running D-172 against the code. The same path also overwrote a changed Pomodoro, and never saved a session finished in that tab.
- **Built in:** the note's record and the hand-over in R1; emptying and deleting notes in R6. Reaches the repo with R2's docs commit.
- **Changed by D-177:** nothing can be added in a tab that couldn't read the presets. One that was handed changed presets still passes them on.

### D-174 The task name while you type it, and Undo after an hour
- **What:** Three rules the card needed (slice R3a).
  - **A session ends while you're typing its name:** the rest of the card turns into the break, but the field stays until you leave it, and only then does "Short break" take its place. The session is saved with the name as it is at that moment. What you type after that is the next session's name.
  - **Enter and Esc in the name:** both move focus to the main button. Enter keeps the name, and Esc puts back the one from before you went into the field, as in a finished row.
  - **Undo after an early stop (D-149)** ends once the session has been paused for an hour, counted from the stop, or from the pause if it was already paused.
- **Stated defaults in the R3a plan:**
  - The name is saved as you type, so a reload keeps it. Only the look-up of an earlier task waits until you finish, and it runs only if the name is another one than before.
  - Another window coming to the front counts as leaving the field, as it does in the browser.
  - If the earlier task's last session had no tag, or a deleted one, the tag on the card stays (as in the prototype).
  - A tag that comes back with a name is read out, like a pick (D-107), because focus has moved to the main button. If that tag is on the card already, nothing changes and nothing is read out.
- **Why:** The handoff says two things that can't both hold: on a break the name turns into "Short break", and focus never leaves a field you're typing in. In the prototype the field disappeared, and the next letter "s" skipped the break. For Undo, an hour on pause ends any session (D-13), and one under 15 minutes isn't saved, so nothing would come back.
- **Alternatives:** For the field: remove it at once and move focus to Start break (the letters still being typed would run as shortcuts). For Esc: keep what was typed, as the prototype does. For Undo: start a new hour when Undo is pressed.
- **Known limitation:** a session that ends mid-word keeps the half-typed name. It can be renamed from slice R6 on (D-148).
- **Added while building R3a (2026-12-22):** outside a text field, Ctrl+Z (Cmd+Z) is only ever the app's Undo. The browser's own undo never runs there, also when there's nothing to undo.
  - **Why:** the browser's undo takes back the last letters typed anywhere on the page. After Enter, a second Ctrl+Z, or one held down, emptied the finished task name.
  - **Alternative:** stop the browser's undo only while the app has something to undo (the name still empties at the next press).
  - Ctrl+Y and Ctrl+Shift+Z stay the browser's. They can put letters back into the name, but they also move the cursor there, so you see it happen.
- **Found by:** slice R3 planning, running the prototype.
- **Built in:** R3a. Reaches the repo with R3a's docs commit.
- **Extended by D-178:** a full name doesn't take more letters, so its end is never cut off, and a reload in the middle of a name counts as finishing it.
- **Extended by D-190:** on another page, a letter typed right after N, T or E goes where that key leads.

### D-175 The Finished list's lengths and times, what drops in, and what goes quiet
- **What:** The rules slice R3b needed for the list on Today. History uses the same rows (R7).
  - **A session of an hour or more** reads `1h 30m`, like every total. The length column is 40 px wide as drawn, and 48 in a list that has such a session, so the start times stay in line.
  - **A start time** is in the time zone the session started in (D-10). The browser decides how it's written: 1:40 PM, 1:40 p.m., 13:40.
- **Stated defaults in the R3b plan:**
  - The newest start comes first.
  - A session that joins the list while Today is open drops in from the card, also one finished in another tab, and one that ended while the app was closed. None does when the page opens.
  - The list and the lines wait for the card, so nothing pushes the card down.
  - **Going quiet** happens only on Today, on a break too. The sidebar, the header, the list, "Finished sessions show up here." and the streak reminder fade. The buttons at the top, the lines about trouble and a sidebar open as a panel don't.
  - **With more contrast** nothing gets see-through, but the text still turns to the second-level color (5.9:1 in light, 6.7:1 in dark), as in the handoff (3.1). "Nothing fades" in D-156 is about the opacity.
- **Why:** The design only draws sessions under an hour, and one length format in the whole app means a session and its day's total read alike. A start time in the zone it happened in belongs to the day it is listed under, and history never shifts (D-10).
- **Alternatives:** `90m`, as the prototype's code writes it (it fits the drawn column, but the total beside it says `1h 30m`). Start times in the device's current time zone (they'd move when you travel).
- **Known limitations:** A browser follows its own language for the clock format, not always the device's setting. If you click a link in the sidebar and press Space, the sidebar stays bright until focus moves, because focus is still in it.
- **Found by:** slice R3b planning, with a rough build: "2h 55m" is 48 px wide and took two lines.
- **Built in:** R3b. Reaches the repo with R3b's docs commit.
- **Changed by D-179:** a session that was changed since it was saved doesn't drop in, so one that comes back with Undo doesn't either.
- **Looked at again in D-190:** the sidebar that stays bright after a click and Space stays as it is.
- **Changed by D-193:** the list's heading is "Finished today".

### D-176 Trouble lines: which one shows, what Try again does, and a saved timer that can't be read
- **What:** The rules slice R4 needed that the design and the spec didn't have.
  - **A session that can't be saved** isn't in the Finished list or in today's total until it's saved. The words in the handoff (4.13) and spec 6.2 win over the `not-saved-yet` picture, which shows it in both. The one exception is the tab with the timer once it's out of date, which lists what finished there since (D-170).
  - **The saved timer can't be read, though the database opens and saving works:** nothing is saved over it before the first Start. That Start reads it once more. If it works, the saved session ends at that moment, saved if it had 15 minutes, as in D-172. If it still can't be read, the new timer replaces it.
  - **Which line shows when several apply,** the first of: out of date, the last session isn't saved, nothing can be saved, the sessions can't be loaded, the timer couldn't be restored, an hour on pause, loading. The first-visit line and the streak reminder come last (D-162).
  - **A failed save of just a start or a pause** also says "Your sessions aren't being saved right now."
  - **A tab without the timer** only talks about loading, never about saving.
  - **The line about an hour on pause** also shows when the end is found on opening the app. An hour or more reads "1 hour 15 minutes are saved."
- **Stated defaults in the R4 plan:**
  - **Try again leaves the card alone:** a one-off length and Undo stay. Only a tab that never read the saved timer, with no session started there, gets the saved one on its card (D-172).
  - "Saving" and "Loading your sessions" stay for at least half a second after pressing Try again. A line about saving goes when a save has worked, not when the next try starts.
  - Keyboard focus waits on the line while it tries. Then it goes back to Try again, or to the page's title if it worked. When Use here gets no answer, focus goes to the page's title.
  - A tag's page still shows its numbers while only the tags can't be read.
- **Why:** The list, the totals, History and other tabs all count the same saved sessions, so a number never covers something a closed tab would lose. For the timer: "I couldn't read it" isn't "there is nothing" (D-172), and one typed letter used to replace a session still running in storage. The order puts first what you would lose by closing the tab.
- **Alternatives:** Show an unsaved session right away, as in the picture (then the total can go down after a reload). For the timer: leave it as built since slice 7b (simpler, and loses the session), or wait until it can be read (then the new session isn't saved either).
- **Known limitation:** a name, tag or preset you change before that first Start is lost if you reload first.
- **Known limitation (PR #31 review):** only the first page that waits for an older tab says "Close other Wellspent tabs to finish updating", because the browser tells only that one. A page loaded after it says "Loading your sessions", or offers Use here if another tab has the timer. It still carries on by itself. It takes a tab from before slice 7a, since every later build steps aside.
- **As built (PR #31 review):**
  - After the browser cleared the database, Try again also saves the tag on the card, unless a tag with its ID is stored there, a deleted one included.
  - A line about saving also goes when nothing is left to save, as when the saved timer comes onto the card.
- **Found by:** slice R4 planning, with a rough build in Chrome. A try that failed at once showed "Saving" for 1 ms, and one that worked put a length you had just set back to the preset's.
- **Built in:** R4. Reaches the repo with R4's docs commit.
- **Extended by D-185:** Settings has its own lines, and Try again says "Loading your settings" there.

### D-177 Presets: what can't be saved or read, where focus goes, and what Undo brings back
- **What:** The rules slice R5 needed where the documents disagreed or said nothing.
  - **A preset change that can't be saved** stays, and waits for the next timer step or Try again. The line under the card says "Your sessions aren't being saved right now." (D-176). This changes the handoff (4.11), for presets only.
  - **Presets that can't be read:** the panel is one line, "Presets can't be changed right now.", like the tag list (D-170). The timer runs on a stand-in Pomodoro, and "Just this once" still works. The stand-in is never saved, and the saved timer keeps naming the preset that was in use.
  - **Keyboard focus** goes to the main button after picking or deleting a preset, after Undo of that, and after a drag. So the next Space starts. This changes D-169.
  - **Undo after Delete** puts the preset back in its place. It's in use again only if it was, no other preset was picked since, and no session has started since. The same idea as for a tag (spec 3.6).
- **Stated defaults in the R5 plan:**
  - **A new preset nobody touched** is never saved or handed over, so a reload or Use here drops it. The first change makes it yours, and so does Start.
  - **"Just this once"** stays when the preset in use is changed or deleted, and after a Stop under 15 minutes, because that session didn't finish. It ends when the session finishes, after an hour on pause, when you pick a preset, or when you type the preset's own length.
  - **In every field here,** Enter keeps and Esc puts back what was there before, as in the task name (D-174). A preset's name is saved as you type it, but never while it's empty or taken.
  - **A name taken since the delete:** the preset comes back as "Short 2". Undo of a preset works on every page and stays on it.
  - **On a touchscreen,** hold a name for 0.4 seconds, then drag. Moving sooner scrolls the page. The order is saved once, on letting go, and Esc puts it back.
  - **Read out:** picks, moves ("Short, 2 of 4"), E opening or closing the panel, and the number after minus or plus.
  - **A minus or plus at its limit** keeps focus, and Space there does nothing.
  - **Tooltips on the names:** the whole name, only when it's cut short. On the one in use, "Click to rename, or drag to reorder", gone while the cursor is in it.
- **Why:** Presets are saved in one transaction with the timer (D-93), and R4 already saves them with Try again (D-176), so taking one back would need a second way of saving. For focus: the name of the preset in use is a text field, so with D-169 the next Space or E was typed into the name. For presets that can't be read: "I couldn't read it" isn't "there is nothing" (D-172).
- **Alternatives:** For saving: put the change back with "Couldn't save that. Try again.", as in the handoff (then presets could never change in a tab without a database). For reading: let the panel work on the stand-in (its changes are lost when the real presets are back). For focus: keep it on the name; or make the name a field only when it's pressed. For Undo: always put it back in use, as in the prototype.
- **Known limitations:** With all site data blocked, presets can never be read, so none can be added. On a Mac, Option with Left or Right moves the preset, so it doesn't jump by a word in its name.
- **Found by:** slice R5 planning, with a rough build in Chrome. It also found two bugs on `main`, there since slice 8a. While presets can't be read but saving works, the first change on the card saves the timer with Pomodoro as the preset in use, and changing the stand-in saves it over the real Pomodoro.
- **Built in:** R5. Reaches the repo with R5's docs commit.
- **Known limitation (PR #32 review):** the saved timer doesn't say that a running session's length was for just this once, so after a reload it's worked out by comparing with the preset. If the preset was changed to the same number, an early Stop then leaves the preset's length on the card.
- **As built (PR #32 review):** plus selects the words "New preset" in the name's field. The prototype shows them as a gray hint in an empty field. Typing does the same in both.
- **Changed by D-180:** the tooltips on the preset's name on the card and on the preset in use go. The one on a name that is cut short stays.
- **Changed by D-195:** any preset can be changed or deleted, not only the one in use. After a delete or a drag the list stays open, with focus in it. Alt goes with Up and Down, so on a Mac nothing moves while you type a name. The words when E opens or closes the panel go.

### D-178 Notes on the card: two that are kept as one, a name that waits, and what the break writes
- **What:** The rules slice R6a needed where the documents disagreed or said nothing.
  - **Two notes kept as one can be over 5,000 characters.** Both stay in full, and nothing can be added until the note is under 5,000 again. A session that gets a copy keeps all of it too. The limit for typing stays 5,000. The limit for what is stored, in living notes and sessions, goes up to 100,000.
  - **A name that waits to be looked up (D-172)** survives a reload and Use here. The saved timer gets format 5: whose note is on the card, what was written while the name waits, and which session a break follows. Database version 7 ships it, with an empty step (D-95).
  - **A note written without a name, or under one with no finished sessions,** comes along when you enter an earlier task's name. It goes under that task's own note, after an empty line.
  - **The break ends while you're typing in a note without a name:** the note stays, and still goes to the session that ended, until you leave it. Then it empties. This changes the handoff (4.4) and D-169.
- **Stated defaults in the R6 plan:**
  - **The living note remembers which session got its last copy,** and forgets it when its text changes. That is how the app knows whether the note changed since. Comparing the text isn't enough: an older session's copy can be edited.
  - **At the limit,** new letters aren't taken, and the end is never cut off. R6a fixes the task name the same way: since R3a, a letter typed in the middle of a full name cut off its last one.
  - **A reload in the middle of a name** counts as finishing it. So its tag and note come onto the card too.
  - **A task without a note of its own** starts with the one its newest session has, as in the prototype.
  - **Esc** leaves the note for the main button, and a second Esc closes the paper. Screen readers hear "Notes, has a note".
  - **Opening the note** with N or the button puts the cursor at the end of the text, every time (my choice, 2026-12-23). In the prototype it's at the start the first time.
  - **Enter in front of a bullet's text** adds a bullet. In the prototype it takes the bullet away.
- **From the PR #33 review** (my choices, 2026-12-23):
  - **Ctrl+Z never leaves the field you're in.** Chrome keeps one undo history for the whole page, so one press too many in the note changed the task name and moved the cursor there. The same happened between a preset's name and the task name since R5. The app now stops an undo that would change another field.
  - **"Notes closed" is read out** when N or Esc closes the notes. Opening them isn't, because the cursor moves into the field, whose name is read. The button says by itself whether they're open.
- **From the trial,** following from D-147 and D-172:
  - **A session takes what was written in its break** only if it isn't deleted, still has that name, and its note wasn't changed elsewhere meanwhile. The transaction that saves it decides, and what a session doesn't take stays with the task, or on the card.
  - **A tab that couldn't read the notes** never replaces or empties a stored one. What was written there is added to it.
  - **If one text already holds all of the other,** only the longer one stays. Otherwise a note that comes along could be added to itself.
- **Why:** A change of name never drops a note (D-147), and "I couldn't read it" isn't "there is nothing" (D-172). Cutting the longer note, or leaving the waiting name out of the saved timer, would each lose text without a sign of it.
- **Alternatives:** For the length: cut at 5,000 (loses text), or refuse the name (you can't work on that task). For the waiting name: leave it in memory (a reload forgets it, and the note ends up under the wrong task). For the note without a name: leave it behind (it would be on no card and in no list). For the end of the break: empty it at once (your sentence is cut in two).
- **Known limitations:** If you type in the name, then the note, then the name again, Ctrl+Z in the note does nothing until the name's typing is undone, because Chrome can't skip an entry in its one history. When only the notes can't be read, nothing on screen says so. What you type is kept and added to the stored note. Sessions and notes are in one database, so it should be very rare, and it isn't worth its own message. Older builds can't open the data any more once version 7 has. Until R6b, sessions keep notes you can't open yet. A joined note that would pass 100,000 characters is cut there; it takes twenty full notes in one.
- **Found by:** slice R6 planning, with a rough build in Chrome and random runs with reloads, two tabs, Use here and failing saves.
- **Built in:** R6a. Reaches the repo with R6a's docs commit.
- **Changed by D-180:** the Notes button has no tooltip.
- **Extended by D-190:** a full preset name keeps its end too.
- **Changed by D-194 and D-195:** the Notes button is a symbol and has a tooltip again. Opening the presets leaves the notes open.
- **Changed by D-196:** a session gets a copy also when the note didn't change. The living note still remembers which session got the last one.

### D-179 Finished rows: when a change counts, Undo, and a row you're typing in
- **What:** The rules slice R6b needed.
  - **A row that has to go while you're typing in it** stays until you leave its field: at midnight, after a delete in another tab, or when the sessions can't be read. Focus never leaves a field you're typing in (D-77), and in the trial the next letters started the timer.
- **Stated defaults in the R6 plan:**
  - **A new name is saved when you finish it,** a note as you type. Esc goes back to the row, and a second Esc closes it.
  - **A session drops in from the card** only if it's new to the list and wasn't changed since it was saved. So one that comes back with Undo just reappears. This changes D-175.
  - **Undo of a delete** works on every page and stays there. If it can't be saved, you can try it again.
  - **A change that can't be saved** says "Couldn't save that. Try again.", as in the handoff (4.11). What you typed stays in its field, also after closing and opening the row, until it's saved or the page reloads.
  - **A message with a long name in it** stops after two lines. Screen readers hear all of it. In the trial, a name of 120 letters made it 659 px high in a 320 px window.
  - **Work on this again** moves focus to the main button, and the old task keeps its note. It's hidden for sessions without a name. If the session has no tag, the card's tag goes, as in the prototype.
- **From the trial:** the session and its task's living note are saved in one transaction, and the rules of spec 3.5 go by what is stored at that moment. The name on the card counts too, read from the saved timer in a tab without the timer.
- **Clarified (before R6b, 2026-12-23),** as in the prototype: Work on this again puts that session's own tag on the card, not the task's last one. The note that was on the card stays where it was, also one without a name, or under a name with no finished sessions. Typing a name still takes such a note along (D-178).
- **From the PR #35 review (2026-12-24):**
  - **The two-line stop is only for a message with a task's name in it.** As built it was for all of them, so in narrow windows it also cut off "Sessions under 15 minutes aren't saved." and long preset names, which showed whole before (D-109).
  - **In a window under 796 px, a message can be as wide as the window,** less 16 px on each side. In the prototype it is never wider than half the window. That comes from how it is centered, and the handoff gives no width (4.11). At 390 px "Sessions under 15 minutes aren't saved." takes two lines instead of four. Beside the sidebar nothing changes. Alternative: keep half the window, as in the prototype.
  - **Known limitation:** what you type in a row after its session was deleted in another tab is kept in that session. Undo there brings back the task's note as it was at the delete, without those words.
- **Why:** What you type is never lost or run as shortcuts, and two tabs can't each act on half of the facts.
- **Alternatives:** For the row: remove it and move focus to the page's title (the letters after it would run as shortcuts); save and close it (the sentence is cut in two). For a rename: save it letter by letter, as on the card (the living note would move through every name on the way).
- **Found by:** slice R6 planning, with a rough build in Chrome.
- **Built in:** R6b. Reaches the repo with R6a's docs commit.
- **Extended by D-190:** a name you're still typing when the page closes.

### D-180 Tooltips only where they tell you something you can't see
- **What:** Four kinds stay: the days in the grid, names that are cut short, the grid's arrows (with their reason when greyed), and buttons with only an icon. Everything with words on it loses its tooltip: Notes, the tag, the preset on the card, the name of the preset in use ("Click to rename, or drag to reorder"), and the running clock in a narrow window. This changes the handoff, which has a tooltip on nearly every button.
  - **With the mouse** a tooltip waits 0.6 seconds, and goes when you press the button. It comes back only after the pointer has left. **With the keyboard** it shows at once. The grid's days don't wait.
  - **Esc closes it,** which the spec already asked for (D-126) and only the grid did. Esc still does what it does otherwise, so it never takes an extra press.
- **Why:** They showed the moment the pointer touched something, which is busier than other apps. The prototype uses the browser's own, which wait. "Stop (S)" on a button that says Stop adds little. But without them, a mouse user couldn't see a day's time, the rest of a long name, why an arrow is greyed, or what an unfamiliar icon does.
- **Alternatives:** Keep them all, but calmer (still a tooltip on every button); none on icon buttons either (pop-out and distraction-free aren't obvious to a first-time visitor); none at all (a day's time in the grid would be out of reach with a mouse).
- **As built (PR #34):** a tooltip stays 0.12 seconds after the mouse leaves its button, so you can get onto it. A press on a tooltip hides it and presses nothing. With the mouse on one button and focus on another, the one that came last shows. Focus that Esc puts on a button shows its tooltip. One of the grid's days and one button can show together.
- **Known limitation:** the keys are only in Settings now, and nothing on screen says that a preset can be renamed or dragged.
- **Asked for by me** while trying slice R6a, 2026-12-23.
- **Built in:** its own small PR, before R6b. Later slices build no tooltips but these four kinds, whatever the prototype shows. The old pop-out keeps its own until R11.
- **Changed by D-194:** Notes, Stop, Skip break, an empty tag and the trash cans have only an icon now, so by this rule they have a tooltip.

### D-181 A session dated after today goes by its own date
- **What:** It happens for a few hours after you fly west, or when the device's clock was wrong. Nothing on screen explains it. [4.6]
  - **The list,** in History and on a tag's page: its day comes above Today, with its date as the heading ("Tuesday, December 22") and its own total. It never says "Tomorrow". The row works as usual, so one saved with a wrong clock can be deleted there. It isn't in the list while an earlier half year is shown.
  - **A day in another year** has the year in its heading, like "Friday, January 1, 2027". Past years too.
  - **The grid:** a day after today is blank unless it has a session. Then it gets a normal square, tooltip and keyboard stop. The grid still ends with the current week, so a session dated next week gets its square when that week starts. Until then it's only in the list.
  - **What it counts in:** this week and the year's line, if its date is in them. The last 7 days end today, so they leave it out. For the streak, one dated 1 or 2 days ahead counts as today (D-127), so there's no reminder.
  - **Today** leaves it out of the Finished list, the total and the tags' times. When its date comes, it's under Today like the rest, and doesn't drop in.
- **From the prototype:** the grid's heading and the year on the year's line go by today's date, also when the grid has a square for a later day. So on December 31, a session dated January 1 has a square, but isn't in "this year" yet.
- **Why:** A session's date never changes (D-10, D-148), and every number already goes by it. "Tomorrow" would read like a plan.
- **Alternatives:** Call the day "Tomorrow"; add a line that explains it; let the grid run on to the week it's in.
- **Checked against D-10, D-127, D-153 and the code (2026-12-24):** all of it can work. The rules for Today, and no reminder, already hold since R3b.
- **Designed** as `history-ahead`, one of the four screens the redesign still needed.
- **Built in:** R7 (the list and the grid in History) and R8 (the list on a tag's page).
- **Extended by D-184:** what a tag's page and the sidebar make of a tag with such a session.

### D-182 History in a narrow window, in an empty year and at midnight
- **What:** The rules slice R7 needed that the design and the spec didn't have.
  - **The times above the bars:** in a window up to 560 px wide, a time with hours and minutes takes two lines, "1h" over "40m". This changes the handoff (4.6).
  - **A year with nothing in it:** the year's line says "Nothing yet this year. 9 days is your longest streak." An empty past year says "Nothing in 2025." "Nothing yet" and "Nothing" are semibold, like "Nothing yet" in "Nothing yet this week".
- **Stated defaults in the R7 plan:**
  - **The grid's heading,** from the prototype's code: the month of the first week's Saturday to today's month. For an earlier half year, the last one is the month of its last Saturday.
  - **An earlier half year** counts back from the current week, so it moves on at the start of a Sunday too. A month's name stands over the week with its 1st, also while that day is still ahead.
  - **Keyboard focus:** when the day that has it leaves the grid or goes blank, it goes to the day the grid starts on. When the arrows or the whole grid go, it goes to the page's title.
  - **The reminder** comes after History's sentence. When a line about trouble shows, the reminder goes and the sentence stays, by the handoff's rule that trouble wins (4.13).
  - **The list** goes on past the half year shown, to the first session ever. In the prototype it stops at that half year's start. An arrow closes an open row. A session that finishes while History is open just appears.
- **Why:** "1h 40m" is 48 px wide, and a day has 46 px at 390 px and 36 px at 320 px, so two ordinary days wrote over each other. The prototype's own days hide it. "0m in 0 sessions this year" would greet everyone on New Year's morning. For focus: every Sunday at midnight the oldest week leaves the grid, and in the trial focus went with it.
- **Alternatives:** For the times: smaller text (still runs together at 320 px), or only the hours (loses the minutes). For the empty year: keep the zeros, as the prototype would; or show only the longest streak.
- **Found by:** slice R7 planning, with a rough build in Chrome.
- **Built in:** R7a, and the list's rules in R7b. Reaches the repo with R7a's docs commit.
- **As built (PR #40):** pressing History in the sidebar while you're on it counts as opening it, so it goes back to the latest half year. The prototype does the same.

### D-183 History's list: an empty half year, a month at a time, and a press on the page you're on
- **What:** The rules slice R7b needed that the design and the spec didn't have.
  - **A half year with no sessions:** the list under its empty grid starts with the next older session. So the same session can head the list of several half years in a row.
  - **Pressing the page you're on in the sidebar** goes to its top, on every page, as in the prototype. History also starts over: the latest half year, the first month, and no open row.
- **Stated defaults in the R7b plan:**
  - **A month** is 30 days, counted back from the newest day not shown yet. So gaps are skipped, and each load adds at least one day. The next one loads before you reach the end, by scrolling or with Tab. What has loaded stays until you press an arrow or leave the page.
  - **A day whose only session was deleted in another tab** while you're typing in it keeps its heading, without a total.
  - **One width for the lengths:** if any session ever was an hour or longer, the whole list has the wider column (D-175). So nothing shifts as you scroll.
  - **The list fades in** only after a press on an arrow. When the page opens, it fades in with the page.
  - **Undo of a session that isn't in the list shown** puts focus on the page's title.
  - **A long day heading** wraps in a narrow window, and keeps 12 px to its total. Screen readers hear "Saturday, December 19, 30 minutes".
- **Why:** With one rule for every half year, the list never ends before your first session. The page is long now, so a press on History that left you far down looked as if nothing had happened.
- **Alternatives:** For the empty half year: a line, "Nothing in these months.", and then the older days (new words that aren't in the design); or no list (older sessions need another press). For the sidebar: only on History.
- **Known limitation:** the browser's own search (Cmd+F or Ctrl+F) only finds the days that have loaded.
- **Found by:** slice R7b planning, with a rough build in Chrome.
- **Built in:** R7b. Reaches the repo with R7b's docs commit.
- **Known limitation (PR #41 review):** in Safari the page moves when a session joins the list above what you're reading, by a row or a day. Safari doesn't hold the scroll position when something above it changes height. Chrome, Edge and Firefox do.

### D-184 A tag's page keeps its streak until the day is over, with no reminder
- **What:** The last part of a tag's page that wasn't drawn. [4.7]
  - **A tag's streak up to yesterday** counts until the day is over (D-127) and reads like any other: "25m this week, and 3 days in a row. 23h 20m in all." Today's empty bar shows that today isn't in it yet. If the day ends without a session with this tag, the streak goes from the sentence.
  - **No "Focus today to keep it going."** on a tag's page, not even in other words. Today and History keep it (D-159).
  - **With nothing this week** it says "Nothing yet this week, and 3 days in a row. 23h 20m in all.", or "Nothing yet this week, 12h 5m in all." without a streak of 2 days. "Nothing yet" is semibold, as in History (D-182).
  - **A tag with a session dated after today (D-181)** counts as just used, however far ahead that session is. Its page has the sentence and the bars, and never says "last used December 22" on December 21. The tag doesn't tuck away in the sidebar either (D-171). The design doesn't cover this; it's my choice (2026-12-26).
- **Why:** You may already have focused today on something else, so the reminder could be wrong. And a tag isn't something you need to use every day. For a session dated ahead, a "last used" date that hasn't come yet makes no sense.
- **Alternatives:** The same reminder as in History, as the old Stats page had it with a tag chosen (D-131); leave the streak out until today counts. For a session dated ahead: "last used December 22", going strictly by the last 7 days.
- **Checked against D-127, D-159, D-181, D-182 and the code (2026-12-26):** all of it can work. D-182's rule that the reminder goes when a line about trouble shows has nothing to do here, and its two-line times above the bars hold for a tag's bars too.
- **Designed** as `tag-morning`, one of the four screens the redesign still needed.
- **Built in:** R8.
- **From the PR #42 review (my choice, 2026-12-26):** "last used" has the year when it isn't this year, like "2h 5m in all, last used December 14, 2026." The same rule as for day headings (D-181). From January 1, a tag last used in December is already in that case. Alternative: never the year (shorter, but "December 14" could be more than a year ago). Reaches the repo with R8's docs commit.

### D-185 Settings while settings can't be read
- **What:** Two switches can't be changed then, Chime and Shortcuts. Play, Notifications, the theme and the list of keys work as usual. [4.8]
  - **One quiet line under the title** says why. It takes the place of the boxed notice (D-114):
    - Settings can't be read: "Some settings can't be changed right now." with **Try again**.
    - This tab is out of date: "Some settings can't be changed until you reload this tab." with **Reload tab**.
    - An older tab is holding up an update: "Some settings can't be changed until you close other Wellspent tabs.", with no button.
    - The tab with the timer is out of date: the same line and button as on Today (D-170).
  - **The two switches** show the last values read, or on if there are none. They are outlines instead of grey (D-116). A press does nothing, Tab still reaches them, and screen readers hear the line as the reason.
  - **Try again** reads everything again, as on Today (D-176), and says "Loading your settings".
  - **Settings that can be read but not saved:** no line. The switch goes back, and the message at the bottom says "Couldn't save that. Try again." It takes the place of the message under the row (D-114).
- **When the page opens (my choice, 2026-12-26):** until the settings are read, only the title shows, for half a second at most. After that the whole page shows, with "Loading your settings" and the outlines.
- **Stated defaults, from D-162, D-170 and D-176:**
  - Lines about sessions or saving don't show on Settings.
  - If the app already knows that settings can't be read, the line shows as soon as you open the page, because then nothing can flash.
  - "Loading your settings" stays for at least half a second after a press on Try again, and focus follows the rules for that button on Today.
  - Space on one of the two switches does nothing. It doesn't start the timer, as with a minus at its limit (D-177).
- **Why:** Most of the page doesn't depend on the database, so it shouldn't look broken. The switch keeps its side, so you still see what's on, and the line stands where every other line about trouble stands (D-162).
- **Alternatives:** The boxed notice and grey switches (D-114, D-116). For the first moment: the whole page at once with both switches on (one you had turned off would jump from on to off).
- **Known limitation, accepted (2026-12-26):** in a tab that has never read the settings, the keys work and can't be turned off there, also for someone who had turned them off. That goes against WCAG 2.1.4 (D-76). It takes a broken database, or a browser that blocks all site data, and it has been so since D-114. Alternatives: no keys until the settings are read (then nobody has them while site data is blocked), or let that one switch work until the next reload (the design says neither can be changed).
- **Known limitation, from D-176:** only the first tab that waits for an older one can say "until you close other Wellspent tabs". A later one keeps saying "Loading your settings", because the browser tells only the first.
- **Checked against D-114, D-116, D-155, D-170, D-176 and the code (2026-12-26):** all of it can work. The outline is 3.3:1 in light and 4.2:1 in dark on the page, and the rule is 3:1 (D-58).
- **Designed** as `settings-not-loading` and `settings-old-tab`. Of the four screens the redesign still needed, only Change email is left, for phase 3.
- **Built in:** R9. Reaches the repo, like D-184, with its own docs change.
- **From the PR #42 review (my choice, 2026-12-26):** a change that was saved but can't be read back right after counts anyway. The switch stays where you put it, the setting is in effect in that tab, and the line and the outlines show. As built since slice 10a, the switch jumps back as if nothing was saved, so shortcuts you had just turned off keep working.
  - **Why:** the app knows what it saved. It's the last value it's sure of.
  - **Alternative:** accept the jump back; the saved value returns with the next read that works, or a reload.
  - **Found by:** Claude Code. Reaches the repo with R8's docs commit.
- **Extended by D-187:** a save that fails after you've left Settings, and a Try again pressed on another page.

### D-186 Tags: a break and Start a session, Undo after a delete, and Enter in the list
- **What:** The rules slice R8 needed where the documents disagreed or said nothing.
  - **Start a session on a tag's page, during a break or with one on offer,** skips the break, like Skip break. The card is then ready, with the tag set and the cursor in the task name, as the handoff says (4.7).
  - **Undo after deleting a tag:** deleting takes you to Today. If you're still there, Undo opens the tag's page again. From any other page you stay where you are.
  - **T, then Enter with nothing typed,** changes nothing. After you type or press an arrow key, Enter takes the highlighted row. This changes the handoff, where Enter takes the first in the list.
- **Stated defaults in the R8 plan:**
  - **New tag:** Esc adds nothing. Another window coming to the front leaves the field open.
  - **Renaming:** the name counts when you finish it. Esc puts the old one back. In the prototype the sidebar follows at every letter.
  - **Start a session** empties the task name, as in the prototype. The old task keeps its note.
  - **Tucked-away tags:** the tag on the card never tucks away, and a list always shows its current tag.
  - **"No tag"** is in the list only when there's a tag to take off, as in the pictures.
  - **Undo when the name was taken meanwhile:** the tag comes back as "Reading 2", like a preset. With 30 others the message says the limit, and it stays deleted.
  - **Focus:** after a delete it goes to the next tag in the sidebar, or to the page's title in a narrow window. After a pick in a finished row it goes back to that row's tag.
  - **You're typing a tag's name, or have a row's tag list open,** and that tag or session is deleted in another tab: the page or the row stays until you leave.
  - **A long tag name** ends in "…" in the title, with a tooltip.
- **From the rough build (2026-12-26):**
  - **In a window up to 560 px,** Start a session always has a row of its own. In the prototype that only happens on phones. From about 430 to 560 px it sits to the right of the options button and cuts off a name like "Wellspent app".
  - **"Show 8 more"** opens by itself when you go to the page of a tag in it. Otherwise no row in the sidebar would say where you are.
  - **After Undo** focus goes to the title of the tag's page. Without a rule it stayed on another tag in the sidebar.
  - **The tag goes back on the card** also when both the delete and the Undo were done in a tab without the timer. The tab with the timer remembers which tag it lost.
  - **After a delete, Back** doesn't lead to "Nothing here".
  - **Pressing the tag you're on in the sidebar** starts its list over at the top, as History does (D-183).
- **Why:** On a break the card has no task name and no tag, so in the prototype Start a session seemed to do nothing, and focus was lost. For Undo: from Today it takes back all of what the delete did, but it shouldn't pull you off a page you went to yourself. For Enter: one key too many would change your tag to the first one A to Z, and you might not see it.
- **Alternatives:** For Start a session: leave the break alone and set the tag for the next session (nothing on screen says so), or hide the button on a break (one can be on offer for hours). For Undo: always open the tag's page, as in the prototype, or never. For Enter: take the first in the list, as in the handoff.
- **Known limitations:** A long break is gone after one press, as with Skip break. The task name that Start a session empties can't be undone. A session that ends between the delete and the Undo keeps no tag. A tab without the timer doesn't know the tag on the card, so there it can tuck away.
- **Found by:** slice R8 planning, by running the prototype, and with a rough build of R8a in Chrome.
- **Built in:** R8a (tag pages and the sidebar) and R8b (the tag's list). Reaches the repo with R8a's docs commit.
- **As built (PR #43):** when the last tag in the sidebar goes in another tab, focus moves to the button under it ("Show 8 more" or New tag). Start a session closes open notes, as in the prototype.
- **From R8b's plan (my choices, 2026-12-27):**
  - **No room under the tag:** the list opens above it, and its field stays in place while you type. In the prototype it runs off the window. Alternative: scroll the page, which can't work at the end of one.
  - **The highlighted row** is only the hover gray, as under the mouse. The design doesn't draw it. Alternative: the gray with the blue ring that keyboard focus has elsewhere (over 3:1).
    - **Known limitation, accepted:** the gray is about 1.1:1 in light and 1.3:1 in dark, and WCAG 1.4.11 asks for 3:1, so with weak eyesight it's hard to see which tag Enter picks. Screen readers hear it.
- **Stated defaults in R8b's plan:**
  - Enter with nothing typed puts focus where a pick does: on the main button, or on the row's tag.
  - Opening the list on the card closes the presets, as in the prototype. In a row it doesn't, because the row would move away from under your pointer.
  - While a row is highlighted, the one under the mouse doesn't turn gray too.
  - A timer step doesn't close the list in a row. Only the one on the card.
  - A pick in a session that was deleted in another tab is saved in it, without a message.
- **Found while planning R8b (2026-12-27):** since R8a, a tag's page goes when its tag is deleted in another tab, also while you're typing in a session there. D-179 says that row stays. R8b fixes it.
- **Changed by D-191:** while you type, the tags that start with your text come first. The list shows five and a half rows, and in a narrow window it starts in line with a row's tag.
- **As built (PR #44):** the list opens under the tag only if it still fits there once typing has brought up as many tags as there can be. So with tags tucked away it sometimes opens above, though what it shows at first would fit under. After a move off a tag's page the next row stays closed, as after a delete. The prototype opens it.
- **Changed by D-195:** opening the tag list in a row closes the presets too. They float over the page now, so the row doesn't move.

### D-187 Settings: the list of keys, the chosen theme, and focus after Turn on
- **What:** The rules slice R9 needed where the design left something out or the documents disagreed.
  - **The list of keys also has Undo:** Ctrl+Z, or ⌘Z on Apple devices, in the empty eighth place. With shortcuts off the list fades, all but Esc and Undo, because those two still work. This changes the handoff (4.8), whose drawing has seven keys that all fade.
  - **The chosen theme** looks as drawn. When the system asks for more contrast, it gets an outline.
- **Stated defaults in the R9 plan:**
  - **D, distraction-free,** isn't in the list until R10 builds it.
  - **After Turn on,** focus moves to the word that takes the button's place, "On" or "Blocked".
  - **The faded keys** count as greyed out, so 3:1 is enough (D-96). They are 3.7:1 in light and 3.4:1 in dark.
  - **Changing a setting or the theme** doesn't end an Undo that is still waiting.
  - **Picking a theme** fades the colors over 0.35 seconds, as in the prototype. Not with reduced motion, and not when the change comes from the device.
  - **On a touchscreen** the three theme buttons press as 44 px. They are drawn 38 px high.
- **From the rough build (2026-12-27):**
  - **Each open tab keeps its own theme** until it's reloaded, and its Settings shows that one. Bringing a pick to the other tabs stays on the later list.
  - **With localStorage blocked,** a pick lasts until the reload, also when the device changes meanwhile. Until now the device's change replaced it.
  - **A save that fails after you've left Settings** still says so at the bottom.
  - **Try again pressed on another page** while the settings could be read shows no line on Settings.
  - **With the system's high-contrast colors** (`forced-colors`) every state of a switch and the chosen theme still has to show. The old switches had their own rules for it (D-116), and without new ones both disappear.
- **Why:** Since most tooltips went (D-180), Settings is the only place that names the keys, and the handoff asks for the full list. Nothing on screen says that Ctrl+Z still works once a message has gone. A key that works shouldn't look switched off. For Turn on: the button goes when the browser's answer comes, and focus went with it, on `main` since slice 10b.
- **Alternatives:** For the keys: seven, as drawn. For the theme: an outline for everyone (3.3:1 in light and 4.5:1 in dark; changes the design). For focus: the page's title, as after Try again (sends you back to the top of the page).
- **Known limitation, accepted:** the chosen theme is 1.2:1 against the rest of its control in light and 1.9:1 in dark, and its word 2.8:1 and 2.0:1 against the other two. WCAG 1.4.11 asks for 3:1. Screen readers hear which one is chosen.
- **Until R12** the keys in the list only work on Today.
- **Extended by D-190:** the keys work on every page, and everything else has an edge or a fill in high-contrast colors too.
- **Found by:** slice R9 planning, by measuring the design's colors, and with a rough build in Chrome.
- **Built in:** R9. Reaches the repo with R9's docs commit.
- **As built (PR #45):** a tab that Use here turned away because it is out of date shows the reload line and the outlines, also while its settings could still be read. A change that can't be saved does end an Undo that is waiting, because its message takes the place of the other one (D-152). Only a change that is saved leaves it alone.

### D-188 Distraction-free: trouble, touch, a long menu, and the way in and out
- **What:** The rules slice R10 needed where the design left something out or the documents disagreed. [3.4, 4.9]
  - **Trouble doesn't show there.** The lines of D-162 and D-170 wait until you leave, as drawn. Screen readers hear them when they appear. Messages at the bottom do show.
  - **On a touchscreen the buttons fade too.** A tap anywhere brings them back, and a tap on a faded button presses nothing. This changes the handoff, which only has the mouse.
  - **A long preset menu** stays under the bar and scrolls inside, 16 px from the bottom of the window. In the prototype it runs off the window from 8 presets on.
  - **A clock that is too wide** gets smaller until it fits. That only happens from 100 minutes up, in a window under about 387 px. This changes the handoff's least size (112 px), because of our rule that nothing scrolls sideways at 320 px (D-109).
- **Stated defaults in the R10 plan:**
  - **D works on every page now,** and so do Space, S, E, N and Esc once you're in. The other keys on the other pages come with R12.
  - **What ends it:** D, the icon, Esc with nothing else to close, going to another page (Back, say), a reload, and another tab taking the timer. In the tab with the timer it works also when that tab is out of date (D-170).
  - **The page behind comes back as you left it:** scrolled to the same place, with the same half year, months and open row. Presets, menus and the tag list close on the way in. Notes stay as they are, open or closed, in both. A session that finished meanwhile is just in the list, and doesn't drop in.
  - **Keyboard focus** goes to the timer as a whole, without a ring. So Space starts, Tab goes on to the name, and the buttons can fade. Pressing the icon from the keyboard leaves focus on it. On the way back focus goes to what had it before.
  - **The buttons fade only while the clock runs.** Pausing, stopping and the end of a session bring them back. They fade while you type a name or a note too. With more contrast they don't fade (D-156).
  - **Undo stays there,** and the page behind doesn't change, also after deleting a tag (D-186).
  - **The menu:** focus goes to the preset in use, or to the number while one is set for just this once. Up and Down move between the presets. Picking one ends "Just this once", also the one in use. Esc puts the length back, and E or a press beside it keeps it. With presets that can't be read it has their one line (D-177) and "Just this once".
  - **New preset and Edit** go to Today with the panel open, the cursor in the new name or focus on the preset's name.
  - **Read out:** "Distraction-free on" and "Distraction-free off" after D or Esc. The icon says it by its own name, "Distraction-free" or "Show everything".
  - **The icon's tooltip has its key,** "Distraction-free (D)", as in the prototype, and without it while shortcuts are off.
- **Why:** You go there to see only the timer, so nothing else should come in. For touch: in the trial, a tap where Stop had been ended the session, and from 15 minutes on that can't be undone. For focus: on the main button it shows a ring, and a button with a ring never fades (spec 6.11).
- **Alternatives:** For trouble: one line under the buttons for what you could lose (I turned it down), or every line Today has. For touch: never fade there. For the menu: let it move up over the clock, which shows more presets at once. For focus: the main button.
- **Known limitation, accepted:** if a session can't be saved, nothing on screen says so there. Closing the tab from there can lose it, because "Keep this tab open" shows only once you leave. Only an out-of-date tab asks first (D-170).
- **Known limitation:** after Enter in the name, or a pick in the menu, focus is on the main button and shows. Until you click somewhere or tab on, the buttons don't fade.
- **Found by:** slice R10 planning, by running the prototype and with a rough build in Chrome.
- **Built in:** R10. Reaches the repo with R10's docs commit.
- **As built (PR #46):**
  - With the tag list open on the card, a press on the icon only closes the list. The next one goes in. That is the rule for every press beside that list (D-78).
  - With the cursor in the number of "Just this once", E does nothing, as in any field. It closes the menu from the presets.
  - Under about 380 px the main button sits a little right of the middle, as in the prototype. At 320 px with a scrollbar the buttons are closer together, because they wouldn't fit otherwise.
- **Known limitation (PR #46 review):** after Ctrl+Z there, a screen reader may hear nothing, because focus stays where it is. On the pages focus moves to what came back. For R12.
- **Fixed by D-190:** "Undone" is read out.
- **Extended by D-191:** a heading for screen readers, and "Skip" in a narrow window.
- **Changed by D-194 and D-195:** the buttons are symbols, and the menu has the list's rows with their pencils. Edit goes.
- **Accepted exception (2026-12-28):** with the notes closed, the note icon's blue is the only sign on screen that there's a note, as in the pop-out (D-157), because the paper's edge doesn't show here. That goes against our rule that color is never the only signal (D-33, WCAG 1.4.1). It's been so since R10. Opening the note shows it, and screen readers hear "Notes, has a note". Reaches the repo with R14's docs commit.

### D-189 The pop-out: Esc, long notes, low windows, and one Undo for both windows
- **What:** The rules slice R11 needed where the design left something out. [3.3, 3.4, 4.12]
  - **Esc closes the notes or the names, but the window often can't shrink then,** because browsers don't count Esc as a key press for resizing. It shrinks at the next click or key in it. Until then the card stays small at the top, with empty paper under it.
  - **A long note:** the window grows for up to 10 lines, about 360 px in all. The rest scrolls under the card, which stays in view. The same height holds for the preset names. This changes the prototype, where the window grows with all of the text.
- **Stated defaults in the R11 plan:**
  - **In a low window the clock gets smaller,** so everything fits. In the prototype a window of 600 by 110 px cuts off the bar.
  - **Under 300 px wide** only "Undo" shows after an early stop, without "Not saved". In the prototype Undo lies under the other buttons there.
  - **An early stop** shows its message in the main window too, as in the prototype. It's one message, so holding it in one window holds it in both.
  - **Undo in the pop-out** leaves the main window on its page. In the prototype it goes to Today. Ctrl+Z there is the same Undo as everywhere, so it can also bring back a tag, say.
  - **Lines about trouble** show only in the main window, as every other message (4.12) and as in distraction-free (D-188).
  - **The note icon has a tooltip,** "Notes (N)", because it's a button with only an icon (D-180). It stays inside the window.
- **From the rough build (2026-12-27):**
  - **One resize for each click or key,** no more. So a press that opens the notes while the window still has to shrink makes only one change.
  - **The small layout stays until the window has shrunk.** Otherwise a tall window would show the tall layout for a moment.
  - **Dragged while something is open:** closing gives back what opening added (D-121), but never makes it lower than 110 px.
  - **Picking the preset in use** ends "Just this once", as in distraction-free's menu (D-188).
  - **A new preset nobody touched** in the main window stays when the pop-out's names, or the pop-out, close.
  - **Typing doesn't resize the window.** A note that gets longer scrolls, and has its full height the next time it's opened.
- **Why:** For Esc: closing one thing at a time works the same on the card and here, and the buttons stay where they are, so the next click hits what you aimed at. For long notes: Chrome lets a page make a pop-out a quarter of the screen's area at most, and makes it narrower too if the page asks for more.
- **Alternatives:** For Esc: it only leaves the note, and N or the icon closes it (then the window always shrinks with it, but Esc works differently than on the card); or the window stays tall until you open and close something again. For long notes: all of the note, as far as the browser allows; or always as drawn, about 214 px. For the tooltip: none, or the browser's own.
- **Known limitation:** near the bottom of the screen, where the browser opens it, the window moves up to grow and stays there when it shrinks. A page can't move it. It happens once and doesn't add up.
- **Known limitation, as in D-188:** if a session can't be saved, the pop-out doesn't say so.
- **Found by:** slice R11 planning, by running the prototype, and with a rough build in a real Chrome window on a virtual screen. Not tried in Firefox.
- **Built in:** R11. Reaches the repo with R11's docs commit.
- **From the PR #47 review (2026-12-27):**
  - **A new session started while "Not saved" still shows:** Stop needs room then, so "Not saved" goes under 360 px wide and Undo under 290. Undo does nothing any more by then (D-149). At 360 px and wider both stay for their 7 seconds, as in the prototype. Alternative: take the message away at every start.
  - **After a drag,** the window's own size is read once the browser is done with it. While a drag goes on, Chrome changes the page's size first and the size with the frame a step later, so what it says in between is a mix of old and new.
  - **Known limitation:** in a very wide window (over about 800 px on a 1440 by 900 screen) a long note makes it narrower while it is open, because of the quarter of the screen above. Closed, it has its own size again.
  - **Known limitation, as in D-161:** on a touchscreen, preset names that take more than one row press as 37 to 41 px high, not 44. The rows are 2 px apart in the design.
- **Changed by D-194 and D-195:** the buttons are symbols, and the presets are rows, 44 px high on a touchscreen. So the last known limitation above goes.

### D-190 The last pass: keys on every page, what is read out, and high-contrast colors
- **What:** The rules slice R12 needed where the design and the spec left something open. [3.1, 4.7, 4.10, 4.11]
  - **Undo after an early stop leaves you on your page.** S works everywhere now, so you can stop a session from History. Undo brings it back, paused, and the sidebar shows its clock. In the prototype, and until now, Undo opened Today.
  - **High-contrast colors** (Windows' contrast themes): everything that was only a background or a shadow gets an edge or a fill in the system's colors. In the grid, a square fills up from the bottom: a quarter, half, three quarters or all of it for the four levels.
  - **A finished session's name that you're still typing** when the page closes is lost, and the old one stays. Accepted.
  - **The handoff takes in every change agreed since it was written,** each with its number. So the spec, the app and the handoff say the same, without a list of exceptions. The prototype and the pictures aren't redrawn.
- **Stated defaults in the R12 plan:**
  - **N from another page** always opens the notes, also when they were open under the card already. In the prototype it closes them then.
  - **E from another page** leaves focus on Today's title, so Space starts the session.
  - **While the menu on a tag's page is open,** no key reaches the timer, as with the tag list.
  - **After every Undo** that brought something back, screen readers hear "Undone". On Today and in distraction-free, Ctrl+Z was silent, because focus stays where it is.
  - **After an hour on pause,** only the line on the page is read out. Elsewhere the timer says it in its own words.
  - **A full preset name** no longer loses its last letter when you type in the middle, like task and tag names (D-178).
  - **The sidebar stays bright** after a click on a link in it and then Space (D-175). Chrome counts that as keyboard focus from then on, so fading it would fade the ring that shows where you are.
  - **Splitting the script by page** waits for phase 4 (540 KB, 172 KB compressed). An old tab could ask for a file that a new deployment has removed, so it needs its answer together with the deployment.
- **From the rough build (2026-12-28):**
  - **The router has to change pages at once.** By default it waits a moment, and on a slow computer the first letters of a note still reached the old page and ran as shortcuts: an "s" would stop the session.
  - **High-contrast colors drop gradients too,** and count as more contrast: nothing goes quiet or fades (D-156, D-188).
- **Why:** For Undo: every other Undo stays where you are, but for a tag deleted from its own page. For the colors: on `main` the progress bar, the week's bars, the grid, the preset strip and all edges were gone, so History showed almost nothing. For the name: a reload kept it in 6 of 6 tries once the server took 0.1 seconds, and closing the tab lost it in 6 of 6.
- **Alternatives:** For Undo: open Today, as in the prototype. For the grid: only empty or full, which loses the levels. For the name: save it separately while you type, which puts names in a second place that sign-out has to clear too. For the handoff: leave it as it was and keep the list of exceptions in the spec.
- **As built (PR #48):**
  - Space on one of History's greyed arrows does nothing, like a preset's minus or plus at its limit (D-177). Pressing once too often must not start the timer.
  - When the clock at the top of a narrow window goes while focus is on it, focus moves to the page's title.
  - The timer's own words about an hour on pause wait 1 second for the line. If saving takes longer than that, both can be read out.
- **Clarified (PR #48):** the handoff (4.10) said that no other key does anything while the menu on a tag's page is open. Only the timer's keys do nothing there; Ctrl+Z still works, as in spec 6.6.
- **Known limitation:** a line about trouble, the one about an hour on pause included, is read out again each time you come back to a page that shows it.
- **Extended by D-191:** the tag on the card and in an open row gets an edge too.
- **Known limitations, accepted (PR #48 review):**
  - Holding T down types t's into the tag list's field, since slice 9b. Nothing is saved without Enter. N has a guard against this, because what it types is a note.
  - In a narrow window, Shift+Tab within about 0.3 seconds after the sidebar starts to close loses focus. Older than R12.
  - Icons and dots keep the colors of the theme picked in Settings. With Dark picked and a light high-contrast theme they are faint (1.8 to 2.4:1). With Auto it doesn't happen.
- **Found by:** the reviews of R3a to R11, and slice R12 planning, with a rough build in Chrome.
- **Built in:** R12. Reaches the repo with R12's docs commit.
- **Changed by D-195:** E from another page puts focus on the preset in use, not on the page's title. So Space picks that preset, and the Space after it starts.
- **Since D-193 to D-195** the prototype and the pictures are redrawn, with D-191 too.

### D-191 Two-line lists on a phone, Skip, and a clearer tag list
- **What:** three changes to the design, from comparing the built app with it. [4.2, 4.5, 4.7, 4.9, 4.14]
  - **Finished sessions, up to 560 px wide,** always have two lines. First the name, with the length at the right. Under it the start time, then the tag, then the note's icon. On Today, in History and on tag pages. Wider windows don't change.
  - **Skip break, up to 560 px wide,** just says "Skip", as in the pop-out. In distraction-free too. Screen readers still hear "Skip break".
  - **The tag list** shows five and a half rows before it scrolls, so you can see that there's more. While you type, the tags that start with your text come first, then the others that have it somewhere. Both are A to Z. So "g" finds Garden first, then Design.
- **Stated defaults:**
  - **"Starts with"** means the start of the whole name, compared as names always are, ignoring capitals. "app" still finds "Wellspent app", among the others.
  - **The highlight** is still on the first row, so Enter takes Garden. The row that adds a tag is still the last one.
  - **Five and a half rows** are 220 px with a mouse and 242 on a touchscreen, where a row is 44 px high.
  - **The list in a finished session** starts in line with its tag, as on the card, in a narrow window too. Until now it started 24 px from the window's edge there, because the tag was at the left.
- **With it, two things that slice R12 left:**
  - **A heading in distraction-free,** only for screen readers: "Current session", the words the timer already has there (D-188). The page's own title is out of reach then, so there was none.
  - **An edge around the tag** in high-contrast colors, on the card and in an open row (D-190). It was only a background.
- **Why:** The prototype leaves out AM and PM. With them, "Write landing page copy" didn't fit on one line at 390 px, and at 320 px even the tag broke in two. On a break the main button had a line to itself, and in distraction-free "Skip break" broke in two. The tag list ended exactly under its fifth row, so it looked complete, and Enter took a tag that only has the letter in the middle.
- **Alternatives:** For the list: leave out AM and PM, which is wrong for a 12-hour clock; smaller text. For Skip: an icon, which says less. For the tag list: 220 px everywhere, as the review suggested, but that is exactly five rows on a touchscreen. For the heading: the task's name, which can be empty and turns into "Short break".
- **Known limitation, accepted:** under 365 px wide, "Start break" still goes on a line of its own. It fits on every iPhone since 2017 at the normal zoom, but not at 360 px, as many Android phones have.
- **As built (PR #49):**
  - On a touchscreen, in an open row up to 560 px wide, the name takes presses over 34 px and the tag over 36, not 44 (D-161). The two lines are too close for more without one taking the other's presses. My choice; WCAG 2.5.8 asks for 24.
  - A row is as high open as closed, and nothing in it moves by more than the 2 px it always lifts.
  - With keyboard focus on a row's tag there, the ring touches the lowest letters of the name above it. Accepted.
- **Refines** D-101, D-107 and D-186 (the order in the list), D-160 (lists in a narrow window), D-188 and D-190.
- **Found by:** a comparison of the app with the design (365a171, before R11 and R12), checked here on 9b6e398 with a rough build in Chrome. Its high-contrast CSS isn't used: R12 had fixed the same things already, and its shades of gray would undo the grid's quarters (D-190).
- **Built in:** a small PR after R12. Reaches the repo with its docs commit.
- **Changed by D-194:** "Skip" goes, because Skip break is a symbol at every width. The known limitation under 365 px goes with it: the buttons fit on one line down to 320 px.
- **Changed by D-198:** in an open row the note icon goes, and the trash can is at the right end of the second line.

### D-192 The README is brought up to date before phase 3
- **What:** A docs PR gives the README the app's name, what it does, its real status, and pictures of the app with sample data. This changes D-138, which left it for phase 5. Phase 5 still adds the architecture diagram, the security write-up and `docs/manual-test-checklist.md`.
- **Why:** It's the first thing someone looking at the portfolio sees, and it still says Logbook and "Phase 1 in progress". The redesign is done, so the pictures stay right for a while.
- **Alternatives:** Wait for phase 5 (D-138), with a wrong README all through phases 3 and 4.
- **Rules for it:** it says plainly that nothing runs on Azure yet, and it keeps what is planned apart from what is built. The pictures are of sample data in a throwaway browser profile.
- **Known limitation:** from phase 3 on, a change to a screen in a picture means taking that picture again.
- **Built in:** its own PR, after D-191's, so the pictures show the new lists.
- **Later than planned (2026-12-28):** it waits for R13 to R15, so the pictures show the new screens.
- **Later again (2027-01-02):** it also waits for R16 and R17, so the pictures show the new icon.
- **How it's built (my choice, 2027-01-02):** the README says in one line that I plan, decide and review, and that Claude Code writes most of the code. The repo shows it anyway, in `CLAUDE.md` and in the pull requests, so it's better said than found. Alternatives: only a link to `CLAUDE.md`; not mentioning it.

### D-193 The page is called Focus, and its sign is a stopwatch that empties
- **What:** Today becomes Focus, in the sidebar, the title, the browser tab and "Go to Focus". The sun becomes a golden stopwatch. Its face is full before a session. A hand sweeps clockwise from the top and what's left stays filled. On a break it's green. The total reads "1h 55m today" and the list's heading "Finished today". The address stays `/`. [3.5, 4.1, 4.5, 4.17]
- **Why:** The page is where you focus, and the list under the card is only part of it. With the stopwatch in the sidebar, every page shows how far the session is. "Focused" beside a title that says Focus said it twice.
- **Stated defaults:** While paused, the face waits. In a tab without the timer it's full and gold. Screen readers skip it, because the clock says the same. Today stays where it means the day. A session without a name still shows as "Focus".
- **Added while checking it (2026-12-28):**
  - **With reduced motion** it still steps every second, like the clock and the bar. Only the fade between gold and green goes.
  - **A theme that changes on the device** shows at once in it too (D-187). A plain fade of its color would bring back the slow change there.
  - **Its gold in light** is 2.6:1 on the page and 2.4:1 on the sidebar, about 2:1 while they're quiet, as the sun's was. The clock says the same in words, so WCAG 1.4.11 doesn't ask 3:1 of it, as with the bars of the last 7 days (D-134).
  - **In a window under 796 px** the sidebar is tucked away. There the clock beside its button shows the session on the other pages, as before.
- **Alternatives:** The sun and Today, as before; a stopwatch that doesn't move, which says less for the same space.
- **Changes** D-145 (the page's name), D-164 (the title at `/`), D-165 (what amber is for) and D-175 (the list's heading).
- **Asked for by me,** 2026-12-28, and drawn in the design chat.
- **Built in:** R13. Reaches the repo with R13's docs commit.
- **As built (PR #50):**
  - Under 0.4% left the face is empty, as in the handoff. That is the last 43 seconds of 180 minutes, but what is left there would be about a seventh of a pixel wide, so nobody can see the difference.
  - After a reload during a break the stopwatch starts gold and fades to green in the first half second, because it's gold until the saved timer has been read. Accepted.
  - `design/wellspent-update-r13-r15.md` has the first version of D-193 to D-195. The entries here are the right ones.

### D-194 Symbols for the quiet buttons
- **What:** Notes, Stop, Skip break and an empty tag, on the card and in an open row, are only symbols, in the app, in distraction-free and in the pop-out. Delete on a finished session and on a preset is a trash can. The main button keeps its words, and so do a tag you picked, "Work on this again", "Delete tag" in the menu and Delete account. [3.3, 3.5, 3.6, 4.2, 4.5]
- **Why:** The card has one thing to press at a time, and its words now belong to that button alone. It also makes room: the buttons fit on one line down to 320 px.
- **Stated defaults:** Each has a tooltip with its key, by D-180's rule for buttons with only an icon. Its name for screen readers is the word it had.
- **Added while checking it (2026-12-28), from the prototype:**
  - **The trash cans** are called "Delete this session" and "Delete this preset", for screen readers and in the tooltip. Until now both were just "Delete".
  - **The empty tag in an open row** has no key in its tooltip, only "Add a tag". T opens the list on the card.
- **Alternatives:** Symbols on the main button too, which makes the most important button the hardest to read; words as before.
- **Known limitation:** a touchscreen has no tooltips, so someone new has to know the symbols there or try them. Stop before 15 minutes and both deletes can be undone. Stop after that saves the session. Skip break can't be undone.
- **Replaces** the "Skip" of D-191, so also of D-160 and D-188. **Changes** D-157 and D-189 (the pop-out's buttons), D-170 (an empty tag while tags can't be read), D-178 (the Notes button) and D-180 (which buttons have a tooltip).
- **Asked for by me,** 2026-12-28.
- **Built in:** R14. Reaches the repo with R13's docs commit.
- **As built (PR #51):**
  - In a finished session the trash can's tooltip is at its right, or above it up to 560 px. In the presets it's at its left.
  - In the pop-out a symbol's tooltip goes at its left where that covers no other button, and above it otherwise.
  - The empty tag in a row is 16 px, like on the card and as the handoff says, though the prototype draws 14.
- **From R15 on:** in the pop-out no symbol's tooltip covers the clock either. In the low window it opens at, the one of Notes and of Stop did. On the card the empty tag's tooltip is at its right, because under it, it covered the clock's button in narrow windows.
- **Changed by D-197 and D-198:** pointing at a symbol no longer puts a gray box behind it. A finished session's trash can is on its own line, with its tooltip above it.

### D-195 The preset's name sits beside the dots and opens a small list
- **What:** The name moves from the tag to the end of "Session 2 of 4". It opens a list like the tag list: a tick, the name, "4 × 25 min", and New preset at the end. Clicking a row uses that preset and closes the list. A pencil on the row changes that preset in the same box, in use or not. Distraction-free and the pop-out show the same rows. [3.3, 4.2, 4.3, 4.9, 4.12]
- **Why:** Beside the tag, with the tag now a symbol, it looked like one control. Beside the dots it's with the sessions it sets. The panel showed four numbers every time you only wanted another preset. Now picking is one press, and the numbers show when you ask for them.
- **Stated defaults:**
  - It floats over the page, so open notes stay open. Before, presets and notes closed each other.
  - It opens with focus on the preset in use. Up, Down, Home and End move, Alt with Up or Down reorders, and Tab goes to the pencil.
  - Esc goes back one step at a time: what you're typing, the one preset, the list.
  - Without a mouse the pencils always show.
  - In distraction-free, a pencil or New preset leaves it and opens that preset under the card, as Edit did (D-188).
  - The pop-out has no pencils and no New preset, as before.
- **Added while checking it (2026-12-28), from the prototype:**
  - **Closed with E, Esc or the preset's name,** focus goes to the main button, so the next Space starts.
  - **A press beside the list** closes it and does what it's on, so Start focus starts at once. The tag list only closes (D-78).
  - **The order** changes only in the list on the card, not in distraction-free's menu or the pop-out.
  - **In high-contrast colors** the tick marks the preset in use, so its outline (D-190) goes. The list has the edge of every list.
  - **E isn't read out any more,** because focus goes into the list, or to the main button, and that is read. This one is mine, by the rule that each thing is said once (D-190).
- **Alternatives:** The same panel, calmer; one sentence with the numbers in it; presets side by side as tiles.
- **Known limitation:** the pencil shows only with the pointer or keyboard focus on a row, so with a mouse nothing says beforehand that a preset can be changed. That row hides its "4 × 25 min" meanwhile.
- **Known limitation, accepted (2026-12-28):** presets can only be moved by dragging or with the keyboard. WCAG 2.5.7 (AA) also asks for a way with single presses, which matters most on a touchscreen. It's been so since R5 (D-151). Accepted because only the order in the list depends on it. Alternative: "Move up" and "Move down", which would have to be designed first. Reaches the repo with R14's docs commit.
- **Changes** D-150, D-151, D-157, D-158, D-161, D-169, D-177, D-178, D-186, D-188, D-189 and D-190.
- **Asked for by me,** 2026-12-28.
- **Built in:** R15. Reaches the repo with R13's docs commit.
- **From R15's plan (my choices, 2026-12-29):**
  - **Enter in a preset's name or in one of its numbers** keeps the change and moves focus to Back. So a phone's keyboard closes, and a second Enter leads to the list. In the prototype focus is nowhere then. Alternatives: stay in the field; or close the list and go to the main button.
  - **Tab past either end of the list** closes it, and focus goes on. Left open, it would cover what has focus (WCAG 2.4.11). The tag list and distraction-free's menu close then too. Alternative: Tab starts over at the top.
- **Stated defaults in R15's plan:**
  - **Start moves nothing beside it.** Up to 560 px the buttons always have a line of their own. Above that all of it stays on one line, and a preset's name there is no room for is cut shorter than 150 px. As drawn, the main button jumped up a line at Start between 510 and 550 px, and beside the sidebar with 8 sessions or a long name.
  - **A press on Start focus with a new preset nobody touched** starts that one, though the press closes the list first. In the prototype the preset before it starts, with another length than the clock showed.
  - **Esc closes the list before an open row,** as in the prototype, because the list is on top.
  - **N with the notes open under the list** closes both, as in the prototype, with focus on the main button.
  - **The list stays on one side:** if there's no room under the name for one preset with its numbers, the list opens above it too.
  - **The menu in distraction-free** scrolls as a whole (D-188). Five and a half rows is for the list on the card and for the pop-out.
  - **In the pop-out** the rows open with focus on the preset in use, and closing them leads to the main button, as on the card. There, notes and presets still close each other.
  - **While the presets can't be read,** focus is on the list itself, whose one line is read out with it, as in the tag list.
- **Known limitation, as in the prototype:** where the name has a line of its own (under about 380 px, or up to 520 with a long name), that line goes at Start, and the buttons move up by 10 to 32 px.
- **Known limitation, as in the tag list:** the tooltip of a name that is cut short in the list lies over the next row, and a press on it only hides it.
- **Found by:** slice R15 planning, with a rough build in Chrome.
- These notes reach the repo with R15's docs commit.
- **As built (PR #52):**
  - Undo of a new preset nobody touched brings it back in use, still not stored. With the list closed it stays on the card until Start, another pick, opening and closing the list, or a reload.
  - Between 520 and 560 px, the tooltip of a very long name (24 × "W") lies over the bottom of the clock's digits. Two ordinary names of 24 letters don't reach it.
  - In distraction-free's menu, the box and its group are both called "Preset", as in the prototype.
  - While the presets can't be read, focus in the pop-out is on the box, as on the card.

### D-196 A session keeps the note that's on the card
- **What:** Every finished session with a task name gets a copy of the note as it is when the session ends, changed or not. Until now it got one only if the note had changed since the last copy. The note still stays on the card, and the task still has one living note. [4.4]
- **Why:** With four sessions on one task, only the two where I had typed something showed a note. The other two looked as if their note was lost. A rule that has to be explained to the person who asked for it is the wrong rule.
- **Stated defaults:**
  - **A note without a task name** works as before: it goes with its session, and the next session without a name starts empty after the break.
  - **An empty note** is still no note, so nothing is saved with that session.
  - **Sessions from before this change** aren't filled in. What they say is what was saved then.
  - **While a name waits to be looked up** (D-172), a session gets what was written since, as before.
- **Alternatives:** Empty the note after every session, so each one starts fresh. Then the note can't be picked up again the next day, which is what it's for (D-147). Keep the old rule, and say in the list that the note didn't change.
- **Known limitation:** taking a line out of the note doesn't take it out of the sessions that already have a copy. To remove something everywhere, each session has to be opened.
- **For phase 3:** the same words are now stored several times. So question 5 in spec 15 (does deleting a session also erase its words?) and D-167 (how names and notes are protected) weigh more, and so does what Export and deleting an account have to cover. The size doesn't matter: a full note is about 5 KB.
- **Changes** D-147 and D-178 (when a session gets a copy). The living note still remembers which session has its last copy: that is how the app knows, also after a reload, which session gets what you write in its break, and when a note without a name can be emptied.
- **Asked for by me,** 2027-01-02, after trying R15.
- **Seen while planning R17:** emptying the note in a break empties the copy of the session that just ended too, because what you write in a break goes to that session (D-178). The sessions before it keep theirs. It was like that before, and it stays.
- **Checked with:** a rough build in Chrome: 4 sessions with one name; writing in the break; another task in between; an emptied note; no name.
- **Built in:** R17. Reaches the repo with R16's docs commit.
- **As built (PR #55):**
  - **A session that ends while you're still typing another name** gets no note, because it isn't known yet whose note it is. Once you finish that name in the break, a note that comes along to it goes to the session too.
  - **Known limitation, accepted:** an earlier task's own note doesn't. The card shows it, and that session stays without. Rare, because Enter, Start and another window coming to the front all finish the name. It was like that before.
  - After a reload in which the notes can't be read either, a session gets no copy until they can. The words stay on the card.
  - A waiting name that is looked up during a break: if something was written since, the session that just ended gets the task's whole note, as before.

### D-197 What the mouse shows: a stronger icon instead of a box, and a text cursor only where you can type
- **What:** two things. [3.1, 3.3, 3.4]
  - **Pointing at an icon button** makes its symbol darker (lighter in dark) and a tenth larger, 20 to 22 px. The gray box of 44 px goes. A box now has one meaning, "this is open" or "you're here": 32 px, behind the open notes, an open sidebar, pop-out or menu, and Settings while you're on it.
  - **The text cursor** shows only in fields you can type in. Over titles and other words it's the normal pointer.
- **Why:** The box was twice as large as the symbol in it, and close to the one that means "open", so pointing at something looked like having pressed it. And a text cursor over "Focus" says that you can type there.
- **Stated defaults:**
  - **Which buttons:** every one with only a symbol: the top right, the menu button, Settings, Notes, Stop, Skip break, both trash cans, the pencil, Back, plus and minus, History's arrows and the "..." on a tag's page. Buttons and rows with words keep their gray hover, and so does the empty tag, because it's a pill.
  - **The blue note icon** gets a stronger blue: a new color, `#1c45a6` in light and `#bfd3fc` in dark, 8.6:1 and 8.9:1 on the card.
  - **With reduced motion** it only changes color. A greyed-out button doesn't change. On a touchscreen nothing changes, because nothing hovers.
  - **In the pop-out** the symbol goes from 18 to 19.8 px and the box is 28 px.
  - **Press areas** don't change. Text can still be selected.
- **Alternatives:** the same box, smaller (32 px); the box as it was.
- **Known limitation:** in the system's high-contrast colors the box doesn't show, as before. What is open can be seen beside it, and screen readers hear it.
- **Changes** D-165 (one more color) and D-194 (the gray behind the symbols).
- **Asked for by me,** 2027-01-02, and chosen from drawings in both themes.
- **Built in:** R16. Reaches the repo with R16's docs commit.
- **As built (PR #54):** Settings, the pencil, Back, minus and plus, and History's arrows are drawn at 18 px in the app too, so they grow to 19.8.

### D-198 The trash can is on the session's own line
- **What:** In an open finished session, the trash can is on its first line, just left of the start time. In a window up to 560 px wide it's at the right end of the second line, under the length. The paper under it holds only the note, and "Work on this again" at the right. [4.5]
- **Why:** Under the note, it looked like the button that deletes the note. Beside the time, it's on the thing it deletes.
- **Stated defaults:**
  - It shows only while the row is open, and fades in with it. The time and the length don't move.
  - **The note icon goes while the row is open.** The note itself is under it then, and the trash can needs the room.
  - Its tooltip, "Delete this session", is above it, in line with its right edge.
  - **With the keyboard** the order is the one on screen: the name, the tag, the trash can, the note, "Work on this again". After a delete, focus goes to the next row, as before (D-169).
  - It presses as 44 px. Up to 560 px wide, that covers the length, which isn't a button, and 6 px of the paper's empty edge.
- **Alternatives:** under the note and a hairline, in words ("Delete session"). It's clear too, but it's one more thing to read in every open row.
- **Known limitation:** above 560 px, a long name can take one more line when you open its row, because the trash can needs 20 px. In a list with many long names that was 10 rows of 18, where it was 8 before.
- **Known limitation:** with a mouse in a window up to 560 px wide, its tooltip covers the length above it.
- **Changes** D-191 (the note icon in an open row) and D-194 (where the trash can and its tooltip are).
- **Asked for by me,** 2027-01-02, and chosen from drawings.
- **Built in:** R16. Reaches the repo with R16's docs commit.
- **As built (PR #54):**
  - Above 560 px, the last 2 px of a name that fills its line belong to the trash can. No letter is there, only room for the cursor.
  - A tag of 24 × "W" can take one more line when its row opens on wider phones too, at 375 px for example, and not only at 320.
  - At 320 px its tooltip can cover the end of the name's last line, as well as the length.
- **Extended by D-201:** it ignores the mouse and touch for half a second after its row opens.

### D-199 The app's icon: two ticks that make a W, on gold
- **What:** Two ticks side by side make the W of Wellspent, dark on gold. It's in the sidebar beside the name, 20 px, and in the browser's tab. The app itself stays blue. [3.5, 4.1]
- **Why:** A tick is what a finished session gets, and two of them are the first letter. Until now the tab still had Logbook's mark, a clock with hands that make an L. Gold is already the color of time here, in the stopwatch, and blue is what you press and what you've done. In a row of browser tabs, gold stands out from all the blue ones.
- **Stated defaults:**
  - The first tick is a darker gold and the second almost black, so they read as two ticks. All white on blue, it looked like Microsoft Word.
  - Screen readers skip it, because the name is beside it.
  - It's the same in light and dark.
  - One file, `public/favicon.svg`, used in both places.
- **Alternatives for the icon:** a sun going down, a W on the grid's squares, an hourglass, and the card with a tick, each in blue, and this one in blue, green and night colors.
- **Alternatives for the app's colors,** tried on the real screens:
  - **All gold:** gold is bright, so text and buttons need a brown, `#8c6200`, to reach 4.5:1 on white. Real gold is about 1.8 to 2.6:1. It's also close to the green of a break for someone who can't see red and green well: a difference of 27, where blue has 87.
  - **All green:** passes every contrast check, but green is the break, so breaks would need blue and History another color.
- **Known limitation:** Safari shows an SVG icon in its tabs only from version 26 (September 2025). The phone, the desktop apps and the sign-in page need other formats (PNG). Each comes with its own phase.
- **Changes** D-146 (the first mark of Wellspent's own). Takes "An app icon" off the later list.
- **Asked for by me,** 2027-01-02, and chosen from drawings.
- **Built in:** R16. Reaches the repo with R16's docs commit.

### D-200 My TickTick focus times come in once, by script
- **What:** One exception to "no Import" (D-168) and "no adding by hand" (D-08, D-148): a script of my own, run once, brings my focus times from TickTick into my own data. The app gets no Import button, and no other user gets this.
- **The rules for it:**
  - **Only times:** when each session started and ended, and its pauses. No task names and no tags, so in the lists they show as "Focus".
  - **The same checks as every other session.** Under 15 minutes is left out. The longest the app knows is 180 minutes. What to do with longer ones is decided once I see how many there are.
  - **From TickTick's own records** (its Open API, with a personal token), not from the pictures. Those have only ranges, like "1 to 3 hours", so their numbers would be made up. TickTick's normal backup file leaves focus records out.
  - **It can run again without doubles:** each session's ID is worked out from TickTick's, so the same record always gets the same ID (D-16).
  - **It's checked against TickTick:** 1,174h 7m in 1,898 pomos on 2027-01-01. Every difference gets a reason: too short, too long, or failed a check.
  - **A copy of my data first,** in a file outside the browser.
  - **The token is a password.** It goes in no file, command history or chat, and it's revoked afterwards. The export is personal data and stays out of the public repo.
- **When:** after the README and before the first sign-in of phase 3, so these sessions go to the server with the rest of this device's (D-142).
- **Why:** Since 2019, TickTick has the history that this app can't show. My streaks, the grid and the year's total mean more with it. A button for everyone would need rules for clashing tags, limits and notes, for something I do once.
- **Alternatives:** Import for everyone (D-168's reasons still hold); typing in daily totals from the pictures; starting from zero.
- **Known limitation:** the API isn't in TickTick's public help as far as I could check, so the first step is one test request. If it doesn't work, this is looked at again. Days are worked out in Toronto time, also for the times I was elsewhere.
- **Changes** D-08, D-148 and D-168, for my own data only.
- **Asked for by me,** 2027-01-02.
- **Built in:** its own small step after the README, outside the public repo.

### D-201 The trash can waits half a second after its row opens
- **What:** For the first 500 ms after a finished session's row opens, its trash can ignores a press by mouse or touch. The row stays open, and focus doesn't move to the trash can. The keyboard always works, and after half a second everything does. [4.5]
- **Why:** Since D-198 the trash can comes where the row was just pressed: left of the start time, or at the right end of the second line on a phone. So the second press of a double-click landed on it and deleted the session. Undo was there, but you may not notice that anything is gone.
- **Stated default:** it doesn't take focus from such a press either. With only the press ignored, Space right after the double-click still deleted the session.
- **Alternatives:** Ignore only the second click of a double-click. That worked in Chrome too, but it depends on how each browser counts clicks. Ask before deleting: Undo is there for that (D-152). Put the trash can back under the note (D-198 says why not).
- **Known limitation:** the unit tests cover the rule, but not that the row uses it, because nothing in the repo's tests can press a button. Only a browser check sees that.
- **Found by:** the review of PR #54, with a double-click in Chrome. All tests passed, because every check pressed once, on a row that was already open.
- **Extends** D-198.
- **Built in:** R16 (PR #54). Reaches the repo with R17's docs commit.
