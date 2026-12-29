# Wellspent: what changed in the design on December 28, 2026

Three changes to the finished app, chosen by the owner. The rules are already written into `design/wellspent-design-handoff.md`, each with its decision number. This file says what is new, what it replaces, and gives the log entries.

The handoff was updated from the copy in the repo on December 28 (spec 1.81, with D-191 and D-192 in it), so nothing from those is lost. The code was read on `main` at 9b6e398.

## In short

| Now | New | Decision |
|---|---|---|
| The page is called Today, with a sun | It's called **Focus**, with a golden **stopwatch**. Its face empties as the session runs, and it's green on a break | D-193 |
| "1h 55m focused", "Finished", "Go to Today" | "1h 55m today", "Finished today", "Go to Focus" | D-193 |
| Notes, Stop, Skip break and "Add a tag" are words | They're **symbols** with a tooltip. The main button keeps its words | D-194 |
| Delete on a finished session and on a preset is a word | A **trash can** | D-194 |
| The preset's name sits beside the tag | It sits **beside the dots**, after "Session 2 of 4" | D-195 |
| Presets slide out from under the card as names in a row, with four numbers | A **small list**, like the tag list. A pencil on each row changes that preset in the same box | D-195 |
| The pop-out shows preset names in a row | The same rows as the list, without the pencils | D-195 |

## What it replaces

- **D-191, only its "Skip".** Skip break is a symbol at every width now. The two-line lists, the tag list, the heading and the edge around the tag stay. If "Skip" isn't built yet, leave it out. With symbols, "Start break" fits on one line down to 320 px, so that known limitation goes too.
- **D-150:** the panel under the card. "Just this once" stays as it is.
- **D-151 and D-177:** Alt with Left or Right is now Alt with Up or Down. After a drag, focus stays on the row, because the list stays open. After a delete it goes to the row of the preset in use.
- **D-177:** a preset no longer has to be in use to be changed or deleted.
- **D-188:** the menu's Edit button. A pencil and New preset do what Edit did.
- **D-189:** on a touchscreen, the preset names in the pop-out were 37 to 41 px high. Rows are 44, so that known limitation goes.
- **D-180 stays as it is.** These buttons have only an icon now, so they get a tooltip.
- **D-192:** the README's pictures come after these changes, not before.

## What doesn't change

- Addresses. Focus is still `/`. Names inside the code, like `PATHS.today`, can stay.
- The word Today where it means the day: History's headings, the last bar, "Focus today to keep it going."
- How presets are stored and saved, and every limit on their names and numbers.
- What screen readers call the buttons: "Stop", "Skip break", "Notes", "Add a tag". Tests that look them up by name should still find them.
- A session without a name still shows as "Focus".

## Order

1. Finish D-191, without "Skip", and commit the docs that are open now.
2. **R13 Focus**, **R14 Symbols**, **R15 Presets**: one pull request each. Section 7 of the handoff has what to build, what to read and when it's done.
3. D-192, the README, with pictures of the new screens.

## Where it touches the code

A starting point, not a list to trust blindly.

