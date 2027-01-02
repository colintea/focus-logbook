# Wellspent design handoff

The redesign of the app now called Logbook. Finished December 22, 2026, and checked against spec 1.50 and the decisions log up to D-144. Updated the same day with the owner's answers (6.2), which are now part of the rules below.

**Updated December 28, 2026, with every change agreed while building slices R1 to R12.** Each has its decision number.

**Then changed the same day (D-193 to D-195):** the page is called Focus and has a stopwatch, the quiet buttons are symbols, and the presets are a small list. The prototype and the pictures are redrawn with these, and with the phone lists and tag list of D-191. Where one of them still shows something else at a decision number, this text is right.

**Changed on January 2, 2027, after using it (D-196 to D-199):** every session keeps its note, pointing at a symbol changes the symbol and not its background, a session's trash can is on its own line, and the app has an icon. The prototype and the pictures are **not** redrawn for these, so there this text is right. What they look like: https://claude.ai/artifact/JhCPuP2psr3am7ottXkuGZ (private to the owner; the chosen ones are option B for pointing, A for the trash can, and icon A in gold).

**This design is settled, and it wins.** For anything on screen, and how it behaves, follow this file and the prototype. If the spec, the decisions log or the current app says something else, that document is out of date. Fix it to match. Don't blend the two, and don't bring back what this design leaves out (listed at the end of section 1).

**The spec still decides what you can't see:** how time is kept, which sessions count, how streaks are worked out, how data is saved, the accessibility rules and the tests.

**If neither covers something, ask.** Don't fill the gap from the old app, and don't make up a screen.

What this means for each old decision is in `decisions-log-additions.md`.

| Part | Where | Use it for |
|---|---|---|
| This file | Project context, and `design/` in the repo | Decisions, rules, data changes, slices, prompts |
| Log entries | `design/decisions-log-additions.md` | D-145 to D-169, as they are in the decisions log, and what happens to each older decision |
| Working prototype | `design/prototype/index.html` | Exact look, spacing, motion and behavior. Opens in any browser |
| Pictures | `design/screens/` | Every screen in light and dark. A number in the name is the window's width, like `history-390-dark.png` |
| Canvas | https://claude.ai/artifact/9GcZgvhuqmdRLCGAvpJvSp#page-final | The same screens to click through. Private to the owner |

If the prototype and this file ever differ, the prototype is right about looks and this file is right about behavior.

**The prototype is a reference, not code to copy.** It keeps everything in memory, uses made-up sessions, and runs the clock 120 times too fast so you can watch a session end. Don't read `runtime.js`; it only draws the page.

These parts of it are stand-ins:

- Open a new tab (4.15) shows the new tab in place of the old one.
- Export and Change email don't do anything real, and Microsoft's sign-in page is skipped.
- The chime is a placeholder. Keep yours (D-112).
- Of its presets, only Pomodoro is yours. Short, Deep work, and all the tags, tasks and sessions are samples.
- Tooltips are the browser's own. The app has its own, and only four kinds (3.6, D-180).
- It matches task names letter for letter, and at every letter you type. The app ignores capitals and spaces at the ends, and matches only when you finish typing (4.4, D-147).
- It never saves a note with a session that has no task name. The app does (4.4, D-147).
- Its Undo is gone after exactly 7 seconds. The app's can be held and outlasted (4.11, D-152).
- It lists tags in the order they were added until you type. The app lists them A to Z (4.7).
- Its lists open downward only. The app opens them above when there is no room under (4.3, D-186).
- It puts a gray box behind a symbol you point at, keeps the trash can under the note, and has no icon. The app is different in all three (3.3, 4.5, 3.5; D-197 to D-199).
- It copies a note to a session only if it changed. The app always does (4.4, D-196).

Contents: 1 What changes, 2 Decisions, 3 Look, 4 Behavior (4.15 other tabs, 4.16 accounts, 4.17 addresses), 5 Data, 6 What's left, 7 Slices, 8 Prompts

---

## 1. What changes

| Now | New |
|---|---|
| Logbook | Wellspent |
| Timer page: big thin clock in an empty page | **Focus**: the session is a card at the top of today's list of finished sessions |
| A session has only a tag | A session also has a **task name** and can have a **note** |
| Preset buttons on top, a pencil, and a New preset dialog | The preset's name sits beside the dots. Click it for a small list of presets, where each can also be changed |
| Stop always shown, greyed when there's nothing to stop | Stop shows only while there's something to stop |
| Stop asks before throwing away a session under 15 minutes | It stops right away, and Undo brings the session back |
| A saved session can't be changed | It can be renamed, retagged or deleted where it is. Its time and length can't change |
| Footer with key hints, Today and Streak | No footer. Today's total is in the page header and the sidebar. Keys are in Settings (D-180) |
| **Stats** page | **History**: this week, the last 7 days, a grid of half a year at a time, this year's total, then every session by day |
| Stats filter by tag | Each tag has its own page |
| **Tags** page | Tags are a list in the sidebar. Add, rename and delete happen there and on the tag's page |
| Settings in the main menu | A small icon at the bottom of the sidebar |
| Theme button in the sidebar | Settings, with Light, Dark and Auto |
| "On this device" in the sidebar | Settings, under Your data |
| "Not saving" in the sidebar | A quiet line under the card |
| A strip of icons in a narrow window | The sidebar tucks behind a button |
| Keys work on the Timer page: Space, E, S and T | They work on every page. New ones are N for notes and D for distraction-free, and E now opens the list of presets |
| Nothing | **Distraction-free**: only the timer |
| Pop-out: a round button and the time, plus an area that opens with a preset picker, a sound button and five numbers | The card on its own: task name, clock, dots, buttons and bar. Notes and presets slide out from under it |

**Left out on purpose:**

- From Stats: completion rate, This month, All time, the Less to More legend, the weekday labels, and filtering by "No tag"
- For one tag: this month, this year, the longest streak and the grid
- The footer, the Tags page, the New preset dialog, the question before Stop, and the theme button in the sidebar
- From the pop-out: the sound button and the five numbers
- Adding a session by hand, and changing a session's time or length

---

## 2. Decisions

The reasons, the alternatives and what each one replaces are in `decisions-log-additions.md`. **Settled** means the owner approved it. **New** means it filled a gap at the end. The owner approved all of these on December 22, 2026.

| # | In short | Status |
|---|---|---|
| D-145 | Today's session is a card on top of today's list, and every page is one 640 px column | Settled |
| D-146 | The name becomes Wellspent | Settled |
| D-147 | A session has a task name and a note. One living note per task, and each session keeps its own copy | Settled |
| D-148 | A finished session's name, tag and note can change, and it can be deleted. Its times can't change | New |
| D-149 | Stopping before 15 minutes offers Undo instead of asking first | New |
| D-150 | Presets live on the card | Settled. D-195 makes the panel a small list |
| D-151 | Up to 12 presets, in your own order | Settled |
| D-152 | Deleting happens at once, with Undo | Settled |
| D-153 | History replaces Stats | Settled. Its numbers and arrows are new |
| D-154 | Tags live in the sidebar, and each has its own page | Settled |
| D-155 | Settings is one short page, and the theme moves there | Settled |
| D-156 | Distraction-free, and a page that goes quiet while the clock runs | Settled |
| D-157 | The pop-out is the card on its own | Settled |
| D-158 | Keys work on every page | Settled |
| D-159 | No footer. A streak reminder shows until the day's first session | New |
| D-160 | In a narrow window the sidebar slides over the page | New |
| D-161 | The 44 px rule is for touchscreens | New |
| D-162 | One quiet line says when something is wrong or empty | New |
| D-163 | When this tab doesn't have the timer, the card says so | New |
| D-164 | New addresses | New |
| D-165 | New colors and type | Settled |
| D-166 | The account screens, drawn ahead for phase 3 | New |
| D-167 | Task names and notes are stored as typed, for now | Settled for now, looked at again at the start of phase 4 |
| D-168 | Export waits for phase 3, and there's no Import | Settled |
| D-169 | Small rules: focus after a delete, tucked tags, short sessions without a name, plain text | Settled |
| D-170 | What the tab with the timer shows when it goes out of date, and what the tag list shows while tags can't be read | Settled |
| D-181 | How a session dated after today shows in History | Settled |
| D-184 | A tag's page keeps its streak until the day is over, with no reminder | Settled |
| D-185 | Settings while settings can't be read | Settled |
| D-171 | Two small rules: a read that fails later, and when a tag tucks away | Settled |
| D-172 | What a tab hands over, two buttons that hide, and two notes for one task | Settled |
| D-173 | An emptied note stays as an empty record | Settled |
| D-174 | The task name while you type it, and Undo after an hour | Settled |
| D-175 | Lengths and start times in lists, what drops in, and what goes quiet | Settled |
| D-176 | Which line about trouble shows, and what Try again does | Settled |
| D-177 | Presets that can't be saved or read, and where focus goes | Settled |
| D-178 | Two notes kept as one, a name that waits, and what the break writes | Settled |
| D-179 | Finished rows: when a change counts, and a row you're typing in | Settled |
| D-180 | Tooltips only where they tell you something you can't see | Settled |
| D-182 | History in a narrow window, in an empty year and at midnight | Settled |
| D-183 | History's list: an empty half year, a month at a time | Settled |
| D-186 | Tags: a break and Start a session, Undo after a delete, Enter in the list | Settled |
| D-187 | The list of keys in Settings, the chosen theme | Settled |
| D-188 | Distraction-free: trouble, touch, a long menu | Settled |
| D-189 | The pop-out: Esc, long notes, low windows, one Undo | Settled |
| D-190 | Keys on every page, high-contrast colors, and this update | Settled |
| D-191 | Two-line lists on a phone, and a clearer tag list | Settled. Its "Skip" goes with D-194 |
| D-193 | The page is called Focus, and its sign is a stopwatch that empties | Settled |
| D-194 | Symbols for Notes, Stop, Skip break, an empty tag, and Delete on a session or preset | Settled |
| D-195 | The preset's name sits beside the dots and opens a small list | Settled |
| D-196 | Every session keeps the note that's on the card | Settled |
| D-197 | Pointing at a symbol makes it stronger and larger, with no box. The text cursor shows only where you can type | Settled |
| D-198 | The trash can is on the session's own line | Settled |
| D-199 | The app's icon: two ticks that make a W, on gold | Settled |
| D-201 | A session's trash can ignores the mouse and touch for half a second after its row opens | Settled |

