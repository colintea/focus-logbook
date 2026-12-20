# Logbook — Specification

**App name:** Logbook ("A logbook for your focus.") · **Repo:** `focus-logbook` (public, GitHub) [D-38]
**Version:** 1.46
**Last updated:** 2026-12-20
**Status:** Phases 0 and 1 complete (2026-12-08 and 2026-12-19). Phase 2 in progress; phase status is tracked in section 13.
**Design canvas:** https://claude.ai/artifact/LbW87gJySFaDAB9cd7ejDw ("Focus Timer Design Directions"; row A = light, the row above it = dark; rows B and C are rejected directions kept for reference)

This spec is the source of truth. Any change to a rule here must be recorded in the decisions log (decision numbers in brackets, e.g. [D-07]). A copy lives in the repo as `docs/spec.md` so Claude Code can read it; keep both in sync. **New decision numbers are assigned in the project copy first**, then copied into the repo, so the two never reuse a number.

---

## 1. Purpose

### 1.1 Product goal
A multi-user focus tracker. The Pomodoro timer is the main way to record focus sessions; the **focus stats are the heart of the app** (total focus time, today / this week / this month / this year, a yearly heat map, streaks). Feature reference: TickTick's focus feature. Design reference: Things 3 principles (calm, uncluttered, one accent color, strong keyboard shortcuts), with our own icons, palette and layout.

### 1.2 Portfolio goal
The app is a vehicle for demonstrating cloud administration, IAM and IT operations skills. How it is deployed, secured, monitored and operated is as important as its features. Every infrastructure and identity decision must be explainable in an interview.

---

## 2. Users and access

| Rule | Detail | Ref |
|---|---|---|
| Sign-up policy | Open self-service sign-up, with guardrails | D-03 |
| Email verification | Required during sign-up (External ID email + password flow) | D-03 |
| Account cap | Maximum **100** app accounts, enforced by the API. Configurable value. | D-03, D-06 |
| Over the cap | The identity account may exist, but the API refuses to create an app profile and shows a "beta is full" page. Raising the cap lets them in. | D-03 |
| Sign-in method | Email + password only (Microsoft Entra External ID, external tenant) | D-04 |
| MFA | **Step-up only**: an email one-time code is required before sensitive actions (delete account, export data, change email). Implemented with Conditional Access **authentication context**. Normal sign-in is password only. | D-05 |
| Step-up enforcement | The **API** checks that the access token carries the required authentication context claim before performing a sensitive action. The front end alone is never trusted. | D-05 |
| Anonymous use | Not supported. An account is required to use the timer. (Phase 1 runs locally without accounts; accounts arrive in phase 3.) | D-25 |
| Recruiter / demo access | Recruiters sign up like any other user. No shared demo credentials, no demo mode in v1. README shows screenshots of a populated account. | D-23 |
| Admin accounts | Admin identities (Azure subscription and external tenant) require strong MFA; a break-glass account is set up. Details in phase 4. | — |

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

- **Running stretches:** a session is recorded as one or more running stretches (start and end in UTC), split by pauses. Focused time is the sum of the stretches. [D-63]
- **End time:** `completed` ends when the countdown actually reached zero, even if the device was asleep or the tab in the background at that moment; `stopped_early` ends when Stop was pressed; `auto_ended` ends when the 60-minute pause ran out. [D-64]
- **Reload or close mid-session:** the in-progress timer (focus or break) is kept in the browser and resumes when the app is reopened on that device. If it finished or auto-ended while the app was closed, it is recorded at the real moment (see End time). No chime or notification can play while the app is closed. [D-66] A reload restores a running or paused timer, an offered break, the session dots, the selected preset [D-93] and a one-off length once its timer has started; it doesn't restore an open edit popover or typed value, a one-off length set before Start, or the discard prompt. An offered break that wasn't started is dropped if the local date has changed since the timer was last saved (normally when the break was offered; a break-length edit or Use here saves it again). [D-86] The saved timer is checked before use; if it can't be read, a fresh timer starts and the page says "Couldn't restore the last timer." Saved sessions are unaffected. [D-87] The Timer page shows a timer only after the saved one has been read; if a database upgrade is waiting on an older Logbook tab, it says "Close other Logbook tabs to finish updating." [D-88]
- **One tab runs the timer:** with Logbook open in several tabs on one device, only one tab runs the timer; the others show "Logbook is open in another tab" with a **Use here** button that hands the timer over. Use here gives the timer to the tab where it was pressed. When the tab in charge closes, a waiting tab takes over. [D-81] If the tab in charge can't save its timer at Use here (for example, it stepped aside for a newer database version), it sends the timer and any sessions it couldn't save in the hand-over message instead, and the tab taking over checks them before use. [D-89] A tab that is out of date (it stepped aside for a newer database version, or its database is newer than it can open) never takes the timer: it stops waiting, hides Use here and says "Logbook was updated in another tab. Reload this tab to use the timer here." with a **Reload tab** button. If it is running the timer, it keeps it until Use here is pressed in another tab. Use here requests carry the asking tab's database version, and the tab running the timer refuses to hand over to an older version, which then shows the same message. [D-95] Where the browser has no tab lock (plain HTTP during development, such as a phone on the home network), tabs aren't coordinated. [D-88]
- **What comes next:** after a counted session that was completed or stopped early, the app offers the next break (short or long, started manually). After a counted session that was **auto-ended**, no break is offered: the 60-minute pause counts as the break that was due, and a fresh focus timer starts. After a discarded session, it goes straight back to a fresh focus timer. [D-61, D-65]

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

### 3.5 Editing
- **Sessions are append-only.** No manual adding, editing or deleting of individual sessions in v1. [D-08]
- The only way session data is removed is deleting the whole account.