| Slice | Files |
|---|---|
| R13 | `shell/pages.ts` (the page's name, Go to Today), `stats/today.ts` ("focused"), `stats/finished.ts` (the heading), `components/icons.tsx` (TodayIcon), `shell/Sidebar.tsx`, `pages/TimerPage.tsx` |
| R14 | `pages/TimerPage.tsx`, `pages/NotesPaper.tsx`, `pages/TagPicker.tsx`, `pages/openRow.ts`, `pages/FinishedRow.tsx`, `timer/popOut.ts` (the short "Skip"), `popout/PopOutCard.tsx`, `components/icons.tsx` |
| R15 | `pages/PresetPanel.tsx` and its CSS, `timer/presetPanel.ts`, `pages/dragNames.ts` (up and down instead of across rows), `pages/BareMenu.tsx`, `popout/PopOutPapers.tsx`, `timer/popOutNames.ts`. The tag list already opens above when there's no room (`pages/listPlace.ts`), and the list of presets can use that |

## Symbols

All in a box of 18 by 18, in the text's own color (`currentColor`). They're also at the top of `prototype/index.html`. How to draw the stopwatch is in 3.5 of the handoff.

| Symbol | Drawing |
|---|---|
| stop | A filled square: x and y 4.2, 9.6 wide and high, corner radius 2 |
| skip | Filled: `M4 4.5v9c0 .6.6.9 1 .6l6.3-4.5c.4-.3.4-.9 0-1.2L5 3.9c-.4-.3-1 0-1 .6z`. Then a line of 1.8: `M13.9 4.4v9.2` |
| note, tag | The ones the app has |
| trash | A line of 1.5: `M3.4 5h11.2M7 4.8V3.6c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9v1.2M4.9 5.2l.6 8.8c.05.7.6 1.2 1.3 1.2h4.4c.7 0 1.25-.5 1.3-1.2l.6-8.8M7.7 8.2v4M10.3 8.2v4` |
| pencil | A line of 1.5: `M11.7 3.7l2.6 2.6-7.8 7.8-3.2.6.6-3.2zM10.2 5.2l2.6 2.6` |
| back | A line of 1.5: `M11 4.5L6.5 9l4.5 4.5` |

## Log entries

Ready for `docs/decisions-log.md`. If D-193 is taken by then, number them on, and change the numbers in the handoff too.

### D-193 The page is called Focus, and its sign is a stopwatch that empties
- **What:** Today becomes Focus, in the sidebar, the title, the browser tab and "Go to Focus". The sun becomes a golden stopwatch. Its face is full before a session. A hand sweeps clockwise from the top and what's left stays filled. On a break it's green. The total reads "1h 55m today" and the list's heading "Finished today". The address stays `/`. [3.5, 4.1, 4.5, 4.17]
- **Why:** The page is where you focus, and the list under the card is only part of it. With the stopwatch in the sidebar, every page shows how far the session is. "Focused" beside a title that says Focus said it twice.
- **Stated defaults:** While paused, the face waits. In a tab without the timer it's full and gold. Screen readers skip it, because the clock says the same. Today stays where it means the day. A session without a name still shows as "Focus".
- **Alternatives:** The sun and Today, as before; a stopwatch that doesn't move, which says less for the same space.
- **Changes** D-145 (the page's name) and D-164 (the title at `/`).
- **Asked for by me,** 2026-12-28, and drawn in the design chat.
- **Built in:** R13.

### D-194 Symbols for the quiet buttons
- **What:** Notes, Stop, Skip break and an empty tag, on the card and in an open row, are only symbols, in the app, in distraction-free and in the pop-out. Delete on a finished session and on a preset is a trash can. The main button keeps its words, and so do a tag you picked, "Work on this again", "Delete tag" in the menu and Delete account. [3.3, 3.5, 3.6, 4.2, 4.5]
- **Why:** The card has one thing to press at a time, and its words now belong to that button alone. It also makes room: the buttons fit on one line down to 320 px.
- **Stated defaults:** Each has a tooltip with its key, by D-180's rule for buttons with only an icon. Its name for screen readers is the word it had.
- **Alternatives:** Symbols on the main button too, which makes the most important button the hardest to read; words as before.
- **Known limitation:** a touchscreen has no tooltips, so someone new has to know the symbols there or try them. Stop before 15 minutes and both deletes can be undone. Stop after that saves the session. Skip break can't be undone.
- **Replaces** the "Skip" of D-191. **Changes** D-157 (the pop-out's buttons).
- **Asked for by me,** 2026-12-28.
- **Built in:** R14.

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
- **Alternatives:** The same panel, calmer; one sentence with the numbers in it; presets side by side as tiles.
- **Known limitation:** the pencil shows only with the pointer or keyboard focus on a row, so with a mouse nothing says beforehand that a preset can be changed.
- **Changes** D-150, D-151, D-177, D-188 and D-189.
- **Asked for by me,** 2026-12-28.
- **Built in:** R15.

## Checked, and not checked

- The prototype was tried in Chrome at 1280, 390 and 320 px, in both themes: picking, changing, adding, deleting, Undo, dragging, every key above, the pop-out and distraction-free.
- Not tried: Safari, Firefox, a real phone, a screen reader and Windows' contrast themes.
- In high-contrast colors, the list of presets needs the edge the tag list has, the row with focus its outline, and the tag symbol the edge D-191 gives the tag. The design doesn't draw these.
- Not in the prototype: the list opening above the name, press and hold on a touchscreen, and the words read out after a move ("Short, 2 of 4", D-177).