---

## 3. Look

### 3.1 Colors

This is the whole palette. If a matching token exists in the app, change its value and keep its name. `outline` is the job `border-strong` does now.

| Prototype | Suggested name | Used for | Light | Dark |
|---|---|---|---|---|
| `--bg` | background | Page | `#ffffff` | `#21242b` |
| `--side` | sidebar | Sidebar | `#f3f4f7` | `#1a1d23` |
| `--card` | card | Card, menus | `#ffffff` | `#2b2f38` |
| `--page` | paper | What slides out from under a card or row | `#fcfcfd` | `#262a32` |
| `--ink` | text | Main text, the clock | `#1c1f26` | `#eceef3` |
| `--sub` | text-quiet | Second-level text, icons | `#5f6470` | `#a5abb8` |
| `--line` | line | Hairlines | `#e4e7ec` | `#3a3f4b` |
| `--ring` | outline | Empty dots, field borders, a switch that's off, disabled buttons | `#868d9c` | `#7b8598` |
| `--hov` | hover | Hover on rows and on buttons with words, the selected row in the sidebar, and the box behind a symbol whose thing is open (D-197) | `rgba(30,38,60,.065)` | `rgba(222,230,255,.085)` |
| `--acc` | focus | Focus, links, selected | `#2f62d9` | `#88acf6` |
| | focus-strong | The blue note icon while you point at it (D-197). Not in the prototype | `#1c45a6` | `#bfd3fc` |
| `--soft` | focus-soft | Track behind the bar, tag pill | `#e7edfc` | `#303a51` |
| `--brk` | break | Break clock, bar and button | `#1a7a4c` | `#74c493` |
| `--bsoft` | break-soft | Track behind the break bar | `#dcf0e5` | `#2c4438` |
| `--on` | on-color | Text on a blue or green button | `#ffffff` | `#10151f` |
| `--l1` `--l2` `--l3` | grid-1 to 3 | Grid levels (the fourth is `--acc`). Past days' bars use `--l2` | `#c3d3f6` `#93b0ee` `#5f88e3` | `#33456b` `#4b669e` `#6586cb` |
| `--seg` `--thumb` | segment, segment-on | The Light, Dark, Auto control | `#eceef3` `#ffffff` | `#1a1d23` `#434957` |
| `--sun` `--hist` | sun, history | The stopwatch and the History icon only | `#d99000` `#0f8f86` | `#f0b73e` `#4cc4ba` |
| `--quiet` | quiet | Opacity of everything but the card while a session runs. Its text also turns `text-quiet`. It's `1` when the system asks for more contrast (`prefers-contrast: more`) or uses its own high-contrast colors | `.79` | `.6` |

`--chrome` and `--chromeink` only draw a stand-in for the browser's strip on top of the pop-out. Leave them out of the app.

**Contrast.** Measured in both themes, hover included. All text is at least 4.6:1. Progress bars are at least 4.4:1 against their track. Outlines and disabled buttons are at least 3:1. Quiet text is at least 3:1 too, which is the one exception to the 4.5:1 rule (D-156). It lasts only while the clock runs, and pointing at it or tabbing into it ends it. The contrast test can check it by mixing `text-quiet` into the background at that opacity. The two lightest grid levels are close to the page color, so every square also has a tooltip with its date and time.

**The chosen theme** in the Light, Dark, Auto control is faint on purpose (1.2:1 and 1.9:1). It gets an outline when the system asks for more contrast (D-187).