### 3.6 Tags [D-09, D-42, D-100 to D-104]
- Optional, **one tag per session**, chosen before or during the session (not after, since sessions can't be edited). A session is saved with the tag chosen when it ends, so all of its focused time counts toward that tag, even if the tag was changed partway through; changing it during a session is how a wrong carried-over tag gets fixed. [D-09, D-100]
- **The chosen tag carries over:** it stays chosen for every following focus session (after a break, Stop, a discarded session, an auto-end, a reload or Use here, and on a new day) until another tag or "No tag" is chosen, or the tag is deleted. It is remembered per device, in the in-progress timer record, and doesn't sync. [D-100, D-104]
- Tags are user-defined: created from the tag picker (6.2) or the Tags page (6.6), and renamed and deleted on the Tags page. [D-101, D-102]
- **Limits:** up to **30 tags**; names 1–24 characters (spaces at the ends are removed), unique per user ignoring upper and lower case, compared like preset names (6.1). **No tag colors in v1.** Tags are listed A–Z. Tags read from storage are checked before use, like presets; one that fails stays stored but hidden, with a console warning. [D-42, D-102]
- **Deleting a tag** keeps it with a deleted flag (a tombstone), hidden and not counted, so the deletion can sync; its name is free again. Sessions are never rewritten (3.5): a session keeps the tag ID it was saved with, and everything that reads sessions treats a deleted or unknown tag as no tag. That is how deleting a tag leaves its sessions untagged. If the deleted tag is chosen for the timer, it is dropped at once, even during a session, and the session is saved without a tag. [D-09, D-102, D-103]
- **Changes from several tabs:** the limit and the unique name are checked inside the database transaction that saves the change, so two tabs can't get past them; the other tabs are told and refresh their tags. [D-103]
- Stats can be filtered by tag (phase 2).
- Breaks have no tag.

---

## 4. Days, time zones and streaks

| Rule | Detail | Ref |
|---|---|---|
| Timestamps | All timestamps stored in **UTC** | D-10 |
| A session's day | The **local date on the device when the session started**, stored with the session alongside the device's IANA time zone (e.g. `America/New_York`) and UTC offset at that moment. History never shifts when the user travels or changes time zone. | D-10 |
| Midnight crossing | A session that crosses midnight counts entirely toward the day it **started**. | D-11 |
| Day start | Midnight local time. | — |
| Week | **Sunday to Saturday.** "This week" stats and the heat map rows start on Sunday. | D-31 |
| Streak day | A day with **at least one counted session** (i.e. ≥ 15 minutes focused). | D-12 |
| Current streak | Number of consecutive local dates that are streak days, counted back from the latest one if that is today or yesterday (judged by the device's **current** local date). If the last streak day is yesterday, the streak is alive but "at risk". If older, the streak is 0. A streak day dated 1 or 2 days after today (a session saved before flying west) counts as today; one dated further ahead (a wrong clock) doesn't count toward the current streak. | D-12, D-127 |
| Longest streak | The longest run of consecutive streak days ever, each on its own date; never shorter than the current streak. | D-127 |
| Streaks by tag | With the Stats tag filter on a tag, a streak day is a day with at least one counted session with that tag. The timer footer and the pop-out always count all sessions. | D-125 |
| Known limitation | Flying west across the international date line can skip a calendar date locally and break a streak. Documented, not handled in v1 (a streak freeze on the later list would cover it). | — |

---

## 5. Stats and heat map

- **Totals:** focus time for today, this week (Sunday–Saturday), this month, this year, and all time. Times use Today's format (`1h 15m`, summed in seconds and rounded down); from 100 hours, hours only (`312h`); each with a spoken form ("312 hours"). [D-82, D-127]
- **Last 7 days:** bar chart of focus per day for the rolling last 7 days, today highlighted in the accent color, with the time shown above each bar. The chart has a **fixed size** (7 columns of 52 px, 36 px bars, 12 px gaps) and doesn't stretch on wide screens. [D-34, D-37] Screen readers hear it as seven days with their times. [D-128]
- **Heat map:** one calendar year of local dates, January 1 to December 31, titled with the year (columns = weeks starting Sunday; days of the neighboring years are blank, and so are days after today unless a session is dated on one). It opens on the current year; ‹ › buttons beside the year ("‹ 2026 ›"; "Previous year", "Next year"; greyed but focusable at the ends of the range [D-132]) move between years, from the year of the earliest session to the current one (or a later year, if a session is dated in one), whatever the tag filter, and change only the heat map; the year isn't remembered. Pressing an arrow keeps focus on it and reads out the year shown ("Showing 2025"); changing the tag filter or a new session keeps the year shown, and a page open on the current year moves to the new year at midnight on December 31. [D-123] **Shading** by the day's focused time in whole minutes, rounded down (the number its tooltip shows): none, up to 30, 31–60, 61–120, over 120 minutes, the same for every year and tag. The five colors are tokens in both themes (6.3); the darkest is at least 3:1 on the background. [D-124, D-134] The "Less → More" legend stays aligned with the heat map's right edge and is read as one image naming each step ("Shades: no focus, up to 30 minutes, 31 to 60 minutes, 61 to 120 minutes, over 120 minutes"). [D-37, D-124] **Size:** month labels above, weekday labels ("Mon", "Wed", "Fri") at the left, then 12 px squares with 3 px gaps, 826 px in all; in a year with 54 weeks (a leap year that starts on a Saturday, such as 2028) the weekday labels are single letters ("M", "W", "F"), so it still fits the column. [D-126, D-136] **Keyboard and screen readers:** one Tab stop; rows are weekdays and columns weeks; the arrow keys move a day (up, down: from a Sunday up to the Saturday before, from a Saturday down to the Sunday after) or a week (left, right), stop at the ends and do nothing onto a blank day; Home and End go to the first and last day that can be focused; focus starts on today, on December 31 in a past year, or on the first day with focus in a later year (no Tab stop if it has none), and a date change at midnight leaves the Tab stop on the day that has focus; each day is read as "Saturday, December 19, 2026, 1 hour 15 minutes" (or "no focus"), with a tooltip in the app's tooltip style ("Sat, Dec 19 · 1h 15m", or "Sat, Dec 19 · No focus") on hover and keyboard focus that closes with Esc and stays while the pointer is on it; the tooltip is drawn outside the heat map's scroll box, above the day (below it where there isn't room) and at least 16 px inside the window; blank days can't be focused; clicking a day does nothing. [D-126, D-134]
- **Streaks:** current streak (its number in the accent color while the streak is going or at risk, in primary text at 0 [D-134]; while it is at risk, "Focus today to keep it going." under it [D-131]) and longest streak, both by the rules in section 4. [D-127]
- **Completion rate:** share of counted sessions that ended as `completed` (vs. `stopped_early` / `auto_ended`), all time, rounded down to a whole percent (100% only when every one completed); "—" with no sessions. [D-127]
- **Counted sessions:** number of saved sessions, all time. [D-127]
- **Tag filter:** All tags (the default), each tag in use A–Z, and No tag (sessions with no tag, or whose tag ID names a deleted or unknown tag, D-102). It applies to every stat on the page, streaks included. Not remembered: each visit starts at All tags; if the chosen tag is deleted, the filter goes back to All tags. It is the timer's tag pill and picker (6.2) at the right of the page title, without the Create row: "All tags" in quiet text, or the chosen name in a filled pill; a 248 px picker with a "Find a tag" field, then All tags, the tags A–Z and No tag (the first and last hide while typing, and text that matches no tag shows "No tags match"); a pick is announced ("Showing AZ-104 study") and returns focus to the pill; while tags can't be read, the pill keeps its choice and the picker says "Tags can't be read in this tab right now." [D-125, D-130]
- **Layout:** the chart + streak list row and the heat map share one column width (about 826 px), so the page lines up and nothing drifts apart on wide screens. The page never scrolls sideways: below their width, the chart and the heat map scroll inside their own box (WCAG 1.4.10 allows this for content that needs two dimensions); the heat map starts scrolled to its last day shown, and the chart's box is a Tab stop while it scrolls, so it can be scrolled with the keyboard. The title with the tag filter, the totals row, the chart with the streak list, and the heat map all line up on that one 826 px column. [D-37, D-128, D-134]
- **Overlapping sessions** (two devices running at once): both are kept; totals, Last 7 days and the heat map count overlapping time only once, calculated from each session's running stretches, between sessions with the same local date (so time never moves to another day). Session counts and the completion rate ignore overlap. [D-15, D-63, D-127]
- **Days:** every stat goes by each session's stored local date, compared with the device's current local date, using calendar arithmetic (DST days and February 29 are one day each). A session dated after today counts on its own date. [D-10, D-127]
- All stats are **calculated from stored sessions**, never stored as running counters, so rule changes can be applied to existing history. Sessions read from storage are checked first (section 9); one that fails is left out of every stat. Phase 2 needs no database upgrade. [D-127]
- **Stays current:** a session saved in any tab shows on an open Stats page without a reload (the data-free `session_saved` message every tab already sends and handles [D-135]), and the page refreshes when the local date changes. While the database opens and the sessions are first read, only the title shows, as on the Tags and Settings pages; while sessions can't be read, only the title and "Stats can't be shown in this tab right now." show, hiding the numbers as Today does. With no sessions yet, every number shows zero ("—" for the completion rate) and a line under the title says "Your stats fill in as you finish focus sessions of 15 minutes or more." Charts are drawn with the app's own HTML and SVG (no chart library). The browser tab title is "Stats · Logbook". [D-128, D-134]

---

## 6. Timer and settings

### 6.1 Presets [D-30, D-90 to D-93, D-96 to D-99]
- Each preset has: name, focus length, short break, long break, and "long break after N focus sessions".
- Default preset **Pomodoro: 25 min focus / 5 min short break / 15 min long break after 4 sessions.** It has a fixed ID, `33388577-12b5-4dfb-988c-96b3f9950429`, the same on every device, and is added once, when the presets store is created; after that it is an ordinary preset that can be edited or deleted. [D-91]
- Users can add presets (e.g. "Deep work 50 / 10"). **Limits:** up to **8** presets; names 1–24 characters (spaces at the ends are removed), unique ignoring upper and lower case; lengths as in 3.3. Any preset can be edited or deleted, except the last one. Deleted presets are kept with a deleted flag, hidden and not counted, so deletions can sync in phase 3. Presets are listed in the order they were added [D-94]. Presets read from storage are checked before use, like the saved timer; one that fails stays stored but hidden, with a console warning. If no preset in use passes, Pomodoro is put back under its fixed ID and saved, replacing a broken Pomodoro record. [D-91]
- **Chips:** a row of chips above the timer, each labelled "Name · focus / short break" (e.g. "Pomodoro · 25 / 5"). The selected chip is dark, with a pencil button that opens the preset editor; a dashed **+ Preset** chip comes last. The chips wrap onto more rows, centered, and names are never shortened; below 720 px a label that doesn't fit wraps onto two lines inside its chip. They are toggle buttons in a group labelled "Presets", each a Tab stop; each chip's accessible name spells out the lengths ("Pomodoro, 25 minute focus, 5 minute break"), the pencil's says which preset it edits ("Edit the Pomodoro preset"), and + Preset's is "New preset" (the "+" isn't read out). [D-29, D-92, D-97]
- **When presets can change:** only when nothing is running or paused (a focus session ready to start, or a break on offer). While a session or break is running or paused, the chips, the pencil and + Preset are greyed out but stay focusable, with a tooltip saying why ("Stop or finish the session to change presets." / "Skip or finish the break to change presets."). The timer logic enforces this too. Greyed-out chips and + Preset use the `text-inactive` color; the selected chip keeps its own text on the `chip-selected-inactive-bg` fill, so the preset in use still shows (6.3). The tooltip shows on hover and on keyboard focus; a click or Enter on a greyed control does nothing, and Space acts as start/pause (6.2). [D-90, D-96, D-99]
- **Switching** applies the new preset at once: the ready run takes its length (a one-off edit is dropped), the dots keep their count (shown up to the new "long break after"), and a break on offer is worked out again (the long break if the count has reached the new number). Saving changes to the selected preset updates the ready timer the same way, even if only the name changed (a one-off edit is dropped). Deleting the selected preset selects the first remaining one. [D-90]
- **Preset editor:** a dialog opened from the pencil on the selected chip ("Edit preset") or from + Preset ("New preset", with an empty name and Pomodoro's default lengths filled in: 25 / 5 / 15 after 4, even if Pomodoro was edited [D-98]). It holds the name, the four lengths with their allowed ranges, and **Cancel** / **Save preset**. It has the edit popover's behavior (D-78) with the mockup's layout: the name on top, the lengths in a 2×2 grid whose columns shrink to fit the window (each length's unit, such as "sessions", stays visible with no sideways scrolling inside the editor), 44 px fields, no close button; 360 px wide (or the window width minus 32 px), opening just below the chip row, centered on it, whichever chip opened it, and scrolling inside in a short window. Each length shows its range under it ("15–180 min"), which becomes its message when the value is invalid; the name's message appears under the name. If another tab takes the timer (Use here), an open editor closes without saving. [D-98] An invalid value keeps it open with a message that says how to fix it: the slice 6 wording for lengths ("At least 15 min", "At most 180 min", "Whole minutes only", "Enter a number"; for "long break after": "At least 2 sessions", "At most 8 sessions", "Whole numbers only"), and "Enter a name", "At most 24 characters" or "You already have a preset with this name". Saving a new preset selects it. With 8 presets, + Preset is greyed out with the tooltip "You can have up to 8 presets.", even while a session or break runs [D-96]. No separate settings page is needed for timer lengths. [D-92]
- **Delete:** a "Delete preset" text button at the bottom left of the editor asks first, inline: "Delete Deep work?" with **Keep** (focused, so a stray Enter or Space is safe; Esc also keeps) and **Delete**. It isn't shown for a new preset or for the only preset. While the confirmation shows, the rest of the editor can't be used. [D-92, D-99]
- **Keyboard focus in the editor and the chip row:** the chips, the pencil and + Preset count as timer controls for the focus rule in 6.2, so a chip switch also moves focus to Start/Pause and is announced to screen readers ("Deep work selected"). Save moves focus to Start/Pause, so the next Space starts the new length; Save with an invalid value moves it to the first invalid field; Cancel or Esc returns it to the pencil or + Preset; a click outside leaves it where you clicked; a confirmed Delete moves it to Start/Pause; Keep or Esc in the confirmation returns it to Delete preset, and a second Esc cancels the editor. [D-99]
- **Selected preset:** remembered per device, in the in-progress timer record; it doesn't sync. [D-93]

### 6.2 Timer screen
- **The time is edited directly on the timer, before it starts:** before a focus session or a break starts, click the time (or press **E**) and type a new length. The change applies to **that one session or break only**; preset defaults change only in the preset editor. Once a session or break has started, its length can't be changed in v1. [D-35]
- **Edit popover:** clicking the time (or pressing **E**) opens a small popover just below the time. The big digits stay as they are until a new length is saved. The popover holds a field with the length in **whole minutes** and a "min" label (the number is selected, so typing replaces it), the allowed range in small secondary text (e.g. "Focus: 15–180 min"), and **OK** / **Cancel** buttons. It behaves as a small dialog: focus starts in the field, and Tab moves between the field, OK and Cancel. Typing rules: digits only; spaces around the number are ignored; decimals, letters and empty input are rejected [D-73]. **OK** or **Enter** saves a valid value; **Cancel**, **Esc** or clicking outside the popover closes it with no change; the click that closes it does nothing else (clicking Start while the popover is open never starts the old length). An invalid or out-of-range value is never applied: OK or Enter keeps the popover open, and the range line switches to primary text and says how to fix it: "At least 15 min", "At most 180 min", "Whole minutes only" or "Enter a number" (announced to screen readers). The popover is compact (about 208 px wide): the field runs from its left edge to the "min" label, left-aligned; the field, OK and Cancel look 28 px tall, but each has a 44 px press area, and a press on "min" or beside the field goes to the field. During a break, OK is green like the break's Start button. [D-80] Ranges come from section 3.3. The saved session's planned length is the edited value; the next timer and the "Up next" line use the preset again. Built with Logbook's own tokens and no UI library; the same popover shell is reused by the preset editor (6.1, slice 8). [D-73, D-78]
- Editable state is signalled by the **hand (pointer) cursor** on hover, a "Click to edit" tooltip and the **E** shortcut. No underline and no helper text under the timer. [D-29, D-80]
- **Progress bar** above the time, filling left to right as time passes. Focus = accent color, break = green, each on a light track of the same color. [D-32]
- **Break state:** the time, the Start/Pause button, the progress bar and the edit popover's OK button turn **green** [D-80]. The label above the timer also names the mode ("Short break"), so color is never the only signal. [D-33]
- Session dots show progress toward the long break. **During a break the dots stay as they were when the focus session ended**; they update when the next focus timer appears (e.g. a long break just after midnight still shows the 4 dots that earned it). [D-67]
- **Browser tab title** shows the remaining time and mode while a timer is running or paused (e.g. `24:13 · Focus`, `Paused · 24:13 · Focus`) and returns to `Timer · Logbook` when idle. [D-68]
- **Tag picker below the time (focus only):** mockup option B on the design canvas (row "Tag picker options (slice 9)"). With a tag chosen, a small soft pill: the tag icon and the name in 13 px primary text on the Lines color, 28 px tall, fully rounded, no outline or chevron. With no tag, "Add tag" with the tag icon in secondary text, no fill. Either has a 44 px press area and the hand cursor; on hover and while the picker is open, the pill's fill turns one step darker (`border-strong`) and "Add tag" gets the surface color behind it [D-107]. Its accessible name contains its visible words: "Add tag" with no tag, "Tag: AZ-104 study. Change tag" with one [D-108]. Pressing it, or **T**, opens a 248 px picker just below it: a "Find or create a tag" field (focus starts there), then "No tag" and the tags A–Z in 44 px rows, with a check on the current one; the list scrolls after about five rows. Typing filters the list ("No tag" hides while filtering). If the typed name matches no tag exactly, the last row is **Create tag "…"**; at 30 tags it says "You can have up to 30 tags." and over 24 characters "At most 24 characters" instead. The highlight starts on the current choice; while typing, it is on the first match, or on Create when nothing matches. Up and Down move, Enter picks; Esc, Tab, Shift+Tab or a click outside closes it with no change (the click does nothing else). Picking or creating a tag applies it at once, moves keyboard focus to Start/Pause and is announced ("AZ-104 study chosen", "No tag chosen"), even when the choice didn't change; Esc, Tab or Shift+Tab returns focus to the pill. Create adds the tag, then chooses it, even if the picker was closed in the moment before the save finished; if the timer has moved to a break in between, the tag is added but not chosen. It works before and during a session. It closes with no change when the timer moves to a new step (a session reaching zero or auto-ending) or another tab takes the timer (Use here); focus then moves to Start/Pause if it was in the picker. A change made in another tab refreshes the open list. While tags can't be read, the pill and the Up next line keep the names from the last good read (a chosen tag never read shows as "Tag"), and the picker shows only "Tags can't be changed in this tab right now." If creating a tag can't be saved, the Create row says "Couldn't save the tag. Try again." and nothing changes; a retry that fails again is read out again (slice 9c) [D-109]. [D-101, D-103, D-105, D-106, D-107]
- During a break, the same spot shows what comes next, including the tag the next session will get: "Up next: Focus · Session 3 · 25:00 · AZ-104 study" (with no tag, the line ends at the length). In a narrow window it wraps only between its parts, never inside the tag name or the time. At 400 px and wider, or with a tag name that has spaces, it stays within the same 44 px slot, so nothing below it moves; at 320 px a long name without spaces breaks inside (D-109) and can take up to four lines, moving the buttons down. [D-100, D-108]
- **Pop-out button** at the top right of the page: opens or closes the pop-out mini timer (6.5). [D-119]
- Buttons: Start focus / Pause, Stop (focus); Start break / Pause, Skip break (break). **Button icons** are sized to the label (16 px play, pause and skip; 14 px stop), filled in the label's color with rounded shapes, 8 px from the label; icons are hidden from screen readers, so the visible label is the button's name. [D-72]
- **Stop asks first only when it would discard the session** (under 15 minutes focused): an inline prompt "Discard this session?" with **Keep going** (focused by default, so a stray Enter or Space is safe; Esc also keeps going) and **Discard**. The timer is unchanged while the prompt is open (running stays running, paused stays paused). If focused time reaches 15:00 while the prompt is open, it closes by itself. At 15+ minutes Stop acts immediately. **Skip break** never asks (breaks aren't stored). Applies to the Stop button and the S shortcut alike. [D-74]
- Footer: keyboard shortcuts on the left; **Today's total** and **Streak** on the right, slightly larger, with the values in the accent color. (Phase 1 shows Today's total only; Streak arrives in slice 16: the current streak, counting all tags, followed by "· focus today" while it is at risk [D-131].) The shortcut list is hidden while keyboard shortcuts are off [D-115]. **Today** counts saved sessions only (local date = today), from the same checked sessions as the Stats page, with overlapping time counted once [D-135]: seconds are summed, then shown in whole minutes rounded down (`45m`, `1h 15m`). It changes when a session is saved and refreshes when the local date changes. It is hidden while the saved sessions can't be read. [D-82]
- Keyboard shortcuts: **Space** start/pause, **E** edit time, **S** stop / skip break, **T** opens the tag picker (during focus, before or during a session; slice 9b) [D-101]. They work on the **Timer page only**. They are ignored while typing in a field, while the edit popover, the preset editor (or its delete confirmation), the tag picker or the discard prompt is open [D-99, D-101], when Ctrl, Cmd or Alt is held (browser shortcuts keep working), and on key auto-repeat; a key that does nothing in the current state is ignored. Space on a greyed-out chip, pencil or + Preset acts as start/pause, since the control itself does nothing [D-99]. The footer lists the shortcuts built so far (Space, E, S, and T from slice 9b), the same in every timer state (T stays listed during a break, where it does nothing), with S labelled for the current mode (Stop / Skip break). [D-75, D-101]
- **Keyboard focus after each step:** whenever the timer moves to a new step (an edit saved with OK or Enter, Stop, Skip break, Discard, a timer reaching zero, or a preset switched, saved or deleted [D-99]) and keyboard focus was on the time, the edit popover, the timer buttons, the preset row (a chip, the pencil or + Preset) [D-99] or the tag pill [D-101], focus moves to the **Start/Pause** button, so the next Space always starts or pauses. Focus elsewhere on the page is left alone. Cancel or Esc on the edit popover returns focus to the time; clicking outside leaves focus where you clicked; Keep going returns it to Stop. [D-77, D-78]
- **Shortcuts can be turned off** in Settings ("Keyboard shortcuts", on by default; slice 10a), because speech-control users can trigger single-key shortcuts by accident (WCAG 2.1.4). When off, Space, E, S and T do nothing, including Space on a greyed-out preset control; keys that act only on the focused control (Space or Enter on a button, Tab, Enter and Esc in popovers, Esc in the discard prompt, the arrows and Enter in the tag picker) still work; the footer's shortcut list is hidden. The setting also applies to the pop-out. [D-76, D-115]
- **End-of-session alert:** when a focus session's or a break's countdown reaches zero, the tab running the timer plays a soft chime and, if you are in another window, shows a desktop notification. Only when the end is noticed within 2 minutes of when it happened: no alert for Stop, Skip break, Discard, an auto-end, a timer that ended while the app was closed, or an end noticed later (a laptop waking from sleep). The end is caught by its own timer, set whenever a countdown starts or resumes, so a background tab isn't late. [D-41, D-111]
  - **Chime:** a short wooden marimba, three notes falling when focus ends and rising when a break ends, made in code with Web Audio (no audio file), at one soft volume. It can play only after a click or key press on the page (a browser rule): Start, Resume, Play the chime on the Settings page, or the first click or key after a reload. Turning **Chime** off in Settings is mute. [D-112, D-114]
  - **Notification:** the browser's permission is asked the first time you start a focus session or a break on a device (never on page load), once; after that only from Settings (**Turn on**). Pressing Turn on counts as that one time, and if Logbook can't tell whether it has asked, Start doesn't ask. Shown only when the Logbook tab isn't focused and the pop-out isn't open [D-120]; silent (the chime is the only sound); no tag name: "Focus session complete" / "25 min. Time for a short break." and "Break's over" / "Up next: Focus · Session 3 · 25:00". Clicking it brings the tab forward; it closes when you come back or press Start. If notifications are blocked or unsupported, the chime still plays. [D-41, D-113]
- Settings, presets and tags sync across devices (see section 7). The theme choice does not (section 6.4).

### 6.3 Visual design [D-29]
Direction **A · Paper**, revised and approved 2026-12-08. Mockups: design canvas linked at the top, row A (light) and the row above it (dark). **Colors changed 2026-12-09 (D-79):** a blue accent and a cool blue-grey background replace the indigo and the neutral background. The canvas still shows the original indigo; layout and type still follow it, colors follow this table.

| Element | Light theme | Dark theme |
|---|---|---|
| Layout | Left sidebar (Timer, Stats, Tags, Settings, sync status, theme toggle, account); content centered with generous whitespace | Same |
| Narrow windows | Below about **720 px** the sidebar collapses to an **icon rail**: labels hidden (still available to screen readers), icons and tooltips kept [D-56] | Same |
| Phase 1 sidebar footer | Status line **"On this device"** (sessions are saved in this browser), or **"Not saving"** with its own icon and a tooltip saying why, if sessions can't be saved (the database can't be opened, or this tab stepped aside for a newer version in another tab) [D-85]; the theme toggle; the account button is hidden until phase 3 [D-57] | Same |
| Background | Cool blue-grey `#F3F5F8` [D-79] | Near-black with a blue cast `#14171C` [D-79] |
| Surfaces (popover, buttons) | White `#FFFFFF` | `#1E2026` |
| Text | Primary `#1B1C21`, secondary `#62656E` | Primary `#ECEDF1`, secondary `#9EA1AB` |
| Lines | `#E4E5EA` | `#2A2C33` |
| Strong border (secondary button outline) | `border-strong` `#D8DAE0` [D-72] | `#3A3D46` [D-72] |
| Accent | Blue `#1F5FD6` (≈5.2:1 on background), white text on accent buttons (≈5.7:1) [D-79] | Lighter blue `#79A9FA` (≈7.6:1 on background), dark text on accent buttons [D-79] |
| Break color | Green `#2E7D4F` (≈4.6:1), white text on green buttons | Lighter green `#5CC48A` (≈8.3:1), dark text on green buttons |
| Selected chip | Dark chip, light text | Light chip, dark text |
| Greyed-out chips (presets can't change) | Chip text and + Preset `text-inactive` `#80838C` (≈3.5:1); selected chip `chip-selected-inactive-bg` `#7A7D86` with its own text (≈3.8:1); outlines in the Lines color [D-96] | `#71747E` (≈3.9:1); `#7A7D87` with its own text (≈4.4:1) [D-96] |
| Tag pill (a tag is chosen) | Primary text on the Lines color `#E4E5EA` (≈13.5:1); no outline [D-101] | Primary text on `#2A2C33` (≈11.9:1) [D-101] |
| Tag pill on hover / picker open | Primary text on `border-strong` `#D8DAE0` (≈12.2:1) [D-107] | Primary text on `#3A3D46` (≈9.3:1) [D-107] |
| Switches (Settings page) | On: accent track with a white knob (≈5.2:1 on the background; knob ≈5.7:1); off: surface track with a secondary-text outline and knob (≈5.3:1); greyed: `text-inactive` (≈3.5:1) [D-116] | On: accent track with a dark knob (≈7.6:1); off: outline and knob `#9EA1AB` (≈7.0:1); greyed: `#71747E` (≈3.9:1) [D-116] |
| Progress bar | Focus: accent fill on the `accent-tint` track `#DEE6F5` (≈4.6:1); break: green fill on a `break-tint` track `#DFE9E7` (≈4.1:1) [D-70, D-79] | Focus: accent on `#1E2632` (≈6.4:1); break: green on `#1B2827` (≈7.1:1) [D-70, D-79] |
| Heat map shades (Stats) | No focus `#E4E5EA`; then `#BED0F0`, `#8DADE8`, `#5686DF` and the accent `#1F5FD6` (≈5.2:1 on the background) [D-124, D-134] | `#262931`; then `#30405A`, `#47608B`, `#6085C3` and `#79A9FA` (≈7.6:1) [D-124, D-134] |
| Last 7 days bars (Stats) | Today in the accent, other days `#AFC5ED`; each bar's time in secondary text above it (today's in the accent) [D-134] | Today `#79A9FA`, other days `#3A4F70` [D-134] |
| Sidebar links | Current page: accent text on an accent tint `#DEE6F5` (≈4.6:1); other links: primary text [D-59, D-79] | Current page: accent text on tint `#1E2632` (≈6.4:1); other links: primary text [D-59, D-79] |
| Type | Inter, **self-hosted** (bundled with the app; no third-party font requests) [D-55]; timer digits 168 px ExtraLight with tabular numbers | Same |
| Icons | Our own inline SVG icons; no icon library | Same |
| Accessibility | Text contrast at least 4.5:1, **checked by an automated test in CI for every text/background token pair** [D-58]; greyed-out controls stay legible at 3:1 or more, checked by the same test [D-96]; switches use `role="switch"`, and their track, outline and knob are at least 3:1 against what is around them, in the same test (WCAG 1.4.11) [D-116]; touch targets at least 44 px (the press area; a control may look smaller, as in the edit popover [D-80]); real buttons, links and inputs; visible keyboard focus; mode shown in words as well as color; single-key shortcuts can be turned off [D-76]; nothing scrolls sideways at 320 px wide (WCAG 1.4.10, Reflow: a 1280 px window at 400% zoom), even with a 24-character name without spaces: a preset or tag name moves to the next line whole, and breaks inside only when it is wider than a whole line; popovers, the tag picker and dialogs stay at least 16 px from each edge of the window, and none scrolls sideways inside [D-109] | Same |

### 6.4 Themes [D-36, D-53]
- **Light and dark themes**, switched with a sun/moon **toggle button** at the bottom of the sidebar.
- **First visit:** follows the device's light/dark setting. While no manual choice has been made, the app follows changes to the device setting live.
- **Remembered per device:** a manual choice is stored in the browser's **localStorage** on that device only. It is not synced and not stored in the database. [D-53]
- **No flash of the wrong theme:** a small script **file** (not an inline script) runs before the app loads and sets the theme, so a reload never shows the wrong theme first. [D-53]
- Accent and break colors are lightened in the dark theme so they keep their contrast on a dark background.
- Built from phase 1 with shared **design tokens** (CSS variables for every color), so every screen supports both themes from the start. Components never use hard-coded colors.

### 6.5 Pop-out mini timer [D-71, D-117 to D-122]
- A **pop-out button** at the top right of the Timer page (to the right of the preset row; on a row of its own below 720 px) opens a small **always-on-top window** with the timer, using the browser's Document Picture-in-Picture feature. It floats above other apps while you work. It opens at the bar's size in the browser's default place every time: Chrome and Edge don't remember where you last put it, so a pop-out closed with its section open never comes back tall. [D-122] The button ("Pop out timer", our own icon, 44 px press area) shows only in the tab running the timer and only where the window can open; while the pop-out is open it reads "Close pop-out" and closes it. [D-119]
- **Supported:** Chrome and Edge 116+, Firefox 151+ (verified 2026-12-08). Needs a secure context (HTTPS, or `localhost` during development). **Where it isn't supported** (Safari, phones), the button is hidden.
- **The bar** (mockup option C on the design canvas, row "Pop-out mini timer options (slice 11)"): one line, about 320 px wide: a 44 px **ring that fills around the Start/Pause button** as time passes (accent for focus, green for breaks), the time (24 px, two-digit minutes as on the main timer, "05:00"), the mode ("Focus", "Short break", "Long break"; paused shows as the play icon and the time standing still), then two small icon buttons with 44 px press areas: **Stop** (once a focus session has started) or **Skip break**, and **Show more** / **Show less**. The browser draws the window's frame (the site's address, back to tab, close); a web page can't add pin or minimize. Chrome and Edge keep the window 60 px tall; Firefox has a fixed minimum height, so plain space shows under the bar there (its frame does have the system's minimize button). Both themes, following the main tab. [D-117]
- **Expanded section** (Show more; the pop-out always opens without it): a preset switcher and a **Chime** toggle side by side, both 44 px tall (the mockup drew 36), then the numbers, in two rows: Today, This week and Streak, then Sessions today and To long break (three numbers until slice 16). [D-118, D-121, D-133]
  - **Preset switcher:** the browser's own select, named "Preset", listing the presets as the chips label them ("Pomodoro · 25 / 5"), in the chips' order, and following any change to them in any tab. Choosing one does what a chip switch does (6.1, D-90) and closes the main tab's edit popover or preset editor without applying, if one is open. Keyboard focus stays on the switcher after a switch, even when the break on offer changes between short and long (on Windows a closed select changes at each arrow press), and nothing extra is announced (it reads out its new value). A long name may end in "…" in the closed switcher, since the browser's select can't wrap; the open list and screen readers have it whole. While presets can't change, it is greyed out like the chips (6.3) but stays focusable, with the chips' reason as its tooltip and description; it doesn't open or change, and Space on it starts or pauses (nothing with shortcuts off). [D-121]
  - **Chime:** a toggle button with a speaker icon, named "Chime" (on or off; tooltip "Chime on" / "Chime off"): the Settings page's Chime (6.7, D-114), so a change shows there and in every tab. Presses are ignored while its save runs. If a change can't be saved, it flips back and "Couldn't save the setting. Try again." shows in place of the numbers until the next press, read out (again if a retry fails the same way). While settings can't be read, it is greyed out with "Settings can't be changed in this tab right now." as its tooltip and description. [D-121]
  - **Numbers:** **Today** (as in the footer, 6.2), **This week** (Sunday to Saturday, all tags, as on the Stats page; slice 16), **Streak** (the current streak, all tags; labelled "Streak · focus today" while it is at risk [D-131]; slice 16), **Sessions today** (checked saved sessions with today's local date [D-135]) and **To long break** (the session dots as the main timer shows them, "2 of 4", frozen during a break), each read out with its label ("Today, 1 hour 15 minutes") and not announced when it changes. They keep their colors during a break, as the footer does, since they count focus time. Today, This week, Streak and Sessions today are hidden while saved sessions can't be read; To long break always shows. [D-82, D-121, D-133]
  - **Window size:** Show more grows the window only by what the section needs beyond its current size, and Show less gives back exactly what Show more added; neither changes the width or takes away size you added by dragging. A page can resize this window only from a click or key press (a browser rule), so only those two buttons resize it; where the browser can't, the section opens anyway and the window scrolls. Each size is worked out from a remembered home size (the window's size with the section closed, from when it opened or you last dragged it), never as an amount added to the current size, so opening and closing the section again and again leaves the window the same size, even in a browser that lands each resize a pixel or two off (the first Show more in a new window may leave it a pixel off, once). The discard question replaces only the bar: the section stays and the window keeps its size. [D-118, D-121]