**High-contrast colors** (Windows' contrast themes, `forced-colors: active`): the browser drops every background and shadow, so what was only that gets an edge or a fill in the system's colors, and nothing moves for it. Edges: the card and its papers, an open row, lists, menus, tooltips, the message, the sidebar, the pop-out's card and the main button. Fills: the progress bar, the last 7 days, and a preset's strip. In the grid a square fills up from the bottom, by a quarter for each level. The page you're on and the highlighted tag get an outline (D-190). In the list of presets the tick marks the one in use (D-195). The tag on the card and in an open row gets an edge (D-191), also when it's only the symbol (D-194).

### 3.2 Type

Inter, weights 400, 500, 600 and 700. Body is 15 px with a line height of 1.4. All times use tabular figures.

| Text | Size and weight |
|---|---|
| Page title | 27 / 700, letter spacing -0.02em |
| Clock on the card | 60 / 600, -0.035em |
| Clock in distraction-free | 15.5% of the window's width, from 112 to 200 px / 500, -0.045em. Smaller where it would be wider than the window less 12 px on each side (D-188) |
| Task name | 18 / 600 on the card, 22 / 600 in distraction-free |
| Line under a page title | 17 / 400, line height 1.5, numbers 600 |
| Section heading | 15 / 600 with a hairline under it. The grid's heading has no line |
| One line under the card or the grid | 15 / 400, numbers 600 |
| Sidebar | 15 / 400, selected 600 |
| Tag pill, preset name | 13 / 500 |
| Times, tags in lists, hints | 13 / 400, session length 13 / 500 |

### 3.3 Sizes

- Sidebar 236 px wide, full height, stays put while the page scrolls. Rows are 37 px high with a corner radius of 7.
- Page column 640 px: 600 for content plus 20 on each side. The card fills all 640, so its text lines up with the page's.
- Card: radius 12, padding 20 20 16. The paper under it is inset 8 px on each side, with only its bottom corners rounded.
- List rows are 42 px high and reach 10 px past the text on each side, radius 8. Up to 560 px wide they have two lines and are 52 px high (4.5, D-191).
- Buttons are 44 px high with a radius of 9; Start focus is at least 112 px wide. Icon buttons are 44 by 44.
- Progress bar 5 px on the card, 8 px in distraction-free. Dots are 18 px and 16 px. With more than 5 sessions in a round the ones on the card are 15 px, 5 px apart, so the preset's name fits beside them (D-195).
- **Symbols on their own** (D-194): drawn at 20 px in a 44 by 44 button, 18 px in a 36 by 36 one in the pop-out. Settings, the pencil, Back, minus and plus, and History's arrows are 18 px in the app too. The trash can is 20 px in a 36 by 36 button that presses as 44. The empty tag is 16 px in the 28 px pill.
- **Pointing at a symbol** (D-197): it turns from `text-quiet` to `text` and grows by a tenth: 20 to 22 px, and the ones of 18 px to 19.8. The blue note icon turns `focus-strong`. There's no box behind it. This goes for every button with only a symbol: the two at the top right, the sidebar's button, Settings, the card's, both trash cans, the pencil, Back, minus and plus, History's arrows and the ... on a tag's page. The empty tag is a pill and keeps its gray hover. A greyed-out button doesn't change, and nothing does on a touchscreen.
- **A box behind a symbol** means it's open, or that you're here: 32 by 32 with a radius of 8, in `hover`, 28 by 28 in the pop-out. Behind Notes, the sidebar's button, the pop-out's button and the ... while theirs is open, and behind Settings on its page (D-197).
- **The mouse pointer** is a text cursor only over fields you can type in, and the normal one over all other words, page titles included (D-197).
- The grid has 26 columns. In the full column the squares are 18 px, 5 px apart, with a radius of 4. In a narrow window they shrink with it (each is 3% of the width), so the grid never scrolls sideways. Its arrows are 36 by 36.
- A message at the bottom: at most half the window's width beside the sidebar. Under 796 px it can be as wide as the window, less 16 px on each side. One with a task's name in it stops after two lines (D-179).
- Narrow windows: under 796 px the sidebar is a panel 272 px wide, or 84% of a very small window, over a page dimmed with `rgba(10,14,26,.36)`.
- Menus have a radius of 12 and rows of 40 to 42 px. Highlights stay 6 px from a menu's edge.
- **The list of presets** (D-195): 284 px wide, 6 px of padding, rows of 40 px, 8 px under the preset's name and 8 px left of it. Up to 560 px wide it spans the card, less 12 px on each side.
- Pop-out: opens at 380 by 110 px, inside whatever frame the browser draws. Padding 12 and 14, task name 15 / 600, clock 36 / 600, buttons 36 px high, bar 4 px along the bottom edge. Dots are 14 px, or 10 px when a round has more than 5 sessions.
- **Touchscreens** (`pointer: coarse`): every control has a press area of at least 44 px. With a mouse, rows keep the sizes above. The tag pill and the preset's name look 28 px high but press as 44 px everywhere. One exception: in an open row up to 560 px wide the name presses over 34 px and the tag over 36, because the two lines are that close (D-191).
- When the card shows a message instead of the timer (4.15), it has padding 24 20, a title of 18 / 600 and a line under it in `text-quiet`.
- The signed-out page: 600 px in the middle of the window, title 40 / 700, or 32 on a phone. Messages before you're in sit in a card 560 px wide with a title of 20 / 700.
- Shadows: `--sh` for the card, `--sh2` for papers and open rows. Values are at the top of `style.css`.

### 3.4 Motion

One easing for anything that moves: `cubic-bezier(.3,.75,.2,1)`. Nothing moves with reduced motion on.

| What | How |
|---|---|
| Paper sliding out from under a card or row | Height, .4s. The content is uncovered, it doesn't fade or stretch |
| A row opening | It lifts into a small card in .14s while its paper slides out |
| Notes and presets in the pop-out | The window grows first, all at once, because a browser can't animate its size. Then the paper slides out as usual. Closing goes the other way: slide, then shrink |
| Going quiet, and coming back | Opacity and color, .45s |
| Into and out of distraction-free | The name, clock, bar, dots and buttons fly to their new places in .56s while the sidebar slides away and the rest fades |
| A finished session joining the list | Drops in from the card, .5s |
| Switching pages | .4s fade, and the page starts at the top |
| Dragging a preset | The row follows the pointer up and down, the others move aside in .24s |
| The list of presets | Opens and closes at once, like the tag list. The numbers and the pencil trade places in .15s |
| The stopwatch | A step every second, with the clock. Gold to green and back in .45s |
| Pointing at a symbol | Its color and size change in .15s (D-197). With reduced motion it only changes color |
| A session's trash can | Fades in over .14s as the row opens (D-198) |
| The round strip | Blocks resize in .35s |
| A message at the bottom | Rises 16 px and fades in, .35s |
| Moving the grid back or forward | The squares change color in .3s and the list fades in over .4s |
| The sidebar in a narrow window | Slides in from the left in .32s while the page dims in .25s |
| Waiting for the server | A blue stretch crosses a 5 px bar every 2.6s |

### 3.5 Icons

Each icon is defined once at the top of `prototype/index.html`: history, tag, plus, minus, chevron, chevron-small, arrow, tick, more, play, note, stop, skip, trash, pencil, back, focus-corners, sidebar, popout, sliders, done, sample-dots. Two more, back-to-tab and close, belong to the browser's strip on the pop-out. `sample-dots` is only for the sample card on the signed-out page.

**The stopwatch** (D-193) is drawn where it's used, 18 px in the sidebar and 26 px in the page's title, because its face changes. In a box of 18 by 18, with lines of 1.5 and round ends:

- Crown and side button: `M7.4 1.9h3.2M9 1.9v2.2M13.5 4.7l.9.9`. Case: a circle at 9, 10.4 with a radius of 5.9.
- Face: a filled circle at the same center with a radius of 3.75. What's left of the session stays filled. With `f` as the part that's left and `a = (1 - f) × 2π`, it's `M9 10.4 L(9 + 3.75 sin a) (10.4 - 3.75 cos a) A3.75 3.75 0 (1 if f > 0.5, else 0) 1 9 6.65 Z`. Over 0.999 it's the whole circle, under 0.004 nothing.
- Everything in it has one color: `--sun`, or `--brk` on a break.

**The app's icon** (D-199) is two ticks that make a W. It's one file, `public/favicon.svg`, for the browser's tab and for the sidebar, where it's 20 px, 9 px left of the name. It's the same in light and dark. In a box of 32 by 32, with lines of 3.3 and round ends and joins:

- Background: a square with a radius of 8 in `#f2b93b`.
- First tick: `M5.8 13.2L10.8 22.4L15.9 13` in `#b47f0c`. Second, over it: `M15.9 13L21 22.4L26.8 8.8` in `#2a1f05`.

These three colors are only in that file. The app itself stays blue: gold is for time, blue for what you press and what you've done.

### 3.6 Tooltips (D-180)

- Only four kinds: the grid's days, names that are cut short, the grid's arrows, and buttons with only an icon. Everything with words on it has none.
- With the mouse they wait 0.6 seconds and go when you press the button. With the keyboard they show at once. The grid's days don't wait. Esc closes them.
- An icon's tooltip has its key, unless shortcuts are off: "Distraction-free (D)", "Notes (N)", "Stop (S)", "Skip break (S)", "Add a tag (T)" (D-188, D-189, D-194). In an open row the empty tag says "Add a tag" without the key, because T is for the card. The trash can says "Delete this session" or "Delete this preset" (a session's is above it, in line with its right edge, D-198), the pencil "Change", and the arrow in the list of presets "Back".

---

## 4. Behavior

Open a screen with `design/prototype/index.html?screen=NAME`. Add `&theme=dark` for dark or `&speed=real` for a real clock. Screens with a running session open frozen at 16:24; press Space twice to run the clock. Every screen also works in a narrow window. The pictures at 390 are taken as a touchscreen. Two pictures have no screen of their own: `presets-pencil` has the pointer on a row of `presets`, and `bare-presets` is `ready` after pressing D and then E.

| Screen | Shows |
|---|---|
| `ready` | Focus, before a session |
| `presets`, `presets-many` | The list of presets, with three and with eight |
| `presets-edit` | One preset being changed |
| `focus`, `notes`, `notes-tucked` | Focus running: no note, note open, note tucked away |
| `break` | Session done, break ready |
| `stopped-early`, `stopped-late` | Just stopped: before 15 minutes, and after |
| `length-once`, `break-once` | Changing the length of one session, or one break |
| `bare`, `bare-notes` | Distraction-free, and with notes open |
| `history`, `history-note` | History, and with one note open |
| `history-earlier` | History, half a year back |
| `history-ahead` | A session dated after today, on top of the list |
| `session-edit` | A finished session open, with its tag list open |
| `first-visit`, `history-first` | Before the first session ever: Focus and History |
| `new-morning` | Nothing finished yet today |
| `not-loading` | Sessions can't be loaded. Try again works |
| `not-saving`, `not-saved-yet`, `not-restored`, `ended-by-itself` | The other lines that can show under the card |
| `other-tab`, `other-tab-stuck`, `old-tab`, `updating` | Another tab has the timer, it isn't answering, this tab is out of date, an update is waiting |
| `timer-tab-old`, `timer-tab-old-done` | The tab with the timer goes out of date: before and after something there needs saving |
| `tags-fixed`, `tags-not-loading` | The tag list while tags can't be read: with the tag's name known, and not known |
| `no-page` | A page that doesn't exist |
| `sidebar` | The sidebar open in a narrow window. Make the window narrower than 796 px |
| `tag` | A tag's page |
| `tag-morning` | A tag's page with a streak up to yesterday |
| `tag-new`, `tag-pick`, `tags-many` | Adding a tag in the sidebar, picking one on the card, 14 tags |
| `settings`, `settings-blocked`, `settings-no-notifications` | Settings, with notifications blocked, and in a browser without them |
| `settings-not-loading`, `settings-old-tab` | Settings that can't be read, and in a tab that needs reloading |
| `with-popout` | The pop-out floating over the app. Try both at once |
| `popout`, `popout-ready`, `popout-break` | The pop-out by itself: focus running, before a session, break ready |
| `popout-notes`, `popout-presets` | With notes open, and with presets open |
| `popout-tall` | Made taller |
| `welcome`, `waking-up`, `first-sign-in`, `full` | Phase 3, before you're in |
| `account`, `account-delete`, `privacy` | Phase 3, Settings with an account, deleting it, and Privacy |

### 4.1 Sidebar

- From the top: the app's icon and Wellspent (D-199), Focus with today's total (blank until you finish something), History, the tags with their time today (blank if none), then New tag and the Settings icon at the bottom.
- While a session or break is under way and you're on another page, Focus shows the clock instead of the total.
- **The stopwatch** beside Focus, here and in the page's title, shows the session (D-193). Its face is full before one. As it runs, a hand sweeps clockwise from the top and what's left stays filled. It waits while paused. On a break it's green, from the moment the break is offered, and empties the same way. In a tab that doesn't have the timer it's full and gold. Screen readers skip it, because the clock says the same.
- **The word Today** stays wherever it means the day: History's headings, the last bar, "Focus today to keep it going." The total in the page's header reads "1h 55m today". A session without a name still shows as "Focus" in lists.
- Pop-out and distraction-free are two icon buttons at the top right of every page, unless this tab doesn't have the timer. The pop-out icon also goes when the tab with the timer is out of date (4.15).
- Pressing the page you're on goes to its top. History and a tag's list also start over (D-183, D-186).
- For narrow windows, see 4.14.

### 4.2 The card

- Task name: a plain text field with the hint "What are you working on?", up to 120 characters. It can stay empty. The session is then saved without a name, and shows as "Focus".
- The name and the tag stay on the card for the next session, through a reload and overnight.
- Entering the name of an earlier task also brings back its last tag and its note. This happens when you finish typing (Enter, leaving the field, or Start), never letter by letter (D-147).
- Enter keeps the name and Esc puts the old one back, both with focus on the main button. If the session ends while you're typing, the rest of the card turns into the break, but the field stays until you leave it (D-174).
- A full name takes no more letters, and never loses its end. The same goes for tags, presets and notes (D-178, D-190).
- A name too long for the card ends in "..." until you click it.
- Under the name: the tag as a pill. With no tag it's only the tag symbol in a small gray pill (D-194). It doesn't show on a break.
- One dot per session in the round: filled with a check when done, blue outline for the current one, grey for the rest. Beside them "Session 2 of 4", or "2 of 4 done" on a break.
- **After that, the preset's name** (D-195), so it sits with the sessions it sets and not beside the tag. Longer than 150 px, it's cut short. It fades out once a session starts and then takes no room, so nothing else in the row moves. It doesn't show on a break.
- The main button reads Start focus, Pause, Resume, Start break, Pause, Resume. It always has words.
- **The buttons beside it are symbols** (D-194): the note, then a square for Stop during focus, or a triangle with a line for Skip break during a break. Their names for screen readers are the words: "Notes" or "Notes, has a note", "Stop", "Skip break", "Add a tag". The note is blue when there's a note.
- **Stop before 15 minutes:** the timer goes back to a full session and nothing is saved. A message says "Sessions under 15 minutes aren't saved." with Undo, which brings the session back, paused where it was. The paused timer waits in memory only, so a reload or another tab taking over ends the chance to undo. So does an hour on pause (D-174).
- **Stop from 15 minutes on:** the session is saved with the time you really did, like 18m. It joins the list, fills a dot and offers the break. There's no message.
- On a break, the name turns into "Short break" or "Long break" in green with "Up next: Write landing page copy" under it. With no task name it says "Up next: session 3". The clock, bar and button are green.
- Nothing starts by itself. A finished session offers the break, and a finished break offers the next session.
- The long break comes after the last session of the round, and then the round starts over.
- Clicking the clock before a session, or before a break starts, opens "Just this once": the length in minutes for that one run, with the number selected. The limits show under it: 15 to 180 for focus, 1 to 30 for a short break, 5 to 60 for a long one. Enter or clicking away keeps it, and a number outside the limits is held to the nearest one.
- Before a session, the preset's name then reads "Just this once" until that session finishes or you pick a preset. It stays after a Stop under 15 minutes (D-177). Esc puts the old length back.
- After each step, keyboard focus goes to the main button (D-77), but never out of a field you're typing in, here or in the pop-out (D-120).
- While the clock is running, the sidebar, the page header and the Finished today list go quiet. Pointing at one or tabbing into it brings it back. Pausing brings everything back. Only on Focus, and the buttons at the top and lines about trouble don't fade (D-175).

### 4.3 Presets

A small list, the same kind as the tag list (D-195).

**The list**

- Click the preset's name, or press E, and it opens under the name. With no room there it opens above, like the tag list (D-186). It floats over the page, so nothing moves, and open notes stay open.
- The name, E, Esc or a press outside closes it. So does opening the notes or the tag list, starting a session, or going to another page.
- Each row: a tick on the one in use, its name, and its sessions, like "4 × 25 min". Read out as it's written, so the spoken name has the words on screen.
- Clicking a row uses that preset and closes the list. The clock and the dots follow, and focus goes to the main button, so Space starts (D-177). While "Just this once" is set, no row has a tick, and picking any row ends it.
- With the pointer or keyboard focus on a row, a pencil takes the place of its numbers. Without a mouse (`hover: none`) both show. The pencil changes that preset without putting it in use.
- "New preset" is last, under a line. At 12 presets it goes, here and in distraction-free.
- With more than five rows it shows five and a half and scrolls: 220 px, or 242 on a touchscreen. It opens scrolled to the one in use.
- **Keys.** It opens with focus on the preset in use. Up, Down, Home and End move, and stop at the ends. Enter or Space picks. Tab goes to the row's pencil.
- **Order.** Drag a row up or down. It stays inside the list, which scrolls when you hold the row at its edge. Letting go picks nothing and leaves the list open, with focus on that row. From the keyboard, Alt with Up or Down moves the row. On a touchscreen, press and hold, then drag (D-177, not in the prototype).

**Changing one**

- The pencil turns the list into that one preset, in the same box: an arrow back, its name, four rows with minus and plus, a strip, and a trash can.
- Changes count right away, with no Save or Cancel. If it's the preset in use, the clock and the dots change with it. If not, the card stays as it is.
- Names have up to 24 characters, and no two are the same, ignoring capitals. An emptied name goes back to the old one. So does a taken one, with the message "You already have a preset called Short."
- Four numbers, in this order: Focus 15 to 180 minutes, Short break 1 to 30, Sessions 2 to 8, Long break 5 to 60. New presets start at 25, 5, 4 and 15.
- Minus and plus move minutes to the next multiple of 5, or by 1 below 5. Up and Down arrows do the same. Typing takes any whole number, and one outside the limits is held to the nearest limit when you leave the field.
- The strip shows one full round to scale, blue for focus and green for breaks. Under it: "3h 20m with breaks". While you're in a number, that line shows its limits, like "15 to 180 minutes."
- **Back** returns to the list, with focus on that preset's row.
- **Esc** goes one step at a time: what you're typing goes back to what it was, then back to the list, then the list closes.
- **New preset** adds "New preset" (or "New preset 2"), puts it in use and opens it here with the cursor in its name. If you don't touch it, it goes away when you go back or close the list, and the preset you had is in use again.
- **The trash can** deletes it at once and returns to the list. "Deleted Short." has Undo. If it was in use, the first in the list takes over. Undo puts it back in the same place, and in use only if it was, and you haven't picked another or started a session since (D-177). The last preset has no trash can.

**While presets can't be read,** the list is one line: "Presets can't be changed right now." "Just this once" still works (D-177).

### 4.4 Notes

- The Notes button, or N, slides the paper out and puts the cursor in it. The hint is "Jot it down and get back to it".
- The cursor goes to the end of the text, every time. Esc goes to the main button, and a second Esc closes the paper (D-178).
- If there's a note, the edge of the paper peeks 7 px out from under the card and the button's icon turns blue.
- Plain text, up to 5,000 characters, saved as you type. "- " at the start of a line becomes a bullet, Enter carries on the list, and Enter on an empty bullet ends it.
- **One living note per task name.** Picking the task up again, on any day, starts with its latest note. Names are compared the way tag names are, ignoring capitals and spaces at the ends (`names.ts`).
- **Each finished session keeps its own copy** of the note as it is when the session ends, whether you changed it or not (D-196). The note stays on the card for the next one. With an empty note, the session has none. Neither has one that ends while you're still typing another name.
- Writing during the break goes to the session that just ended.
- Renaming a task that has no finished sessions yet takes its note along. Entering the name of another task switches to that task's note. Both happen when you finish typing the name. A change of name never replaces or drops a note. In a tab that can't read its sessions, the switch waits until the timer is in one that can (D-172).
- **No task name:** the session keeps its note like any other. Once the break is over, the next session without a name starts with an empty note, unless you're still typing in it: then once you leave it (D-178). After a session under 15 minutes, the note stays on the card (D-147, D-169).
- **Two notes for one task** are both kept: the earlier one first, then an empty line, then the new one. That can be over 5,000 characters. Then nothing can be added until it's shorter again (D-172, D-178).
- Editing a note in History changes that session's copy. If it's the task's newest session and the living note still matched it, the living note changes too.