- Editing the time and choosing a tag stay in the main tab.
- **Keyboard:** Space (start/pause) and S (stop / skip break) work when the pop-out has focus, with the same guards and on/off setting as the main tab; E and T do nothing there. After each step, focus moves to the pop-out's Start/Pause. The pop-out has its own status region for announcements. [D-75, D-76, D-120]
- **Stop under 15 minutes** asks first in the pop-out too: the bar becomes "Discard this session?" with **Keep going** (focused) and **Discard**, on one line (the question wraps onto two short lines at 320 px). The question belongs to the window it was asked in: pausing from the other window leaves it open, and a step that ends or discards the session closes it in both. [D-74, D-117, D-120]
- **Main tab:** keeps showing the full timer; both stay in sync because they read the same timer state. Closing the pop-out leaves the timer running. Closing or reloading the main tab closes the pop-out (browser rule); one pop-out per tab. If another tab takes over the timer (**Use here**, D-81) or this tab goes out of date (D-95), the pop-out closes. While the pop-out is open, no end-of-session notification is shown (the chime still plays). [D-120]
- **Design:** own design (D-29); TickTick's mini timer was a functional reference only. Three mockups reviewed 2026-12-19; option C chosen. [D-117]
- The phase 6 desktop app remains the full version: its own window frame with small pin, minimize and close controls, editing the time, and it runs with the browser closed. [D-117]