### 4.5 Lists of sessions (Focus, History, tag pages)

- Newest first. Each row has a check, the task, its tag in quiet text, an icon if it has a note, the start time and the length. Tag pages leave out the tag. Long names wrap.
- **In a window up to 560 px wide,** a row has two lines: the check, the name and, at the right, the length; under the name the start time, the tag and the note icon, 8 px apart. In an open row the tag is the pill, in the same place (D-191), and the trash can is at the right end of the second line (D-198).
- Start times follow the device's format, like 1:40 PM or 13:40. The prototype leaves out AM and PM. A time is in the time zone the session started in. An hour or more reads `1h 30m` (D-175).
- Click a row to open it in place. It lifts, and its note slides out, or an empty "Add a note". The row's note icon goes meanwhile, because the note is right there (D-198). Only one row is open at a time.
- **Rename.** In an open row, the name is a text field. Enter or clicking away keeps the change, Esc drops it, and an emptied name goes back to the old one.
- **A row you're typing in stays** until you leave its field, also when it has to go: at midnight, or after a delete in another tab (D-179).
- **Retag.** In an open row, the tag is a pill with the same list as on the card. With no tag it's the symbol, as there (D-194). On a tag's page, picking another tag takes the session off that page and says "Moved to Reading." with Undo, or "Tag removed." (D-186).
- Both change only that session. If no other session has the old name and it isn't on the card, the task's living note moves to the new name.
- On Focus the list's heading is "Finished today".
- **Delete** is a trash can on the line of an open row, 12 px left of the start time (D-198). Up to 560 px wide it's at the right end of the second line, in line with the length. The time and the length don't move for it. For the first half second after the row opens it ignores the mouse and touch, so a double-click on a row only opens it (D-201). The paper below has only the note, and "Work on this again" at the right. It happens at once and says "Deleted Reply to emails." with Undo. Totals, bars, the grid, streaks and tags all follow. The dots on the card don't change.
- Deleting a task's last session deletes its living note too, unless that task is on the card. Undo brings back both.
- An open row also offers "Work on this again", which puts the task and that session's own tag on the card, goes to Focus, and opens its note if it has one. It's hidden for the task already on the card, while a session is under way, and in a tab that doesn't have the timer (D-172).
- At midnight, Finished today starts empty and the day's sessions move to Yesterday in History. A session that started before midnight goes there too, even if it ends after.
- A session you stopped, or that ended by itself, looks like any other.

### 4.6 History

- One sentence: "3h 10m this week, and 4 days in a row." Weeks start on Sunday. The streak shows from 2 days up. If there's nothing this week, it starts with "Nothing yet this week".
- Last 7 days as bars, scaled to the busiest day. Today is full blue and bold, other days lighter, empty days a thin line.
- In a window up to 560 px wide, a time above a bar takes two lines, "1h" over "40m" (D-182).
- **The grid** shows 26 weeks, one column per week, Sunday at the top, with a heading like "July to December 2026". Levels: none, up to 30 minutes, 31 to 60, 61 to 120, and over 120. Every square has a tooltip like "Dec 4, 50m" or "Dec 5, no sessions". Squares aren't buttons.
- The grid stays one Tab stop. Its arrow keys, its spoken days, and how a tooltip opens and closes all stay as they are now (D-126), over these 26 weeks.
- **The arrows** beside the heading move the grid by 26 weeks, and the list below starts at the end of that half year. The sentence and the bars stay on this week.
- An arrow's tooltip names where it goes, like "January to June 2026". At either end the arrow is grey, does nothing, and says "No earlier sessions" or "This is the latest". Screen readers hear the new heading.
- With less than half a year of sessions there are no arrows. Opening History always starts at the latest.
- **Under the grid:** "90h 50m in 226 sessions this year. 9 days is your longest streak." It counts the year the grid ends in, so further back it says "in 2025". The longest streak is always the longest ever. A year with nothing in it says "Nothing yet this year." or "Nothing in 2025." (D-182).
- Then every session, grouped as Today, Yesterday, then "Saturday, December 19", each with its total. Load about a month at a time as you scroll. The list goes on past the half year shown, to the first session ever. Under a half year with no sessions it starts with the next older one (D-182, D-183).

**A session dated after today** happens for a few hours after you fly west, or when the device's clock was wrong. It goes by its own date everywhere, like any other session (D-10, D-127), and nothing is added to explain it.

- **The list:** its day sits above Today, with its date as the heading, like "Tuesday, December 22", and its own total. It never says "Tomorrow", which would read like a plan. A tag's page does the same.
- **A day in another year** has the year in its heading, like "Friday, January 1, 2027". This goes for past years too.
- **A row** works as usual. Deleting it is how you get rid of one saved with a wrong clock.
- **The grid:** a day after today is blank unless it has a session. Then it gets a normal square, tooltip and keyboard stop. The grid still ends with this week, so a session dated next week gets its square when that week starts. Until then it's only in the list.
- **The bars** still end today, so they leave it out. The sentence counts it if its date is in this week, and the year's line if its date is in that year.
- **The streak:** one dated 1 or 2 days ahead counts as today, so there's no reminder (D-127).
- **Focus** leaves it out: the Finished today list, the total and the tags' times are only for today's date. When its date comes, it's under Today like the rest, and doesn't drop in.
- When you look at an earlier half year, it isn't in the list.

### 4.7 Tags

- New tag opens a field in the sidebar list. Enter adds the tag and opens its page, clicking away adds it and stays where you are, and an empty field adds nothing. Esc adds nothing either (D-186).
- Names have up to 24 characters. Adding one that already exists, ignoring capitals, goes to that tag instead.
- Tag page: the name is the title, and you can click it to rename. An emptied name goes back to the old one. So does a taken one, with the message "You already have a tag called Reading." "Start a session" goes to Focus with this tag set and the cursor in the task name; on a break it skips the break first (D-186). It's hidden while a session is under way, while tags can't be read, and in a tab that doesn't have the timer (D-172). In a window up to 560 px wide it has a row of its own (D-186). The ... menu has Rename and Delete tag.
- Under the title: "2h 5m this week, and 2 days in a row. 55h 25m in all." Without a streak of 2 days: "15m this week, 12h 5m in all." Then the 7 bars and this tag's sessions by day.
- **A tag's streak before today counts** reads the same: "25m this week, and 3 days in a row. 23h 20m in all." Today's empty bar shows that today isn't in it yet. If the day ends without a session, the streak goes from the sentence.
- **There's no "Focus today to keep it going." here.** You may already have focused today on something else, so it could be wrong, and a tag isn't something you need to use every day. Focus and History keep that reminder.
- With nothing this week: "Nothing yet this week, and 3 days in a row. 23h 20m in all." Without a streak of 2 days: "Nothing yet this week, 12h 5m in all."
- A tag you haven't used in the last 7 days says "2h 5m in all, last used October 14." and has no bars. The date has its year when it isn't this one (D-184). A new one says "Nothing here yet. Sessions you tag with Piano show up on this page."
- Deleting a tag keeps its sessions in History without a tag. Undo gives them the tag back. If you're still on Focus, where deleting takes you, it opens the tag's page again (D-186).
- Tags are listed A to Z, in the sidebar and on the card.
- Tags unused for a month (30 days) move under "Show 8 more". Using one brings it back, and the tag on the card never tucks away (D-186). A new tag doesn't tuck away before its first 30 days are over (D-169).
- On the card, the pill or T opens "Find or add a tag". It lists your tags with a check on the current one, then "No tag" if there is one to take off (D-186). Typing also finds the tucked ones, and offers to add what you typed if there's no such tag. Tags that start with what you typed come first, then the others, both A to Z (D-191). Enter takes the highlighted one: the first match, or what the arrow keys chose. With nothing typed and no arrow key pressed, it closes the list and changes nothing (D-186).
- With no room under the tag, the list opens above it (D-186). It starts 6 px left of the tag, on the card and in a row.
- With more than five rows it shows five and a half and scrolls, so you can see that there's more: 220 px, or 242 on a touchscreen (D-191).
- 30 tags at most. At 30, New tag goes away, and the list on the card says "You can have up to 30 tags."
- **While tags can't be read**, the tag on the card stays, and the list is one line: "Tags can't be changed right now." No search field and no tags. It opens and closes as usual, and works the same in a finished row.
- The tag keeps the name it was last read with. If its name was never read, it says "Tag". With no tag chosen it's the symbol, as always (D-194).
- In that case a tag's own page can't be renamed or deleted, and its options button goes.

### 4.8 Settings

In this order, all on one page:

- **Alerts.** Chime with a Play button and a switch. Notifications in one of four states:
  - On, with a tick: "Shown while you're in another window. Your browser can turn them off."
  - A Turn on button: "Tells you when a session ends while you're in another window."
  - Blocked: "Your browser is blocking these. Allow them from the icon beside the address."
  - Nothing on the right: "Not available in this browser."
- **Appearance.** Theme: Light, Dark or Auto, which follows the device.
- **Keyboard.** Shortcuts on or off, with the full list under it, Undo (Ctrl+Z or ⌘Z) included. The list goes quiet when they're off, all but Esc and Undo, which still work (D-187).
- **Your data.** "Saved in this browser", with "Clearing your browser's data erases it." under it and no buttons. There's no Import, and Export comes with accounts, when this section changes (4.16, D-168).

**While settings can't be read**, two switches can't be changed: Chime and Shortcuts. Everything else on the page works, because it doesn't depend on them: Play, Notifications and the theme.

- One quiet line under the title says so:

| When | Line | Button |
|---|---|---|
| Settings can't be read | "Some settings can't be changed right now." | Try again |
| This tab is out of date | "Some settings can't be changed until you reload this tab." | Reload tab |
| An older tab is holding up an update | "Some settings can't be changed until you close other Wellspent tabs." | None |
| The tab with the timer is out of date | The same line as Focus (4.15) | The same |

- **The two switches** show the last values read, or on if there are none. They turn into an outline: a 1.8 px ring and a 16 px knob, both in `outline`, with the knob on the same side as before. The shortcuts list under it stays as it was.
- A press does nothing. Tab still reaches them, and screen readers hear the line as the reason (D-116).
- Try again reads everything again, like on Focus. It says "Loading your settings" while it tries. When it works, the line goes and the switches are back.
- When the page first opens, nothing of this shows for half a second, so it doesn't flash.
- If settings can be read but not saved, there's no line. The switch goes back and the message is the one in 4.11.

### 4.9 Distraction-free

- D or the corner icon, from any page. The same again brings everything back.
- Only the task name, clock, bar, dots and buttons. Notes open below the buttons. The buttons are the card's, symbols included (D-194).
- With the clock running and the mouse still for 3 seconds, the buttons fade out. Moving the mouse or tabbing brings them back.
- On a touchscreen they fade too. A tap on a faded button only brings them back, and presses nothing (D-188).
- No line about trouble shows here. Messages at the bottom do, and Undo stays here (D-188).
- E opens a small menu: the same rows as in 4.3, pencils included, then "Just this once" and New preset. A pencil or New preset leaves distraction-free and opens that preset under the card, as Edit did before. A long menu stays under the bar and scrolls inside, 16 px from the bottom of the window (D-188, D-195).

### 4.10 Keys

| Key | Does |
|---|---|
| Space | Start or pause |
| S | Stop, or skip the break |
| E | Open or close the list of presets, only before a session |
| T | Pick a tag, except on a break |
| N | Open or close notes |
| D | Distraction-free on or off |
| Esc | Closes what's on top, one thing at a time: a menu, the field you're in, the sidebar in a narrow window, the open row, notes or presets (4.3), then distraction-free |
| Ctrl+Z or Cmd+Z | Undo, until your next change (4.11). In a text field it undoes your typing |

- Off while you're typing in a field, with Ctrl, Alt or Cmd held, and when turned off in Settings. Esc and undo work even when they're turned off. Space on a focused button presses that button.
- Space, S and D work on every page and stay there. From another page, E, T and N go to Focus first. N always opens the notes then, also when they were open already (D-190). T does nothing in distraction-free.
- While the tag list or the menu on a tag's page is open, no key reaches the timer. Esc closes it, and Ctrl+Z still works (D-190).

### 4.11 Messages at the bottom

- **With Undo**, after: deleting a session, tag or preset, stopping before 15 minutes, or moving a session off a tag's page.
- **Without Undo**, after: a name that's taken, or Export (phase 3): "Saved a copy to your downloads."
- **When a change can't be saved:** it goes back to what it was, and the message says "Couldn't save that. Try again." In a text field, what you typed stays. (Not in the prototype.) Presets, and the name, tag and note on the card, don't go back. They wait with the timer, and the line under the card says so (D-177, D-178).
- Bottom center for 7 seconds. With Undo, the countdown pauses while the pointer or keyboard focus is on the message, and Ctrl+Z keeps working after it has gone, until your next change (D-152). The words read like "Deleted Piano. Its sessions stay in History." Screen readers hear it, and hear it again when the same message repeats (D-109).
- Undo puts back only that one thing, and leaves you on the page you're on, but for a deleted tag (4.7, D-190). Anything changed since then stays. After a stop, it does nothing once a new session has started.
- One at a time: a new message replaces it, and adding a preset or tag clears it.

### 4.12 Pop-out window