### 6.6 Tags page [D-102, D-103, D-105, D-110]
- **Look:** mockup option A on the design canvas (row "Tags page options (slice 9c)"), the same plain style as the Stats page: the title "Tags" (32 px), a count under it in secondary text ("6 of 30 tags"), then the New tag field and the list, left-aligned, up to 560 px wide. Rows sit on the page, at least 52 px tall, with thin dividing lines in the Lines color and no card around them. The browser tab title is "Tags · Logbook". [D-110]
- Lists the tags A–Z. A **New tag** field (44 px, `border-strong` outline on the surface color, up to 340 px wide) with an outlined **Add** button sits at the top (Enter adds). With no tags yet, one line says: "No tags yet. Add one here, or from the tag pill below the timer." [D-110]
- **At 30 tags** the limit shows before anyone types: "You can have up to 30 tags." sits under the New tag field, and the field and Add are greyed out (still focusable, with the message as their tooltip), like + Preset at 8 presets. Renaming and deleting still work. [D-102]
- Each row shows the name (15 px) and two always-visible icon buttons in secondary text, 44 px each: a pencil to **rename** (named "Rename AZ-104 study", tooltip "Rename"; the row becomes a field with an accent outline, **Save** and **Cancel**; Enter saves, Esc cancels) and a bin to **delete** (named "Delete AZ-104 study", tooltip "Delete"), which asks first, in the row: "Delete AZ-104 study? Past sessions will show no tag.", adding "The current session will be saved without a tag." when the tag is chosen for a focus session that is running or paused. **Keep** (outlined) is focused, so a stray Enter or Space is safe; Esc also keeps. Then **Delete** (a text button). In the tab running the timer, whether a session has the tag comes from its own timer; in any other tab, from the saved timer record, read when the confirmation opens and checked as on load; if that record can't be read or fails a check, the sentence is left out. With a ready focus timer or a break, the sentence isn't added: deleting the chosen tag just turns the pill back to "Add tag". [D-102]
- Messages: "Enter a name", "At most 24 characters", "You already have a tag with this name", "You can have up to 30 tags." If a change can't be saved, nothing changes and "Couldn't save the tag. Try again." shows where that change's other messages show (under the field, or in the row for a delete), read out to screen readers, again if a retry fails the same way; what was typed stays. [D-105, D-109]
- Each change is read out through the page's status region, which repeats words when needed (D-109): "AZ-104 study added", "Renamed to AZ-104 Study", "AZ-104 study deleted". Renaming a tag to a different letter case of its own name ("az-104 study" to "AZ-104 Study") is allowed; renaming the chosen tag changes the pill and the Up next line at once. The page shows no session counts per tag (stats by tag come in phase 2). [D-110]
- Keyboard focus: after Add it stays in the New tag field, ready for another; after Save or Cancel it returns to the row's pencil; Keep or Esc in the confirmation returns it to the row's bin; after a confirmed Delete it moves to the next row's pencil, else the previous row's, else the New tag field.
- Works in every tab (D-81); a change made in another tab shows without a reload. While tags can't be read, the page shows "Tags can't be changed in this tab right now." above the last list read, read-only (no New tag field and no row buttons); if no list was ever read, only the message. [D-106, D-110]