- The icon at the top right of any page opens it, and closes it again. The icon has its box while it's open (D-197).
- Esc closes the notes or the names. Browsers don't count it for resizing, so the window can shrink only at the next click or key in it. Until then the card stays small at the top (D-189).
- It's the same session as the main window. Anything you do in one shows in the other right away, including the task name and the text of a note.
- What's open is separate. Notes can be open in the pop-out and closed in the main window.
- Before a session, the preset's name sits beside the dots. Clicking it slides the presets out from under the card, with the same rows as in 4.3: a tick, the name and "4 × 25 min", five and a half of them before it scrolls. Picking one uses it and closes them. There are no pencils and no New preset here. Changing one stays in the main window (D-195).
- The note icon slides the note out and puts the cursor in it. It's blue when there's a note. That's the only sign here, and it's an accepted exception to the color rule (D-157).
- The buttons are the card's, with the same symbols (D-194).
- It opens at its own size, in the browser's usual place, every time (D-122).
- The window grows to fit what slides out, then shrinks back. What slides out takes up to 251 px, 10 lines of a note, and the rest scrolls under the card (D-189). Always go back to the size it had before anything was open, not by an amount, or it creeps a little each time (D-121). Browsers only allow a pop-out to be resized right after a click or a key press in it, so don't resize it at any other time, like when a session ends.
- Dragged taller than 245 px, it turns into the distraction-free layout: the name, a big clock, dots and buttons, all centered. Opening notes or presets brings the small layout back while they're open.
- Dragged smaller, it drops the least useful things first. Under 340 px wide the preset's name goes, and so do the dots if there are more than 5. Under 300 px all the dots go. Under 100 px tall the second row goes, which leaves the name, clock and bar. In a low window the clock gets smaller, so nothing is cut off (D-189).
- Space, S, E and N work in the pop-out and act on the pop-out.
- Stopping before 15 minutes shows "Not saved" and Undo where the dots were, for 7 seconds, held and outlasted as in 4.11. Under 300 px wide only Undo shows. The main window has its usual message too, and stays on its page (D-189). Every other message shows in the main window.
- While it's open, no notification shows when a session ends. The chime still plays (D-120).
- It closes when another tab takes the timer.
- The strip with the address on top is the browser's. It can't be restyled or removed in the web app.
- Leave the icon out where the browser has no pop-out windows, and in a tab that doesn't have the timer. Chrome and Edge have them from version 116 and Firefox from 151. Safari doesn't (https://developer.chrome.com/docs/web-platform/document-picture-in-picture).

### 4.13 Empty days and trouble

One quiet line, in the same place each time: under the card on Focus, under the title on History and tag pages.

| When | Focus | History |
|---|---|---|
| Nothing finished, ever | "Finished sessions show up here." | "Sessions of 15 minutes or more show up here." |
| Nothing finished yet today, with a streak of 2 days or more | "3 days in a row. Focus today to keep it going." | The same reminder, after its first sentence |
| Nothing finished yet today, no streak | Only the card | As usual |
| Loading takes more than half a second | "Loading your sessions" | The same |
| Sessions can't be loaded | "Your sessions can't be loaded right now." and Try again | The same |
| The tab with the timer is out of date | See 4.15 | The same line as Focus |
| Nothing can be saved on this device | "Your sessions aren't being saved right now." and Try again | The same |
| The last session couldn't be saved | "Your last session isn't saved yet. Keep this tab open." and Try again | The same |
| The saved timer couldn't be read | "Couldn't restore your last timer." | Nothing |
| A session ended after an hour on pause | "Your session ended after an hour on pause. 18 minutes are saved." | Nothing |

- After an hour on pause with less than 15 minutes done: "Your session ended after an hour on pause. It was under 15 minutes, so it isn't saved." (Words only, not drawn.)
- The last two rows go away at the next Start. The ones with Try again say "Saving" or "Loading your sessions" while they try.
- Only one line shows at a time. If two apply, trouble wins over the streak reminder. Among those about trouble it's the first of: out of date, the last session isn't saved, nothing can be saved, sessions can't be loaded, the timer couldn't be restored, an hour on pause (D-176).
- A session that isn't saved yet isn't in the list or the total until it is. The `not-saved-yet` picture shows it in both (D-176).
- The card waits until the saved timer has been read (D-88). It's normally too quick to notice.
- The streak reminder goes away when a session dated today is saved, not while one is running (D-137).
- Until something is finished, Focus has no Finished today heading and no total, in the header or the sidebar.
- Someone new has no tags, so the sidebar shows only Focus, History, New tag and Settings.
- The timer works in every one of these. Sessions finished while the rest can't be loaded or saved are kept, and join them once that works again.
- While sessions can't be loaded, the sidebar leaves out the tags and New tag. In a tab that went out of date it keeps the tags it last read, without their times.

### 4.14 Narrow windows

- Under 796 px wide, the sidebar tucks away. A button at the top left slides it over the page.
- Opening it moves focus to the page you're on, and nothing behind it can be clicked or focused. Esc or a click beside it closes it and puts focus back on the button. Picking a page or a tag closes it too.
- While a session or break is under way and you're on another page, its time sits beside the button. Clicking the time goes to Focus.
- Widening the window past 796 px brings the sidebar back as usual.
- At phone widths, the clock drops under the task name. Up to 560 px, lists have two lines for each session (4.5, D-191). The note, Stop or Skip break, and the main button fit on one line from 320 px, now that the first two are symbols (D-194). In that width the preset's name has a line of its own.
- Nothing scrolls sideways, down to 320 px.
- This is for small windows. The phone app gets its own design later.

### 4.15 Other tabs

One tab has the timer. In any other, this takes the timer's place on the card:

| When | The card says | Button |
|---|---|---|
| Another tab has the timer | "Wellspent is open in another tab", "The timer is in that tab." | Use here, then "Moving it here" |
| That tab doesn't answer | "The other tab isn't answering", "Close it to use the timer here." | None |
| This tab is out of date | "Wellspent was updated in another tab", "Reload this tab to use the timer here." | Reload tab |
| An older tab is holding up an update | "Close other Wellspent tabs to finish updating", "This one carries on by itself once they're closed." | None |

- In the first two, the rest of the page works as usual, and nothing goes quiet when the other tab's clock runs.
- In the last two, sessions can't be read. Focus hides its list, and History says "Reload this tab to see your sessions." or "Close other Wellspent tabs to see your sessions." For Settings, see 4.8.
- The pop-out and distraction-free icons are hidden, and the keys do nothing.
- How tabs hand over the timer doesn't change (D-81, D-88, D-89, D-95).

**When the tab with the timer goes out of date**, it keeps the timer and the card stays as it is. One line shows under the card, and under the title on History, tag pages and Settings:

| When | Line | Button |
|---|---|---|
| Nothing here is waiting to be saved | "Wellspent was updated. Reload this tab and your timer carries on." | Reload tab |
| Something here couldn't be saved: a start, pause, stop or finished session, or a change to a name, note or preset | "This tab can't save your time. Press Use here in a new one." | Open a new tab |

- **Reload tab** loses nothing, because everything is saved up to that point. If another tab was waiting, it takes the timer, and this one offers Use here.
- **Open a new tab** opens Wellspent in a new tab, which offers Use here. That moves the timer and everything unsaved (D-89). This tab then says "Reload this tab to use the timer here."
- While the second line shows, closing or reloading this tab asks first, with the browser's own message.
- The line doesn't fade while the clock runs.
- Focus hides its total and its list, except for sessions finished in this tab since. The pop-out closes and its icon goes. Distraction-free and all the keys still work.

### 4.16 Accounts, for phase 3

Drawn now so phase 3 has something to build from. Not part of the redesign's slices.

- **Signed out.** No sidebar. "Time well spent", one sentence, a sample card, Create an account, Sign in, and Privacy at the bottom. Both buttons go to Microsoft's sign-in page. That page can have your logo, background and text (https://learn.microsoft.com/en-us/entra/external-id/customers/how-to-customize-branding-customers), but it won't look like the rest of the app.
- **Waking up.** "Waking up the server" shows only when there's nothing on the device to show yet. Otherwise open the app right away and sync behind it.
- **First sign-in on a device with sessions** (D-142). "Add this device's 412 sessions to your account?" with Add to my account and Delete from this device. Deleting asks once more: "Delete these 412 sessions for good?", "There's no other copy." While adding, a bar fills and counts "124 of 412".
- **Full.** "Wellspent is full right now" with Sign out. Signing out here must not clear the device, because its sessions were never added to an account.
- **Settings.** Account shows the email, Change email and Sign out, which syncs what's left and then clears the device (D-18). Your data shows "Synced", Export a copy, Privacy and Delete account.
- **Export a copy** downloads both files from D-21, the CSV and the JSON.
- **Delete account** slides out like a note. You type "delete", then enter the emailed code. After that the signed-out page says "Your account and everything in it are deleted."
- **Export, Change email and Delete account need the emailed code** (D-05). Each goes to Microsoft's page and comes back to Settings.
- **Privacy** is a draft. Check its words against spec 8.1 and 8.2, and against D-167 (it has to say that names and notes are stored as you type them), before anyone signs up.

These are words only, not drawn:

| When | Where | Words |
|---|---|---|
| Offline, or something hasn't synced | In place of "Synced" | "3 sessions waiting", "They sync by themselves once you're online." |
| Signing out before everything has synced | Slides out under the Account row | "3 sessions haven't synced yet. Get back online to keep them, or sign out and lose them." with Sign out anyway. It also covers edits, notes, tags and presets that haven't synced (D-18) |
| The sign-in ran out | The line under the card | "Sign in again to keep syncing." with Sign in. The timer keeps working |

### 4.17 Addresses and tab titles

| Page | Address | Browser tab, with no timer running |
|---|---|---|
| Focus | `/` | Focus · Wellspent |
| History | `/history` | History · Wellspent |
| A tag | `/tag/ID` | Reading · Wellspent |
| Settings | `/settings` | Settings · Wellspent |
| Privacy | `/privacy` | Privacy · Wellspent |

- `/stats` goes to `/history`, and `/tags` goes to `/`, so old bookmarks work. A tag's address uses its ID, so renaming it doesn't break one.
- While the timer runs or is paused, the title stays as it is now (D-68): `24:13 · Focus`.
- Any other address, or a deleted tag's, says "Nothing here", "This page doesn't exist. It might be a tag you deleted." with Go to Focus.

---

## 5. Data

**This comes first, before anything looks different.** It changes saved data, so it needs database version 6 and saved timer format 4 (D-85, D-87, D-95).

| Thing | Change |
|---|---|
| Session | **New:** task name, note, deleted flag, and when any of its name, tag, note or deletion last changed. Everything else stays as it was saved, including how it ended |
| Living note | **New store:** the text and when it changed, one per task name, keyed by the name as `names.ts` compares it |
| Preset | **New:** its place in the order. A moved preset gets a number between its new neighbors, so only that one changes. At most 12 |
| Timer in progress | Format 4 adds the task name. Read a version 3 timer as one with no name |
| Tag | Nothing. "Last used" comes from sessions |
| Theme | Auto means no saved choice, which already follows the device (D-53) |

- **Old sessions** have none of the new fields and must still pass the checks (D-127). They show as "Focus", with their tag.
- **Checks:** task names up to 120 characters and notes up to 5,000, in the browser, in a handover between tabs and in the API (D-89, D-139).
- **Deleting** marks a session, tag or preset as deleted. It's hidden, counts nowhere, and Undo clears the mark.
- **Other tabs:** editing, deleting or undoing sends the same `session_saved` message as saving, so every tab reads again (D-135).
- **Sync:** the most recent change wins, by the server's time, for each session's changeable part and each living note. Uploading a session a second time must not undo an edit or bring back a deleted one.
- **Export** (phase 3) includes names and notes. In the CSV, put a `'` before a name or note that starts with `=`, `+`, `-` or `@`, so a spreadsheet doesn't run it as a formula.
- **Task names and notes never go in** logs, error reports, console warnings or notifications.
- **Renaming the app changes words on screen only.** Keep the database name `logbook`, the storage keys, the lock and channel names, and the repo. A new database name would leave everyone's sessions behind.

---

## 6. What's left

### 6.1 Old decisions

Part 2 of `decisions-log-additions.md` says which are replaced, which change, and which are kept but easy to break by accident.

### 6.2 The owner's answers, December 22, 2026

1. **The name (D-146):** Wellspent. The iPhone app with the same name is about screen time, and this one is about tracking focus time. Only the words on screen change.
2. **Names and notes in the cloud (D-167):** stored like everything else for now, and the privacy page says so. Looked at again at the start of phase 4, before the app is public.
3. **Changing finished sessions (D-148):** fine. A name, tag or note can change and a session can be deleted. Its time can't change.
4. **Import and Export (D-168):** no Import at all, and Export waits for phase 3. R9 builds neither.
5. **Three problems found when checking the design:**
   - Notes could get lost around the task name: fixed (4.4, D-147).
   - Undo couldn't be held: fixed (4.11, D-152).
   - In the pop-out, only color shows there's a note: kept as designed (4.12, D-157).
6. **Small rules the design left open (D-169):** approved.

### 6.3 Later, each with its own design

None of these hold up the slices.

- The app's icon in the formats a phone, the desktop apps and the sign-in page need (D-199)
- The Windows and Mac apps, and a phone app

### 6.4 Still to be drawn

The spec has these and the design doesn't. Don't make them up: each gets designed before the slice that needs it.

| What | Before |
|---|---|
| Change email: entering and confirming the new address | Phase 3 |

---

## 7. Slices

Each slice is one pull request into `main`, like the ones before it (D-45), and leaves the app working. It will look half old and half new for a while. That's fine, because it isn't live until phase 4. R3 and R7 are the biggest; split them the way slice 14 was split if they feel too large.

| Slice | Build | Read | Match these screens | Done when |
|---|---|---|---|---|
| **R1 Data** | Everything in section 5 except sync | 5, 4.4 | | Old sessions and a running version 3 timer still load, and the new fields survive a reload. Nothing looks different yet |
| **R2 Shell** | New colors and type, the 640 px column, the new sidebar and page names, addresses, touch sizes, narrow windows. Old pages sit inside it. Until R8, a tag opens the old Stats page filtered to it | 3, 4.1, 4.14, 4.17 | `ready`, `sidebar`, `no-page` | Every old feature still works in the new frame at any width, and the contrast test passes |
| **R3 Today** | The card, focus and break, Stop, the Finished list, going quiet, empty days. The footer goes | 4.2, 4.5, 4.11, 4.13 | `ready`, `focus`, `break`, `stopped-early`, `stopped-late`, `first-visit`, `new-morning` | A full round runs from the card, long break included, starting from an empty app |
| **R4 Tabs and trouble** | The card without a timer, the tab with the timer going out of date, tags that can't be read, and every line in 4.13 | 4.7, 4.13, 4.15 | `other-tab`, `other-tab-stuck`, `old-tab`, `updating`, `timer-tab-old`, `timer-tab-old-done`, `tags-fixed`, `tags-not-loading`, `not-loading`, `not-saving`, `not-saved-yet`, `not-restored`, `ended-by-itself` | The old tests for tabs, saving and restoring pass with the new words |
| **R5 Presets** | The panel, renaming, limits, reordering, Undo, "Just this once" | 4.2, 4.3, 4.11 | `presets`, `presets-many`, `length-once`, `break-once` | The old buttons, dialog and time popover are gone |
| **R6 Notes** | Notes under the card and under finished rows. Renaming and deleting a finished session | 4.4, 4.5 | `notes`, `notes-tucked`, `session-edit` | Every rule in 4.4 and 4.5 has a test |
| **R7 History** | Replaces Stats: the sentence, bars, grid with arrows, the year's total and the list | 4.5, 4.6, 4.13 | `history`, `history-note`, `history-earlier`, `history-ahead`, `history-first` | The numbers match the old Stats page for the same sessions |
| **R8 Tags** | Tag pages, the picker on the card and in open rows, tucked tags. The Tags page goes | 4.5, 4.7, 4.11 | `tag`, `tag-morning`, `tag-new`, `tag-pick`, `tags-many`, `session-edit` | Add, rename, delete and undo all work without a Tags page |
| **R9 Settings** | The new page and the Auto theme. No Import or Export (D-168) | 4.8 | `settings`, `settings-blocked`, `settings-no-notifications`, `settings-not-loading`, `settings-old-tab` | The theme button and Settings menu item are gone |
| **R10 Distraction-free** | The bare timer and the way in and out | 4.9, 3.4 | `bare`, `bare-notes` | Works from every page, and with reduced motion |
| **R11 Pop-out** | The card on its own, its notes and presets, resizing | 4.12, 3.3, 3.4 | `with-popout` and every `popout` screen | Both windows stay in step, and the old pop-out is gone |
| **R12 Last pass** | Keys, screen readers, reduced motion, more contrast, old code removed | 4.10, all | All but the account screens | The spec, the app and this file agree (D-190) |

**After R12** (December 28). Three small pull requests, in this order:

| Slice | Build | Read | Match these screens | Done when |
|---|---|---|---|---|
| **R13 Focus** | The new name and words, and the stopwatch | 3.5, 4.1, 4.5, 4.17, D-193 | `ready`, `focus`, `break`, `history`, `other-tab` | No page, button or title says Today, and the days still do |
| **R14 Symbols** | Notes, Stop, Skip break, the empty tag and the trash cans, in the app, distraction-free and the pop-out | 3.3, 3.5, 3.6, 4.2, 4.5, D-194 | `focus`, `break`, `first-visit`, `session-edit`, `bare`, `popout`, `popout-break` | Each has its name for screen readers and its tooltip with the key |
| **R15 Presets** | The preset's name beside the dots, the list, changing one, order, the menu in distraction-free, the pop-out's rows | 4.2, 4.3, 4.9, 4.12, D-195 | `presets`, `presets-pencil`, `presets-edit`, `presets-many`, `bare-presets`, `popout-presets` | The old panel is gone, and every rule in 4.3 has a test |

**After R15** (January 2, 2027). Two more, in this order:

| Slice | Build | Read | Match these screens | Done when |
|---|---|---|---|---|
| **R16 Pointing, trash can, icon** | The stronger symbol and its box, the text cursor, the trash can on the session's line, the app's icon | 3.1, 3.3 to 3.6, 4.1, 4.5, 4.12, D-197 to D-199, D-201 | The text, not the pictures | No symbol has a box unless something is open, and nothing in a row moves when it opens |
| **R17 Notes** | A copy of the note with every session | 4.4, D-196 | | Four sessions in a row with one note have four copies |

Then the README (D-192), and the redesign is done.

The account screens (4.16) go into phase 3's own slices, next to the sign-in and sync work.

Then start phase 3.

---

## 8. Prompts

### 8.1 First, protect the design

Add this to the project's instructions, and to `CLAUDE.md` in the repo. Then every chat and every Claude Code session starts with it.

```
The redesign in wellspent-design-handoff.md (design/ in the repo) is settled. For anything on screen, and how it behaves, it wins over the spec, the decisions log and the current app. Don't blend old and new, and don't bring back anything it leaves out.

The spec still decides what you can't see: how time is kept, which sessions count, streaks, saving, accessibility and tests.

If neither covers something, ask me. Don't fill the gap yourself.
```

### 8.2 The planning chat

Done on December 22, 2026: the log, the spec (1.51) and progress match this design. Kept for the record:

```
We're redesigning the app before starting phase 3. The new design is in wellspent-design-handoff.md, and it's settled. Don't reopen it or suggest going back to the old way. Your job is to bring our documents in line with it.

Read that file and decisions-log-additions.md first, then the spec, the decisions log and progress. Don't write any code or slice prompts in this chat.

1. Check decisions-log-additions.md against the decisions log. Tell me about any old decision it misses or gets wrong. The design wins each time. Stop and ask me only if following it would lose data, break one of our accessibility rules, or isn't possible in a browser.
2. List anything the spec lets a person see or do that the design doesn't show at all. Don't design it. I'll get it designed first.
3. Ask me the questions in section 6.2, one at a time.
4. Then give me:
   - the new log entries with my answers in them, and the "Superseded by" and "Changed by" lines for the older decisions
   - the spec sections that change, rewritten in full, with the old rules taken out so nothing contradicts the design
   - an updated progress file with the slices from section 7 ahead of phase 3, and the account screens added to phase 3's slices

Keep everything in the format we already use.
```

### 8.3 Each slice

Start a new chat in the project for every slice:

```
We're on slice R2 of the redesign. Read section 7 of wellspent-design-handoff.md for the scope and the sections it points to, then the spec and progress. Use slice-16-prompt for our format.

If the spec disagrees with the design about anything on screen, follow the design and tell me which line of the spec to fix. If neither covers something, ask me first.

Then write the Claude Code prompt for this slice. Include:
- what to build, and what to leave alone
- which screens in design/prototype to open and which pictures in design/screens to match, in light and dark
- the rules that apply, written as checks
- which tests to add, and which old tests are expected to change
- these lines: "design/prototype shows the look and behavior. Match it, but don't copy its code, and don't read runtime.js. If something isn't covered there or in this prompt, stop and ask instead of deciding."
```

### 8.4 After each slice

Put the app and the prototype side by side on the same screen, in light and dark. Fix what's off in the same Claude Code session, while it still has the context. Then update progress and start the next chat.