### 6.7 Settings page [D-113 to D-116]
- **Look:** mockup option A on the design canvas (row "Settings page options (slice 10)"), the plain style of the Tags and Stats pages: the title "Settings" (32 px), then two sections with 15 px semibold headings, "Alerts" and "Keyboard", left-aligned, up to 560 px wide. Rows are at least 64 px tall, with Lines-color dividers and no card; each shows its name (15 px), a description (13 px, secondary text) and its control on the right. The browser tab title is "Settings · Logbook". [D-116]
- **Chime** (switch, on by default): "A soft sound when a focus session or a break ends." Under the description, **▶ Play the chime**, a text button in the accent color (44 px press area) that plays the sound, even when the switch is off. Off = mute. [D-112, D-114, D-116]
- **Desktop notifications** (no switch; the browser holds the permission): not asked yet, or the prompt was dismissed: "Get a notification when a session or break ends while you're in another window." with an outlined **Turn on** button that asks the browser; allowed: "On", with a line saying they are turned off in the browser's site settings; blocked: "Blocked", how to allow them in the site settings, and "The chime still plays."; not supported: "Not available in this browser." The row follows a change made in the browser without a reload. [D-113]
- **Keyboard shortcuts** (switch, on by default), with a description naming Space, E, S and T and suggesting turning them off for speech control. [D-76, D-115]
- **Switches** are buttons with `role="switch"`, named by their row's label and described by its description (and, while greyed, by the read-only notice; after a failed save, by that message), with a 44 px press area and a 40 × 24 px track (colors in 6.3). Screen readers read out their state, so a change needs no extra announcement. [D-116]
- **Saving and other tabs:** a change is saved at once (no Save button) and shows in every tab without a reload. If it can't be saved, the switch goes back and "Couldn't save the setting. Try again." shows under its row, read out (again if a retry fails the same way). While settings can't be read, the page shows "Settings can't be changed in this tab right now." above the switches, greyed out, with the last values read (or the defaults). [D-114]

---

## 7. Offline use and sync

| Rule | Detail | Ref |
|---|---|---|
| Offline-first | Finished sessions are saved on the device first, then uploaded when online. The timer never waits for the network. | D-17 |
| Offline scope (v1) | The timer keeps working if the connection drops **while the app is open**. Opening the app with no connection (service worker / PWA) comes in phase 7. | D-17 |
| Local durability | After a session is saved, the app asks the browser for **persistent storage** so saved sessions aren't cleared when disk space runs low (never on page load; if not granted, at most once every 30 days). Until sync, the browser holds the only copy. | D-83 |
| Idempotent upload | Each session has a UUID created on the device. Re-uploading the same session never creates a duplicate. | D-16 |
| Session conflicts | None possible: sessions are append-only. | D-08 |
| Settings, preset and tag conflicts | **Most recent change wins, per item**, ordered by the **server's** receive time (not device clocks). Deleted tags are kept as "tombstones" so the deletion syncs to other devices. | D-16 |
| Sign-out | Upload unsynced sessions first, then clear all local data from the device. | D-18 |
| Live timer sync | Not in v1 (later list). Only finished sessions sync. | — |

---

## 8. Privacy and data

### 8.1 Data inventory [D-22]
| Where | What is stored |
|---|---|
| External ID (identity) | Email address, password (managed by Microsoft; the app never sees it). No name or other profile fields. |
| App database | Anonymous user ID from the token (Entra object ID), sessions, tags, presets, settings. **No email, no name.** |
| Browser storage (device) | **IndexedDB:** unsynced sessions, the in-progress timer (versioned, checked before use) [D-66, D-87], presets and tags (deleted ones kept with a deleted flag) [D-91, D-102], settings (Chime, Keyboard shortcuts) [D-114], and when persistent storage was last requested and when notification permission was asked [D-83, D-85, D-113]. **localStorage:** the theme choice only [D-53]. Cleared on sign-out (the theme choice may stay). |
| Logs (Application Insights) | Anonymous user ID only. Never emails, tokens or passwords. Client IP addresses are not stored (Application Insights default IP masking kept on). |

### 8.2 User rights
- **Export** (step-up MFA required): CSV of sessions + JSON of everything (sessions, tags, presets, settings). [D-21]
- **Account deletion** (step-up MFA required, "export first" prompt, type-to-confirm): [D-19]
  - App data is hard-deleted immediately.
  - The identity account is deleted via Microsoft Graph. Entra keeps it in deleted users for 30 days, after which it is purged automatically.
  - Data in Azure SQL automatic backups expires with the backup retention window (typically 7 days; confirm in phase 4).
- **Inactive accounts:** not deleted automatically in v1. [D-20]

### 8.3 Privacy page
A plain-language privacy page in the app describing 8.1 and 8.2, including the 30-day identity purge and backup retention.

---

## 9. Security requirements

- **Authorization:** every API query is scoped to the user ID taken from the validated access token, never from the request body or URL. Users can only ever read or change their own data. Automated tests must prove this.
- **Token validation:** the API validates signature, issuer, audience and expiry on every request.
- **Step-up:** sensitive endpoints require the authentication context claim (section 2).
- **Least privilege for user deletion:** the API's identity uses the Microsoft Graph application permission **User.DeleteRestore.All** (not User.ReadWrite.All) in the external tenant. Exact credential approach (managed identity / workload identity federation vs. certificate in Key Vault) is designed in phase 3/4.
- **Secrets:** none in code. Key Vault + managed identities. `.gitignore` covers secrets, `.env` files, Terraform state and real `.tfvars` from day one.
- **Repository:** public; secret scanning, push protection and Dependabot alerts on. Maintainer account uses two-factor authentication; commits use the GitHub noreply email. [D-40, D-44]
- **Protected `main`:** a repository ruleset with **no bypass, including for admins**: changes reach `main` only through squash-merged pull requests whose `ci` check passes (lint, typecheck, tests, build); linear history; no force pushes or deletion. [D-45, D-48, D-49]
- **CI supply chain:** workflows use a read-only token and only the `pull_request` trigger; only GitHub-created actions are allowed, pinned to full commit SHAs (enforced by repo setting); fork workflows from first-time outside contributors need approval; Dependabot proposes monthly grouped updates, reviewed and never auto-merged. [D-48, D-50, D-51]
- **Content Security Policy readiness:** the web app uses no inline scripts and loads nothing from third-party hosts (fonts are self-hosted), so phase 4 can serve a strict CSP header (scripts, styles and fonts from the app's own origin only). [D-53, D-55]
- **Azure access:** RBAC with least privilege; admin roles assigned to specific identities only; break-glass account documented.
- **Stored browser data is untrusted:** the saved timer record, presets, tags, settings and sessions read from storage, and a timer or sessions handed over from another tab, are checked like API input before use; anything that fails is discarded (a timer with a notice; a preset or tag stays stored but hidden; a setting falls back to its default; a session stays stored but is left out of the stats). A message from another tab that tags, settings or sessions changed carries no data: each tab reads them from the database itself. [D-87, D-89, D-91, D-102, D-103, D-114, D-127, D-128]
- **Input validation:** the API re-checks every timer, preset, tag and setting value against sections 3.3, 3.6 and 6.7, whatever the client sends. Session records are checked too: focused time at most the planned length, stretches inside the session's start and end, not overlapping each other, and summing to the focused time [D-63]; a tag ID, if present, must be one of the user's own tags, deleted or not [D-102].
- **Account cap and email verification** limit abuse that could exhaust the free database allowance.

---

## 10. Architecture and tech stack

Every client (web, then desktop, phone, watch) talks to the same Azure-hosted API.

| Component | Choice |
|---|---|
| Web front end | **React + TypeScript, built with Vite** [D-39] |
| Routing | **React Router**, clean URLs (`/`, `/stats`, `/tags`, `/settings`) [D-54] |
| Font | **Inter** via Fontsource, bundled with the app [D-55] |
| Browser storage | **IndexedDB** through the small `idb` library, one versioned database (localStorage for the theme choice only) [D-39, D-53, D-84, D-85] |
| Front-end tests | **Vitest** for logic; screens stay thin (display only) and are checked with a smoke render test and a manual checklist; browser-level smoke tests run against the deployed app from phase 4; storage tests use `fake-indexeddb`, an in-memory IndexedDB [D-39, D-52, D-69, D-84] |
| Linter | **Oxlint** (create-vite default), React hooks rules on [D-47] |
| Node.js | **26 LTS**, major version pinned in `.nvmrc` [D-43] |
| API language | To be decided in phase 3 planning |
| Hosting | Azure Container Apps (consumption plan, scale to zero) |
| Authentication | Microsoft Entra External ID (external tenant) |
| Database | Azure SQL Database (free offer, auto-pause when limits reached) |
| Secrets | Azure Key Vault + managed identities |
| Access control | Azure RBAC, least privilege |
| Infrastructure as code | Terraform |
| CI/CD | GitHub Actions: required `ci` check on every pull request; feature branches + squash-merged pull requests; Dependabot version updates [D-45, D-48, D-51] |
| Monitoring | Application Insights + Azure Monitor alerts, daily log cap |
| Source control | GitHub, public repo `focus-logbook`, MIT license, SHA-1 object format, `main` protected by ruleset [D-40, D-46, D-49] |

### 10.1 Conceptual data model
Exact schema is designed in phase 3. Phase 1 stores the same shapes in IndexedDB: one database, one store per kind of record, each added by a tested versioned upgrade; sessions keyed by their UUID with an index on the local date [D-85].

- **User:** internal ID, Entra object ID (unique), created at (UTC).
- **Session:** ID (device-generated UUID), user ID, tag ID (optional; may name a deleted tag, which reads as no tag [D-102]), started at (UTC), ended at (UTC), local date, IANA time zone, UTC offset at start, planned length, focused seconds, running stretches (list of start/end UTC pairs; sum = focused seconds) [D-63], outcome (`completed` / `stopped_early` / `auto_ended`), received at (server UTC). Phase 3 stores the stretches as a child table or JSON column.
- **Tag:** ID (UUID), user ID, name, deleted flag (tombstone), updated at (server UTC). Listed A–Z, so no order is stored. Never hard-deleted while sessions point at it, except when the account is deleted [D-102].
- **Preset:** ID (UUID), user ID, name, focus length, short break, long break, long break after N sessions, deleted flag, created at (UTC, used only for their order) [D-94], updated at (server UTC).
- **Settings:** user ID and one item per setting, Chime on/off (off = mute) and Keyboard shortcuts on/off [D-76], each with its value and updated at (server UTC). Phase 1 stores one record per setting, keyed by its name, with the device's change time; database version 5 adds the store [D-114].
- **In-progress timer (this device only, never synced):** one record with a format version, the timer state and when it was saved [D-86, D-87]. Format version 2 also names the selected preset [D-93]. Format version 3 keeps the chosen tag with the timer as a whole instead of with the focus run, so it survives breaks; database version 4, which adds the tags store, ships it [D-104]. A new format version always comes with a database upgrade (an empty step if nothing else changes), so tabs compare only the database version [D-95].

---

## 11. Operations

- **Cold starts accepted.** After idle periods the API scales to zero and the database auto-pauses; the first request can be slow. The web app shows a friendly "Waking up the server…" screen. No always-on instance. [D-24]
- **Single-page app fallback:** the web server must return `index.html` for unknown paths, so a reload or bookmark of `/stats` works. Vite's dev server does this automatically; the phase 4 container configuration must do it too. [D-54]
- Application Insights with a daily ingestion cap; Azure Monitor alerts (budget, error rate, details in phase 4).
- **Post-deployment smoke test** (phase 4): after each deployment, a browser-level test opens the live URL and checks the timer screen loads and a timer can start. [D-69]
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
| 1 | Core timer and settings, running locally (both themes) | **Done** (2026-12-19; slices 1–11b, 2026-12-08 to 2026-12-19: repo, CI, protected `main`, app shell, timer logic, timer screen, time edit popover and keyboard shortcuts, blue palette, saving sessions and Today's total, resume after reload and one tab in charge, presets, tags with the picker and the Tags page, settings, alerts and the pop-out mini timer). Includes the pop-out mini timer (D-71). The README rewrite and screenshots moved to slice 17 (D-129). |
| 2 | Streaks and heat map (Stats page) | **In progress** (planned 2026-12-19, D-123 to D-128: 13 stats logic, 14 Stats page, 15 heat map, 16 streak in the footer and the pop-out, 17 wrap-up) |
| 3 | Accounts and database (sync) | |
| 4 | Azure deployment: Terraform, GitHub Actions, Key Vault, RBAC, monitoring | Budget alert first |
| 5 | Ops polish: README with architecture diagram and screenshots, security write-up, practice incident | |
| 6 | Desktop app wrapping the web front end, with pinned always-on-top mini timer | **Windows first**, macOS later [D-26] |
| 7 | Phone: installable web app (PWA) first, native only if needed | **iPhone** [D-27] |
| 8 | Watch app | **Apple Watch** (native, requires Mac + Xcode) [D-28] |

Platform notes:
- A cross-platform desktop wrapper builds Windows and macOS from the same code; the extra work for macOS is mostly testing and Apple signing (cost). Wrapper choice is made in phase 6.
- On iPhone, a web app in the background can't reliably sound an alarm when the timer ends. This may push toward a native iPhone app in phase 7.

---

## 14. Test priorities (logic that's easy to get wrong)

- 15-minute threshold: 14:59 discarded, 15:00 saved; focused time summed across pauses.
- Pause auto-end at exactly 60 minutes; save vs. discard depending on focused time.
- Timer and preset validation: focus 15–180, short break 1–30, long break 5–60, long break after 2–8; rejected by the API as well as the UI.
- Presets: at most 8 (deleted ones not counted); names 0/1/24/25 characters, spaces at the ends removed, unique ignoring case ("deep work" clashes with "Deep Work"; a deleted preset's name is free again); the last preset can't be deleted; Pomodoro has the fixed ID on every device and is added only when the store is created (deleting it and reloading doesn't bring it back); a preset read from storage that fails a check is left out, and the record is never logged. [D-91]
- Switching presets: refused while a session or break is running or paused, allowed with a focus session ready or a break on offer; the ready run takes the new length and a one-off edit is dropped; the dots keep their count; a break on offer becomes the long break if the count has reached the new "long break after"; editing the selected preset applies at once; deleting it selects the first remaining one. [D-90]
- Preset editor: each invalid input shows its message; Cancel, Esc and clicking outside change nothing; a new preset is selected after saving; + Preset is greyed out at 8; Delete asks first, Keep is focused, and Delete isn't offered for a new or the only preset; New preset fills in 25 / 5 / 15 after 4 even after Pomodoro was edited; each message appears under its own field; Use here from another tab closes an open editor without saving. [D-92, D-98]
- Preset editor focus: after Save or a confirmed Delete the next Space starts or pauses; Save with an invalid value focuses the first invalid field; Cancel or Esc returns focus to the pencil or + Preset; Keep or Esc in the confirmation returns it to Delete preset, and a second Esc cancels the editor; while the confirmation shows, Tab moves between Keep and Delete only; Space, E and S do nothing while the editor is open; Space on a greyed-out chip starts or pauses the timer once, and a click or Enter on it does nothing; after a chip switch, and after S or a timer reaching zero with focus on a chip, the next Space starts or pauses and never switches presets; a switch is announced. [D-99]
- Chips: greyed out with the right tooltip (on hover and on keyboard focus) while a focus session or a break is running or paused, active with a focus session ready or a break on offer; with 8 presets, + Preset says "You can have up to 8 presets." even during a run; 8 chips with 24-character names wrap without being shortened; below 720 px a long label wraps onto two lines inside its chip and nothing overflows; + Preset's accessible name is "New preset". [D-96, D-97]
- Saved timer format: version 2 names the selected preset and restores it after a reload; a version 1 record (slice 7b), stored or handed over by a 7b tab, restores as Pomodoro; a record naming a deleted or missing preset keeps a run in progress and then selects the first remaining preset; a preset change and the timer record are saved together or not at all. [D-93]
- Tags: at most 30 (deleted ones not counted); names 0/1/24/25 characters, spaces at the ends removed, unique ignoring case ("az-104 study" clashes with "AZ-104 Study"; a deleted tag's name is free again); listed A–Z ignoring case, numbers in order; a tag read from storage that fails a check is left out, and the record is never logged; two tabs adding the same name, or the 31st tag, at once: one succeeds, the other gets the message (checked inside the transaction). [D-42, D-102, D-103]
- Chosen tag: kept after a break, Stop, a discarded session, an auto-end, a reload, Use here and a date change; cleared by "No tag"; a session is saved with the tag chosen when it ends; the Up next line names it during a break; a chosen tag deleted in this tab or another is dropped at once, even during a session, which is then saved with no tag; a session saved with a since-deleted tag's ID reads as no tag; if tags can't be read, the chosen tag is kept. [D-100, D-102, D-103]
- Tag picker: T and the pill open it during focus (ready, running, paused), never during a break; typing filters; Create appears only when no tag matches exactly, and says the limit at 30 and "At most 24 characters" over 24; Enter picks the highlighted row; Esc and a click outside change nothing; after picking or creating, the next Space starts or pauses; after Esc, focus is back on the pill; after a step with focus on the pill, the next Space starts or pauses; shortcuts are ignored while it is open; Use here closes it without applying; the pill's text pair, and its hover pair, pass the contrast test; a create that can't be saved shows "Couldn't save the tag. Try again." and chooses nothing; Tab and Shift+Tab close it with no change and return focus to the pill; a pick is announced; the highlight starts on the current choice (the first match while typing, Create when nothing matches); a step (reaching zero, auto-end) closes it, with focus to Start/Pause if it was inside; a change in another tab refreshes the open list; while tags can't be read, the last names read stay shown (a never-read chosen tag shows "Tag") and the picker shows only its message; Create adds then chooses, and a tag created as the session ends is added but not chosen; a create that finishes after the picker was closed is still chosen (refused during a break); picking the current choice again is announced again; the pill's accessible name contains its visible words ("Add tag"); the Up next line at 400 px breaks only between its parts, keeps the tag name whole and moves nothing below it. [D-101, D-105, D-106, D-107, D-108]
- Tags page: each invalid name shows its message; at 30 tags the limit shows before typing, the New tag field and Add are greyed out, and renaming still works; renaming keeps the tag's ID; Delete asks first with Keep focused; the current-session sentence appears only when a focus session with that tag is running or paused, in the tab running the timer (from its timer) and in any other tab (from the saved timer record), and is left out when that record can't be read or fails a check; a change that can't be saved shows "Couldn't save the tag. Try again.", changes nothing and keeps what was typed; a change made in another tab shows without a reload; focus lands where 6.6 says after each action; a save that fails again on retry is read out again, on the Tags page and in the picker's Create row; the pencil and bin are always visible and named for their tag; each add, rename and delete is read out; while tags can't be read the last list read shows read-only under the message, or only the message if none was read; the tab title is "Tags · Logbook". [D-102, D-103, D-105, D-109, D-110]
- Long names (slice 9c): at 320 px wide, with a 24-character name without spaces in a preset chip, the tag pill, a picker row, the Up next line and a Tags page row, nothing scrolls sideways; a name that fits on a line is never broken. At 320 px the preset editor (any preset) has no sideways scrollbar of its own and shows "sessions" whole, and the open tag picker, the edit popover and the preset editor each keep at least 16 px to both sides of the window. [D-109]
- Saved timer format v3 and database v4: the chosen tag survives a break and a reload; a version 2 or version 1 record, stored or handed over by an older tab, restores with its focus run's tag (or none) and is saved as version 3 at the next step; a tag that isn't a UUID or null fails the record (and a session's tag ID gets the same check); upgrading a version 3 database keeps sessions, meta, the timer record and presets unchanged and adds an empty tags store. [D-104]
- Inline time edit: allowed only before start; changes that run only, not the preset; the saved session's planned length is the edited value; the next timer uses the preset again. Input: boundaries 14/15/180/181 (focus), 0/1/30/31 (short break), 4/5/60/61 (long break); empty, decimals, negative numbers and letters rejected; spaces around the number ignored; Cancel, Esc and clicking outside the popover leave the length unchanged, even with a valid value typed; a click outside that lands on Start only closes the popover; OK or Enter with an invalid value keeps the popover open. [D-35, D-73, D-78]
- Edit popover: the field, OK and Cancel each have a press area at least 44 px tall, and the areas don't overlap; each invalid input shows its message ("At least 15 min", "At most 180 min", "Whole minutes only", "Enter a number") with the right limit for the mode; OK is green during breaks. [D-80]
- Stop confirmation: under 15:00 focused asks first, 15:00 and over stops immediately; Keep going leaves the timer exactly as it was (running or paused); the prompt closes when focused time reaches 15:00; Skip break never asks. [D-74]
- Keyboard shortcuts: each key does the right thing in each timer state (ready, running, paused, break offered, break running) and nothing where it doesn't apply; ignored in text fields, with Ctrl/Cmd/Alt held, on auto-repeat, outside the Timer page and while the edit popover or the discard prompt is open (S with focus on the popover's OK button does nothing); Space never acts twice (focused button plus shortcut); the footer list is the same in every state. [D-75]
- Focus after each step: after an edit saved with OK or Enter, Stop (15+ minutes), Skip break, Discard, or a timer reaching zero, the next Space starts or pauses; after Cancel or Esc it is back on the time. [D-77, D-78]
- Long break comes after the configured number of counted sessions; a stopped-early session with 15+ minutes counts, a discarded one doesn't; skipping a short break keeps the count; taking or skipping the long break resets it; the count resets when the local date changes (a 23:55 session fills a dot on its start day). [D-60, D-62]
- After Stop: 15+ minutes focused → break offered; under 15 → fresh focus timer. [D-61]
- After auto-end with 15+ minutes focused: saved, fills a dot, no break offered, fresh focus timer; if that dot made a long break due, the count resets. [D-65]
- End times: a session that reaches zero while the device sleeps ends at the moment it reached zero; auto-ended ends 60 minutes after the pause began; a paused break ends after 60 minutes. [D-64]
- Running stretches: one per running period, inside the session's start/end, non-overlapping, summing exactly to focused time. [D-63]
- Progress bar and remaining time calculated from timestamps (correct after a background tab or a pause).
- Resume after reload: a running or paused timer continues after a reload; one that finished or auto-ended while the app was closed is recorded at the real moment; an open popover, a typed value, a one-off length set before Start and the discard prompt are not restored; an offered break is dropped on a later local date; saving a session and updating the timer record happen together or not at all. [D-66, D-86]
- Two tabs: only one runs the timer; **Use here** hands it over cleanly (an open popover in the old tab closes without applying); with three or more tabs, the timer goes to the tab where Use here was pressed; closing the tab in charge lets a waiting tab take over; the lock is never taken by force. [D-81]
- Hand-over from a tab that can't save: a timer paused or stopped after the tab stopped saving arrives in the other tab exactly as it was, and an unsaved session is saved once; a handed-over timer or session that fails a check isn't used (the timer gives the notice); the stored record is never read before the hand-over message arrives. [D-89]
- Out-of-date tabs: a tab that stepped aside, or whose database is newer than it can open, stops waiting for the timer and never takes it, even when the tab running the timer closes or reloads; a tab running the timer when it finds out keeps it, hands it over at Use here, then shows the reload message; a Use here request from an older database version (no version counts as 3) is refused with a reload reply, nothing is handed over, and the asking tab lets go of the handover lock; a request from the same or a newer version hands over as before; a request whose version isn't a whole number is ignored. [D-95]
- Saved timer record: a wrong version, a missing field, a value outside spec 3.3, an unparsable or impossible timestamp (a time more than 5 minutes in the future, focused time over the planned length, stretches outside the session or overlapping) → deleted, fresh focus timer, "Couldn't restore the last timer." shown, saved sessions unchanged; the record itself is never logged. [D-87]
- Start-up: no timer is shown before the saved one is read (a click can't start a duplicate); a blocked upgrade shows the close-other-tabs message and continues once the old tab closes; with no Web Locks the tab runs uncoordinated; with no database a fresh timer and "Not saving". [D-88]
- Local storage: a counted session is saved once, keyed by its UUID (saving it twice leaves one record); a discarded session never reaches storage; a failed save leaves the timer running, says so and is retried at the next step; each schema upgrade keeps existing data; an open older tab closes its connection when a newer version upgrades, says to reload, and its timer keeps running. [D-85]
- Today's total: only saved sessions with today's local date; seconds summed before rounding down (two 15:30 sessions = 31m); a session started at 23:55 counts toward its start day, not the new day; refreshes when the date changes; hidden while the sessions can't be read; a session that fails its checks isn't counted, and overlapping time counts once. [D-82, D-135]
- Persistent storage: requested only right after a saved session, never on page load; not requested when already granted; if refused, not again for 30 days. [D-83]
- Pop-out: the button is hidden where the browser can't open the window, in a tab not running the timer and in an out-of-date tab, and while the pop-out is open it reads "Close pop-out" and closes it; the pop-out and the main tab show the same time and state; Start/Pause, Stop and Skip break in the pop-out act on the same timer, and Stop under 15 minutes asks first there; Space and S work there with the main tab's guards and the setting, and E and T do nothing; after each step focus is on its Start/Pause; closing it leaves the timer running; Use here in another tab, or this tab going out of date, closes it; the label stays on one line in every state (no "paused" in it); it opens collapsed at 320 × 60, also after being closed with its section open (Chrome and Edge); Show more and Show less resize it where the browser allows, and it scrolls where not; Show more grows it only by what the section needs (nothing if it is already big enough) and Show less gives back exactly what Show more added, never changing the width; opening and closing the section ten times leaves the window the same size, even when the browser lands each resize a pixel or two off; its numbers match the main tab (Today, Sessions today, To long break, frozen during a break), and Today and Sessions today hide while sessions can't be read; its Chime toggle and preset switcher change the same setting and preset as the main tab; a switch from it does everything a chip switch does, closes the main tab's edit popover or preset editor without applying, leaves focus on the switcher (even when the break on offer turns from short to long) and isn't announced twice; while presets can't change the switcher is greyed out, stays focusable, never opens or changes, and Space on it starts or pauses (nothing with shortcuts off); a Chime change that can't be saved flips back with its message, read out again when a retry fails the same way; the discard question leaves the section open and the window size unchanged; no notification while it is open; both themes, following a theme change live. [D-71, D-117 to D-122]
- Alerts: the chime and the notification fire once when a countdown reaches zero (focus and break), only in the tab running the timer, and only when noticed within 2 minutes of the real end (exactly 2:00 late alerts, later doesn't); none for Stop, Skip break, Discard, an auto-end, or a timer that ended while the app was closed; the end timer is set at Start, Resume and a restored running timer, and cleared at Pause, Stop, Skip break and a hand-over; focus done and break over play different sounds; Chime off silences the chime only; the notification shows only when the tab isn't focused and the pop-out isn't open, is silent and names no tag; permission is asked once, at the first Start, never on page load, and after that only from Settings (a Turn on press counts as the one time; an unknown "asked" state means Start doesn't ask); blocked or unsupported notifications don't affect the timer, and the chime still plays. [D-111, D-112, D-113]
- Shortcuts setting: turning shortcuts off disables Space, E, S and T in the main tab and the pop-out, including Space on a greyed-out preset control; buttons, popovers and the tag picker still work with their own keys; the footer list hides; the change applies in other tabs without a reload. [D-76, D-115]
- Settings: Chime and Keyboard shortcuts start on; a stored record with an unknown name, a value that isn't true or false, or a time that isn't whole-second UTC is ignored (the default is used, the record kept and never logged); a change is saved and survives a reload; another tab shows it without a reload; a failed save puts the switch back and shows "Couldn't save the setting. Try again.", read out again when a retry fails the same way; while settings can't be read, the last values read (or the defaults) apply and the page is read-only, and a focused greyed switch's description includes the read-only notice (a failed save's message too, while it shows); Play the chime plays even with the chime off; the notifications row shows each permission state and follows a change made in the browser; the switch colors pass the contrast test at 3:1; the tab title is "Settings · Logbook". [D-113, D-114, D-116]
- Database version 5: upgrading a version 4 database keeps sessions, meta, the timer record, presets and tags unchanged and adds an empty settings store; a tab from slice 9c (version 4) asking for the timer gets the reload reply. [D-95, D-114]
- Midnight crossing: session started 23:55 counts toward the start day.
- Time zones: local date stored from the device's zone; DST days (23/25 hours); travel between zones.
- Week boundary: "this week" runs Sunday 00:00 to Saturday 23:59 local; a Saturday-night session counts toward that week.
- Last 7 days: rolling window ending today, including days with zero focus.
- Streaks: alive today, at risk (last day yesterday), broken (two+ days ago); longest streak; a streak that includes today shows as at risk at 00:00, not 0; a streak day 1 or 2 days after today counts as today, and one 3 or more days ahead doesn't count toward the current streak; the longest streak is never shorter than the current one; with a tag chosen, only that tag's sessions make streak days. [D-125, D-127]
- Overlapping sessions counted once in totals, Last 7 days and the heat map, from their running stretches, only between sessions with the same local date; session counts and the completion rate ignore overlap. [D-127]
- Stats periods: a session at 23:55 on a Saturday counts in that week; one at 23:55 on December 31 counts in that year, not the next; February 29 (2028) and DST days are one day each; this month and this year are calendar ones. [D-127]
- Completion rate: rounded down (199 of 200 is 99%); "—" with no sessions; the completion rate, counted sessions and longest streak are all time and ignore the heat map's year. [D-127]
- Heat map: a year's grid runs from the Sunday on or before January 1 to the Saturday on or after December 31, with neighboring-year days blank, and days after today blank unless a session is dated on one; shading boundaries at 0, 30, 31, 60, 61, 120 and 121 minutes, from whole minutes rounded down (30 min 59 s is the first step); years run from the earliest session's year to the current one (or a later session's year), from all sessions whatever the tag filter; changing the year changes nothing else; the darkest shade passes 3:1 on the background in both themes; a 54-week year (2028) has one-letter weekday labels and is still 826 px wide; changing the tag filter or a new session keeps the year shown, and a page on the current year moves to the new year at midnight on December 31. [D-123, D-124, D-136]
- Heat map keyboard: one Tab stop; arrows move a day or a week (Down from a Saturday reaches the Sunday after, Up from a Sunday the Saturday before), stop at the ends and do nothing onto a blank day; Home and End reach the first and last day that can be focused; focus starts on today, December 31 in a past year, or a later year's first day with focus (no Tab stop if it has none); blank days can't be focused; each day's name gives the date and the time (or "no focus"); the tooltip shows on hover and keyboard focus, closes with Esc, stays while the pointer is on it and is never cut off by the scroll box; a year change puts the grid back on its starting day, while a filter change or a new session keeps the day; a date change at midnight leaves the Tab stop on the day that has focus; the focus ring isn't covered by the neighboring days; a click changes nothing. [D-126, D-134]
- Tag filter: every stat follows it; No tag counts sessions with no tag, a deleted tag or an unknown tag ID; deleting the chosen tag returns the filter to All tags; each visit starts at All tags. [D-125]
- Stored sessions: one that fails the session checks is left out of every stat, stays stored and is never logged; a read that fails keeps the last list and numbers and warns once, "Couldn't read the saved sessions.", until a read works again; a tab reads them again when it takes the timer. [D-127, D-135]
- Stats page updates: a session saved in another tab shows without a reload; a date change refreshes today, this week, Last 7 days and the streak; while sessions can't be read the numbers are hidden; at 320 px only the chart and the heat map scroll sideways, inside their own box, and the chart's box is a Tab stop only while it scrolls. [D-128]
- Number format: 99h 59m, then 100h; spoken forms ("1 hour 15 minutes", "312 hours"). [D-127]
- Stats tag filter: the pill opens the picker; typing filters the tags (All tags and No tag hide while typing); Enter picks the highlighted row; Esc, Tab, Shift+Tab and a click outside change nothing; a pick is announced and focus returns to the pill; the pill's name contains its visible words; a tag change in another tab refreshes the open list; while tags can't be read, the pill keeps its choice and the picker shows only its message; text that matches no tag shows "No tags match" and Enter does nothing; a chosen tag deleted in another tab puts the filter back to All tags without an announcement. [D-130]
- At risk: "Focus today to keep it going." on the Stats page, "· focus today" in the footer and "Streak · focus today" in the pop-out show only while the streak is at risk (not while it is going or 0), and screen readers hear them with the number. [D-131]
- Year arrows: beside the year; greyed but focusable at the ends of the range, with their tooltip ("No earlier years", "This is the current year", or "No later years" when the range ends after the current year); a press there does nothing; any other press keeps focus on the arrow and reads out the year shown. [D-123, D-132]
- Pop-out numbers (slice 16): Today, This week and Streak on the first row, Sessions today and To long break on the second; This week and Streak count all tags whatever the Stats filter; all but To long break hide while sessions can't be read. [D-133]
- Stats page states: with no sessions, zeros, "—" and the empty line; while sessions can't be read, only the title and the notice; while the first read is under way, only the title, so the notice never shows at a normal load; everything lines up on the 826 px column. [D-134]
- Idempotent upload: same session uploaded twice → one record.
- Last-write-wins for settings, presets and tags using server time; tag tombstones.
- Themes: first visit follows the device setting; a manual choice wins over the device setting and survives a reload with no flash; an invalid stored value falls back to the device setting; every text/background token pair is at least 4.5:1, and every progress fill/track pair and every greyed-out (inactive) pair at least 3:1, in both themes, and the `border-strong` token is defined in both themes (automated contrast test). [D-53, D-58, D-70, D-72, D-96]
- **Authorization:** user A can never read, export or delete user B's data.
- Step-up: sensitive endpoints reject tokens without the authentication context claim.
- Account cap: user 101 gets "beta is full".

---

## 15. Open questions

1. API language. (phase 3)

Resolved: the pop-out label shows the mode only; the session count is in its expanded section (D-117, 2026-12-19). The heat map uses fixed shading steps (D-124, 2026-12-19).

---

## 16. Later list (not in scope until explicitly moved)

- Sign in with Microsoft / Google
- Sign in with Apple (needs Apple Developer account)
- Identity-level sign-up cap via custom authentication extension
- Manually add / edit / delete sessions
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
- "System" theme option to go back to following the device after a manual choice
- Theme change applied to other open tabs without a reload
- Remappable keyboard shortcuts (beyond the on/off setting, D-76)
- Reordering presets (drag or move up/down)
- Number keys (1–8) to switch presets
- Sync the selected preset across devices (D-93)
- A choice of chime sounds, or a volume control (D-112)
- A Logbook on/off switch for desktop notifications, besides the browser's permission (D-113)
- Buttons inside the notification (such as "Start break"): need a service worker, so phase 7 (D-113)
- A daily focus goal (like TickTick's "Daily Pomo Goal"), shown in the pop-out and on the Stats page (D-118)
