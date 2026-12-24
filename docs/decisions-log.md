# Decisions Log

Format: what we chose, why, alternatives considered. Numbers match references in spec.md. A copy lives in the repo as `docs/decisions-log.md`.

---

## 2026-12-07 — Interview stage

### D-01 Claude Code implements; I own architecture and ops decisions
- **Why:** The portfolio goal is cloud/IAM/ops skills, not coding. I need to explain every infrastructure and identity decision.
- **Alternatives:** Writing the code myself (slower, wrong focus for the target roles).

### D-02 Design mockups before phase 1
- **Why:** Settle the look and layout before building the timer, so phase 1 builds the right UI.
- **Alternatives:** Design as we build (risk of rework).

### D-03 Open sign-ups with guardrails (email verification + account cap in the API)
- **Why:** A real customer identity (CIAM) setup is a stronger portfolio story than invite-only. Guardrails protect the free Azure SQL allowance from bot sign-ups, which could pause the database and take the app offline.
- **Alternatives:** Invite-only (looks like a personal tool); fully open (abuse risk); cap enforced in External ID via a custom authentication extension (more work, on later list).

### D-04 Email + password as the only sign-in method at launch
- **Why:** Simplest to build and test; free within External ID's 50,000 monthly active user free tier.
- **Alternatives:** Email one-time code (passwordless, but then email can't be the MFA second factor); Microsoft/Google sign-in (later list); Apple sign-in (needs $99/yr developer account, later list).

### D-05 Step-up MFA for sensitive actions only (Conditional Access authentication context)
- **Why:** Focus history is low-sensitivity, so MFA at every sign-in adds friction for little benefit. Destructive or data-revealing actions (delete account, export, change email) get an email one-time code. Matches controls to data sensitivity, and goes beyond the workforce Conditional Access I already do at work. The API enforces the claim; the front end is never trusted.
- **Alternatives:** No MFA (weakest); MFA for every sign-in via one CA policy (simpler, more friction); SMS second factor (paid add-on).
- **Known limitation:** Email-code MFA doesn't protect against a compromised email account, since password reset and the code both go to the same inbox.

### D-06 Account cap starts at 100
- **Why:** Small enough to protect free tiers, easy to raise with a config change.
- **Alternatives:** Lower/higher fixed caps; no cap.

### D-07 A session counts only if focused time ≥ 15 minutes (pauses excluded, summed across resumes); shorter sessions are not saved; breaks are not stored
- **Why:** One clear threshold for stats, heat map and streaks. Not storing short sessions or breaks keeps data minimal.
- **Alternatives:** 5-minute threshold for stats + 15 for streaks (two numbers to explain); count only completed timers.

### D-08 No manual adding, editing or deleting of sessions in v1 (append-only)
- **Why:** Keeps data trustworthy and makes sync much simpler: devices can never disagree about a session.
- **Alternatives:** Allow manual entry/edits with guardrails (later list).
- **Changed by D-148 (redesign):** a session's name, tag and note can change, and it can be deleted. Its times can't change, and there's still no adding by hand.

### D-09 Optional tags, one per session, stats filterable by tag
- **Why:** Cheap to add now, awkward to add later (old sessions would have no tag). Mirrors TickTick linking focus to tasks.
- **Alternatives:** No tags; multiple tags per session.
- **Extended by D-100 to D-104 (slice 9 planning):** the chosen tag carries over to the next focus session (D-100); sessions are never rewritten, so a deleted tag's sessions keep its ID and read as no tag (D-102).
- **Clarified (slice 9b, 2026-12-12):** the tag can be changed during a session, and the session keeps the tag chosen when it ends, so all of its focused time counts toward that tag (20 minutes on one tag and 5 on another all count toward the second). Kept on purpose: changing it during a session is how a wrong carried-over tag (D-100) gets fixed, since sessions can't be edited later (D-08), and switching work halfway through a 25–50 minute session is rare; the honest fix for that is Stop and a new session. Only stats by tag (phase 2) are affected: totals, streaks and the heat map ignore tags, and a session is saved and synced once, with one tag ID. Alternatives: allow changes only in the first few minutes of focus (fixes a wrong kept tag and limits misattributed time, but one more rule, and the pill would grey out mid-session); split the time between tags by running stretch (most accurate, but a session would no longer have one tag, which complicates stats, the tag filter, sync and the 15-minute rule).
- **Changed by D-148 (redesign):** the tag can also be changed after the session.

### D-10 A session's day is the device's local date at session start; timestamps stored in UTC alongside time zone and offset
- **Why:** History never shifts when traveling or changing time zones; daylight saving days don't cause problems.
- **Alternatives:** One home time zone in the profile (history shifts if it changes).

### D-11 A session crossing midnight counts toward the day it started
- **Why:** Simple and predictable; sessions are capped at 180 minutes so distortion is small.
- **Alternatives:** Split minutes across both days (more accurate, more complex).

### D-12 Streak day = at least one counted session that day
- **Why:** Simple; "I showed up and did real work." No goal history table needed.
- **Alternatives:** Configurable daily focus goal (needs goal-change history so past days aren't re-judged).
- **Extended by D-125 and D-127 (phase 2 planning):** with the Stats tag filter on a tag, streak days count only that tag's sessions; a streak day dated after today counts as today.

### D-13 A paused session auto-ends after 60 minutes of pause
- **Why:** Covers real interruptions, prevents sessions spanning days (and rescuing broken streaks), and keeps sessions from lingering on offline devices.
- **Alternatives:** 30 minutes (stricter); auto-end at local midnight.

### D-14 Focus timer length must be 15–180 minutes
- **Why:** Every completed focus timer counts under D-07, so the app never "loses" a finished session. Also a simple validation rule to test.
- **Alternatives:** Completed timers always count regardless of length; leave short completed timers uncounted.

### D-15 Overlapping sessions across devices: keep both, count overlapping time once
- **Why:** Fits "store the facts, calculate the stats": no data lost, totals not inflated.
- **Alternatives:** Count both (inflated); block a second timer (can't be enforced offline).
- **Refined by D-127 (phase 2 planning):** overlap is merged only between sessions with the same local date, so time never moves to another day.

### D-16 Sync rules: idempotent session uploads (device-generated UUID); settings and tags use most-recent-change-wins per item, ordered by server time; deleted tags kept as tombstones
- **Why:** Retrying an upload is always safe. Server time avoids a device with a wrong clock always winning.
- **Alternatives:** Device timestamps (clock skew); ask the user to resolve conflicts (overkill for settings).
- **Changed by D-147, D-148 and D-151 (redesign):** also covers a session's name, tag, note and deletion, living notes, and the order of presets.

### D-17 Offline scope (v1): timer keeps working if the connection drops while the app is open
- **Why:** Nearly free; keeps phase 3 focused. Full offline loading (service worker) belongs with the PWA in phase 7.
- **Alternatives:** Service worker in phase 3.

### D-18 On sign-out: upload unsynced sessions, then clear all local data
- **Why:** Protects the next person on a shared computer without losing data.
- **Alternatives:** Leave local data (privacy risk); clear without uploading (data loss).
- **Changed by D-166 (redesign):** two exceptions. If something can't be uploaded, "Sign out anyway" lets you lose it on purpose; the warning covers unsynced edits to names, notes, tags, presets and settings, not only sessions. Signing out from the "full" page doesn't clear the device, because its sessions were never added to an account.

### D-19 Account deletion is immediate, with "export first" prompt; identity deleted via Graph with User.DeleteRestore.All
- **Why:** Step-up MFA already guards against accidental or malicious deletion, so a grace period adds a scheduled job for little benefit. User.DeleteRestore.All is the least privileged Graph application permission for deleting users. Letting Entra purge deleted users after 30 days avoids needing the broader User.ReadWrite.All permission for immediate purge.
- **Alternatives:** 30-day grace period; User.ReadWrite.All with immediate purge (more privilege than needed).
- **Changed by D-166 (redesign):** the screen is drawn. The export-first prompt is a line above the box where you type "delete".

### D-20 No automatic deletion of inactive accounts in v1
- **Why:** Avoids a scheduled job and an email service for now.
- **Alternatives:** Delete after 12 or 24 months (later list, with a warning email).
- **Risk:** Abandoned accounts slowly fill the 100-account cap; mitigation is raising the cap.

### D-21 Data export in both CSV (sessions) and JSON (everything)
- **Why:** CSV opens in Excel; JSON is complete and machine-readable.
- **Alternatives:** One format only.
- **Changed by D-147, D-166 and D-168 (redesign):** one button downloads both files, and both include task names and notes. In the CSV, a name or note that starts with `=`, `+`, `-` or `@` gets a `'` in front, so a spreadsheet doesn't run it as a formula. There's no Import.

### D-22 Data minimization: no name; email only in External ID; database stores only the anonymous Entra object ID; logs store no emails, tokens or IPs; privacy page explains it
- **Why:** A database leak would expose focus times with no way to tell whose they are. Less personal data = less risk and fewer obligations.
- **Alternatives:** Store email/name in the app database for convenience.
- **Changed by D-147 and D-167 (redesign):** the database now holds personal text, stored as typed for now, so a leak could show whose data it is. The rest still applies.

### D-23 Recruiters sign up like any other user (no shared demo account, no demo mode in v1)
- **Why:** Keeps v1 scope small. Shared demo credentials were rejected as an access-control anti-pattern. README will show screenshots of a populated account.
- **Alternatives:** In-browser demo mode with sample data (later list); shared demo account (rejected).

### D-24 Accept cold starts, show a "Waking up the server…" screen
- **Why:** Stays free. Scale to zero + database auto-pause trade first-request speed for cost.
- **Alternatives:** Keep one API instance always running (est. a few dollars/month, doesn't fix database pause).
- **Changed by D-166 (redesign):** the screen shows only when the device has nothing to show yet. Otherwise the app opens right away and syncs behind it.

### D-25 No anonymous use; an account is required
- **Why:** Avoids a merge step from anonymous local data into a new account.
- **Alternatives:** Local-only use without an account (later list).
- **Extended by D-142 (phase 3 planning):** phases 1 and 2 ran without accounts, so at the first sign-in on a device that already has saved sessions, Logbook asks once whether to add them to the account.

### D-26 Desktop: Windows first, macOS later
- **Why:** I use both; Windows first limits testing and signing work. A cross-platform wrapper builds both from one codebase, so macOS later is mostly testing plus Apple's ~$99/yr developer account.
- **Alternatives:** Both at once.

### D-27 Phone: iPhone, PWA first (phase 7)
- **Why:** Matches my device; PWA is free. Known limitation: background alarms are unreliable for iPhone web apps, which may push toward native.
- **Alternatives:** Native iPhone app from the start ($99/yr, Mac + Xcode).

### D-28 Watch: Apple Watch (phase 8, native)
- **Why:** Matches my device. Watches don't run web apps, so this is native (Swift) and needs the Apple Developer account, the same membership that covers Mac signing and iPhone.
- **Alternatives:** Skip the watch.

---

## 2026-12-08 — Design stage

### D-29 Design direction: A · Paper, with C's indigo accent and a neutral background
- **Superseded by D-145 and D-165** (layout, colors and type). Still true: our own design, borrowing the principles of Things 3 and not its assets.
- **Colors superseded by D-79** (blue accent, blue-grey background). **Dashed underline replaced by the hand cursor (D-80).** Layout, type and the rest of this decision still apply.
- **What:** Sidebar layout from direction A; accent indigo `#4B4FD1`; background changed from warm cream to neutral off-white `#F7F7F9` with cool greys; no helper text under the timer or the heat map (dashed underline, tooltip and the E shortcut show the time is editable); Today and Streak in the timer footer slightly larger, values in the accent color.
- **Why:** A was the calmest and closest to the Things 3 principles. The cool indigo looked muddy against A's warm greys, so the neutrals were cooled to match.
- **Alternatives:** B · Night (dark, immersive); C · Ledger (stats beside the timer); keep A's warm background or coral accent.

### D-30 Timer defaults and break editing
- **What:** Classic preset by default: 25 min focus / 5 min short break / 15 min long break after 4 sessions. Breaks start manually. Each preset's lengths are edited in a small preset editor (pencil on the selected preset). Before a session or break starts, its time can be changed inline for that one run.
- **Why:** A familiar default that still lets people set a 10-minute break, without adding a cluttered settings page.
- **Alternatives:** Simple focus/break pairs with no long breaks; auto-starting breaks; editing lengths in a settings page.
- **Changed by D-150 (redesign):** lengths are edited in the panel under the card. The defaults and manual breaks stay.

### D-31 Weeks start on Sunday
- **Why:** My preference. Affects "this week" totals and heat map rows.
- **Alternatives:** Monday; a user setting.

### D-32 Progress bar above the timer, filling left to right
- **Why:** The digits already show the time left, so a bar that fills shows the progress made, which fits an app about tracking focus. Filling is also the usual meaning of a progress bar.
- **Alternatives:** A draining bar (repeats what the digits say); a progress ring.
- **Changed by D-145 (redesign):** the bar is on the card, under the clock. It still fills left to right.

### D-33 Break state is green
- **Extended by D-80:** the edit popover's OK button is green during breaks too.
- **What:** During a break the time, Start/Pause button and progress bar are green `#2E7D4F`; the label also says "Short break".
- **Why:** An instant visual cue for rest vs. focus. The label means color isn't the only signal (accessibility).
- **Alternatives:** Same accent color for both modes.
- **Changed by D-145 and D-165 (redesign):** new green. The break is still named in words.

### D-34 Stats page adds a "Last 7 days" bar chart
- **Superseded by D-153.** Still the last 7 days, ending today, with the time above each bar.
- **What:** Rolling 7 days ending today, today highlighted, time shown above each bar.
- **Why:** Shows recent consistency at a glance; borrowed from direction C.
- **Alternatives:** A "this week" chart (Sunday–Saturday), which looks empty early in the week.

### D-35 Timer editing rules confirmed
- **What:** The time can be edited only before a session or break starts (v1). An inline edit changes that one run only; preset defaults change only in the preset editor. Ranges: short break 1–30 min, long break 5–60 min, long break after 2–8 sessions.
- **Why:** Avoids edge cases such as shortening a session below the time already focused, and keeps phase 1 smaller. One-off edits never surprise the user by changing their presets.
- **Alternatives:** Also allow editing while paused (later list); allow editing anytime; inline edits update the preset.
- **Changed by D-150 (redesign):** same ranges and same "this one only" rule, with a new way to type them. The long break count is now called Sessions.

### D-36 Light and dark themes with a toggle button; follows the device on first visit; remembered per device
- **Superseded by D-155 and D-165.** Still two themes built on tokens, following the device until you choose, and remembered per device.
- **Dark accent and background values superseded by D-79.**
- **What:** A sun/moon toggle at the bottom of the sidebar switches between light and dark. On first visit the app follows the device's light/dark setting; a manual choice is stored in the browser on that device only (not synced, not in the database). Dark theme: background `#15161A`, lighter indigo `#9395E3` and lighter green `#5CC48A` so both keep their contrast. Built from phase 1 with shared design tokens (CSS variables).
- **Why:** Many people focus at night or in dark rooms. Following the device respects what the user already chose for their system. Per-device storage fits how people use themes and keeps one more setting out of the database. Building on tokens from the start is far cheaper than retrofitting.
- **Alternatives:** Light only; always start light; sync the theme through the account.

### D-37 Stats layout uses fixed widths instead of stretching
- **Superseded by D-145 (one 640 px column) and D-153 (the grid).**
- **What:** The "Last 7 days" chart has a fixed size (7 × 52 px columns, 36 px bars, 12 px gaps). The chart + streak list row and the heat map share one column width (about 826 px); the heat map legend stays aligned with the heat map.
- **Why:** On wide or full-screen windows, stretched charts spread bars and labels too far apart. Fixed widths keep the page calm and lined up at every screen size.
- **Alternatives:** Fluid widths (looked scattered on wide screens).
- **Extended by D-128 (phase 2 planning):** below their width, the chart and the heat map scroll inside their own box; the page itself never scrolls sideways (WCAG 1.4.10).
- **Extended by D-136 (slice 15 planning):** in a year with 54 weeks the heat map's weekday labels become single letters, so it still fits the 826 px column.

---

## 2026-12-08 — Phase 1 planning

### D-38 App name: Logbook (repo `focus-logbook`)
- **Superseded by D-146.** The repo and the database keep their names.
- **Why:** A logbook is where you record hours toward a goal, like pilots logging flight hours, which is what the app does. No focus timer found with that name and no major brand owns the word. The repo name adds "focus" so the project is searchable.
- **Alternatives:** Focus, Stint, Tend, Focal, Kanso, DayStack, Still (all used by existing focus apps); Ledger (strong crypto/security brand with trademarks; confusing in a security portfolio); Tessera, Whetstone, Keel.

### D-39 Front end: React + TypeScript + Vite; IndexedDB for browser storage; Vitest for tests
- **Why:** React is the most common front-end library in industry and I've used it before. TypeScript catches mistakes before code runs, which matters when an AI writes most of it. IndexedDB is the browser's built-in database, suited to storing a growing list of sessions offline. Vitest fits Vite.
- **Alternatives:** Vue or Svelte (smaller, less common); plain JavaScript (gets messy); localStorage (too limited for session history).

### D-40 Public GitHub repo from the first commit, MIT license, protected main branch
- **What:** Public repo; secret scanning and push protection on; `main` only changes through pull requests with passing checks; Actions workflows with read-only permissions by default; 2FA on my GitHub account.
- **Why:** Recruiters can see real commit and pull request history. GitHub turns on secret scanning and push protection by default for new public personal repos, and Actions on standard runners is free for public repos. Branch protection mirrors how teams work.
- **Alternatives:** Private repo made public later (history is hidden from recruiters; private-repo secret scanning costs extra).

### D-41 End-of-session alert: chime + desktop notification, with mute
- **What:** Soft chime plus a browser notification when a session or break ends. Notification permission is requested the first time a timer starts, never on page load. Mute turns the chime off.
- **Why:** The notification works when the tab is in the background; asking for permission in context (when the user clearly wants a timer) is better practice than prompting on page load.
- **Alternatives:** Chime only; notification only.
- **Extended by D-111 to D-113 (slice 10 planning):** when the alert plays (a countdown reaching zero, noticed within 2 minutes), the chime (a wooden marimba made in code), and how notifications are asked for and shown (once at the first Start; only when you're in another window; silent; no tag).

### D-42 Tag limits: up to 30 tags, names up to 24 characters, unique; no tag colors in v1
- **Why:** Keeps the picker usable and the validation simple to test; colors add design work for little value in v1.
- **Alternatives:** Unlimited tags; tag colors now (later list).
- **Extended by D-102 (slice 9 planning):** names follow the preset name rules (D-91: 1–24 characters after trimming, one comparison ignoring case), with the same kind of messages; tags are listed A–Z.

---

## 2026-12-08 — Phase 1, slice 1 (repo + scaffold)

### D-43 Node.js 26 LTS, pinned by major version in `.nvmrc` and `engines`; CI fetches the newest 26.x
- **What:** `.nvmrc` contains `26`; `package.json` has `"engines": { "node": ">=26" }`. In CI, `actions/setup-node` reads `.nvmrc` and uses `check-latest: true` (added in slice 2).
- **Why:** My machine and GitHub Actions run the same Node line, so "works on my machine" gaps don't appear. Pinning the major version, not an exact release, still picks up security patches. Without `check-latest`, CI used whichever 26.x was preinstalled on GitHub's runner image (26.13.1 on the first run, while my machine had 26.14.0), so patches would only arrive when GitHub updates its images. Node 26 is the Active LTS line.
- **Alternatives:** No pin (CI uses whatever the runner has); exact version pin such as `26.14.0` (reproducible, but never gets security patches); major pin without `check-latest` (slightly faster CI, but patches lag until the runner image updates).

### D-44 Commits use GitHub's noreply email; pushes that expose a personal email are blocked
- **Why:** Public commit history is permanent. This applies D-22's data minimization to the repository itself.
- **Alternatives:** Personal email in commits (spam and phishing exposure).

### D-45 Pull requests are squash-merged; branches are deleted after merge
- **Why:** Each slice lands as one clean commit on `main`, matching "one slice = one commit", with a link back to its PR for the full record (description, verification steps, review).
- **Alternatives:** Merge commits (noisier history); rebase merging.

### D-46 Repository uses SHA-1 object hashes, not SHA-256
- **Why:** SHA-256 repositories on GitHub were a week-old public preview (December 3, 2026), the choice is permanent, and support in GitHub Actions, Dependabot and VS Code wasn't confirmed. Git's hardened SHA-1 resists known collision attacks, and the repo's main risks (leaked secrets, account takeover) are covered by push protection and 2FA.
- **Alternatives:** SHA-256 now (stronger hash, permanent choice, unverified tools).
- **Revisit:** when SHA-256 reaches general availability or Git 3.0 makes it the default. Moving later means creating a new repo and converting it, which changes every commit ID.

### D-47 Linter: Oxlint (create-vite's default), not ESLint
- **What:** React hooks rules enabled: `rules-of-hooks` is an error, `exhaustive-deps` is a warning (React's own recommended level). CI will run lint with `--deny-warnings` (slice 2), so warnings can't reach `main`.
- **Why:** Fast, needs little configuration, and has far fewer dependencies (smaller supply-chain attack surface; fewer packages to patch).
- **Alternatives:** ESLint (long-standing industry standard, larger plugin ecosystem, more packages and configuration).

---

## 2026-12-08 — Phase 1, slice 2 (CI check + protected main)

### D-48 CI: one `ci` job runs on every pull request and every push to `main`
- **What:** A GitHub Actions workflow installs dependencies with `npm ci` on the Node version from `.nvmrc`, then runs lint (`--deny-warnings`), typecheck, tests and build. The workflow token is read-only (`contents: read`), checkout doesn't keep credentials on disk, the job times out after 10 minutes, and it uses the `pull_request` trigger only (never `pull_request_target`).
- **Why:** Every change is verified the same way on a clean machine before it can reach `main`. A read-only token is least privilege for the workflow's identity: if a step were compromised, it couldn't push code or change the repo.
- **Alternatives:** Separate jobs per step (more parallel, more check names to require); write permissions by default (not needed).

### D-49 `main` is protected by a repository ruleset with no bypass, including for me as admin
- **What:** Ruleset `protect-main` on the default branch: pull request required (0 approvals), `ci` check must pass with the branch up to date, conversations resolved, linear history, no force pushes or deletion. The bypass list is empty. The repo allows squash merging only and deletes head branches automatically after merge.
- **Why:** Rulesets are GitHub's current model for repository governance, and anyone with read access can see them, so the controls are auditable. No standing exception for the admin: the same principle as avoiding permanent exclusions in Conditional Access or standing admin roles (PIM). 0 approvals because GitHub doesn't let you approve your own pull request; the required `ci` check acts as the second reviewer.
- **Alternatives:** Classic branch protection rules (older model); allowing admin bypass (convenient, but a standing exception); 1 required approval (would block a solo maintainer).

### D-50 GitHub Actions supply chain: only GitHub-created actions, pinned to full commit SHAs (enforced by repo setting)
- **What:** Repo settings allow only actions created by GitHub and require every action to be pinned to a full-length commit SHA (unpinned workflows fail). Pins carry the version as a comment and are updated by Dependabot. Workflows from first-time outside contributors' forks need approval before they run.
- **Why:** A version tag such as `@v5` can be moved to point at malicious code (as in the 2025 `tj-actions/changed-files` compromise); a commit SHA can't change. Allowing only GitHub's own actions limits third-party code in the pipeline.
- **Alternatives:** Version tags (simpler, trusts the action owner); GitHub's workflow lockfile (`actions.lock`, generally available October 2026; also pins actions used inside other actions; later list).

### D-51 Dependabot version updates: monthly, grouped per ecosystem (npm, GitHub Actions)
- **What:** One grouped pull request per ecosystem per month, with a 7-day cooldown on new releases where Dependabot supports it. Every update goes through the same `ci` check and is reviewed, never auto-merged. Dependabot security alerts stay on separately.
- **Why:** Keeps dependencies patched with little noise. The cooldown avoids adopting a brand-new release (which could be a malicious publish) on day one.
- **Alternatives:** Weekly (fresher, more pull requests); security alerts only (manual updates).

### D-52 Vitest added in slice 2 with a server-render smoke test
- **What:** One test renders the app to HTML with React's server renderer and checks that it contains "Logbook". No jsdom or Testing Library yet.
- **Why:** The test step is part of the required `ci` check from the start, so slice 4 can go straight to the timer tests. Server rendering needs no extra test libraries (fewer dependencies).
- **Alternatives:** Add the test step in slice 4 with the first real tests.
- **Changed by D-146 (redesign):** the smoke test looks for "Wellspent".

---

## 2026-12-08 — Phase 1, slice 3 (app shell)

### D-53 The theme choice is stored in localStorage and applied by a small script file before the app loads
- **What:** The manual theme choice (`light` or `dark`) is saved in the browser's localStorage. A tiny classic script, `public/theme-init.js`, is loaded in the page `<head>` before the app. It reads the saved choice, falls back to the device's light/dark setting, and sets the theme on the page before anything is drawn. Sessions, presets and tags stay in IndexedDB. This corrects spec 8.1, which had listed the theme under IndexedDB.
- **Why:** IndexedDB only answers asynchronously, so the theme would load after the first paint and a dark-theme user would see a white flash on every reload. localStorage can be read instantly. A separate script file, not an inline `<script>`, keeps a strict Content Security Policy possible in phase 4.
- **Alternatives:** IndexedDB (causes the flash); an inline script in `index.html` (works, but a strict CSP would need a hash or `'unsafe-inline'`); a cookie (sent to the server on every request for no reason).

### D-54 Navigation uses React Router with clean URLs
- **What:** Pages live at `/`, `/stats`, `/tags` and `/settings`. Unknown paths show a small "Page not found" page with a link back to the timer.
- **Why:** React Router is the most common choice in industry, every page gets a bookmarkable URL, and Microsoft's MSAL sign-in samples (phase 3) use it. The cost is one dependency, and in phase 4 the web server must return `index.html` for unknown paths (single-page app fallback). Vite's dev server already does this.
- **Alternatives:** Hash URLs with no library (`/#/stats`; no server rule needed, but known quirks with MSAL redirects); page state in memory only (a reload always returns to the timer).
- **Changed by D-164 (redesign):** new addresses, and new words on the page for an unknown one.

### D-55 The Inter font is self-hosted via Fontsource, not loaded from Google Fonts
- **Why:** No visitor's IP address is sent to Google (data minimization, D-22). The font also works offline and keeps the phase 4 CSP limited to the app's own origin. The variable font covers the ExtraLight timer digits and the regular UI weights in one file.
- **Alternatives:** Google Fonts link (easiest, but a third-party request on every visit); system fonts (no dependency, but the timer digits wouldn't match the mockups).

### D-56 On narrow windows the sidebar collapses to an icon rail
- **Superseded by D-160.**
- **What:** Below about 720 px the labels are hidden, but screen readers can still read them. The icons and their tooltips stay.
- **Why:** Small effort, same layout at every size. Phone-specific navigation is left for the iPhone PWA (phase 7).
- **Alternatives:** A bottom tab bar (phone-style; more work now); desktop-only until phase 7.

### D-57 Phase 1 sidebar footer shows "On this device"; the account button is hidden until phase 3
- **Superseded by D-155 (where the data is kept) and D-162 (when it can't be saved).**
- **Why:** It tells the user the truth: sessions are saved only in this browser. Showing a disabled sync or account control for a feature that doesn't exist yet adds clutter and invites clicks.
- **Alternatives:** Hide both until phase 3; show greyed-out placeholders that match the mockup.

### D-58 Design token contrast is checked by an automated test in CI
- **What:** A Vitest test reads the color tokens for both themes and fails if any text/background pair is below 4.5:1 (WCAG AA). The pairs are primary and secondary text on the background and on surfaces, accent on the background, text on accent buttons, the break color on the background, text on break buttons, and the selected chip. The error message names the pair and its ratio.
- **Why:** It turns the accessibility requirement into a control that CI enforces, so a later color tweak can't quietly make text unreadable. It's the same lesson as the ruleset incident: verify that a control is enforced, not just configured.
- **Alternatives:** Manual checks with a contrast tool (easy to forget); a full accessibility audit tool such as axe in CI (broader, but more dependencies; later list).
- **Extended by D-96:** a third tier checks greyed-out (inactive) controls at 3:1.
- **Changed by D-156 (redesign):** one more tier: quiet text, at 3:1 while the clock runs.

### D-59 The current page in the sidebar is shown with an indigo tint
- **Superseded by D-165.**
- **Tint values superseded by D-79** (now a blue tint, same 10% mix).
- **What:** The active sidebar link uses accent text on a new `accent-tint` token, which is 10% accent mixed into the background: `#E6E6F5` light (5.1:1) and `#22232E` dark (5.7:1). Other links use the primary text color. The pair is added to the contrast test (D-58).
- **Why:** It matches the approved mockup, which is part of phase 1's definition of done, and costs one token per theme.
- **Alternatives:** A white surface row with a thin border (no new token, but it doesn't match the mockup); accent text with a 3 px side bar (no new token, visually heavier).

---

## 2026-12-08 — Phase 1, slice 4 (timer logic)

### D-60 The long-break cycle counts counted sessions (15+ minutes focused, any outcome)
- **Correction (slice 4 review):** first written as "completed or stopped early", which left out auto-ended sessions by mistake. Spec 3.1 defines a counted session by focused time only, so auto-ended sessions with 15+ minutes count too. What happens after them is D-65.
- **Why:** Stats, streaks and the session dots all use the same 15-minute threshold (D-07), so there's one rule to explain. Stopping at 20 of 25 minutes is still real work.
- **Alternatives:** Completed sessions only (stopping early earns nothing toward the long break); every session started (dots wouldn't match what's saved).

### D-61 After Stop, a break is offered only if the session counted
- **What:** 15+ minutes focused: the next break (short or long) is offered as usual. Under 15 minutes (discarded): straight back to a fresh focus timer.
- **Why:** A break is earned by real focus. Offering a break after a discarded 3-minute session would reward nothing.
- **Alternatives:** Always back to focus after Stop; always offer the break.

### D-62 The cycle resets after a long break (taken or skipped) and when the local date changes
- **Why:** Each day starts with empty dots, matching how stats and streaks use the local date (D-10). Skipping a short break keeps the count; skipping the long break means that slot has passed.
- **Alternatives:** Reset only after a long break (yesterday's dots carry over); reset after 2+ hours idle (closer to a work block, one more rule to test).

### D-63 Each session stores its running stretches (start/end pairs split by pauses)
- **What:** A session record includes the list of periods the timer was actually running, in UTC. Focused time is their sum. Phase 3 stores them as a child table or JSON column. The API rejects records whose stretches fall outside the session, overlap each other, or don't add up to the focused time.
- **Why:** D-15 (overlapping sessions from two devices count once) needs to know exactly which minutes were focused. Start, end and a total aren't enough when a session was paused. A typical session has 1–3 stretches, so the extra data is small. The API re-checks the stretches because client data is never trusted.
- **Alternatives:** Keep only start, end and total (overlap becomes an estimate that can be wrong when a session was paused).

### D-64 End times follow when things actually happened, not when the app noticed
- **What:** A completed session ends at the moment its countdown reached zero, even if the device was asleep or the tab was in the background. An auto-ended session ends when the 60-minute pause ran out. A break paused for 60 minutes simply ends and nothing is stored.
- **Why:** Records stay accurate whatever the device was doing, which follows from calculating time from timestamps (spec 3.3). Treating a long-paused break like a long-paused session keeps one rule.
- **Alternatives:** End at the moment the app next runs (inflates sessions after sleep); end an auto-ended session at the moment of the pause (hides that the session was left open).

### D-65 After an auto-ended counted session, the 60-minute pause counts as the break
- **What:** A session auto-ended with 15+ minutes focused is saved and fills a dot, but no break is offered. A fresh focus timer starts. The pause counts as the break that was due: if a long break was due, the dot count resets to zero.
- **Why:** Someone returning after an hour away has already rested, so offering a 5-minute break would be odd. Treating the pause as the break keeps the cycle consistent without a special case for "missed" breaks.
- **Alternatives:** Offer the break as after a completed session (literal reading of D-61); save the session but don't fill a dot.
- **Found by:** Claude Code flagged the ambiguity during slice 4; the spec had listed only "completed or stopped early" in brackets.

---

## 2026-12-08 — Phase 1, slice 5 (timer screen)

### D-66 An in-progress timer survives a reload or accidental tab close
- **What:** The running or paused timer (focus or break) is kept in the browser (IndexedDB, built in slice 7) and resumes when the app is reopened on that device. If it finished or auto-ended while closed, it is recorded at the real moment (D-64). No chime or notification can play while the app is closed.
- **Why:** One stray reload shouldn't cost 40 minutes of focus. The timestamp-based logic (D-64) makes resuming exact with no extra rules.
- **Alternatives:** A reload abandons the session (simpler, loses real work).
- **Resolved (slice 7 planning):** two tabs on the same device are handled by D-81 (one tab runs the timer); what a reload restores is D-86.

### D-67 Session dots freeze during breaks
- **What:** During a break the dots show the state when the focus session ended; they update when the next focus timer appears.
- **Why:** A long break offered just after midnight (D-11, D-62) would otherwise show 0 dots and look like a bug. Freezing applies to every break, so there's one rule.
- **Alternatives:** Always show today's count; hide the dots during breaks.

### D-68 The browser tab title shows the remaining time while a timer runs
- **What:** `24:13 · Focus` while running, `Paused · 24:13 · Focus` while paused, `Timer · Logbook` when idle.
- **Why:** Lets you check the timer from another tab without switching. Common in focus timers.
- **Alternatives:** Static title.
- **Changed by D-164 (redesign):** with no timer running, the title is the page's name and Wellspent. While one runs or is paused, nothing changes.

### D-69 Screens stay thin; browser-level tests run against the deployed app from phase 4
- **What:** All timer rules live in the tested logic (slice 4); screens only display it and call it. Screens are checked with the smoke render test and a manual checklist in each PR. In phase 4, a browser-level smoke test runs against the live Azure URL after each deployment.
- **Why:** No new dependencies now, and the rules most likely to break are already covered by 144 tests. A post-deployment smoke test is the more valuable ops control: it proves the *deployed* app works, not just the code.
- **Alternatives:** Component tests with jsdom + Testing Library now (2–3 dev dependencies); Playwright end-to-end tests in every PR (strongest signal, slower CI, browser downloads).

### D-70 Progress bar tracks use light tints; fill/track pairs checked at 3:1
- **Track values superseded by D-79** (same 10% mix, new accent and background).
- **What:** The focus bar fills in accent on the existing `accent-tint` track. The break bar fills in green on a new `break-tint` token (10% green mixed into the background): `#E3EBE8` light (≈4.2:1), `#1C2725` dark (≈7.1:1). The contrast test checks fill/track pairs at 3:1, the WCAG minimum for non-text graphics; text pairs stay at 4.5:1.
- **Why:** Matches spec 6.2 ("a light track of the same color") with one new token, and keeps the bar visible to people with low vision.
- **Alternatives:** A neutral grey track for both modes (one less token, loses the focus/break color cue on the track).
- **Changed by D-165 (redesign):** new color values. The 3:1 check stays.

---

## 2026-12-08 — Phase 1 scope change: pop-out mini timer

### D-71 Pop-out mini timer in the web app (phase 1, slice 11)
- **What:** A pop-out button opens an always-on-top mini timer using the browser's Document Picture-in-Picture feature (Chrome/Edge 116+, Firefox 151+). It shows the time, the mode, a ring filling around Start/Pause, Stop / Skip break, and an expandable section with the preset switcher, mute and Today's total. The button is hidden where unsupported. The main tab keeps the full timer and both stay in sync. Built as a new slice 11 after alerts; wrap-up moves to slice 12. Mockups are reviewed first.
- **Why:** I want a mini timer that stays visible over other apps from the first working version, not only in the phase 6 desktop app. It needs no install and no cost, and it works on `localhost`. It comes after alerts because it reuses presets, Today's total and mute; building it earlier would mean redoing it. The thin-screen design (D-69) means the pop-out only displays the same tested timer logic.
- **Alternatives:** Desktop app only (phase 6, as originally planned); a basic pop-out right after slice 6 (sooner, more rework); phase 2. For unsupported browsers: a normal small window (can hide behind other windows); a visible button that explains. Main tab: a placeholder while the pop-out is open.
- **Limits:** No Safari or phone support; the main tab must stay open; the browser draws the window frame (no custom pin button); one pop-out per tab. Editing the time and tags stay in the main tab.
- **Extended by D-117 to D-120 (slice 11 planning):** the look (option C, one slim bar, the mode only), the expanded section, the pop-out button, and how keys, focus, announcements and notifications work with it.
- **Changed by D-157 (redesign):** the button is on every page, and the pop-out also has the task name and the note.

---

## 2026-12-08 — Phase 1, slice 5 polish (timer buttons)

### D-72 Secondary buttons get a stronger outline token
- **Superseded by D-165.**
- **What:** A new `border-strong` color token, `#D8DAE0` light and `#3A3D46` dark, outlines the timer's secondary button (Stop / Skip break) instead of the Lines color. Same pass: icons sized to the label (16 px play/pause/skip, 14 px stop), rounded shapes, 8 px icon–label gap, optically balanced padding.
- **Why:** The old outline nearly disappeared in dark mode, which made Stop look like plain text. Next to the solid primary button, the Lines color (≈1.2:1 on the background in light, ≈1.3:1 in dark) left the secondary button's edge faint. `border-strong` is ≈1.3:1 light and ≈1.7:1 dark. The outline isn't contrast-checked: the visible label identifies the button, so WCAG 1.4.11 doesn't require a 3:1 boundary.
- **Alternatives:** Keep Lines; a filled surface-colored secondary button.
- **Note:** first drafted in the repo as D-71, which clashed with the pop-out decision above; renumbered to D-72.

---

## 2026-12-09 — Phase 1, slice 6 (inline time edit + keyboard shortcuts)

### D-73 The inline time edit field takes whole minutes only
- **What:** Clicking the time (or pressing E) before a session or break starts turns the digits into a field showing the length in whole minutes with a small "min" label. Digits only; spaces around the number are ignored; empty input, decimals, negative numbers and letters are rejected. Enter or clicking away saves a valid value; Esc cancels. An invalid or out-of-range value is never applied: Enter keeps the field open and shows the allowed range (e.g. "Focus: 15–180 min"); clicking away cancels. Ranges come from the slice 4 validation module (spec 3.3). The saved session's planned length is the edited value; the next timer and "Up next" use the preset again (D-35).
- **Why:** The timer only accepts whole minutes, so a minutes-only field has one format to validate and is the quickest to type. Showing the range on Enter tells the user what's wrong instead of quietly changing their number. Treating click-away as "never mind" means focus is never stuck in an invalid field.
- **Alternatives:** Keep the `mm:ss` look and type minutes into it (closer to the mockup, fiddlier); accept minutes or `h:mm` (more formats to validate and test); clamp invalid values to the nearest limit (changes what the user typed without asking).
- **Partly superseded (slice 6 review):** the inline field and the click-away rule are replaced by the edit popover (D-78). The typing rules and the "that run only" rule above still apply.
- **Changed by D-150 (redesign):** a number out of range is held to the nearest limit, where it used to be refused with a message.

### D-74 Stop asks before discarding a session under 15 minutes
- **Superseded by D-149.**
- **What:** If Stop (button or S) would discard the session (under 15 minutes focused, D-07), an inline prompt "Discard this session?" appears with **Keep going** and **Discard**. Keep going has focus, so a stray Enter or Space is safe; Esc also keeps going. The timer is unchanged while the prompt is open, and the prompt closes by itself if focused time reaches 15:00. At 15+ minutes Stop acts immediately. Skip break never asks.
- **Why:** One stray S could throw away up to 14:59 of focus, and sessions can't be added afterwards (D-08). Asking only when data would be lost keeps the normal case to one keystroke. Defaulting to the safe choice is the usual pattern for destructive confirmations.
- **Alternatives:** Always stop immediately (fastest, easy to lose work); undo for a few seconds (smoother, but reopening an ended session adds timer logic and edge cases).

### D-75 Keyboard shortcuts work on the Timer page only, with guards
- **What:** Space (start/pause), E (edit time), S (stop / skip break); T (tag) arrives in slice 9 with the tag picker. Shortcuts are ignored while typing in a field, while the discard prompt is open, when Ctrl, Cmd or Alt is held, and on key auto-repeat. A key that does nothing in the current state is ignored. Space never acts twice when a button has keyboard focus and never scrolls the page. The footer lists only the shortcuts that currently work. The key-to-action rules are a pure, unit-tested function, in line with D-69.
- **Why:** Shortcuts that fire while typing, override browser shortcuts (Ctrl+S, Ctrl+E) or repeat when a key is held cause surprising actions. Keeping them to the Timer page leaves other pages free to use those keys later. The pop-out (slice 11) handles its own Space and S.
- **Alternatives:** Every page (pause from Stats; more risk of clashing with other controls).
- **Clarified (slice 6 review):** the footer lists the shortcuts built so far, the same in every timer state (E stays listed while a timer runs, as in the mockup), with S labelled for the current mode. "Currently work" meant "built", not "does something at this moment".
- **Extended by D-99 (slice 8b planning):** shortcuts are also ignored while the preset editor or its delete confirmation is open, and Space on a greyed-out preset control acts as the shortcut.
- **Extended by D-101 (slice 9 planning):** T opens the tag picker during focus, before or during a session, and does nothing during a break; shortcuts are ignored while the picker is open. T is listed in the footer in every timer state, as this decision says, although the mockup hid it during breaks.
- **Extended by D-115 (slice 10 planning):** with the Keyboard shortcuts setting off, Space, E, S and T do nothing and the footer list is hidden.
- **Changed by D-151, D-152 and D-158 (redesign):** keys work on every page, N and D are new, and E opens presets. Two exceptions to "browser shortcuts keep working": outside a text field, Ctrl+Z (Cmd+Z) is only ever the app's Undo, so the browser's own undo never runs there, also when there's nothing to undo (D-174); and Alt with Left or Right moves a preset while its name has focus (Alt+Left is the browser's Back on Windows, so the app cancels it there).

### D-76 Keyboard shortcuts can be turned off (WCAG 2.1.4), built in slice 10
- **What:** A "Keyboard shortcuts" setting, on by default, built in slice 10 next to mute. It is stored and synced like other settings and also applies to the pop-out.
- **Why:** WCAG 2.1.4 (Level A) requires single-character shortcuts to be possible to turn off, remap, or limit to when a control has focus, because speech-control users can trigger them by saying a word. An on/off switch is the simplest of the three. Slice 10 is where the mute setting is built, so both land together.
- **Alternatives:** Build it in slice 6 (the choice would reset on reload until storage exists in slice 7); a documented gap on the later list; remappable keys (more UI; later list).
- **Known gap:** slices 6–9 have shortcuts without an off switch.
- **Extended by D-114 and D-115 (slice 10 planning):** the setting is stored with Chime in the `settings` store (database version 5) and syncs in phase 3; off turns off Space on a greyed-out preset control too, and hides the footer list.
- **Changed by D-158 (redesign):** the switch covers all six keys. Esc and Undo still work when it's off.

---

## 2026-12-09 — Phase 1, slice 6 review

### D-77 After each timer step, keyboard focus moves to Start/Pause
- **What:** Whenever the timer moves to a new step (an edit saved with OK or Enter, Stop, Skip break, Discard, or a timer reaching zero) and keyboard focus was on the time, the edit popover or the timer buttons, focus moves to the Start/Pause button. Focus elsewhere on the page is left alone. Cancel or Esc on the edit popover returns focus to the time; clicking outside leaves focus where you clicked; Keep going returns it to Stop. (Wording updated for the popover, D-78.)
- **Why:** Space presses whichever button has focus. That standard browser behavior is kept for keyboard and screen reader users (D-75). The timer's buttons change meaning between steps, so focus left on them made Space do the wrong thing at the moments people use it most: it reopened the edit after Enter, and skipped the break right after Stop (focus stayed on the button that now read "Skip break"). Moving focus to the primary button keeps "Space = start/pause" true after every step.
- **Alternatives:** Move focus only after a saved edit (Space could still skip a break after Stop); leave focus where it was (standard, but Space does the wrong thing); let the Space shortcut override any focused button (breaks Space on other buttons for keyboard users).
- **Found by:** Claude Code's scripted browser run (Enter case) and the PR #6 review (Stop case). The unit tests passed in both cases, because the problem only appears in a real browser.
- **Extended by D-99:** the same idea around the preset row and editor: focus on a chip, the pencil or + Preset counts as on the timer's controls, and a chip switch, Save preset and a confirmed Delete move focus to Start/Pause.
- **Extended by D-101 (slice 9 planning):** the tag pill counts as one of the timer's controls too (it disappears when a break is offered), and picking or creating a tag moves focus to Start/Pause.
- **Extended by D-120 (slice 11 planning):** after a step in the pop-out, focus moves to the pop-out's own Start/Pause.

### D-78 The time is edited in a small popover below the time
- **Superseded by D-150 and D-161.**
- **What:** Clicking the time or pressing E opens a small popover just below the time; the big digits don't change until a new length is saved. The popover has a field (whole minutes, "min" label, number selected so typing replaces it), the allowed range always shown in small secondary text (e.g. "Focus: 15–180 min"), and OK and Cancel buttons. OK or Enter saves a valid value; Cancel, Esc or clicking outside closes it with no change, and the click that closes it does nothing else (so a click on Start can't start the timer with the old length). An invalid value keeps the popover open on OK or Enter, and the range line switches to primary text and says what's wrong, announced to screen readers. It behaves as a small dialog (focus starts in the field; Tab moves between the field, OK and Cancel). Shortcuts are ignored while it is open, as with the discard prompt (extends D-75). Built on the browser's own popover/dialog support with Logbook tokens, no UI library; the preset editor (slice 8) reuses the same shell. Replaces D-73's inline field and click-away rule; D-73's typing rules are unchanged.
- **Why:** The digits keep their size, so the layout can't jump (the inline field needed a fix for exactly that). OK and Cancel make it obvious what saves, and give touch-sized targets for the phone (phase 7). With an OK button, clicking outside as Cancel is the usual popover behavior, so nothing changes by accident. Showing the range up front prevents the mistake instead of reporting it. One popover pattern for the time and the preset editor keeps the screens consistent and the code smaller. No library keeps the dependency count, and the supply-chain surface, flat.
- **Alternatives:** Keep the inline field (D-73 as first built); clicking outside saves a valid value; range shown only after a mistake; big digits follow what you type (more states to test); a UI component library for popovers (more dependencies).
- **Reference:** TickTick's duration popover, as a functional reference only (own design, D-29).
- **Refined by D-80:** compact size, 44 px press areas, error wording, green OK in breaks.
- **Found by:** PR #6 review, before merge.
- **Exception (D-107, slice 9b planning):** the tag picker is a search field over a list, not a small form, so Tab and Shift+Tab close it with no change instead of staying inside.

---

## 2026-12-09 — Palette change

### D-79 Blue accent and a cool blue-grey background replace the indigo
- **Superseded by D-165.**
- **What:** Palette A ("clear blue"). Light: accent `#1F5FD6`, background `#F3F5F8`, accent tint `#DEE6F5`, break tint `#DFE9E7`. Dark: accent `#79A9FA`, background `#14171C`, accent tint `#1E2632`, break tint `#1B2827`. Tints stay a 10% mix of the color into the background (D-59, D-70). Text, surfaces, lines, `border-strong` and the break greens are unchanged. Every checked pair passes in both themes: accent on the background 5.2:1 light / 7.6:1 dark, text on accent buttons 5.7:1 / 7.6:1, accent on its tint 4.6:1 / 6.4:1, break green on the background 4.6:1 / 8.3:1. The favicon is recolored to match. Built as its own small PR after PR #6, before slice 7.
- **Why:** I prefer the calm blue feel of Things 3 to the indigo. The bright sky blue Things uses (about `#4A89F3`) is only ≈3.2:1 on the background and ≈3.4:1 for white text on it, so it fails the CI contrast test (D-58). The chosen blue is the brightest-looking one that passes every pair with a small margin. Our own hex values, icons and layout keep it from being a look-alike (D-29 principle: borrow the principles, not the assets).
- **Alternatives:** Deep blue `#2456C2` / `#8FB0F0` on the existing neutral background (calmer, most clearly our own, more contrast margin); blue-indigo `#3A5BD9` / `#93A6F2` (smallest change); keep indigo; Things' exact bright blue (fails contrast).
- **Effect on phase 1:** "both themes match the mockups" now means the canvas layout and type, with the D-79 colors. The canvas isn't redrawn.
- **Watch:** break green on the light background drops from ≈4.7:1 to ≈4.6:1, close to the 4.5:1 floor; lines and `border-strong` are slightly fainter on the blue-grey (≈1.15:1 and ≈1.28:1, decorative, not contrast-checked). Check both by eye.

---

## 2026-12-10 — Phase 1, slice 6 review (popover polish)

### D-80 No underline on the time; compact edit popover with 44 px press areas
- **Superseded by D-150 and D-161.**
- **What:** The dashed underline under the time is removed. Hovering the time shows the hand (pointer) cursor; the "Click to edit" tooltip and the E shortcut stay. The edit popover is compact (about 208 × 118 px, smaller padding and corner radius). The field runs from the popover's left edge to the "min" label, left-aligned, and looks 28 px tall; OK and Cancel sit side by side and look 28 px tall. Each of the three still has a press area at least 44 px tall (reaching into the space around it, without overlapping), and a press on "min" or beside the field goes to the field. Invalid input says how to fix it: "At least 15 min", "At most 180 min" (limits for the mode), "Whole minutes only", "Enter a number". During a break, OK is green like the break's Start button (extends D-33).
- **Why:** The underline under 168 px digits looked busy; the hand cursor is the standard desktop signal that something is clickable, and the timer is calmer without the extra mark (Things 3 principle: fewer marks). A popover sized to its content (one number) covers less of the screen. Separating the visual size from the press size keeps the 44 px touch-target rule (spec 6.3) without large-looking controls. Error text that names the limit tells you how to fix the value, since the range line is replaced while the error shows. A green OK keeps the mode color consistent.
- **Alternatives:** Keep the dashed underline (clearer cue, busier); controls that look 44 px tall (as first built); errors "Too short" / "Too long" (don't say the limit) or "Too short · 15–180 min" (longer); OK always in the accent color.
- **Known limitation:** touch screens have no hover, so on a phone nothing visible says the time can be tapped. Revisit with the phone PWA (phase 7).
- **Number note:** Claude Code proposed D-79 for this, which the project had already used for the palette; it asked before drafting, as the numbering rule requires, and the clash never reached the repo.

---

## 2026-12-10 — Phase 1, slice 7 planning (local storage)

### D-81 One tab runs the timer; other tabs show "Use here"
- **What:** On one device, only one Logbook tab at a time runs the timer and writes its state, decided by the browser's Web Locks feature. The first tab takes the lock. In any other tab the Timer page shows "Logbook is open in another tab" with a **Use here** button instead of the timer, and the timer shortcuts do nothing there. Use here asks the tab in charge, by a BroadcastChannel message, to hand over: it closes any open edit popover or discard prompt without applying it, saves its timer state, releases the lock and shows the notice itself; the waiting tab then takes the lock, loads the saved state and carries on. When the tab in charge closes or crashes, the browser frees the lock and a waiting tab takes over by itself. The lock is never taken by force: if the tab in charge doesn't answer within about 3 seconds, the notice asks you to close that tab. Other pages (Stats, Tags, Settings) work in every tab. The pop-out (slice 11) belongs to the tab in charge and closes when the timer moves to another tab. Web Locks need a secure context (HTTPS, or `localhost` in development). Built in slice 7b.
- **Why:** Two tabs resuming the same saved timer would each keep their own copy and overwrite each other (paused in one, still running in the other). One writer at a time removes that class of conflict, and also settles the open-edit-field case, since only one tab shows a timer. The browser frees the lock when a tab closes or crashes, so a stale "in use" marker can never lock the app out, as a flag kept in storage could. Never forcing the lock stops a frozen tab from waking up and overwriting newer state. Same idea as Terraform's state lock in phase 4: one writer at a time, and you don't break a lock unless you know its holder is gone.
- **Alternatives:** All tabs mirror the timer live and any tab can control it (more work; edge cases such as two tabs pressing Start at once); no coordination (simplest; two tabs disagree about one timer); take the lock by force after a timeout (quicker hand-over; a frozen tab could overwrite newer state).
- **Resolves:** the D-66 open point.
- **Clarified (PR #9 review, 2026-12-10):** Use here gives the timer to the tab where it was pressed, even when another tab has been waiting longer (a second lock makes sure, since the browser grants a released lock in the order it was asked for). After handing over, the old tab waits like any other. **Extended by D-89** (a tab in charge that can't save) and **D-95** (an out-of-date tab never takes the timer; Use here carries the database version).
- **Changed by D-163 (redesign):** only how it looks.

### D-82 Today's total counts saved sessions only
- **What:** The timer footer shows "Today" and the focused time of the sessions saved with today's local date (D-10), compared with the device's current local date. It changes when a counted session is saved, never while one is running, so it never goes down during a day. Seconds are summed first, then shown in whole minutes rounded down: `0m`, `45m`, `1h`, `1h 5m`, `1h 15m` (the mockup shows `1h 15m`). It refreshes within a minute when the local date changes with the app open. A session that started before midnight belongs to the day it started (D-11), so it isn't in the new day's total. While the saved sessions can't be read (the database is still opening, can't be opened, or this tab has stepped aside for a newer version, D-85), Today is hidden rather than showing a number that could be wrong. Once sync arrives (phase 3), overlapping time from two devices is counted once, as on the Stats page (D-15). Built in slice 7a.
- **Why:** Spec 3.1: only counted sessions appear anywhere. A live total would drop back whenever a session stopped before 15 minutes was discarded, which looks like a bug. Summing seconds before rounding stops each session losing up to a minute (two 15:30 sessions show 31m, not 30m). A hidden total beats a wrong one: `0m` would be false if sessions were saved earlier today (PR #8 review).
- **Alternatives:** A live total including the running session; a live total once the running session reaches 15 minutes. When the sessions can't be read: show `0m` (as first built) or a dash.
- **Extended by D-135 (slice 14 planning):** Today counts the checked sessions, with overlapping time counted once, from the same read as the Stats page.
- **Changed by D-159 (redesign):** the total is in Today's header and the sidebar, and is blank at zero instead of `0m`.

### D-83 Ask for persistent storage after a saved session, never on page load
- **What:** Right after the first counted session is saved on a device, the app asks the browser to keep its data even when disk space runs low (`navigator.storage.persist()`), unless that's already granted. If it isn't granted, the app asks again at most once every 30 days, always right after a saved session. Chrome and Edge decide by themselves with no prompt (they weigh things such as how much the site is used and whether notifications are allowed); Firefox shows a prompt. When the app last asked is kept in IndexedDB (D-85). The answer doesn't change how the app works. Built in slice 7a.
- **Why:** Until sync (phase 3), this browser holds the only copy of the sessions, and browsers can clear a site's data under storage pressure unless it's marked persistent. Asking right after a save ties the request to something the user just did, like the notification prompt (D-41). Chrome's answer can change as the site gets used, hence a later retry; 30 days keeps Firefox users from being asked often.
- **Alternatives:** Don't ask and document the risk until phase 3; ask on first load (out of context, and browser makers advise against it); ask once only (Chrome's answer could stay "no" after the site becomes important).
- **Known limitation:** a refusal, or the user clearing site data, can still lose local sessions. Sync (phase 3) is the real backup.

### D-84 IndexedDB through the `idb` library; `fake-indexeddb` for tests
- **What:** Storage code uses `idb` (one runtime dependency, about 1.2 kB compressed, ISC license), a thin wrapper that keeps the IndexedDB API but returns promises. Storage tests use `fake-indexeddb` (development only, Apache-2.0), an in-memory IndexedDB, because Vitest runs in Node, which has none. Both are added at their current versions and covered by Dependabot (D-51). The app reaches storage only through one module in `src/storage/`; the timer logic never imports `idb`. Added in slice 7a.
- **Why:** Hand-written transaction handling is where IndexedDB bugs usually hide; `idb` is tiny and very widely used, so the supply-chain cost is small. Keeping it behind one module means it could be swapped without touching the timer logic.
- **Alternatives:** Plain IndexedDB (no runtime dependency, more hand-written code); Dexie (larger, with query features we don't need).

### D-85 Local database: one versioned database, one store per kind of record
- **What:** One IndexedDB database, `logbook`. Each kind of record gets its own store, added by a versioned upgrade in the slice that first needs it: `sessions` and `meta` (7a), `timer` (7b), `presets` (8), `tags` (9), `settings` (10). Each upgrade is tested by opening a database at the previous version with data in it and checking nothing is lost. Sessions are stored in the spec 10.1 shape, keyed by their UUID, with an index on the local date, so saving the same session twice leaves one record (the same rule as uploads, D-16). Discarded sessions never reach storage. If a save fails, the timer keeps going, the page says in words that the session wasn't saved, and the session is kept in memory and saved again at the next timer step; if the page closes first, it is lost. If the database can't be opened at all, the timer still works and the sidebar status changes from "On this device" to **"Not saving"**, with its own icon (so the narrow icon rail shows it without hovering) and a tooltip that says why. **An old tab steps aside for a newer version:** when a newer version of the app in another tab asks to upgrade the database, this tab closes its connection at once and shows "Not saving" with a tooltip asking you to reload the tab; its timer keeps running. The same happens if the browser closes the connection itself (for example when site data is cleared). It never reloads by itself, because until slice 7b a reload loses a running timer. A session that ends in that tab afterwards can't be saved, and the unsaved message says so.
- **Why:** Versioned upgrades are how IndexedDB changes its structure safely; testing each upgrade from the previous version is the browser-side version of a database migration test (Azure SQL, phase 3). Adding stores only when they're used keeps every store backed by code and tests. A UUID key makes saving idempotent. "Not saving" keeps D-57's rule that the status line tells the truth; two words fit on one line, and a changed icon shows the state on the icon rail without relying on a tooltip. Stepping aside has to be built into the old version: tabs already running it can't be changed later, so without it they would block every future upgrade until closed (the same reason a rolling deployment needs the old version to cope with the new schema).
- **Alternatives:** One store with every kind of record mixed together (no indexes, harder upgrades); create all stores now (stores no code uses yet); ignore failed saves silently. Status: "Not saving on this device" (as first built; wraps to two lines). Old tabs: handle the upgrade only on the new side in 7b (old tabs would block it until closed); reload automatically (loses a running timer before 7b).
- **Refined in the PR #8 review (2026-12-10):** the "Not saving" label and icon, and old tabs stepping aside; first found by Claude Code while building 7a.
- **Extended by D-95:** a tab that stepped aside, or whose database is newer than it can open, never takes the timer and offers Reload tab instead.
- **Extended by D-114 (slice 10 planning):** the `settings` store arrives with database version 5, one record per setting keyed by its name.
- **Changed by D-147 and D-162 (redesign):** "Not saving" becomes a line under the card, with a Try again button that opens the database again and saves what was kept in memory. Database version 6 adds the living notes. The words for the tab running the timer once it's out of date aren't designed yet (D-145).
- **Extended by D-170 (redesign):** what the tab running the timer shows once it's out of date. It says to reload only when nothing there is unsaved.

### D-86 What a reload restores
- **What:** A reload or reopen restores a running or paused focus session or break, an offered break, the session dots, and a one-off length once its timer has started (it is part of that run). It doesn't restore an open edit popover or a typed value, a one-off length set before Start, or the discard prompt (the timer comes back as it was, without the prompt). An offered break that wasn't started is dropped if the local date has changed: a new day starts with a fresh focus timer and empty dots. The timer record is saved at each timer step (start, pause, resume, stop, skip, a timer ending), not every second, because remaining time is calculated from timestamps. Saving a finished session and updating the timer record happen in one transaction, so a crash can't leave one done without the other. A timer that ended while the app was closed is recorded at the real moment (D-64), and what comes next follows D-61, D-62 and D-65. Built in slice 7b.
- **Why:** Everything that holds work or earned progress comes back; half-finished input doesn't (restoring an open popover would put focus in a field as the page loads). Saving on steps, not ticks, keeps writes rare. One transaction keeps the session and the timer record consistent: the same all-or-nothing idea as a transaction in Azure SQL. Dropping yesterday's unstarted break matches D-62's fresh start each day.
- **Alternatives:** Also restore a one-off length set before Start (one more value to keep and expire); save the timer state every second (needless writes); keep offering yesterday's break.
- **Confirmed 2026-12-10** in slice 7b planning, as written (first proposed by Claude in the slice 7 plan). Extended by D-87 (the saved record is checked before use) and D-88 (the timer appears only after the saved one is read).
- **Clarified (PR #9 review, 2026-12-10):** "the local date has changed" is judged against when the timer record was last saved, not when the session started: a session from 23:40 that ends at 00:05 offers its break on the new day, with the dots that earned it (D-67). The record is normally last saved when the break is offered. A break-length edit or a Use here while the break is on offer saves it again, and from then on the break counts from that day: a break offered at 23:45 and edited at 00:05 stays on offer after a reload the next day, as it would in a tab left open. Accepted rather than storing when the break was offered (a record format change, D-87): it only keeps an unstarted break until you skip it, and no session is affected. First written here as "since the break was offered", which didn't match the code; Claude Code flagged it before committing.

---

## 2026-12-10 — Phase 1, slice 7b planning (resume and tabs)

### D-87 The saved timer record is versioned and checked before use
- **What:** The in-progress timer (D-86) is stored as one record holding a format version, the timer state and when it was saved. On load it is checked like any outside input: a known version, every field present with the right type, lengths within spec 3.3, and timestamps that parse and make sense (no time in the future beyond a 5-minute clock allowance, the usual allowance for clock skew when checking sign-in tokens, focused time no more than the planned length, stretches inside the session and not overlapping, D-63). If any check fails, the record is deleted, a fresh focus timer starts, and the page says "Couldn't restore the last timer." in words (announced to screen readers) until the next timer step. Saved sessions aren't touched. A console warning names the failed check but never prints the record. Built in slice 7b.
- **Why:** Browser storage can hold a record from another app version, a damaged write, or something edited by hand or by an extension, so it is treated as untrusted input: the same rule as the phase 3 API (spec 9). The version number lets a later slice change the format on purpose. Saying the timer couldn't be restored keeps D-57's rule of telling the truth; silently starting over would look like the app lost track.
- **Alternatives:** Discard silently; try to repair the record (a guess could save a wrong session, and sessions can't be edited later, D-08); trust the stored record (a bad one could crash the app or save a nonsense session).
- **Refined in the PR #9 review (2026-12-10):** the clock allowance is 5 minutes and applies to every saved time. Every stored time is in whole seconds; the first build saved the record's own time with milliseconds, so every real reload failed this check, which the scripted browser check caught (the unit tests' clocks all sat on whole seconds). Extended by D-89: a timer handed over between tabs gets the same checks. Extended by D-95: a new format always comes with a database upgrade.
- **Changed by D-162 (redesign):** new words, shown until the next Start.
- **Changed by D-176 (redesign):** a record that can't be read isn't replaced before the first Start, which reads it once more.

### D-88 The timer appears only after the saved one is read; two start-up edge cases
- **What:** On load, the Timer page waits until the saved timer has been read before showing a timer (normally too quick to notice), so you can't start a fresh timer that a restored one would then overwrite. If the database can't be opened at all, a fresh timer is shown with the "Not saving" status (D-85). Two edge cases: (1) if the upgrade to a new database version is blocked by an older Logbook tab that hasn't stepped aside (D-85), the Timer page says "Close other Logbook tabs to finish updating." and carries on by itself once they're closed; (2) where the browser has no Web Locks (an insecure context, such as the dev server opened from a phone at `http://192.168…`), the tab runs the timer without the one-tab rule (D-81). Built in slice 7b.
- **Why:** Restoring first is the only order in which a reload can't create two versions of the same timer. Waiting on a blocked upgrade is safer than running on a database that is about to change. Web Locks exist only in secure contexts; the live site is HTTPS (phase 4), so that gap is development-only, and refusing to run there would block phone testing in phase 7.
- **Alternatives:** Show a fresh timer at once and swap in the saved one when it loads (a click in between could start a duplicate); refuse to run without Web Locks; give up on a blocked upgrade after a timeout and run without saving (one more state, little benefit).
- **Note:** the Web Locks case was stated as a default in the 7b plan rather than asked; it can change.
- **Changed by D-163 (redesign):** only how it looks.
- **Extended (PR #28 review, 2026-12-22):** a tab lock the browser refuses counts as no tab lock.
  - **The problem:** with all site data blocked, the browser has Web Locks but refuses every request. The code took that for "another tab has it", so the tab said the app is open in another tab, and Use here never worked.
  - **The rule:** when a tab first asks for the lock and is refused, it runs the timer without the one-tab rule, as in (2) above. The database is blocked too, so it also says that sessions aren't being saved (D-162). A refusal that comes later changes nothing, because another tab may have the timer by then.
  - **Why:** the timer works in every trouble state (spec 6.10). "Refused" and "taken" are different answers.
  - **Alternatives:** a message of its own that site data is blocked (one more screen to design, and still no timer); a separate fix before R4 (R4 rebuilds the same message and its tests anyway).
  - **Known limitation:** two tabs opened like this each run their own timer. Neither can save, so they can't overwrite each other.
  - **Found by:** Claude Code in slice R2; in the code since 7b. **Built in** R4. Reaches the repo with R3's docs commit.

---

## 2026-12-10 — Phase 1, slice 7b review (PR #9)

### D-89 A tab that can't save hands its timer over in the Use here message
- **What:** At Use here, the tab in charge saves its timer record as usual (D-81). If that save fails, it sends its current timer state in the hand-over message instead, with any finished sessions it is still holding unsaved (D-85), and only then lets go of the lock. The usual cause is a tab that has stepped aside for a newer database version (D-85), which can happen at every upgrade from slice 8 on while an older tab is open. The tab taking over checks what it receives like stored data: the timer state per D-87 (a failure gives a fresh focus timer and "Couldn't restore the last timer.") and each session against the spec 9 session rules (one that fails isn't saved; the console names the check, never the data). It then saves the sessions and the timer record in one transaction (D-86) and carries on. A hand-over message with no state means the save worked, so the stored record is read as before. The tab taking over never reads the stored record before the hand-over message has arrived, because message delivery and lock grants aren't ordered across tabs. The message carries the timer in its stored format, with its version (D-87), so a newer version of the app can recognise it. Built in the PR #9 review (slice 7b).
- **Why:** Without it, the tab taking over restores the last record that was saved, from before the old tab stopped saving: a timer paused or stopped since then comes back running, and could be saved as a completed session with the wrong focused time, which can't be fixed later (D-08). It has to ship in 7b because the tab that can't save runs old code, which can't be changed once it's running (the same lesson as old tabs stepping aside, D-85). Checking the message like stored data follows spec 9: anything from outside this tab's own memory is untrusted, even from the same site.
- **Alternatives:** Hand over anyway with the last saved record (as first built in PR #9; simplest, can save a wrong session); always send the state in the message, even when the save worked (one path, but two copies to keep consistent); refuse to hand over from a tab that can't save (you could only close it, with the same result as handing over the old record).
- **Known limitation:** reloading or closing a tab that has stepped aside still loses what happened in it since it stopped saving; a reload restores the last saved state. Use here from the newer tab is the safe way to carry on.
- **As built (PR #9 review):** the tab in charge always sends a hand-over message, then lets go of the lock; the message carries the timer and unsaved sessions only when its save failed. Each Use here has its own ID, repeated in the message, so no other tab uses it. The tab that pressed Use here, once it has the lock, waits up to about 3 seconds for that message before reading the stored record; only a tab that closed or crashed before sending makes it wait that long. So closing a frozen tab after the "close that tab" notice takes up to 3 seconds longer to hand over. With no database at all, Use here now carries the timer over too, since the save fails. Chosen over a confirm-receipt handshake, which needs one more message and still has to wait whenever the lock arrives before the message.
- **Found by:** project review of the slice 7b prompt and PR #9, before merge.
- **Changed by D-147 and D-148 (redesign):** the message also carries the task name, the note and any edits the tab couldn't save, checked the same way.
- **Changed by D-172 (redesign):** a tab sends its timer only if something there is unsaved, and a tab that never read the saved timer no longer puts its own over it.

---

## 2026-12-10 — Phase 1, slice 8 planning (presets)

### D-90 Presets change only when nothing is running or paused
- **What:** Presets can be switched, added, edited or deleted only when a focus session is ready to start or a break is on offer. While a session or break is running or paused, the chips, the pencil and **+ Preset** are greyed out but stay focusable (`aria-disabled`, not `disabled`), with a tooltip that says why: "Stop or finish the session to change presets." or "Skip or finish the break to change presets." The timer logic refuses these changes too, so no screen, shortcut or the pop-out (slice 11) can get round the rule (D-69). Switching applies the new preset at once: the ready run takes its length and a one-off edit is dropped (D-35, D-73); the dots keep their count and show at most the new "long break after"; a break on offer is worked out again, and becomes the long break if the count has reached the new number (slice 4 already does both). Saving changes to the selected preset updates the ready timer the same way; deleting the selected preset selects the first remaining one. Built in slices 8a (logic) and 8b (screen).
- **Why:** A run's length can't change once it starts (D-35), so changing presets only between runs means the preset in use is never edited or deleted under a running timer, which removes a whole class of edge cases. Greyed out rather than hidden keeps the timer from jumping when the row disappears, and the tooltip says what to do. `aria-disabled` keeps the chips reachable with the keyboard, so screen reader users hear why too; a `disabled` button is skipped and says nothing.
- **Alternatives:** Switch at any time, with changes applying from the next run (more flexible; editing or deleting the preset in use mid-run becomes possible); hide the chip row during a run (calmer, but the timer moves).
- **Refined in the PR #10 review (2026-12-11):** saving the selected preset always applies like a switch, even when only the name changed, so a pending one-off edit is dropped. One rule ("saving the selected preset resets the ready timer to it") rather than keeping the one-off edit unless the length it overrides changed (more natural, more rules and tests); it only matters if you edit the time and then open the preset editor before starting. Switching to the preset already selected, or saving an edit that changes nothing, changes nothing.
- **Changed by D-150 (redesign):** presets change only before a session, no longer while a break is on offer. The preset's name fades out instead of being greyed out with a reason. The timer logic still refuses other changes.
- **Changed by D-177:** changing or deleting the preset in use keeps a length set for just this once. Only picking a preset drops it.

### D-91 Preset rules; Pomodoro has a fixed ID on every device
- **What:** Up to **8** presets. Names are 1–24 characters after removing spaces at the ends, and unique ignoring upper and lower case (one comparison function, which tags reuse in slice 9). Lengths as in spec 3.3. Any preset can be edited or deleted, except the last one. The default **Pomodoro** has the fixed ID `33388577-12b5-4dfb-988c-96b3f9950429` on every device. It is added once, in the database upgrade step that creates the `presets` store (D-85), never "if missing", so a deleted Pomodoro stays deleted; otherwise it is an ordinary preset. Presets are stored in the spec 10.1 shape; a deleted one is kept with its deleted flag set (a tombstone), hidden, and not counted toward the limit or the name check. Presets are listed in the order they were added. Presets read from storage are untrusted (spec 9): each is checked with the same rules, one that fails is left out with a console warning that names the check (never the record), and if none pass, Pomodoro is used and saved again. Built in slice 8a.
- **Why:** 8 chips fit in two rows. The same name rules as tags (D-42) mean one rule to explain and one function to test. The timer always needs lengths, so the last preset stays. A fixed ID makes every device's Pomodoro the same record, so phase 3 sync merges it by ID (D-16) instead of ending up with one Pomodoro per device; Azure's built-in RBAC roles work the same way, with the same role ID in every tenant. Tombstones let a deletion reach other devices once sync exists (D-16).
- **Alternatives:** A locked, built-in Pomodoro (can't be edited or deleted); no limit on presets; a random ID per device (duplicates after sync).
- **Refined in the PR #10 review (2026-12-11):** a preset record that fails its checks stays in storage, hidden, not counted toward the limit or the name check, with a console warning at each load; it isn't deleted like a broken timer record (D-87). The one exception: when no preset in use passes, the Pomodoro put back (above) is saved under its fixed ID, so it replaces a broken Pomodoro record; other failing records stay. A preset is your own data, not short-lived timer state: a later version may be able to read a record this one can't (for example after a range changes), and a deletion can't be undone. If presets can't be read at all, Pomodoro is used in memory and isn't saved, so stored presets are never overwritten. Names are compared after Unicode normalization (NFC), ignoring case; accented letters count as different letters; length is counted in Unicode characters (code points), so some emoji count as more than one. Alternative: delete a failing record (quieter, can't be undone).
- **Phase 3 note:** the Pomodoro a device adds by itself must never upload as a change. Otherwise a new device could overwrite an edit made on another device, because its local "updated at" isn't a real change; the server's copy wins for it.
- **Changed by D-151 (redesign):** 12 presets.
- **Extended by D-177:** what the panel shows while presets can't be read, and what the saved timer keeps then.

### D-92 Preset editor: new, edit and delete
- **Superseded by D-150, D-151 and D-152.**
- **What:** The editor is the mockup's dialog (D-29) on the edit popover's shell (D-78): "Edit preset" from the pencil on the selected chip, "New preset" from **+ Preset** (empty name, Pomodoro's lengths filled in). It holds the name, the four lengths with their allowed ranges, and **Cancel** / **Save preset**. An invalid value keeps it open, and the message says how to fix it: the slice 6 wording for lengths ("At least 15 min", "At most 180 min", "Whole minutes only", "Enter a number", D-80), plus "Enter a name", "At most 24 characters" and "You already have a preset with this name". Cancel, Esc and clicking outside change nothing. Saving a new preset selects it. With 8 presets, + Preset is greyed out with the tooltip "You can have up to 8 presets." **Delete:** a "Delete preset" text button at the bottom left asks first, inline: "Delete Deep work?" with **Keep** (focused, so a stray Enter or Space is safe; Esc also keeps) and **Delete**; it isn't shown for a new preset or the only preset. Message strings live in the tested logic; the screen only shows them. Built in slice 8b.
- **Why:** Deleting where you edit keeps everything about a preset in one place. Asking first with the safe choice focused is the same pattern as the discard prompt (D-74), because a deleted preset can't be brought back in v1. Messages that name the limit tell you how to fix the value, as in D-80.
- **Alternatives:** Delete on a Settings page (built later); right-click or long-press a chip (hard to discover, awkward with a keyboard).
- **Refined in the PR #10 review (2026-12-11):** "Long break after" counts sessions, so its messages say "At least 2 sessions", "At most 8 sessions" and "Whole numbers only". Two refusals exist only in the logic and never show in normal use: "Your only preset can't be deleted." (the editor doesn't offer Delete then) and "That preset doesn't exist." (the chips only name presets in use).
- **Extended by D-96 to D-99 (slice 8b planning):** the greyed look, the chip row, the editor's layout (New preset fills in Pomodoro's default lengths), and focus and shortcuts.

### D-93 The saved timer record names the selected preset (format version 2)
- **What:** The in-progress timer record (D-86, D-87) moves to format version 2, which adds the selected preset's ID. The selected preset is remembered per device in this record and doesn't sync. The lengths the record holds are used only for a run in progress, which keeps them; upcoming runs use the preset from the presets store. On restore, if the named preset is missing, deleted or fails its checks, a run in progress carries on with its lengths, and once nothing is running the first remaining preset is selected. A **version 1** record (slice 7b, when Pomodoro was the only preset) is read as Pomodoro, whether it is stored or handed over by a 7b tab during an upgrade (D-89), and is saved as version 2 at the next step. Saving a preset change and the timer record happen in one transaction, like a session and the timer record (D-86). Built in slice 8a.
- **Why:** The record already holds this device's timer, so the selection fits there without waiting for the settings store (slice 10). Converting version 1 instead of discarding it matters most during the upgrade itself: a 7b tab left open hands over a version 1 timer (D-89), and discarding it would lose the running session, the exact case D-89 exists for. One transaction stops the presets and the timer from disagreeing after a crash.
- **Alternatives:** Keep the selection in the meta store, or in settings (slice 10) and sync it across devices (later list); discard version 1 records with "Couldn't restore the last timer."
- **Extended by D-104 (slice 9 planning):** format version 3 keeps the chosen tag with the timer as a whole; version 2 and version 1 records are still read.

---

## 2026-12-11 — Phase 1, slice 8a review (PR #10)

### D-94 Presets record when they were added, to keep their order
- **Superseded by D-151.**
- **What:** Each preset has a "created at" time (UTC, whole seconds, the device's clock), used only to list presets in the order they were added (D-91). A new preset's time is always later than every existing one, so it is listed last even if the clock was set back or two are added within a second; equal times are settled by ID, so the order is always the same. Pomodoro's time is when the upgrade that added it ran; a Pomodoro put back because no preset in use passed its checks (D-91) gets the time of that load. Added to the preset shape in spec 10.1. Built in slice 8a.
- **Why:** D-91 lists presets in the order they were added, which needs something to sort by; "updated at" changes on every edit. A time is truthful and simple. In phase 3 the server keeps one copy per preset ID, so devices disagreeing about Pomodoro's time doesn't matter.
- **Alternatives:** A position number (would also support reordering presets, on the later list; not needed until then); sort by ID (random order).
- **Found by:** Claude Code, which flagged it as missing from the spec instead of recording it itself. It also caught, before committing, that the first wording of the D-91 refinement left out the put-back Pomodoro.

---

## 2026-12-11 — Phase 1, slice 8b planning (preset chips and editor)

### D-95 An out-of-date tab never takes the timer; Use here carries the database version
- **What:** A tab is out of date once it has stepped aside for a newer database version (D-85), or when its database turns out to be newer than it can open; in both cases the sidebar shows "Not saving" with the stepped-aside tooltip. From then on it never takes the timer: it stops waiting for the timer lock, hides Use here, and its Timer page says "Logbook was updated in another tab. Reload this tab to use the timer here." with a **Reload tab** button. You press it; the app still never reloads by itself (D-85). If the tab is running the timer when it finds out, it keeps it as before (D-85) and hands it over when Use here is pressed in another tab (D-89), then shows the same message instead of waiting. Use here requests also carry the asking tab's database version. The tab running the timer refuses a request from an older version with a "reload" reply and hands nothing over; the asking tab stops asking, lets go of the handover lock (D-81) and shows the same message. A request with no version (an 8a tab) counts as version 3; one whose version isn't a whole number is ignored, like any malformed message. A request from the same or a newer version is handled as before (D-81, D-89). **Rule for later slices:** a new saved timer format (D-87) always comes with a database upgrade, an empty upgrade step if nothing else changes, so the database version is the one number tabs compare. Built in slice 8b; the refusal is first used at slice 9's upgrade to version 4, when 8b tabs are the old ones.
- **Why:** When the tab running the timer closes or reloads, a waiting tab takes over by itself (D-81). An old tab that stepped aside can't read storage, so it would start a fresh timer, and a later Use here from the newer tab would carry that fresh timer over (D-89) and save it over the running session, which can't be added back (D-08). The self-check closes that path. The version in the request gives newer code a way to turn away a tab that doesn't know it's out of date (one whose storage never opened, say). Both have to ship in 8b, because code already running in a tab can't be changed later (D-85, D-89). Same idea as a rolling deployment: old and new versions run side by side, and clients below the minimum version are told to update instead of being handed data they can't read.
- **Alternatives:** The version in Use here only (misses the automatic takeover when the newer tab closes or reloads); the self-check only (newer code can't turn away a tab that doesn't know it's out of date); compare an app version instead of the database version (one more number to keep in step).
- **Found by:** slice 8b planning, checking the 8a review note ("send the version with Use here") against the code: the lock can change hands with no Use here at all.
- **Known limitation (PR #11 review, 2026-12-12):** if the tab that pressed Use here finds out it is out of date in the few seconds between getting the lock and receiving the hand-over message (D-89), it lets go without using what the message carried, so a timer the old tab couldn't save is lost and the stored record is used. That needs an upgrade to land in those seconds while the old tab can't save; in practice an old tab that can't save because of an upgrade means the asking tab is already out of date and can't ask.
- **First used by D-104 (slice 9a):** database version 4 is the first upgrade with 8b tabs as the old ones; it also ships saved timer format version 3, as the rule above requires.
- **Changed by D-163 (redesign):** only how it looks.
- **Extended by D-170 (redesign):** the words and buttons in the tab running the timer, until Use here is pressed in another tab.
- **Used again by D-178 (redesign):** database version 7 has an empty step, and ships saved timer format 5.

### D-96 Greyed-out chips use two inactive tokens, checked at 3:1
- **Superseded by D-150 and D-165.** One rule stays: greyed-out controls are at least 3:1, checked by the contrast test (D-58).
- **What:** While presets can't change (D-90), the chips, the pencil and **+ Preset** switch to two new color tokens per theme. `text-inactive` colors the text of the other chips and + Preset; `chip-selected-inactive-bg` fills the selected chip, whose name and pencil keep `chip-selected-text`, so the preset in use still stands out. Outlines change to the Lines color. Light: `#80838C` (≈3.5:1 on the background) and `#7A7D86` (≈3.8:1 with the selected chip's text). Dark: `#71747E` (≈3.9:1) and `#7A7D87` (≈4.4:1). Active chips: primary text with a `border-strong` outline; the selected chip as before (≈15:1); + Preset with a dashed `border-strong` outline and secondary text. The contrast test (D-58) gets a third tier: inactive pairs at least 3:1 in both themes. The greyed tooltip uses the page's existing tooltip, which shows on hover and on keyboard focus and is read by screen readers. A click or Enter on a greyed control does nothing (Space: D-99). With 8 presets, + Preset always says "You can have up to 8 presets.", even while a session or break runs, because stopping wouldn't make room.
- **Why:** WCAG sets no contrast minimum for inactive controls, but greyed chips still tell you which preset is running and why nothing reacts, so they should stay readable. Tokens give the same result on every background and let CI check it; one opacity setting gives 3.2:1 in light and 4.7:1 in dark, and a test can't check it because the result depends on what's behind it.
- **Alternatives:** Opacity on the whole row (one rule, uneven between themes, can't be tested); existing tokens only (secondary text and a Lines outline; the selected chip keeps its full dark fill and doesn't look inactive).

### D-97 The chip row wraps, centered
- **Superseded by D-150.** Names of presets are now cut short in the row (D-109).
- **What:** The chips wrap onto more rows, centered, as in the mockup. Names are never shortened: a name has at most 24 characters, so the widest chip (a 24-character name, 180 / 30, selected, with its pencil) is about 330 px, which fits on one line at 720 px and wider. In a narrower window, a label that doesn't fit wraps onto two lines inside its chip, which grows taller; nothing is cut off. Eight typical chips take about 2 rows on a laptop and 3 at the icon-rail width (D-56). The chips are toggle buttons (`aria-pressed`) in a group labelled "Presets", each its own Tab stop, with no arrow-key navigation (number keys are on the later list). Each chip's accessible name starts with the preset's name and spells out the lengths ("Pomodoro, 25 minute focus, 5 minute break"), like Today's spoken form (D-82). The pencil's accessible name says which preset it edits ("Edit the Pomodoro preset"); its tooltip is "Edit preset". **+ Preset**'s accessible name is "New preset", the title of the editor it opens; the "+" is hidden from screen readers, and the name still contains the visible word, so speech control can still say "click Preset".
- **Why:** Every preset stays in view, including + Preset at the end. The timer moves down only when a preset is added or deleted, which can't happen while anything is running (D-90), so it never moves mid-session.
- **Alternatives:** One row that scrolls sideways (the timer never moves, but chips can hide off-screen and mouse users need Shift+wheel); wrap on wide windows and scroll below 720 px (two layouts to build and check).
- **Known limitation:** on a phone the row can take 4 or more rows; revisit with the phone PWA (phase 7), like D-56.
- **Refined in the PR #11 review (2026-12-12):** narrow windows and + Preset's spoken name. The first wording said the widest chip fits every supported width, but at a 400 px window the content column is about 273 px; the browser check showed the long label wrapping inside its chip, and Claude Code asked instead of changing the docs. Alternatives: tighter chips below 720 px (a 330 px chip still doesn't fit, so labels wrap anyway); shortening names with "…" below 720 px (similar names become impossible to tell apart). + Preset was first built with its visible text as its name, which screen readers read as "plus Preset"; "Add preset" was the other option.
- **Extended by D-109 (PR #13 review):** a name without spaces that is wider than a whole line breaks inside, so nothing scrolls sideways at 320 px.

### D-98 Preset editor: the mockup's layout, opening in the same place every time
- **Superseded by D-150.**
- **What:** The editor follows the mockup's layout: the title ("Edit preset" or "New preset"), the name on top (focus starts there, its text selected), the four lengths in a 2×2 grid with their units ("min", "sessions"), then **Cancel** / **Save preset**, with **Delete preset** at the bottom left (D-92). Fields and buttons are 44 px tall, so they need no separate press areas (D-80 is for the compact time popover). Each length shows its allowed range under it ("15–180 min", "2–8 sessions"), and that line becomes the field's message when its value is invalid, as in the time popover (D-80); the name's message appears under the name. This replaces the mockup's single range line. It has the edit popover's behavior (D-78): it sits over the page, Tab stays inside it, Enter in a field saves, Esc cancels, and a click outside cancels and does nothing else. It opens just below the chip row, centered on the row, whichever chip opened it; it is 360 px wide, or the window width minus 32 px if that's narrower, and scrolls inside if the window is too short. Where the browser has no anchor positioning, it sits in the middle of the window, like the time popover. No close button: Cancel and Esc already close it. **New preset** fills in Pomodoro's default lengths, 25 / 5 / 15 after 4, not those of an edited Pomodoro (clarifies D-92). If another tab takes the timer with Use here while the editor is open, it closes without saving, like the time popover (D-81).
- **Why:** A name and four numbers is a bigger job than one number, so full-size fields suit it better than the compact look. Opening in one place avoids an editor that jumps to the edge of a wrapped row (D-97). A message under each field says which one to fix.
- **Alternatives:** The compact D-80 look, about 280 px wide (cramped; long messages wrap); the mockup's size, opening at the chip that opened it (moves around with wrapped rows).

### D-99 Keyboard focus and shortcuts around the preset editor
- **Superseded by D-150 and D-152.**
- **What:** In the spirit of D-77. **Save preset** (edit or new) moves focus to Start/Pause, because saving resets the ready timer (D-90), so the next Space starts the new length. Save with an invalid value keeps the editor open and moves focus to the first invalid field, its text selected; its message is announced. **Cancel** or **Esc** returns focus to what opened the editor (the pencil or + Preset). A click outside leaves focus where you clicked. A confirmed **Delete** moves focus to Start/Pause (the selected preset may have changed, and the pencil it came from may be gone). While the delete confirmation shows, the rest of the editor can't be used (Tab moves between Keep and Delete only); **Keep**, or Esc, closes the confirmation and returns focus to Delete preset, and a second Esc cancels the editor. Space, E and S (and T from slice 9) are ignored while the editor or its confirmation is open (extends D-75). Space on a greyed-out chip, pencil or + Preset acts as the Space shortcut, start or pause, instead of pressing the control, which would do nothing (extends D-75). **The preset row counts as part of the timer's controls (extends D-77):** after any step (an edit saved, Stop, Skip break, Discard, a timer reaching zero, Save preset, a confirmed Delete) and after a chip switch, if keyboard focus was on a chip, the pencil or + Preset, it moves to Start/Pause. Because focus leaves the chip, a switch is announced politely to screen readers ("Deep work selected").
- **Why:** Same lesson as D-77: after a step, Space should start or pause. Returning to the opener after Cancel is the usual dialog pattern and matches Cancel on the time edit. Without the greyed-control rule, a click on a greyed chip during a run leaves focus on it, and Space no longer pauses. Without the preset-row rule, focus left on a chip after S or a timer reaching zero sits on a chip that becomes active when the break is offered, and the next Space switches the preset instead of starting the break (it can even turn a short break into a long one). One rule for the whole row also covers a chip switch, after which Space starts the new length.
- **Alternatives:** Always return focus to what opened the editor (after Save, Space would press the pencil and reopen the editor); Save and Delete to the selected chip (Space does nothing there). For the chip row: steps move focus off the row, but a switch leaves focus on the chip and Space on the selected chip starts or pauses (keeps the usual toggle behavior, two rules); fix only the case after a step (after a switch, Space does nothing).
- **Refined in the PR #11 review (2026-12-12):** the preset-row rule and the switch announcement. Found from Claude Code's own review note (focus stayed on a chip after a switch, and after S during a run); following it through showed the wrong action: once the break is offered, Space on that chip switches presets.
- **As built (PR #11 review):** a chip switch, Save preset and a confirmed Delete always move focus to Start/Pause, since they are pressed in the row or the editor, without checking where focus was. That differs from "if keyboard focus was on a chip" only in Safari, where a click doesn't focus a button (nor does a tap on iPhone): there it also happens when focus was elsewhere.
- **Extended by D-115 (slice 10 planning):** with keyboard shortcuts off, Space on a greyed-out control does nothing, like the control itself.
- **Extended by D-121 (slice 11b planning):** in the pop-out, the preset switcher (a select) keeps focus after a switch, because on Windows the arrow keys change a closed select at each press; Space on it while it is greyed out starts or pauses, as on a greyed chip.

---

## 2026-12-12 — Phase 1, slice 9 planning (tags)

### D-100 A new focus session keeps the last tag
- **What:** The chosen tag belongs to the timer, not to one run. It stays chosen for every following focus session: after a break, Stop, a discarded session, an auto-end, a reload or Use here, and on a new day. It changes only when you choose another tag or "No tag", or when the tag is deleted (D-103). A focus session is saved with the tag chosen when it ends, since the tag can be chosen before or during a session (D-09). Breaks have no tag; during a break the Up next line names the tag the next session will get: "Up next: Focus · Session 3 · 25:00 · AZ-104 study" (with no tag the line is unchanged). The chosen tag is kept in the saved timer record (format version 3, D-104), so it is remembered per device and doesn't sync, like the selected preset (D-93). Built in slices 9a (logic) and 9b (screen).
- **Why:** Sessions can't be fixed afterwards (D-08), and back-to-back Pomodoros are usually on the same work, so forgetting to pick the tag again, which leaves the session untagged for good, is the likelier mistake. The tag stays in view on the timer and in the Up next line, which guards against the opposite mistake (an old tag on new work). Keeping it across days avoids a reset nobody sees happen. TickTick keeps the linked task between focus sessions (a functional reference only).
- **Alternatives:** Every focus session starts with no tag (the slice 4 logic; one more pick per session, and a forgotten pick can't be undone); keep it until the local date changes, like the session dots (D-62; one more rule, and the reset at midnight shows no sign).
- **Resolves:** the open question since slice 4 (the logic started each fresh focus timer untagged).
- **Extended by D-108 (PR #13 review):** in a narrow window the Up next line wraps only between its parts, never inside the tag name or the time.
- **Changed by D-147 and D-154 (redesign):** the task name stays on the card in the same way. The tag also changes when you enter an earlier task's name, use Start a session on a tag's page, or choose Work on this again.

### D-101 Tag picker: a soft pill below the time, with a picker you can type into
- **What:** Mockup option B on the design canvas (row "Tag picker options (slice 9)", drawn in the D-79 colors; chosen 2026-12-12). It sits below the time during focus, ready, running or paused, in the spot the Up next line takes during a break. With a tag chosen it is a small soft pill: the tag icon (12 px) and the name in 13 px primary text on the Lines color, 28 px tall, fully rounded, no outline or chevron (≈13.5:1 light, ≈11.9:1 dark; the pair is added to the contrast test, D-58). With no tag it shows "Add tag" with the tag icon in secondary text and no fill. Either has a 44 px press area (as in D-80), the hand cursor, and the surface color behind it on hover and while the picker is open. Its accessible name says the state ("Tag: AZ-104 study. Change tag" or "Add a tag"). Pressing it, or T, opens the picker: a 248 px panel just below the pill, centered on it, with the `border-strong` outline, a 10 px radius and no shadow, like the other popovers. At the top is a field without a box, "Find or create a tag" (focus starts there), with a line under it; then "No tag" and the tags A–Z (ignoring case, numbers in order), each row 44 px tall, with a check on the current one and the keyboard's row tinted with `accent-tint`. The list scrolls after about five rows. Typing filters the list (a match anywhere in the name, ignoring case), and "No tag" hides while filtering. If the typed name matches no tag exactly, the last row is "+ Create tag “…”" in the accent color, highlighted when nothing else matches; at 30 tags it says "You can have up to 30 tags." and over 24 characters "At most 24 characters" instead, and does nothing. Up and Down move, Enter picks the highlighted row, Esc or a click outside closes it with no change, and that click does nothing else (D-78). Picking or creating a tag applies it at once (D-09) and moves focus to Start/Pause; Esc returns focus to the pill; a click outside leaves focus where you clicked. It is an ARIA combobox: the field controls a listbox, and the highlighted row is announced. It closes without applying if another tab takes the timer (Use here, D-81) or the tab goes out of date (D-95). The pill counts as one of the timer's controls for D-77, like the preset row (D-99), because it disappears when a break is offered. T opens the picker during focus in any state and does nothing during a break; shortcuts are ignored while it is open; T is listed in the footer in every state (D-75). Built in slice 9b.
- **Why:** It is calm when empty (only quiet text) and clear when set (a small filled pill, like the tags in Things 3), and its shape differs from the outlined 44 px preset chips above it, so the two rows aren't confused. Typing to filter reaches any of 30 tags quickly from the keyboard, and creating from the picker means the first tag doesn't need a trip to the Tags page. 44 px rows keep the touch-target rule (spec 6.3). Moving focus to Start/Pause after a pick is the D-77 lesson: the next Space starts the session.
- **Alternatives:** The mockup's outlined button, slimmed to 32 px (option A; the most obviously a button, and always the busiest); plain text, never a container (option C; the quietest, but a chosen tag looks almost the same as "Add tag"). For the picker: a plain list with no typing, with tags created only on the Tags page (a long list, and a trip to another page for the first tag); the browser's `<select>` (accessible for free, but no creating and its open list can't be styled).
- **Extended by D-106 and D-107 (slice 9b planning):** what shows while tags can't be read (D-106); the chosen pill's hover look, Tab, announcements and other picker details (D-107). For the chosen pill, D-107 replaces "the surface color behind it on hover and while the picker is open" with a fill one step darker; "Add tag" keeps the surface color.
- **Changed by D-108 (PR #13 review):** with no tag, the pill's accessible name is "Add tag", not "Add a tag", so it contains the visible words (WCAG 2.5.3).
- **Changed by D-154 (redesign):** new look and words. "No tag" is last in the list, and tags unused for a month show only when you type.

### D-102 Tags page: rename and delete in place; sessions keep a deleted tag's ID
- **What:** The Tags page lists the tags A–Z under "Tags" with a count ("12 of 30"), with a New tag field and an Add button at the top (Enter adds). Each row has the name, a pencil to rename (the row becomes a field with Save and Cancel; Enter saves, Esc cancels) and Delete, which asks first in the row: "Delete AZ-104 study? Past sessions will show no tag.", adding "The current session will be saved without a tag." when the tag is chosen for the session in progress. Keep is focused, so a stray Enter or Space is safe, and Esc also keeps (as in D-92). Messages: "Enter a name", "At most 24 characters", "You already have a tag with this name", "You can have up to 30 tags." With no tags yet, one line says what tags are for. Focus: after Add it stays in the field; after Save or Cancel it returns to the row's pencil; Keep returns it to Delete; after a confirmed Delete it moves to the next row's pencil, else the previous row's, else the New tag field. The rules follow presets (D-91): names 1–24 characters after trimming, compared with the one name function (`names.ts`: NFC, ignoring case); up to 30 in use; stored in the spec 10.1 shape, keyed by UUID; no default tags. A deleted tag is kept with its deleted flag and a new updated-at (a tombstone, D-16), hidden, and not counted toward the limit or the name check, so its name is free again. Tags read from storage are checked like presets; one that fails stays stored, hidden, with a console warning that names the check and never prints the record. **Sessions are never rewritten (D-08):** a session keeps the tag ID it was saved with, and everything that reads sessions (Stats, export) treats a deleted or unknown tag ID as no tag. That is how "deleting a tag leaves its sessions untagged" (D-09) works. Built in slices 9a (rules and storage) and 9c (the page).
- **Why:** Editing in place keeps a page of names calm and quick, with no dialog for a single field. The same rules and messages as presets mean one thing to learn and one comparison function to test. Keeping a session's tag ID and reading a tombstone as "no tag" fits append-only sessions and sync: in phase 3 the tag ID in a session still points at a real, deleted, tag row, so references in the database stay valid (a soft delete).
- **Alternatives:** A dialog per tag, like the preset editor (reuses that code; one more click, and a lot of dialog for one field); rename and delete inside the picker, with no Tags page (a crowded picker, and the sidebar link already exists). For sessions: set their tag ID to none when the tag is deleted (rewrites append-only records, and other devices' copies would disagree until sync).
- **Phase 3 note:** tag rows are never hard-deleted while sessions point at them, except when the account is deleted. In Azure SQL, a unique index on the user and the normalized name, filtered to tags that aren't deleted, enforces D-42 the same way; a session's tag ID must belong to the signed-in user (spec 9).
- **Refined in the PR #12 review (2026-12-12):** two details Claude Code raised for 9c. **At the limit:** the rules check the limit before the name, as for presets, so at 30 tags an empty name gets the limit message; the Tags page shows the limit before anyone types: "You can have up to 30 tags." under the New tag field, with the field and Add greyed out (still focusable, the message as their tooltip), like + Preset at 8 (D-96); renaming and deleting still work. Alternatives: the limit only after pressing Add (as first built); the name check first (the limit shows only after a valid name). **The current-session sentence:** "the session in progress" means a focus session that is running or paused; with a ready focus timer or a break, deleting the chosen tag just turns the pill back to "Add tag", so the sentence isn't added. A tab that doesn't run the timer can't tell from memory, so it reads the saved timer record when the confirmation opens, checked as on load (D-87); the tab running the timer saves at every step, and choosing a tag is one, so the record is current. If it can't be read or fails a check, the sentence is left out. Alternatives: ask the tab running the timer over the tab channel (always current, but a new request and answer with a timeout, and tabs from before 9c never answer); leave the sentence out in other tabs (the warning disappears exactly when the session is out of sight).
- **Extended by D-110 (slice 9c planning):** the page's look, always-visible row actions, and a read-only list while tags can't be read.
- **Changed by D-148, D-152 and D-154 (redesign):** deleting doesn't ask, and there's no Tags page. A session's tag can now be changed by you. Tombstones, A to Z order and "a deleted tag reads as no tag" stay.

### D-103 Tag changes are checked inside the database and announced to other tabs
- **What:** Creating, renaming and deleting a tag each run in one IndexedDB transaction that reads the stored tags again and checks the 30-tag limit and the unique name there, not against a tab's copy in memory, so two tabs can't both add "Writing" or a 31st tag; the one that loses gets the usual message. After a change is saved, the tab tells the other Logbook tabs on a BroadcastChannel, and each reads its tags from the database again, so open pickers and Tags pages update. The message carries no tag data, so there is nothing in it to trust. The Tags page works in every tab (D-81). The tab running the timer drops a chosen tag that is no longer in use, deleted here or in another tab, in any timer state, including during a session: the timer then shows "Add tag", and the session is saved with no tag. When the delete happens in the tab running the timer, the tag and the timer record are saved in one transaction (as presets are, D-93). If a session ends before another tab's message arrives, it keeps the deleted tag's ID, which reads as no tag anyway (D-102). When tags can't be read (no database, or a tab that is out of date, D-95), the picker and the Tags page say so and change nothing, and the chosen tag is kept as it is rather than cleared on a guess. Built in slice 9a.
- **Why:** Only one tab runs the timer, but tags can change from any tab, so the database is the one place that sees every change in order (IndexedDB runs write transactions on the same store one after another). Checking there is the browser's version of a unique constraint in Azure SQL. Dropping a deleted tag from the running session keeps what the picker shows and what is saved the same. Keeping the chosen tag when tags can't be read avoids clearing a real tag because of a storage problem.
- **Alternatives:** A running session keeps its tag until it ends (the running timer never changes because of another tab, but the session is saved with a tag the screen doesn't show); only the tab running the timer can change tags, with the Tags page read-only elsewhere (no races at all, but against D-81 and confusing). For the message: send the changed tags in it (one fewer read, but data from another tab would have to be checked like stored data, D-89).
- **Extended by D-170 (redesign):** new words while tags can't be read, and a tag's page can't be renamed or deleted then.

### D-104 Saved timer format version 3 holds the chosen tag; database version 4 adds the tags store
- **What:** Format version 2 already kept a tag on the focus run, but a break has none, so a kept tag (D-100) would be lost at every break. Format version 3 moves the chosen tag to the timer as a whole (a UUID or none); the focus run no longer has its own. A new check, `tag_id`, fails a record whose tag isn't a UUID or none, and the record is then discarded as in D-87. Version 2 and version 1 records are still read, whether stored or handed over by an older tab (D-89): the tag comes from a focus run, otherwise there is none; version 1 is read as Pomodoro (D-93); either is saved as version 3 at the next step. Database version 4 (one new upgrade step) adds the `tags` store, keyed by ID, with no records; it ships the format change, as the D-95 rule requires. A session's tag ID gets the same UUID-or-none check, stored or handed over (D-89). The upgrade test opens a version 3 database holding sessions, meta, a version 2 timer record in the middle of a session, and presets (including a deleted one and a broken one), upgrades it, and checks that every record is unchanged and the tags store is empty. This is the first real use of D-95: an 8b tab (version 3) asking for the timer gets the reload reply, and an 8b tab running the timer hands over its version 2 timer, which version 4 reads. Built in slice 9a.
- **Why:** One field for one fact. Reading older formats matters most during the upgrade itself: an 8b tab left open hands over a version 2 timer (D-89, D-93), and discarding it would lose the running session.
- **Alternatives:** Keep format version 2 and start each focus session untagged (rejected with D-100); keep version 2 and keep the chosen tag in the meta store (two records would hold the timer's state, and the one-transaction rule, D-86, would have to include meta); a version 3 that keeps both the run's tag and a separate "next tag" (two fields to keep in step).
- **Changed by D-147 (redesign):** saved timer format version 4 adds the task name; database version 6 ships it. Version 3 is read as a timer with no name.
- **Changed by D-178 (redesign):** saved timer format version 5, for notes; database version 7 ships it.

---

## 2026-12-12 — Phase 1, slice 9a review (PR #12)

### D-105 A tag change that couldn't be saved says so where it was made
- **What:** If adding, renaming or deleting a tag can't be saved (the write fails, or the tab loses the database in the middle of the change), nothing changes, and the message "Couldn't save the tag. Try again." shows where that change's other messages show: under the New tag field or the rename field, in the row for a delete, and in the picker's Create row. It is read out to screen readers (politely), and what was typed stays in the field. It goes away at the next edit or try. A tab that can't reach the database at all already says tags can't be read and offers no changes (D-103); this covers a failure during a change. One wording for every case. Built in slices 9b (picker) and 9c (Tags page).
- **Why:** A rename or delete that silently didn't happen is easy to miss, and the sidebar's "Not saving" is far from where the person is looking. One sentence in place says what happened and what to do, and the advice is the same whichever change failed.
- **Alternatives:** A message per action ("Couldn't add the tag.", "Couldn't rename…", "Couldn't delete…"; three wordings for the same advice); no message, relying on the sidebar status (a failed delete is easy to miss).
- **Found by:** Claude Code in PR #12: the storage layer reports a failed tag change, but no words existed for it.
- **Extended by D-109 (PR #13 review):** a retry that fails the same way is read out again.
- **Changed by D-162 (redesign):** one message for every failed change: "Couldn't save that. Try again."

---

## 2026-12-12 — Phase 1, slice 9b planning (tag picker)

### D-106 While tags can't be read, the screen keeps the names it last read
- **What:** The usual cause is a tab running the timer that has stepped aside for a newer version (D-85): its timer keeps running, but it can't read storage, so its tag list is gone while the chosen tag is kept (D-103). The session log also keeps the last list it read successfully, for display only, and the pill and the Up next line keep showing the chosen tag's name from it. Tag changes stay blocked: pressing the pill or T opens the picker with only the line "Tags can't be changed in this tab right now." (no field and no list; Esc, Tab or a click outside closes it). A chosen tag whose name was never read (the first read failed) shows as a plain "Tag" pill, and the Up next line ends "· Tag". The last list is never used to check or change anything: choosing a tag, the drop rule and the checks still use only a fresh read (D-103). Built in slice 9b.
- **Why:** In the common case nothing has actually changed, so the old name is still right. Hiding it, or showing a plain "Tag", would make the session look untagged or vague while it still carries that tag, saved or handed over (D-89). Keeping display separate from the rules keeps 9a's guarantee that nothing is decided on stale data.
- **Alternatives:** Hide the pill and the tag in Up next until tags can be read (calmer, but the session carries a tag you can't see); always show a plain "Tag" pill with the same picker message (nothing extra to keep, but the name is lost in the common case).
- **Extended by D-110 (slice 9c planning):** the Tags page shows the same last list, read-only, under the message.
- **Changed by D-162 (redesign):** while sessions can't be loaded, the sidebar leaves the tags out instead of showing the last ones read. The pill and its list in that state aren't designed yet (D-145).
- **Extended by D-170 (redesign):** the tag and its list in that state are drawn now. "Tags can't be changed right now." replaces the words above, and the sidebar of an out-of-date tab keeps the tags it last read.

### D-107 Tag picker details: a darker pill on hover, Tab closes it, picks are announced
- **What:** The chosen pill turns one step darker on hover and while the picker is open: its fill changes from the Lines color to `border-strong` (primary text ≈12.2:1 light, ≈9.3:1 dark; the pair joins the contrast test, D-58). "Add tag" gets the surface color behind it, as in the mockup. Tab and Shift+Tab close the picker with no change and put focus back on the pill, as Esc does; Tab then carries on through the page. Picking or creating a tag announces "AZ-104 study chosen" or "No tag chosen" through the timer's polite status region, because focus moves to Start/Pause (as a preset switch is announced, D-99). The highlight starts on the current choice; while typing, it is on the first match, or on Create when nothing matches. When the timer moves to a new step while the picker is open (a session reaching zero or auto-ending), or another tab takes the timer, the picker closes with no change, and focus moves to Start/Pause if it was in the picker (D-77). Create adds the tag, then chooses it; a refusal or a failed save (D-105) shows in the Create row; if the timer has moved to a break in between, the tag is added but not chosen. A change made in another tab (D-103) refreshes the open list; if the highlighted row disappears, the highlight moves to the first row. Built in slice 9b.
- **Why:** A darker step keeps the pill a pill while showing that it can be pressed; a white fill with an outline would look like a different control. Unlike the other popovers (D-78), the picker is a search field over a list with a single stop, so keeping Tab inside would do nothing and feel like a trap; closing with no change keeps "nothing changes unless you pick". The announcement says what happened when focus jumps away. The other details follow the time popover and the preset row.
- **Alternatives:** For hover: a white fill with a `border-strong` outline, like the secondary buttons (reads as a different control while you hover); no change, only the hand cursor (no sign for mouse users that it can be pressed). For Tab: stay inside like the other popovers (with one stop, Tab does nothing); pick the highlighted row, as some autocomplete fields do (a stray Tab would change the session's tag).
- **Refined in the PR #13 review (2026-12-12):** two details Claude Code raised. **Every pick is announced,** even when it changes nothing (picking the tag that is already chosen): the picker still closes and focus still jumps to Start/Pause, but a status region only speaks when its text changes, so the second "AZ-104 study chosen" was silent and a screen-reader user couldn't tell whether Enter worked. The message is cleared and set again. Alternatives: stay silent (only the focus landing on "Pause, button" says something happened); say "AZ-104 study is already chosen" (clearer, one more message). **A create that finishes after the picker was closed is still chosen:** Enter on Create asked to create and choose, so the save finishes that job, announced, with focus left where it was; the timer still refuses it during a break or in a tab that no longer runs the timer. A save takes milliseconds, so this needs an Esc or a click away in that instant, or a slow database. Alternatives: closing cancels the choice (the tag is still added, since the save can't be taken back, but you'd have to pick it yourself); ignore Esc and clicks until the save finishes (a slow save would make the picker feel stuck).
- **Changed by D-154 (redesign):** new look, and the list changes noted on D-101.

---

## 2026-12-12 — Phase 1, slice 9b review (PR #13)

### D-108 The empty tag pill is named "Add tag"; the Up next line wraps only between its parts
- **What:** Two changes to decisions already on `main`, both raised by Claude Code in PR #13. **The pill's accessible name:** with no tag chosen it is "Add tag", the same words it shows, instead of "Add a tag" (D-101). With a tag, "Tag: AZ-104 study. Change tag" stays, since it contains the visible name. **The Up next line in a narrow window** (D-100): it wraps only between its parts, never inside the tag name or the time, so at 400 px it reads "Up next: Focus · Session 3 · 25:00 ·" on the first line and "AZ-104 study" on the second. Two 14 px lines (21 px each) fit the 44 px slot, so nothing below it moves. Built in the PR #13 review fix (slice 9b).
- **Why:** WCAG 2.5.3 (Label in Name) asks that a control's accessible name contain its visible text, so a speech-control user (Windows Voice Access, Dragon) can say "click Add tag"; "Add a tag" doesn't contain "Add tag". It is the same approach as + Preset, named "New preset", which contains "Preset" (D-97). Breaking inside a name ("AZ-104" / "study") makes the tag hard to read; breaking between parts is the same idea as a chip label wrapping inside its chip (D-97).
- **Alternatives:** For the name: "Add tag, none chosen" (passes and states the state, but more to hear on every Tab); keep "Add a tag" (fails 2.5.3). For the line: drop "Session 3" below 720 px so it usually fits on one line (narrow windows say less, and it's a second layout to test); let the browser break anywhere (can split a tag name).
- **Extended by D-109 (PR #13 review):** a name without spaces that is wider than a whole line still breaks inside, as the only exception.
- **Clarified (PR #14 review):** "nothing below it moves" holds at 400 px and wider, and for tag names with spaces. At 320 px, a 24-character name without spaces breaks inside (D-109), so the line can take up to four lines and the Start and Stop buttons sit lower during a break than during focus. Accepted: nothing scrolls sideways, and only the rare name without spaces in the narrowest window does this.
- **Changed by D-145 and D-154 (redesign):** the Up next line now names the task, so its rule for wrapping goes. The empty pill reads "Add a tag". Spoken names still include the words on screen.

### D-109 Two fixes made once for the whole app in slice 9c: repeated failure messages and long names
- **What:** Two gaps Claude Code found in the PR #13 review fix are fixed once, everywhere they apply, in slice 9c, which adds the Tags page with the same messages and names. **Repeated failure messages:** every D-105 message ("Couldn't save the tag. Try again."), in the picker's Create row and on the Tags page, goes through the same repeat-aware status region as the timer's announcements (`useStatusRegion`, D-107), so a retry that fails the same way is read out again; until then, a second failure in a row is silent in the picker. **Long names:** wherever a preset or tag name shows (preset chips, the tag pill, picker rows, the Up next line, Tags page rows and fields), a name moves to the next line whole and breaks inside only when it is wider than a whole line, so nothing scrolls sideways at 320 px; until then, a 24-character name without spaces (24 × "W") scrolls the page sideways by 38 px at 320 px. The 9c browser check includes 320 px with such a name. Also in 9c: the Up next pieces are keyed by position, not by their text (a tag named like another piece, "Session 3 ·", would repeat a key). **Refined in the PR #14 review:** the same 320 px rule covers the floating parts: the tag picker, the edit popover and the preset editor stay at least 16 px from each edge of the window, and none shows a sideways scrollbar of its own; the preset editor's 2×2 grid lets its columns shrink so a length's unit ("sessions") fits. Until then, at 320 px the preset editor scrolls sideways inside for every preset, and the picker touches the window's right edge (both since slices 8b and 9b). The fix to the preset delete question's wrapping (PR #14 "Worth a look" 8) is part of this decision.
- **Why:** Both gaps appear in more than one place, and 9c adds more of them, so one rule and one test each beats a fix per place. Neither blocks 9b: a second failure in a row needs storage to keep failing, and only names without spaces overflow. 320 px matters because WCAG 1.4.10 (Reflow, level AA) checks content at 320 CSS px, which is a 1280 px window at 400% zoom.
- **Alternatives:** Fix both in PR #13 now (another round, and the chips and the Tags page would need the same work again); leave the repeated message silent (a screen-reader user can't tell the retry happened); accept the overflow until the phone work in phase 7 (fails Reflow at 400% zoom for long names without spaces).
- **Found by:** Claude Code in the PR #13 review fix ("Worth a look" 11, and a check at 320 px); the floating parts by Claude Code's 320 px screenshots in PR #14.
- **Changed by D-150 and D-154 (redesign):** presets, tags in the sidebar and the task name on the card are cut short with "..." instead of wrapping. Repeated messages, 320 px and the 16 px margin stay.

---

## 2026-12-12 — Phase 1, slice 9c planning (Tags page)

### D-110 Tags page: a plain list like Stats, always-visible row actions, a read-only list when tags can't be read
- **Superseded by D-154.**
- **What:** Mockup option A on the design canvas (row "Tags page options (slice 9c)", drawn in the D-79 colors; chosen 2026-12-12). The page uses the Stats page's plain style: the title "Tags" (32 px) with a count under it in secondary text ("6 of 30 tags"), then the New tag field (44 px, `border-strong` outline on the surface color, up to 340 px wide) with an outlined Add button, then the tags A–Z, left-aligned and up to 560 px wide. Rows sit on the page, at least 52 px tall, divided by thin lines in the Lines color, with no card. Each row shows the name (15 px) and two icon buttons in secondary text, 44 px each and always visible: a pencil ("Rename AZ-104 study", tooltip "Rename") and a bin ("Delete AZ-104 study", tooltip "Delete"). Renaming turns the row into a field with an accent outline, Save (accent) and Cancel (text). The delete confirmation (D-102) shows its question in 15 px medium weight and the sentences in 13 px secondary text, with Keep (outlined, focused) and Delete (a text button); Keep or Esc returns focus to the row's bin. While tags can't be read, the page shows "Tags can't be changed in this tab right now." above the last list read (D-106), read-only, with no New tag field and no row buttons; if no list was ever read, only the message. The empty state says "No tags yet. Add one here, or from the tag pill below the timer." Each change is read out through the page's repeat-aware status region (D-109): "AZ-104 study added", "Renamed to AZ-104 Study", "AZ-104 study deleted". Renaming a tag to another letter case of its own name is allowed (the name check compares only with the other tags), and renaming the chosen tag changes the pill and the Up next line at once. The browser tab title is "Tags · Logbook". No session counts per tag (phase 2). Built in slice 9c.
- **Why:** The same plain style as Stats keeps the app one system and is the calmest of the three options, closest to the lists in Things 3. Quiet icon buttons that are always there work by touch, mouse and keyboard alike, with nothing hidden until found. The read-only list follows D-106: a tab that stepped aside, where nothing has really changed, doesn't go blank.
- **Alternatives:** Layout B, a white card with the New tag row inside (tidy, but the only panel on a full page, so it stands apart from Stats and the Timer); layout C, soft filled rows like the tag pill (echoes the pill, but 30 filled rows make a heavier page). Row actions shown only on hover or keyboard focus (calmest, like Things 3, but no hover on a phone and hidden until found); one "…" menu per row (tidy, an extra step every time). Only the message while tags can't be read (the page goes blank in a tab where nothing changed).

---

## 2026-12-13 — Phase 1, slice 10 planning (alerts and settings)

### D-111 The chime and notification come only when a countdown reaches zero, noticed within 2 minutes
- **What:** The end-of-session alert (D-41) plays when a focus session's or a break's countdown reaches zero, and only in the tab running the timer (D-81). The app must notice the end within **2 minutes** of when it really happened (D-64). There is no alert for Stop, Skip break or Discard (you did it yourself), for an auto-end after 60 minutes of pause (D-13, D-65: you have been away for an hour), for a timer that ended while the app was closed (D-66), or for an end noticed more than 2 minutes late (the laptop was asleep or the tab frozen); in those cases the screen just shows the new state. The end is caught by a single timer set for the exact end moment whenever a countdown starts running (Start, Resume, or a running timer restored by a reload or by Use here) and cleared when it stops (Pause, Stop, Skip break, handing over with Use here), not by the timer's repeating screen update. Saved sessions don't depend on any of this: their times come from timestamps (D-64). Which endings alert is a pure, tested rule taking the kind of ending, how late it was noticed, the Chime setting, the notification permission and whether the tab has focus (D-69). Built in slice 10b.
- **Why:** An alert says "time's up" at the moment it happens. One for something you just did, or an hour after you walked away, is noise, and so is a chime when the laptop wakes up. Browsers slow down timers in background tabs to save battery: Chrome runs a repeating chain of timers only once a minute after a tab has been hidden for a while, but still checks a single timer set from a click about once a second. A dedicated timer keeps the chime on time, and the 2-minute window leaves room for that slowdown while still dropping alerts after sleep.
- **Alternatives:** Also alert on auto-end; alert for every ending, including Stop and Skip; always alert when the end is noticed, however late; show the notification whenever the end is noticed, but play the chime only within 2 minutes.
- **Known limitation:** where the browser has no tab lock (development over plain HTTP, D-88), every open tab runs its own timer and may alert.

### D-112 The chime is a short wooden marimba made in code: falling when focus ends, rising when a break ends
- **What:** Option B on the design canvas ("Chime options" artboard in the row "Settings page options (slice 10)"; chosen by ear 2026-12-13): three quick wooden notes, falling (C6, A5, F5) when a focus session ends and rising (F5, A5, C6) when a break ends, about a second in all. It is generated with the browser's Web Audio API (sine tones with a quick fade; the mockup's values are the starting point), so there is no audio file. One soft, fixed volume; no volume control. One audio context per tab, started or resumed by something you did on the page: Start, Resume, **Play the chime** on the Settings page (D-116), or the first click or key press after the page loads, because browsers don't let a page play sound before that. Turning the Chime setting off (D-114) is mute: no sound at all. Built in slice 10b.
- **Why:** Two related sounds tell you which ending it was without looking (focus over: rest; break over: back to work), and the words on screen still say it (D-33). Generated sound has nothing to license or download, and needs nothing extra in the phase 4 Content Security Policy. The marimba is short and light, which suits a calm app.
- **Alternatives:** A two-note bell; a singing bowl (one strike that rings for about 3 seconds); one sound for both endings; a bundled free audio file (a more natural sound, but a file from someone else to trust and credit).
- **Known limitation:** after a reload with a timer running, the chime can't play until you click or press a key on the page; the notification (D-113) still shows if it is allowed.

### D-113 Notifications: asked once at the first Start, shown only when you're in another window, silent, no tag name
- **What:** **Asking:** the browser's notification permission is requested the first time you start a focus session or a break on this device, from inside that click or key press (browsers require it), and only if the browser hasn't been asked yet. Logbook asks once per device: when it asked is kept in the `meta` store, like the persistent-storage request (D-83). After that, only the Settings page asks (D-116). **The Settings row "Desktop notifications"** has no switch, because the browser holds the permission: not asked yet, or the prompt was dismissed: a description and an outlined **Turn on** button that asks the browser; allowed: "On", with a line saying they are turned off in the browser's site settings; blocked: "Blocked", how to allow them in the site settings, and "The chime still plays."; not supported, or not a secure context: "Not available in this browser." The row follows a change made in the browser without a reload. **Showing:** only when the Logbook tab doesn't have focus (another window or tab is in front), since otherwise the screen and the chime already say it. Silent (`silent: true`, supported in Chrome, Edge and Firefox 132+), so the chime is the only sound and mute means quiet. The text names the ending and the length, never the tag: "Focus session complete" / "25 min. Time for a short break." (or "…a long break."; the length is the session's planned length), and "Break's over" / "Up next: Focus · Session 3 · 25:00". Each new notification replaces the last; clicking it brings the tab forward and closes it; it also closes when you come back to the tab or press Start. Shown by the page itself, with no service worker (phase 7). Built in slice 10b.
- **Why:** Asking in context, once, follows D-41: asking at every Start would nag, and browsers start blocking a prompt that keeps being dismissed. The permission lives in the browser, so Logbook shows its state rather than adding a second switch on top. A silent notification avoids two sounds at once. Windows keeps notifications in its notification center, where anyone at the screen can read them, and tag names can be personal, so the text leaves them out (the idea behind D-22). Interview angle: the same principle as incremental consent in Entra ID: ask for a permission when a feature needs it, with context, not up front.
- **Alternatives:** Ask at every Start until answered; an in-app "Notify me?" line before the browser's prompt (protects the one prompt, but adds clutter to the timer); a Logbook on/off switch as well (easier to find, one more synced setting); show it even when the tab has focus; include the tag name; let the system play its own sound.
- **Clarified (PR #16 review, 2026-12-19):** "once per device" covers both places Logbook asks: pressing **Turn on** in Settings also records that it asked, so after a dismissal there, the next Start doesn't ask again. If Logbook can't tell whether it asked (the `meta` store can't be read, or there is no database), Start doesn't ask, and Turn on still can: asking twice is worse than not asking, and the Settings row offers Turn on for as long as the browser hasn't been answered. Known edge, accepted: Turn on pressed in a tab that doesn't run the timer is saved, but the tab running the timer only reads it when it next takes the timer (or reloads), so after a dismissal its next Start can ask once more. Built this way in slice 10b; Claude Code flagged both.
- **Extended by D-120 (slice 11 planning):** while the pop-out is open, no notification is shown (the timer is always in view); the chime still plays.
- **Changed by D-147 and D-155 (redesign):** notifications leave out the task name too. New words on the Settings page.

### D-114 Settings: Chime and Keyboard shortcuts, stored in database version 5, synced later
- **What:** Two settings, both on by default: **Chime** (off is mute, D-41) and **Keyboard shortcuts** (D-76). The `settings` store (D-85) arrives with database version 5: one record per setting, keyed by its name, with its value and when it was last changed (spec 10.1), so phase 3 can sync each one with most-recent-change-wins (D-16). Both sync across devices (spec 7). Mute is on the Settings page only (and in the pop-out's expandable section, slice 11), not on the timer. Settings follow the tags' pattern (D-103, D-105, D-106): a stored record is checked when read; one that fails (an unknown setting name, a value that isn't true or false, or a change time that isn't an exact UTC time in whole seconds) is ignored and the default used, with a console warning that never prints the record, and the record stays stored. Each change is saved in one transaction, then a data-free "settings changed" message tells the other tabs, which read the settings again, so a change shows everywhere without a reload. A change that can't be saved puts the switch back and says "Couldn't save the setting. Try again." under its row, read out through the repeat-aware status region (D-109). While settings can't be read (a tab that stepped aside, or no database), the app keeps the last values it read, else the defaults, and the Settings page shows "Settings can't be changed in this tab right now." with the switches greyed out (as D-106 does for tags). Database version 5 changes no saved-timer format; tabs from slice 9c (version 4) become the out-of-date ones and get the reload reply (D-95). Built in slice 10a.
- **Why:** Two switches cover what phase 1 needs (D-41, D-76). One record per setting is what per-item sync needs. An accessibility need such as shortcuts off follows the person, and one rule for every setting is simpler to explain and test than a per-device exception. Reusing the tags pattern adds no new kind of behavior to test.
- **Alternatives:** Mute per device, like the theme (D-53; the room you're in differs between a work laptop and home); both per device; one record holding every setting (simpler, but sync would let one setting's change overwrite another's); a mute button on the timer, or an M shortcut (quicker to reach, busier timer, one more single-key shortcut).
- **Refined in the PR #15 review (2026-12-13):** the check covers the name and the time as well as the value, as presets and tags are checked; Claude Code added the two extra checks and flagged them. A setting added by a later version reads as unknown in an older tab, which ignores it with a console warning at each load: harmless, and presets and tags behave the same way.
- **Changed by D-157 and D-162 (redesign):** the pop-out no longer has the Chime switch. The Settings page while settings can't be read isn't designed yet (D-145).

### D-115 With keyboard shortcuts off, Logbook's single keys do nothing and the footer list hides
- **What:** With the setting off, Space, E, S and T do nothing on the Timer page (nor Space and S in the pop-out, slice 11), including Space on a greyed-out chip, pencil or + Preset (D-99), which then does nothing, like the control itself. Keys that act only on the focused control keep working, because they are the browser's own or a standard part of the control: Space and Enter on a focused button; Tab, Enter and Esc in the popovers and the preset editor; Esc in the "Discard this session?" prompt, which keeps going (D-74); Up, Down and Enter in the tag picker. The footer's shortcut list is hidden (Today stays on the right). Turning the setting back on restores everything at once, in every tab. Built in slice 10a.
- **Why:** WCAG 2.1.4 (Character Key Shortcuts, level A) requires that single-key shortcuts can be turned off, because speech-control users can set them off by saying a word; keys that work only while their control has focus are allowed. Space on a greyed control is Logbook's shortcut, not the button's own behavior, so it turns off with the rest. A list of keys that do nothing would mislead.
- **Alternatives:** Keep Space on greyed controls (it only works with focus there, which 2.1.4 allows, but "off" would then mean "mostly off"); show "Shortcuts off" in the footer instead of hiding the list.
- **Refined in the PR #15 review (2026-12-13):** Esc in the discard prompt is the prompt's own key, like Esc in the popovers, so it keeps working with shortcuts off; Claude Code built it that way and flagged it.
- **Changed by D-158 (redesign):** covers all six keys. There's no footer list to hide, so the list in Settings goes quiet.

### D-116 Settings page: the plain list, a switch per row, "Play the chime" as a text link
- **What:** Mockup option A on the design canvas (row "Settings page options (slice 10)"; chosen 2026-12-13), the same plain style as the Tags (D-110) and Stats pages: the title "Settings" (32 px), then sections with 15 px semibold headings, "Alerts" (Chime, Desktop notifications) and "Keyboard" (Keyboard shortcuts), left-aligned and up to 560 px wide. Rows sit on the page, at least 64 px tall, with Lines-color dividers and no card; each shows its name (15 px), a description in 13 px secondary text, and its control on the right. **Switches:** a real button with `role="switch"`, named by its row's label and described by its description (and also by the read-only notice while it is greyed, and by its row's failed-save message while that shows), with a 44 px press area and a 40 × 24 px track. On: accent fill with an `on-accent` knob (track ≈5.2:1 light / 7.6:1 dark against the background; knob ≈5.7:1 / 7.6:1 on the track). Off: surface fill with a secondary-text outline and knob (≈5.3:1 / 7.0:1). Greyed (settings can't be read): `text-inactive` (≈3.5:1 / 3.9:1, D-96). Each pair joins the contrast test at 3:1, the WCAG 1.4.11 minimum for the parts of a control (D-58). **Play the chime:** a text button in the accent color under the Chime description, "▶ Play the chime" (44 px press area), which plays the chosen sound even when the chime is off; the right-hand column holds only the switch. **Desktop notifications:** per D-113, with **Turn on** as an outlined button (44 px press area). The browser tab title is "Settings · Logbook". Screen readers read out a switch's own state, so a change needs no extra announcement. Built in slice 10a.
- **Why:** One plain style across Settings, Tags and Stats keeps the app one system. A preview is a small side action, so a text link under the description fits it without competing with the switch, and its words say exactly what it does.
- **Alternatives:** Layout B, cards (each section in a white panel); layout C, two columns (section names on the left). For Play: a button beside the switch (as first drawn; two controls side by side in the right-hand column), a play icon beside the label (the most compact, but an icon with no words could read as a sound toggle or as starting the timer), a small outlined button under the description (the most clearly a button, but a second outlined control for something that changes nothing).
- **Refined in the PR #15 review (2026-12-13):** a greyed switch is also described by the read-only notice, and a switch whose save failed by its row's message, through `aria-describedby`, as greyed preset chips (D-96) and the Tags page's greyed Add (D-102) are. As first built, both were only announced through the page's status region, and the visible notice and the tooltip were hidden from screen readers; a status region speaks only when its text changes, so someone who opened Settings in the read-only state heard "switch, unavailable" with no reason. The announcements stay (D-109). Alternative: keep announcements only (as first built).
- **Changed by D-155 (redesign):** new layout. The rules for switches stay.

---

## 2026-12-19 — Phase 1, slice 11 planning (pop-out mini timer)

### D-117 Pop-out: one slim bar, the mode only, the browser's own frame
- **Superseded by D-157.** The phase 6 note stays: the desktop app's mini timer gets its own pin, minimize and close.
- **What:** Mockup option C on the design canvas (row "Pop-out mini timer options (slice 11)"; chosen 2026-12-19): one line, about 320 px wide. From the left: a 44 px ring that fills as time passes (accent on `accent-tint` for focus, green on `break-tint` for breaks, D-70) around a round Start/Pause button in the mode's color (its icon in `on-accent`, or the break button's text color); the time (24 px, light weight, tabular figures, two-digit minutes as on the main timer; green during a break, like the main timer); the mode in 13 px secondary text ("Focus", "Short break", "Long break"); then two quiet 32 px icon buttons with 44 px press areas: **Stop** (focus, once a session has started) or **Skip break** (break), and **Show more** / **Show less** (a chevron, with `aria-expanded`). Every button is named by what it does, and its icon is hidden from screen readers. Stop under 15 minutes replaces the bar with "Discard this session?", **Keep going** (focused) and **Discard** (D-74). The window's frame is the browser's (the site's address, a back-to-tab button and close); Logbook adds no close button of its own. The window is asked for at the bar's size; if the browser makes it bigger, the bar stays at the top. Both themes, following the main tab's theme as it changes. This settles spec 15.3: the bar shows the mode only, and the session count is in the expanded section (D-118). Built in slice 11a.
- **Why:** The smallest window covers the least of what you're working on, which is the point of a mini timer. The mode alone keeps the line short; "2 of 4" is one click away. A web page can't add pin or minimize buttons to this kind of window (it always stays on top, and the browser draws its frame), so those belong to the phase 6 desktop app, which has a frame of its own.
- **Alternatives:** Option A, the ring on the left with the time and mode stacked on the right (closest to TickTick's mini timer; a taller window); option B, the time first with the ring on the right. For the label: the full timer label, "Focus · Session 2 of 4" (too long for one line).
- **Phase 6 note:** the desktop app's mini timer gets small window controls in its own frame: pin (always on top, on or off), minimize and close, as in TickTick's mini timer (a functional reference only, D-29).
- **Refined in the PR #17 review (2026-12-19):** **No "· paused" in the label.** At 320 px the label has about 74 px; "Focus · paused" needs about 88 and "Short break · paused" about 125, so as first built it wrapped onto two lines while paused. Paused already shows three ways: the button's play icon, the time standing still, and the button's name ("Resume"). The label may still wrap between words as a fallback (very large text). Alternatives: two lines while paused (as first built); a window about 370 px wide. **The time keeps two-digit minutes ("05:00")**, like the main timer, where the mockup showed "5:00". **The discard question sits on one line** beside Keep going and Discard, with the question wrapping onto two short lines at 320 px; the mockup stacked it, which is taller than the 60 px window. **Known limitation:** Chrome and Edge keep the requested 60 px height, but Firefox gives the window a fixed minimum (about 100 px of page, plus its own title bar and address bar), so plain space shows under the bar there; a test in Firefox showed nothing a page can do changes it (the standard lets a browser enlarge a size it finds too small). Firefox's frame does include the system's minimize button.

### D-118 The pop-out's expanded section: preset, Chime and today's numbers; it always opens closed
- **Superseded by D-157.**
- **What:** **Show more** opens a section under the bar (mockup C, "Expanded"): a preset switcher (a native select listing the presets as "Name · focus / short break", greyed out with the D-90 tooltip while presets can't change), a **Chime** toggle button (`aria-pressed`, a speaker icon; the same setting as on the Settings page, D-114), and three numbers: **Today** (as in the footer, D-82), **Sessions today** (saved sessions with today's local date) and **To long break** ("2 of 4": the session dots, frozen during a break as on the main timer, D-67). This week and Streak join them in phase 2. The pop-out always opens with the section closed. Show more grows the window by the section's height and Show less shrinks it back, from that click (browsers let a page resize this kind of window only from a click or key press); where the browser can't resize it, the section opens anyway, the window scrolls, and you can drag it bigger. TickTick's daily goal goes on the later list. Built in slice 11b.
- **Why:** The few things you might reach for without going back to the tab. A native select fits a small window and is accessible as it is; the chips would wrap into rows in 320 px. Opening closed every time keeps the pop-out small, which is its purpose, and stores nothing.
- **Alternatives:** Only the preset switcher, Chime and Today; remember whether it was last expanded (one more stored value); hide Show more where the window can't resize; the main tab's preset chips (one control everywhere, but rows of chips in a small window).
- **Extended by D-121 (slice 11b planning):** the greyed switcher, focus after a switch, how much the window grows and shrinks, the discard question with the section open, 44 px controls, the Chime toggle's failures and the numbers' edge cases.
- **Extended by D-122 (PR #19):** the pop-out opens at its default size and place every time, so one closed with its section open never comes back tall.
- **Extended by D-133 (slice 14 mockups):** five numbers in two rows once This week and Streak join (slice 16).

### D-119 The pop-out button sits at the top right of the Timer page
- **What:** A small icon button with Logbook's own "pop out" icon (44 px press area) at the top right of the Timer page, named "Pop out timer", with that tooltip. It shows only in the tab running the timer (D-81), and only where the browser can open the window (the Document Picture-in-Picture API, in a secure context): it is hidden in Safari, on phones, and in out-of-date tabs (D-95). While the pop-out is open, the same button reads "Close pop-out" and closes it. It isn't one of the timer's controls for D-77: pressing it leaves focus where it was. Opening needs a click or key press, so after a reload (which closes the pop-out) it is pressed again. Built in slice 11a.
- **Why:** Close to the timer but away from Start and Stop. One button that opens and closes keeps the pop-out in one place.
- **Alternatives:** In the footer next to Today; a text button under Start and Stop.
- **Refined in the PR #17 review (2026-12-19):** at 720 px and wider the button sits to the right of the preset row; below that it takes a row of its own above the chips. Claude Code's placement (there was no mockup), accepted.
- **Changed by D-157 (redesign):** the button is at the top right of every page.

### D-120 How the pop-out behaves: one timer, keys, focus, announcements, notifications
- **What:** **One timer:** the pop-out shows the timer the main tab runs and sends its presses to it; nothing is stored twice and no messages pass between windows, because the main tab's page draws the pop-out's content itself (the browser allows it for this kind of window). **Keys:** with the pop-out focused, Space starts or pauses and S stops or skips the break, with the main tab's guards (D-75) and off with the Keyboard shortcuts setting (D-115); E and T do nothing there; the discard question takes Enter and Esc as in the main tab (D-74). **Focus:** after a step in the pop-out (Start, Pause, Resume, Stop at 15+ minutes, Skip break, Discard, a timer reaching zero), focus moves to its Start/Pause, as D-77 does in the main tab; Keep going returns it to Stop. **Announcements:** the pop-out has its own polite status region with the same announcements as the main tab (D-107, D-109), so a screen reader in the pop-out hears each step. **Notifications:** while the pop-out is open, the timer is always in view, so no end-of-session notification is shown; the chime still plays (D-111 to D-113). **Closing:** closing the pop-out leaves the timer running; a reload or closing the main tab closes it (the browser does); if another tab takes the timer (Use here, D-81) or this tab goes out of date (D-95), it closes. **Styles:** the pop-out's page links the app's own stylesheets (copied as links, never as inline style text), so the phase 4 Content Security Policy needs no exception. Built in slices 11a and 11b.
- **Why:** One timer state and one writer (D-81): the pop-out is just another view of it. Keys and focus behave as in the main tab, so Space always means start or pause. The notification exists for when you can't see the timer (D-113), and with the pop-out open you always can.
- **Alternatives:** Show the notification with the pop-out open too (a second signal for the same end); a separate page loaded in the window (needs messages between windows and a second copy of the timer state).
- **Refined in the PR #17 review (2026-12-19):** the discard question (D-74) belongs to the window it was asked in. Pausing or resuming from the other window leaves it open: it is still true (a session under 15 minutes would still be discarded), and Keep going or Discard still do the right thing; a step that ends or discards the session closes it in both windows. D-74's "the timer is unchanged while the question is open" holds within one window. Accepted rather than closing the question from the other window (one more cross-window rule for a rare case).
- **Changed by D-157 (redesign):** E and N also work in the pop-out. After a step, focus moves to the main button only from the timer's own controls, never out of the task name or the note, as D-77 does in the main window. Otherwise a session ending while you type would turn your next keys into shortcuts.

---

## 2026-12-19 — Phase 1, slice 11b planning (pop-out expanded section)

### D-121 The pop-out's expanded section: a greyed switcher that stays reachable, growing only what's missing, 44 px controls
- **Superseded by D-157.** One rule stays: only a click or key press resizes the window, always to a size worked out from its size with nothing open, never by an amount, so it doesn't creep.
- **What:** The details of D-118 (answers A, A, A and the stated defaults, 2026-12-19). Built in slice 11b.
  - **The greyed preset switcher:** while presets can't change (D-90), the switcher, a native select, stays focusable and is marked `aria-disabled`, greyed out like the chips (`text-inactive` text, Lines outline; D-96), with the chips' reason ("Stop or finish the session to change presets." / "Skip or finish the break to change presets.") as its description and the page's tooltip on hover and keyboard focus, inside the window. A native select ignores `aria-disabled`, so Logbook stops every press and key that would open or change it (Tab and Shift+Tab still move on), and the timer logic refuses the switch as well (D-90); if the browser changes it anyway, it goes back to the selected preset. Space on it starts or pauses, as on a greyed chip (D-99), and does nothing with shortcuts off (D-115).
  - **Switching:** the switcher is named "Preset" and lists the presets as the chips label them, in the chips' order (D-94), following any change in any tab. Choosing one does what a chip switch does (D-90). Keyboard focus stays on the switcher afterwards, even when the switch turns the break on offer from short to long or back, and nothing extra is announced: the select reads out its new value, so the chips' "Deep work selected" (D-99) isn't made for a switch from here. A switch from the pop-out closes the main tab's time edit popover or preset editor without applying, if one is open, as Use here does (D-98), since what it was opened for has changed. Timer steps still move focus to the pop-out's Start/Pause from anywhere in the pop-out (D-120, as built).
  - **Window size:** Show more grows the window only by what the section needs beyond its current size (nothing if the window is already big enough, as after dragging it bigger, or in Firefox, whose window opens taller), and Show less gives back exactly what Show more actually added. Neither changes the width. Only these two presses resize the window, because browsers allow it only from a click or key press; where resizing is refused or unsupported, the section opens anyway and the window scrolls, as it does when the section grows later (a message).
  - **The discard question with the section open:** only the bar turns into the question (D-74); the section stays and the window keeps its size.
  - **Size:** the switcher and the Chime toggle are 44 px tall (the mockup drew 36), so the section is about 120 px and the open window about 180 px.
  - **Chime toggle:** a button with `aria-pressed` and a speaker icon (crossed out when off), named "Chime", tooltip "Chime on" / "Chime off"; the same setting as the Settings page (D-114), so a change shows there and in every tab. Presses are ignored while its save runs; a failed save flips it back and "Couldn't save the setting. Try again." takes the numbers row's place until the next press, read out through the pop-out's status region, again on a repeated failure (D-109), and as the toggle's description. While settings can't be read, it is greyed out with "Settings can't be changed in this tab right now." as its description and tooltip.
  - **Numbers:** Today as in the footer (D-82, with its spoken form); Sessions today, the number of saved sessions with today's local date, from the same read as Today; To long break, the session dots as the main timer shows them ("2 of 4", frozen during a break, D-67, and shown up to the selected preset's "long break after", D-90). Today and Sessions today are hidden while saved sessions can't be read (D-82); To long break always shows. Each is read out with its label ("Today, 1 hour 15 minutes") and isn't announced when it changes.
- **Why:** The greyed switcher follows D-90's rule everywhere: someone tabbing through the pop-out hears why it can't change, as with the chips. Focus stays after a switch because on Windows a closed select changes at each arrow press, so moving focus away would let a keyboard user move only one preset at a time; the select reading out its own value replaces the announcement the chips need because focus leaves them. Growing only what's missing respects a size you chose and Firefox's taller window, and giving back only what was added never undoes it. Keeping the section during the discard question avoids an empty area: a question that closes by itself at 15:00 comes with no click, so the window couldn't grow back. A native select's press area is its own box, so it can't look 36 px and meet the 44 px press-area rule (spec 6.3); 44 px matches the preset editor's fields (D-98).
- **Alternatives:** A truly disabled select (the browser blocks it, but Tab skips it and screen readers hear "unavailable" with no reason; breaks D-90). Fixed window sizes, 320 × 60 and 320 × about 180 (simpler, undoes a size you dragged, and Firefox can't shrink to 60). Hiding the section during the discard question, as the mockup drew it (an empty area until it is answered). Focus to Start/Pause after a switch, like the chips (on Windows the arrow keys would stop after one preset). 36 px controls, as drawn.
- **To confirm by hand:** whether a native select's list opens properly above the always-on-top window in Chrome, Edge and Firefox (a headless browser can't draw it), and whether Firefox lets the page resize the window. If the list doesn't work, the switcher becomes the mockup's button with a list of its own, refining this decision before it reaches `main`.
- **Refined in the PR #18 review (2026-12-19):** **Window size, as built:** Show more and Show less resize the window to sizes worked out from a remembered home size, the window's size with the section closed (taken when the pop-out opens, and again whenever you drag it while the section is closed), never by an amount added to its current size. Found in the manual check: Chrome 159 on Windows (pixel ratio 1.2) made each resize 1–2 px larger than asked in both directions, the width included, so each open-and-close left the window about 3 px wider and 4 px taller, and the error kept adding up; asked for the same size again, Chrome landed on the same size every time (1 px over), so working from a fixed home size keeps the error at a pixel instead of letting it grow. Firefox resized exactly. If you drag the window while the section is open, Show less gives back what Show more added from that size, and the result becomes the new home. The headless check had confirmed only the amounts Logbook asked for, since headless Edge forces its own window size; the fix is tested against a stand-in window that lands 2 px off, like Chrome. Alternatives: fixed sizes, 320 × 60 and 320 × about 180 (no drift, but undoes a size you dragged); no automatic resizing in Chrome (the section scrolls and you drag the window); correcting the size after each resize (a correction is another resize with the same error, and the browser allows one only from a click). **Accepted as built:** after a switch from the pop-out, keyboard focus in the main tab is left on the page rather than moved (moving focus in a window you aren't using risks bringing it in front of the pop-out; Space still starts or pauses from there, D-77); Space on the greyed switcher moves focus to the pop-out's Start/Pause, as every press in the pop-out does (D-120); while settings are still being read, the Chime toggle shows the value in effect and ignores presses without being greyed out (unreachable in practice: settings are read before the timer loads, and the pop-out opens only in a tab where it has); a long preset name ends in "…" in the closed switcher, because a native select can't wrap its text, while the open list and screen readers have the whole name (a known exception to D-97 and D-109; the mockup's own list was turned down in D-118).
- **Clarified (after PR #19, 2026-12-19):** the first Show more in a new window can leave the closed window up to 1 px off inside, once. Edge at a pixel ratio of 1.2 lands each requested size 1–2 px off, by an amount that depends on the size, and some sizes can't be reached at all; after the first round the size stays the same. Accepted as the "error of a pixel" above: learning the right request for each size, with a guard against the section coming out short and scrolling, was too much code for one pixel. The numbers keep their colors during a break (Today and Sessions today in the accent, To long break in the text color), as the main tab's footer does: they count focus time, and green marks what belongs to the break (D-33).

---

## 2026-12-19 — Phase 1, PR #19 (pop-out opening size)

### D-122 The pop-out opens at its default size and place every time
- **What:** The pop-out asks for 320 × 60 with `preferInitialWindowPlacement: true` (Chrome and Edge 130+), so it opens at that size, collapsed (D-118), in the browser's default place every time. Without it, Chrome and Edge reopen the window at the size and place it had when it last closed: a pop-out closed with its section open came back that tall (outer 339 × 223, measured in Edge) with the section closed, an empty window. Firefox ignores the option and opens at its own minimum height (D-117). Built in PR #19 (2026-12-19), found in the manual check of PR #18; this decision was recorded after the merge.
- **Why:** D-118 says the pop-out always opens collapsed, and a tall, empty window breaks that. Logbook can't shrink the window as it opens or closes: a resize needs a click or key press in the pop-out, and the press that opens it is used up by opening it.
- **Alternatives:** Keep the browser's memory of size and place (you keep your spot, but a pop-out closed with its section open comes back tall and empty). Reset only when the last pop-out closed with its section open, remembered in the page (keeps your spot most of the time, but a reload, which always closes the pop-out, forgets it, so a pop-out open at a reload still comes back tall).
- **Cost:** Chrome and Edge forget where you put the window, so each opening is in the browser's default place. The phase 6 desktop app has its own window and can remember it (D-117).
- **Changed by D-157 (redesign):** the size is 380 by 110.

---

## 2026-12-19 — Phase 1 closed

### D-129 Phase 1 closed without its wrap-up slice
- **What:** Phase 1 is complete as of 2026-12-19: slices 1 to 11b and PR #19 merged, the manual test checklist run, no open security alerts (secret scanning, Dependabot). Slice 12's wrap-up (the README rewrite with screenshots, and `docs/manual-test-checklist.md` in the repo) moves to slice 17, the phase 2 wrap-up, where the screenshots can show a populated Stats page (D-23). Spec v1.39 / D-122 and `docs/test-helpers.md`, uncommitted on local `main`, are committed with slice 13's docs, with the two `CLAUDE.md` rules planned for slice 12: end each session with a clean `git status` or say what's left and why; don't build beyond the brief, ask first, and get a decision number before coding.
- **Why:** My call: start phase 2 now. Screenshots taken after phase 2 show the app's main feature, the stats.
- **Alternatives:** Finish slice 12 first.
- **Known gap:** the public README describes the app as of slice 7b until slice 17.
- **Extended by D-138 (2026-12-20):** slice 17 was dropped; the README rewrite and the manual test checklist move to phase 5.

---

## 2026-12-19 — Phase 2 planning (stats, streaks and heat map)

### D-123 The heat map shows one calendar year, with arrows to earlier years
- **Superseded by D-153.**
- **What:** The Stats heat map shows a calendar year, January 1 to December 31, titled with the year ("2026"), as in mockup A. It opens on the current year (by the device's current local date). ‹ and › buttons (44 px press areas, named "Previous year" and "Next year") move between years, from the year of the earliest session to the current year (or a later year, if a session's local date falls in one, D-127); at either end of that range the button does nothing (its look is decided with mockups). Columns are weeks starting Sunday (D-31), so the first and last columns hold a few days of the neighboring years, drawn blank; days after today are blank too, unless a session is dated on one (D-127). The year shown changes only the heat map: the totals, the chart and the streak list stay as they are. The year isn't remembered: each visit starts on the current year. Built in slice 15.
- **Why:** It matches the mockup and the "This year" total, so the grid and the number above it describe the same days. The arrows keep last year reachable after January 1.
- **Alternatives:** The last 12 months ending today (GitHub's style; never empty in January, but a different span from "This year"); the current year only (simplest; last year disappears on January 1).
- **Known limitation:** in early January the current year's grid is nearly empty until you go back a year.
- **Refined in the PR #20 review (2026-12-19):** the years come from all sessions, whatever the tag filter (D-125), and always include the current year, where the heat map opens (Claude Code's call for the current year, accepted). A year with no sessions for the chosen tag shows empty. Alternative: only the chosen tag's years (fewer empty years, but the range, and the year shown, could change when the filter does).
- **Clarified (slice 15 plan, 2026-12-20):** pressing an arrow keeps focus on it and reads out the year shown ("Showing 2025") through the page's status region, and the heat map's box scrolls to that year's last day shown. Changing the tag filter, or a session saved in any tab, keeps the year shown. If the page is open on the current year when the local date reaches a new year, the heat map moves to the new year, as "This year" does; a year picked with the arrows stays. Stated defaults in the slice 15 plan.

### D-124 Heat map shading: fixed steps by whole minutes
- **What:** A day's shade comes from its focused time in whole minutes, rounded down, the same number its tooltip shows (D-82 format): none (0), up to 30 minutes, 31–60, 61–120, and over 120 (121 or more). A day with focus always has at least 15 minutes, since only counted sessions are saved (D-07). The steps are the same for every year and every tag filter (D-125). The legend ("Less … More") shows the five shades and names each step for screen readers. The five colors are tokens in both themes (D-36): an empty-day color and four accent steps; the darkest is at least 3:1 against the background, checked by the contrast test (D-58). The lighter steps don't need 3:1, because a day's exact time is always available as text (D-126), so the shade is never the only way to get it (WCAG 1.4.1). Built in slices 13 (the steps) and 15 (the colors).
- **Why:** A shade always means the same time, so years and tags compare fairly and the legend can say what each step means. With 25-minute Pomodoros the steps read as about 1, 2, 3–4 and 5 or more sessions. Working from the displayed minutes keeps a day's shade and its tooltip from disagreeing (30 min 40 s shows "30m" and the first step).
- **Alternatives:** Steps relative to your own busiest days (GitHub's style; a shade's meaning shifts between years, between tags, and as data grows); fixed steps with a higher top, 1–60, 61–120, 121–240, 240+ (one Pomodoro and two look the same).
- **Known limitation:** someone who focuses 4+ hours most days sees mostly the darkest step.
- **Resolves:** spec 15.1 (open since the mockups).
- **Clarified (slice 15 plan, 2026-12-20):** the legend is read as one image named for its steps, "Shades: no focus, up to 30 minutes, 31 to 60 minutes, 61 to 120 minutes, over 120 minutes", with no tooltips on its squares: the mockup's `title` tooltips can't be reached with the keyboard, and each day's own time is available as text (D-126). Stated default in the slice 15 plan.
- **Changed by D-153 (redesign):** same steps, no legend.

### D-125 The Stats tag filter applies to every stat, streaks included, with a "No tag" option
- **Superseded by D-154.** A tag's own streak still counts only that tag's sessions.
- **What:** The filter's options are **All tags** (the default), each tag in use A–Z (D-102), and **No tag** last. Choosing one recalculates every stat on the page from those sessions alone: the totals, Last 7 days, the heat map, both streaks, the completion rate and the counted sessions. With a tag chosen, a streak day is a day with at least one counted session with that tag ("Current streak 9 days" for AZ-104 study). No tag covers sessions saved with no tag and those whose tag ID names a deleted or unknown tag (D-102): everything not under a tag in use. If the chosen tag is deleted (here or in another tab), the filter goes back to All tags. The choice isn't remembered: each visit to Stats starts at All tags (nothing stored or synced). The timer footer and the pop-out always count all sessions. The control's look is decided with mockups, since the mockup's pills would wrap into many rows at 30 tags. Built in slices 13 (rules) and 14 (the control).
- **Why:** Spec 5 says any stat can be filtered, and per-tag numbers are why tags exist (D-09): a study streak is a useful number while preparing for an exam. No tag shows how much focus isn't tagged.
- **Alternatives:** Everything except streaks (a streak always means "I showed up", D-12); no No tag option.
- **Extended by D-130 (slice 14 mockups):** the control is the timer's tag pill and picker, without Create.

### D-126 The heat map is a keyboard grid; every day can be read as text
- **What:** The heat map is one Tab stop (the ARIA grid pattern). Focus starts on today in the current year, or on December 31 in a past year. The arrow keys move one day (Up and Down) or one week (Left and Right) and stop at the ends; Home and End go to the first and last day shown. Each day is read as "Saturday, December 19, 2026, 1 hour 15 minutes", or "…, no focus"; blank days (neighboring years, after today) can't be focused. Hovering or focusing a day shows a tooltip, "Sat, Dec 19 · 1h 15m", which stays while hovered and closes with Esc (WCAG 1.4.13). Moving focus past the visible part scrolls the grid. Month and weekday labels are hidden from screen readers, since each day's name carries them. The grid looks as drawn (12 px squares, 3 px gaps); a day does nothing when clicked, so the squares aren't press targets. Touch is revisited with the phone PWA (phase 7). Built in slice 15.
- **Why:** A shade can't say a day's minutes, and a tooltip on hover alone leaves out keyboard users (WCAG 2.1.1) and screen readers. One Tab stop keeps 365 days from becoming 365 Tab presses. With every day available as text, color is never the only carrier (1.4.1), which also covers the lighter shades (D-124).
- **Alternatives:** A picture with hover tooltips plus a table of monthly totals for screen readers (keyboard users without a screen reader can't reach a day's time); a picture with a one-sentence summary.
- **Clarified (slice 15 plan, 2026-12-20):** the grid's rows are the weekdays and its columns the weeks, as drawn, so Left and Right move a week. Up and Down move one day, across a week's edge too: Down from a Saturday goes to the Sunday after, Up from a Sunday to the Saturday before, as the day keys of the WAI-ARIA date picker do, so the year can be walked day by day. An arrow key onto a blank day or off the grid does nothing (it doesn't skip ahead to the next day that can be focused), and Home and End go to the first and last day that can be focused, which replaces "the first and last day shown" above. In a year after the current one (a session dated in a later year, D-127), focus starts on its first day with focus; if it has none (possible with a tag filter), the grid is no Tab stop. A year change puts the grid back on its starting day; a filter change or a session saved in any tab keeps the grid's day, unless it can no longer be focused. A day that gets keyboard focus becomes the grid's day, so a date change at midnight while the grid has focus doesn't move the Tab stop and the tooltip away from the focused day. A click on a day changes nothing, the grid's day included. The focus ring is 1.5 px of the background, then 3 px of the accent (the mockup drew 1.5 px of accent), drawn above the neighboring days so none of it is covered. A day with no focus has the tooltip "Sat, Dec 19 · No focus". The pointer can move onto the tooltip without it closing (WCAG 1.4.13), and one tooltip shows at a time, for the day last hovered or moved to. The heat map's box adds no Tab stop of its own: the grid is the Tab stop, and moving through it scrolls the box. Stated defaults in the slice 15 plan. **Refined in the PR #23 review:** Up and Down across a week's edge (as first built they stayed inside the week's column, like a plain data grid, so from a Saturday no single key reached the Sunday after, and from Saturday, December 19 there was none to today; alternative: keep that), the focus rule (as first built, a grid entered with Tab and not moved kept "the starting day", which moved to the new day at midnight while focus stayed on the old one), and the ring drawn above its neighbors (as first built, the day to the right and the row below covered its outer 1.5 px).
- **Changed by D-153 (redesign):** same keyboard grid over 26 weeks. Tooltips read "Dec 4, 50m" and "Dec 5, no sessions", and the weekday labels go.
- **Changed by D-180:** fewer tooltips in the app, and a wait before they show. The grid's stay as they are.

### D-127 How stats are calculated
- **What:** The rules behind every number on the Stats page, the footer streak and the pop-out's This week and Streak. Built in slice 13 as pure, tested logic with no screen (D-69).
  - **From saved sessions, every time:** stats are calculated from the saved sessions whenever they're shown (spec 5), never stored as running counts, so phase 2 needs no database upgrade.
  - **Checked like other stored data:** a session read from storage is used only if it passes the session checks (`checkSessionRecord`, D-89). One that fails is left out of every stat, stays stored, and gets a console warning naming the check, never the record (as presets and tags, D-91, D-102).
  - **Days:** every stat goes by each session's stored local date (D-10, D-11), compared with the device's current local date. Day arithmetic works on calendar dates, never by adding 24 hours, so DST days and February 29 are one day each. This week runs Sunday to Saturday (D-31); this month and this year are calendar ones.
  - **Overlap counted once (D-15):** time from sessions that overlap is counted once, from their running stretches (D-63), but only between sessions with the same local date, so a time zone difference between two devices never moves time to another day. Overlap changes only time (totals, Last 7 days, heat map), not session counts or the completion rate. Built now as logic: locally, overlap happens only without the tab lock (D-88), and phase 3 sync brings it for real.
  - **Dates after today** (a session saved before flying west, or with a wrong clock) count on their own date. For the current streak, one dated 1 or 2 days after today counts as today; one dated further ahead doesn't count toward it. Only a wrong clock gets that far: the largest time zone difference, UTC+14 to UTC−12, is 26 hours, so a session's local date can be at most 2 days ahead of today's.
  - **Streaks:** the current streak is counted back over consecutive streak days from today (going) or, if today isn't one, from yesterday (at risk); otherwise it is 0. The longest streak is the longest run of consecutive streak days ever, each on its own date, and never shorter than the current streak: a day counted as today can make the current run one longer than any run of stored dates (streak days December 17, 18 and 20, with today December 19, give a current streak of 3). Both follow the tag filter (D-125).
  - **All-time numbers:** the completion rate (completed sessions divided by counted sessions, rounded **down** to a whole percent, so 100% only when every session completed; "—" with no sessions), the counted sessions and the longest streak cover all time; the heat map's year (D-123) doesn't change them.
  - **Format:** times as Today's (D-82): `1h 15m`, summed in seconds and rounded down; from 100 hours, hours only (`312h`), so the totals row fits; each with a spoken form ("312 hours").
- **Why:** Calculating from the facts means a rule change applies to all history and no counter can drift: the same reason Log Analytics keeps raw events and summarizes them at query time. Merging overlap by local date keeps D-11's rule that time belongs to the day its session started. Rounding the rate down avoids "100%" when one session in 200 was stopped early.
- **Alternatives:** Daily counters updated at each save (faster to show, but they can drift and every rule change needs a migration); overlap left to phase 3; overlap merged across all sessions whatever their date (exact in UTC, but time could land on a day other than its session's); the rate rounded to the nearest percent.
- **Extended by D-135 (slice 14a):** the warning for records that fail their checks is one per page load, with how many and which checks, and a new one only when that changes.
- **Refined in the PR #20 review (2026-12-19):** a future-dated day counts as today for the current streak only up to 2 days ahead. As first built, any future date did, so one session saved with a clock set weeks ahead filled "today" every day until its date and the streak couldn't break. The longest streak is never shorter than the current one (Claude Code's call, accepted: otherwise "Current 3, Longest 2" could show). Alternatives for future dates: any future date (as first built); never (flying west after a late session shows the streak at risk for a day).
- **Changed by D-153 (redesign):** same math. This month, All time and the completion rate are no longer shown.

### D-128 The Stats page stays current, hides what it can't read, and never scrolls sideways
- **What:**
  - **Live:** after a session is saved, the tab that saved it posts a data-free "sessions changed" notice, and other tabs read the sessions again (as for tags and settings, D-103, D-114); phase 1 tabs ignore the unknown message. The page also refreshes when the local date changes (within a minute, like Today, D-82).
  - **Can't read:** while sessions can't be read (the database can't be opened, or the tab stepped aside, D-85), the page says so and hides the numbers, rather than showing ones that could be wrong (as Today does, D-82). Wording settled in slice 14.
  - **Narrow windows:** the page never scrolls sideways. The Last 7 days chart and the heat map keep their fixed sizes (D-37) and scroll inside their own box below their width, which WCAG 1.4.10 allows for content that needs two dimensions. The heat map starts scrolled to its last day shown; the chart's box can be focused and scrolled with the keyboard.
  - **Chart for screen readers:** Last 7 days is read as seven days with their times ("Sunday, 1 hour 35 minutes … Today, 1 hour 15 minutes"), not as one picture.
  - **Drawing:** charts are drawn with the app's own HTML and SVG and the color tokens, with no chart library (no new dependencies, as for the popovers, D-78).
  - **Also:** an empty state when there are no sessions (its look decided with mockups); the browser tab title "Stats · Logbook".
  - Built in slices 14 and 15.
- **Why:** The same rules as the rest of the app: other tabs update without a reload, a number that could be wrong is hidden, and nothing scrolls sideways at 320 px except content that needs two dimensions.
- **Alternatives:** Read the sessions once when the page opens (an open Stats page goes stale); show the last numbers read, with a warning, as the Tags page does with its last list (D-106; in a tab that stepped aside the numbers could be days old); a chart library (less drawing code, more dependencies to trust and patch).
- **Clarified by D-135 (slice 14 planning):** the "sessions changed" notice is the existing `session_saved` message (D-82), which every tab already sends and handles; no new message is added.
- **Clarified (slice 14b plan, 2026-12-20):** the chart's box is a Tab stop only while it scrolls (a narrow window), named by its heading, "Last 7 days"; at full width it adds no Tab stop, since there is nothing to scroll.
- **Changed by D-153 and D-162 (redesign):** the bars and the grid shrink to fit a narrow window instead of scrolling in their own box.

---

## 2026-12-19 — Phase 2, slice 14 mockups (Stats page)

Mockups on the design canvas, rows "Stats page options (phase 2)" and "Streak at risk · the pop-out's five numbers", drawn in the D-79 colors with a shared `StatsPage.dc.html` component. Picks: C, A, beside the year, A.

### D-130 The Stats tag filter is the timer's tag pill and picker, without Create
- **Superseded by D-154.**
- **What:** Mockup C. At the right of the page title, a pill like the timer's tag pill (D-101): "All tags" in quiet secondary text when nothing is filtered, or the chosen name ("AZ-104 study", "No tag") in a filled pill (the Lines color, primary text, as D-101), with the tag icon and a small chevron, a 44 px press area, and the accessible name "Filter by tag: All tags" (it contains the visible words, D-108). Pressing it opens the timer's 248 px picker (D-101, D-107) below it, right-aligned: a "Find a tag" field (focus starts there), then All tags, the tags in use A–Z (D-102) and No tag, each 44 px, with a check on the current choice. It has no Create row: a filter only picks. It behaves as the timer's picker: typing filters the tags (All tags and No tag hide while typing, as "No tag" does there); the highlight starts on the current choice; Up and Down move, Enter picks; Esc, Tab, Shift+Tab or a click outside closes it with no change. A pick applies at once (D-125), is announced politely ("Showing AZ-104 study", "Showing all tags", "Showing sessions with no tag"), and returns focus to the pill, since this page has no timer. A change to the tags in another tab refreshes the open list, and a chosen tag that is deleted puts the filter back to All tags (D-125). While tags can't be read (D-106), the pill keeps its current choice and the picker shows only "Tags can't be read in this tab right now." Built in slice 14 from the timer's picker code, with the Create row switched off.
- **Why:** At 30 tags a list needs search, and this one is already built and tested, keyboard and screen reader handling included. One tag control across the app means one thing to learn.
- **Alternatives:** A, pills for every tag (the mockup as first drawn: every choice in view, but 2 rows at 12 tags and 4 at 30); B, an outlined menu button with a plain list (the usual filter control, but new list handling to build, and no search).
- **Clarified (slice 14b plan, 2026-12-20):** typed text that matches no tag shows one line, "No tags match", in place of the list, read out politely; Enter does nothing then (the timer's picker offers Create there). A chosen tag deleted in another tab puts the filter back to All tags without an announcement: nothing was picked, and the pill's words show it. The picker opens right-aligned under the pill and keeps 16 px from the window's edges (D-109). The timer's picker doesn't change. Stated defaults in the 14b plan.

### D-131 An at-risk streak says what to do
- **Superseded by D-159.** For a tag's own page, the reminder isn't designed yet (D-145).
- **What:** Mockup A. While the current streak is at risk (the last streak day was yesterday, D-12, D-127), the Stats page adds "Focus today to keep it going." under the streak, in 13 px secondary text, right-aligned; the timer footer adds "· focus today" after the streak (slice 16); and the pop-out's label reads "Streak · focus today" (slice 16, D-133). The number stays in the accent color, and nothing extra shows while the streak is going or is 0. Screen readers hear the same words with the number ("Current streak, 11 days, at risk. Focus today to keep it going."). The streak with a tag chosen (D-125) gets the same line on the Stats page.
- **Why:** The words say what is happening and what to do about it, without a symbol to learn, and they reach screen readers as they are. Color stays a reinforcement, never the only signal (WCAG 1.4.1).
- **Alternatives:** B, a small "at risk" tag beside the number (short, but it names the state and not the fix); C, a ring before the number, filled once today counts and hollow until then (the quietest, but its meaning has to be learned and it needs a tooltip and spoken text).
- **Extended by D-137 (slice 16 planning):** in the footer and the pop-out, a streak of 0 shows in primary text; the words go only when a session dated today is saved; screen readers hear the Stats page's sentence with the label "Streak".

### D-132 The heat map's year arrows sit beside the year
- **Superseded by D-153.**
- **What:** "‹ 2026 ›": the Previous year and Next year buttons (D-123) on either side of the year title, 44 px each, with the chevrons in secondary text; the legend stays at the right edge (D-37). At either end of the range a button is greyed (`text-inactive`, D-96) but stays focusable (`aria-disabled`), with the tooltip "No earlier years" or "This is the current year"; a press there does nothing. Built in slice 15.
- **Why:** The arrows sit next to what they change, and the legend keeps its place, aligned with the heat map's right edge. Greyed but focusable follows the app's pattern for controls that can't act right now (D-90, D-96), so a keyboard user hears why.
- **Alternatives:** Both arrows at the right, after the legend (the title stays alone, but the arrows are far from the year they change); hide an arrow at the end of the range (the title would shift).
- **Clarified (slice 15 plan, 2026-12-20):** when the range ends in a year after the current one (a session dated in a later year, D-123), the greyed Next year button's tooltip is "No later years". Stated default in the slice 15 plan.

### D-133 The pop-out shows five numbers in two rows
- **Superseded by D-157.**
- **What:** Mockup A. The pop-out's expanded section (D-118, D-121) shows its numbers in two rows of three columns: Today, This week and Streak on the first, Sessions today and To long break on the second. This week is Sunday to Saturday, as on the Stats page; This week and Streak always count all tags (D-125); Streak's label reads "Streak · focus today" while it is at risk (D-131). Values keep the colors they have now (the accent for focus time, Sessions today and Streak; the text color for To long break, D-121). Today, This week, Streak and Sessions today hide while saved sessions can't be read; To long break always shows. Show more grows the window by what the section needs (D-121), now about 255 px open in Chrome and Edge. Built in slice 16.
- **Why:** The running totals and the streak read together on one line, and every number keeps the size it has now.
- **Alternatives:** B, one row of five (the shortest window, about 220 px, but cramped: smaller numbers and labels on two lines); C, a list with the label left and the value right (the easiest to read, but the tallest window, about 320 px).
- **Extended by D-137 (slice 16 planning):** the first row's third column is wider than the other two, so "Streak · focus today" fits on one line and the section never changes height with the streak's state (the mockup's equal columns, about 92 px, would wrap the 99 px label); a streak of 0 is in primary text; while sessions can't be read, To long break takes the first spot.

### D-134 Stats page details from the mockups
- **Superseded by D-153, D-162 and D-165.**
- **What:** Settled by the mockups, for slices 14 to 16.
  - **One column:** the title and tag filter, the totals row, the chart with the streak list, and the heat map all line up on one 826 px column (D-37), which the totals row in mockup A didn't.
  - **No sessions yet:** every number shows zero ("0m", "0 days", "—" for the completion rate, 0 counted sessions), the chart's bars are empty, the heat map shows empty days, and a line under the title says "Your stats fill in as you finish focus sessions of 15 minutes or more."
  - **Sessions can't be read** (D-128): only the title and "Stats can't be shown in this tab right now." show, in the boxed notice style of the Settings and Tags pages; the sidebar says "Not saving".
  - **Colors (new tokens, both themes, D-36):** the heat map's five shades (D-124): light `#E4E5EA` (no focus), `#BED0F0`, `#8DADE8`, `#5686DF`, `#1F5FD6`; dark `#262931`, `#30405A`, `#47608B`, `#6085C3`, `#79A9FA`: the accent mixed into the background at 25, 48, 74 and 100%, the darkest ≈5.2:1 and ≈7.6:1 on the background (contrast test, D-58). The Last 7 days chart: today's bar in the accent, the other days `#AFC5ED` light and `#3A4F70` dark, each bar's time in secondary text above it (today's in the accent).
  - **The heat map's tooltip** uses the app's existing `.tooltip` style (primary-text background, background-color text), right-aligned to the day near the right edge so it stays inside the box.
- **Why:** These are the parts of the page the first mockup didn't settle; writing them down keeps slices 14 to 16 from guessing.
- **Alternatives:** For the column: the totals row across the whole main area, as first drawn (it would stop lining up with the chart and heat map). For the empty page: hide the numbers until the first session (a page that changes shape later).
- **Clarified (slice 14b plan, 2026-12-20):** while the database opens and the first read of the sessions is under way, the page shows only its title, as the Tags and Settings pages do (the session log gets `sessionsPending`, like `tagsPending`), so "Stats can't be shown in this tab right now." never flashes at a normal load. The current streak's number is in the accent while the streak is going or at risk, and in primary text at 0 (as drawn). Each number is read with its visible label and its spoken form ("Today, 1 hour 15 minutes"); the current streak's row is read once, as its one sentence (D-131). Stated defaults in the 14b plan.
- **Clarified (slice 15 plan, 2026-12-20):** the heat map's tooltip is drawn outside the heat map's scroll box. A box that scrolls sideways also cuts off anything above or below its edges, so a tooltip inside it would be cut off above the top row. It sits above the day with its right edge on the day's right edge, as drawn; below the day where there isn't room above; and at least 16 px inside the window (D-109). This replaces "right-aligned to the day near the right edge so it stays inside the box" above. Stated default in the slice 15 plan.

---

## 2026-12-19 — Phase 2, slice 14 planning (Stats page)

### D-135 One checked read of all sessions feeds every number
- **What:** The session log reads every saved session in one go and keeps those that pass the session checks (`usableSessions`, D-127), in every tab, for the Stats page (slice 14b), the heat map (15), and the footer streak and the pop-out's numbers (16). Today's total (D-82) and Sessions today (D-121) move to the same checked sessions and the shared day totals (D-127), so a session that fails its checks counts nowhere, and overlapping time counts once in the footer too. The sessions are read when the database opens, when this tab takes the timer (a tab that was frozen may have missed messages), after this tab saves a session, and when another tab says it saved one: that is the existing data-free `session_saved` message (D-82), which every tab since slice 7a sends after a save and handles by refreshing Today, so D-128's "sessions changed" notice is this message and no new one is added. While the sessions can't be read (the database is opening or can't be opened, or the tab stepped aside and closed its connection), the list is null, and every number built from it hides (D-82, D-128). When the local date changes, everything built on "today" updates without a new read. Records that fail their checks give one console warning per page load, with how many and the check names, never a record; a new warning only if that changes. Built in slice 14a, with no visible change (Today shows the same number in normal use).
- **Why:** One source for every number, so the footer, the pop-out and the Stats page can't disagree. Reusing `session_saved` means tabs already open, phase 1 tabs included, keep working with no new message.
- **Alternatives:** Keep Today on its own read of today's sessions until slice 16 (two sources that could disagree when a record is broken); read the sessions only while the Stats page is open (the footer streak in slice 16 needs them anyway); a new `sessions_changed` message (two messages for one event).
- **Cost:** every tab keeps the whole list in memory: about 400 bytes a session, roughly 1.5 MB after a year of heavy use. Phase 3 (sync) can revisit.
- **Refined in the PR #21 review (2026-12-20):** **the take-over read** is kept: Claude Code first removed it, and an existing test showed that a tab that was frozen misses `session_saved` messages and catches up only when it takes the timer; the cost is a second read at start-up in the tab running the timer. **A tab that a Use here turned away (D-95)** keeps its list while its connection is open, as Today has since 8b: sessions are append-only, so what it shows stays true. **A read that fails** keeps the last list and numbers and gives one console warning, "Couldn't read the saved sessions.", until a read works again, as for tags (D-103); as first built it said nothing, which would leave stale numbers with no clue in the console. **Known limitation:** if every stored record fails its checks, the Stats page shows the empty state ("Your stats fill in as you finish…"); only hand-editing or a future bug in the checks can do that, and the console warning names how many records and which checks. Alternative: a separate state saying saved sessions couldn't be used (one more state and wording for a case normal use never reaches).
- **Changed by D-148 and D-163 (redesign):** editing or deleting a session sends the same message, so every tab reads again. An out-of-date tab hides its sessions: what it shows could now be old, because sessions can change.
- **Changed by D-170 (redesign):** in the tab running the timer, once it's out of date, Today still lists the sessions finished there since.
- **Changed by D-171 (redesign):** a read that fails hides the list and the numbers instead of keeping the last ones.

---

## 2026-12-20 — Phase 2, slice 15 planning (heat map)

### D-136 In a 54-week year, the heat map's weekday labels become single letters
- **Superseded by D-153.**
- **What:** The heat map fills the page's 826 px column (D-37, D-134): a 28 px column of weekday labels ("Mon", "Wed", "Fri"), a 6 px gap, then 53 weeks of 12 px squares with 3 px gaps (792 px). A leap year that starts on a Saturday spans 54 weeks, from the Sunday on or before January 1 to the Saturday on or after December 31 (D-123): 807 px of squares, 15 px too wide. In such a year (2028, then 2056 and 2084), the labels become "M", "W" and "F" in a 13 px column, so the heat map is still 826 px and lines up with the rest of the page. Every other year looks as drawn. The labels are hidden from screen readers either way (D-126). Built in slice 15.
- **Why:** 2028 is the next such year, and the heat map opens on the current year (D-123), so it would be the default view for all of 2028. One-letter labels keep every edge on the 826 px column with no scrollbar in a wide window, and the change shows only in the rare year that needs it.
- **Alternatives:** Let the heat map's box scroll by 15 px in a 54-week year (no special case, but a scrollbar in a wide window all through 2028, with January 1 hidden until scrolled); one-letter labels in every year (one look for all years, but not the approved mockup); a wider column for the whole page (the heat map would then stop 15 px short of the right edge in every other year).

---

## 2026-12-20 — Phase 2, slice 16 planning (footer streak and pop-out numbers)

### D-137 The footer streak and the pop-out's five numbers: one source, 0 in primary text, a wider third column
- **Superseded by D-159.**
- **What:** The details of D-131 and D-133 (answers A, A, A, A and the stated defaults, 2026-12-20). Built in slice 16, in one PR.
  - **One source:** the footer's Today and Streak and the pop-out's five numbers come from one pure function over the checked sessions (D-135), always counting all tags (D-125). This week and Streak are worked out with the same code as the Stats page on All tags (D-127), so they always match it. The numbers are worked out again only when the sessions or the local date change, never at each tick of the running timer.
  - **Footer:** after Today comes a "·" (hidden from screen readers), then "Streak" and its value, styled like Today: the label in secondary text, the value in the accent while the streak is going or at risk. While it is at risk, "· focus today" follows on the same line in 13 px secondary text (D-131). Values read "1 day" or "12 days", as on the Stats page. In a narrow window the footer wraps: Today and Streak move under the shortcut list as a pair, each label stays with its value, the "·" between them never starts or ends a line, and nothing scrolls sideways at 320 px (WCAG 1.4.10). The streak is plain text, not a link to Stats, and it shows and hides with Today (D-82).
  - **A streak of 0:** "0 days" in primary text, in the footer and the pop-out, as on the Stats page (D-134). It is always shown, so the footer doesn't change shape when a streak starts.
  - **When the at-risk words go:** only when a session dated today is saved, as Today changes (D-82). During the day's first session, the footer and the pop-out still say "focus today", even past 15 minutes. A session started before midnight belongs to the day it started (D-11), so one started at 23:50 and saved at 00:20 leaves the streak at risk.
  - **The pop-out's numbers:** the first row's third column, Streak, is wider than the other two, so "Streak · focus today" fits on one line at the normal text size; the second row uses the first two columns. The section keeps its height, and its columns keep their places, whether the streak is going, at risk or 0, so the window (about 255 px open in Chrome and Edge, D-133) never needs a new size when the streak changes. At a larger text size a label may still wrap, and the window then scrolls (D-121). While sessions can't be read, only To long break shows, in the first spot.
  - **Screen readers:** the streak is read as "Streak, 12 days", and while at risk as the Stats page's sentence with this label: "Streak, 11 days, at risk. Focus today to keep it going." This week is read as "This week, 10 hours 30 minutes". No number is announced when it changes (D-121).
- **Why:** One function behind the footer, the pop-out and the Stats page means they can't disagree (D-135). Primary text at 0 matches the Stats page: the accent marks a streak worth keeping, and a grey zero is calm. Changing only on a save keeps one rule for every number: nothing moves during a session, and the running session isn't in the checked sessions the Stats page uses, so an open Stats page in another tab says the same. A page can resize the pop-out only from a click (D-121), so a section that changed height by itself at midnight or after a save would scroll or leave a gap; a sized column avoids both. Speech has no width limit, so screen readers get the full sentence rather than the footer's shorthand.
- **Alternatives:** For the pop-out label: two label lines always reserved in the first row (nothing moves, but the window is about 13 px taller and the rows unevenly spaced); letting it wrap (simplest, but after the day's first session about 13 px of empty space stays at the bottom of the window, and at midnight with the section open it scrolls by a line). For 0: always the accent (as the footer mockup drew it); hiding the streak at 0 (the footer changes shape when a streak starts). For the words: clear them once the running session has 15 minutes focused (it will count, but it mixes the live timer into the stats, and an open Stats page in another tab would still say at risk). For the work: two PRs, the footer, then the pop-out.
- **Found by:** slice 16 planning, measuring the approved mockup: three equal columns of about 92 px, where the at-risk label needs about 99 px.
- **As built (PR #24 review, 2026-12-20):** the pop-out's columns take fixed shares, 3 : 3 : 4 (83, 83 and 110 px at 320 px), and the section is 165 px tall whether the streak is going, at risk or 0. Show more measures the section with the pop-out page's scrollbar taken out of the layout: the window is still 60 px tall at that moment, so the page scrolls, and on Windows the scrollbar takes 15 px of the 320, which wrapped "Sessions today" and would have opened the window 14 px too tall (found by Claude Code's browser check). The footer's "·" sits in the gap to the left of the streak and is clipped away when the streak starts a line of its own. **Accepted:** a failed Chime save's message takes the place of both rows of numbers, so about 65 px stays empty under it until the next press; it needs a setting's save to fail. Alternative: the message under the numbers (the section would grow with no click, so the window would scroll until the next press). The pop-out's can't-read state can't be reached with the step-aside trick, since an out-of-date tab closes the pop-out (D-120); it was checked by deleting the database from another tab.

---

## 2026-12-20 — Phase 2 closed

### D-138 Phase 2 closed without its wrap-up slice
- **What:** Phase 2 is complete as of 2026-12-20: slices 13 to 16 merged (PRs #20 to #24), with every phase 2 line in spec 14 tested in CI. Slice 17 is dropped. The README rewrite with screenshots and `docs/manual-test-checklist.md` move to phase 5, which already rewrites the README with an architecture diagram. The end-of-phase interview questions are skipped, as for phase 1 (D-129). Two small items ride with phase 3's first docs commit: D-137's "As built" note (uncommitted on local `main`) and a fix to `CLAUDE.md`, whose "next free: D-130" is stale (drop the number; the next free number always comes from the project chat).
- **Why:** My call: start phase 3 now, and rewrite the README once, at the end, with the architecture it describes.
- **Alternatives:** Finish slice 17 first (README, checklist, interview questions).
- **Known gaps:** the public README describes the app as of slice 7b until phase 5, so a visitor to the repo sees an out-of-date description until then; `docs/test-helpers.md` links to `docs/manual-test-checklist.md`, which doesn't exist until phase 5.

---

## 2026-12-20 — Phase 3 planning (accounts and sync)

### D-139 The API is written in TypeScript on Node.js
- **What:** The phase 3 API is TypeScript on Node.js 26 LTS (D-43), in the same repository as the web app, with the same lint, typecheck, test and build tools and the same `ci` check. The rules the API must check again (spec 9: sessions, presets, tags and settings; D-63, D-89, D-91, D-102, D-114) are shared code that both use, not a second copy. Resolves open question 1 (spec 15).
- **Why:** Spec 9 requires the API to apply the same rules as the client. Sharing the tested code means one implementation and one set of tests, so the two can't disagree. One language and one toolchain keep CI and Dependabot simple, and Container Apps runs any container, so the language doesn't limit phase 4.
- **Alternatives:** C# with ASP.NET Core (the most common choice in Azure enterprise shops, and Microsoft.Identity.Web validates tokens and authentication-context claims with little code, but every rule would be written and tested twice); Python with FastAPI (no shared code, and no better fit with the Microsoft stack).

### D-140 Phase 3 develops against SQL Server 2025 in a local container; Azure SQL arrives in phase 4
- **What:** Development and CI use SQL Server 2025 Developer edition in a container (`mcr.microsoft.com/mssql/server:2025-latest`): on my machine through Docker Desktop, and in GitHub Actions as a fresh service container for each run of the integration tests. The schema uses only what Azure SQL Database supports (no cross-database queries, no SQL Agent jobs, no server-level settings). The local container's `sa` password lives in a gitignored `.env`, for development only. Azure SQL Database (the free offer, with Entra-only authentication through a managed identity and no passwords) is created by Terraform in phase 4, and the first deployment runs the same migrations against it.
- **Why:**
  - **Cost:** the free offer's 100,000 vCore-seconds a month (about 28 hours of one vCore) count every minute the database is awake, and development keeps it awake. Once they're used up, the database is locked until the next month, or it starts billing.
  - **CI:** a fresh container for each run is isolated, free, and needs no firewall rule or credentials. CI against Azure SQL would need the firewall opened to GitHub's changing addresses, workflow credentials (phase 4's OIDC federation), and one database shared by every run.
  - **Security:** nothing is exposed to the internet in phase 3, and connecting to Azure SQL properly (Entra-only, managed identity) is phase 4's job.
  - **Precedent:** Microsoft's own dev container templates for Azure SQL use the same SQL Server 2025 container (Azure SQL Edge was retired on September 30, 2025).
  - **Interview angle:** dev/prod parity, weighed against cost and isolation.
- **Alternatives:** The Azure SQL free offer from the start (the real target early, but the monthly allowance, a firewall rule for my home IP and SQL credentials until phase 4, one database shared by CI runs, and a wake-up delay of several seconds after its fixed 15-minute auto-pause).
- **Known gaps:** the first contact with Azure SQL is in phase 4; small engine differences are caught there by running the migrations and the smoke test (D-69). Docker Desktop (free for personal use, on WSL 2) is a new tool on my machine, and SQL Server wants about 2 GB of RAM while it runs.

### D-141 The budget alert, the external tenant and its app registrations are set up by hand at the start of phase 3, with a runbook
- **What:** Phase 3 starts by creating, by hand in the Azure portal and the Microsoft Entra admin center:
  1. The budget alert on the subscription, before anything else (spec 12).
  2. The External ID external tenant, created from the subscription. Not the 30-day trial tenant: it is deleted after 30 days and has no Conditional Access or MFA, which step-up (D-05) needs.
  3. Its email-and-password user flow.
  4. The app registrations (the web app and the API).

  Each step goes into a runbook in the repo (`docs/runbooks/`), with what was chosen and why. In phase 4, Terraform takes over what it can manage, and the runbook keeps the rest. Cost: $0 (budgets are free; External ID is free for the first 50,000 monthly active users).
- **Why:** The cost rule needs the budget alert before any Azure resource, and the external tenant is the first one, since sign-in is the core of phase 3. Writing each step down keeps it repeatable without pulling phase 4's Terraform setup (state storage, provider authentication) into phase 3.
- **Who:** I do these steps myself in the portal, following step-by-step instructions from the project chat (the runbook's first draft). Claude Code gets no rights on the subscription or the tenant; it only commits the runbook. Least privilege: an AI coding session never holds Owner on the subscription or an admin role in the tenant.
- **Alternatives:** Terraform from the start for the app registrations (infrastructure as code earlier, but phase 4's setup moves into phase 3). Claude Code running the setup with the Azure CLI (faster, but it would need Owner on the subscription and an admin role in the tenant).
- **Changed by D-146 (redesign):** the external tenant is named Wellspent, with a sign-in domain to match, because people see both when they sign in and the domain can't be changed later. `logbook-api`, `logbook-web` and the resource group keep their names.

### D-142 At the first sign-in on a device, sessions already saved there are added only if you say so
- **What:** The first time someone signs in on a device that already has saved sessions (from phases 1 and 2, before accounts), Logbook asks once: "Add the 412 sessions saved on this device to your account?", with **Add to my account** and **Delete from this device**. Add uploads them under the sync rules; Delete clears the device's data, as sign-out does (D-18). Once a device's data belongs to an account, the question isn't asked again. The details are settled in the sync slice: the wording, what happens to the presets, tags and settings saved there, and a different account signing in on the same device.
- **Why:** D-25 avoided a merge from anonymous use, but phases 1 and 2 ran without accounts, so a device can hold real history from before. Asking keeps that history, and on a shared computer it keeps someone else's sessions out of whichever account signs in first.
- **Alternatives:** Upload automatically to the first account that signs in (simplest, but a shared computer's sessions go to the wrong account); clear local data at the first sign-in (simple and safe, but the history from phases 1 and 2 is lost).
- **Changed by D-166 (redesign):** new words, and "Delete from this device" asks once more, because there's no other copy.

### D-143 The API uses Fastify
- **What:** The API's HTTP framework is Fastify (MIT), using its built-in JSON schema validation for the shape of requests and its built-in structured JSON logging (pino). The record rules stay in the shared code (D-139): a request schema checks only shape (types, required fields, sizes), and the shared checks decide whether a record is valid. Logs never include tokens, emails or request bodies (D-22, spec 8.1), so request logging leaves out the Authorization header. Added in slice 19 and covered by Dependabot (D-51); any further package is asked for first.
- **Why:** Fastify is widely used for new Node.js APIs and actively maintained, and request validation and structured logs come built in rather than as extra packages. JSON logs with a request ID on every line feed Application Insights in phase 4, so a failed request can be traced from the browser to the API.
- **Alternatives:** Express 5 (the most common Node framework; validation and structured logging need extra packages); Hono (no dependencies and built on web standards; a smaller Node community, and logging is ours to add).

### D-144 Database schema changes are numbered SQL files applied by a small runner
- **What:** Each schema change is a plain `.sql` file with a number (`0001_users.sql`, `0002_sessions.sql`, and so on), applied in order by a small runner in the API's code, one transaction per file. The runner records each applied file (number, name, checksum, time applied) in a `schema_migrations` table. An applied file is never edited: a checksum that doesn't match stops the run, and a change is always a new file. The same files run in the local container, in CI's fresh container for each run, and against Azure SQL in phase 4. No new dependency.
- **Why:** It is the same idea as the IndexedDB upgrades (D-85): one versioned step per change, tested from the version before. Plain SQL is easy to review in a pull request and shows exactly what runs against the database. Running migrations as their own step also leaves room for least privilege in phase 4: the app's identity can read and write data without the right to change the schema.
- **Alternatives:** A SQL Database Project (Microsoft's state-based tooling: a `.sqlproj` built into a dacpac and deployed with SqlPackage or `azure/sql-action`; very Azure-native, but it adds the .NET SDK to the toolchain and CI, and the changes it works out are harder to review); an ORM's migrations, such as Prisma (generated migrations and typed queries, but a large dependency that hides the SQL).

---

## 2026-12-22 — Redesign

### D-145 New design: today's session is a card on top of today's list
- **What:** The Timer page becomes Today: the session is a card, with the day's finished sessions listed under it. Every page shares one 640 px column. Rules, prototype and pictures are in `design/`. For anything on screen, and how it behaves, `design/` wins over the spec and this log, except where an entry below says it changes the handoff (D-147, D-152, D-168). The spec still decides what you can't see: how time is kept, which sessions count, streaks, saving, accessibility and tests. If neither covers something, it's asked, not filled in. The old design canvas is kept as history. Built in slices R1 to R12, before phase 3.
- **Why:** You see what you're doing and what you've done in one place. It follows Things 3 more closely: the work itself is on the page, not controls and numbers around it.
- **Alternatives:** B, Stage: a centered clock with the room changing around it. C, Day: sessions land on a timeline of the day, colored by tag.
- **Not drawn yet** (to be designed before the slice that needs it): the tab running the timer goes out of date (D-85, D-95); the tag pill and its list while tags can't be read (D-106); Settings while settings can't be read (D-114); a tag's streak at risk (D-131); a session dated after today (D-127); entering a new address for Change email (D-05, phase 3).
- **Drawn since:** the first two of these, the tab running the timer going out of date and the tag and its list while tags can't be read (D-170).
- **Also changes the handoff:** when "Start a session" and "Work on this again" are hidden (D-172), what the task name's field does on Enter, on Esc and when a session ends (D-174), and what happens to a preset change that can't be saved (D-177).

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
- **Extended by D-172:** what happens to the name, tag and note in a tab that can't read its sessions, and when one task ends up with two notes.
- **Extended by D-174:** Enter and Esc in the name, a session that ends while you're typing it, and what's saved as you type.
- **Extended by D-178:** the limit when two notes are kept, a name that waits to be looked up, a note written without a name, and what a session takes in its break.

### D-148 What happened stays fixed; what you called it can change
- **What:** A session's times, length, day, running stretches and ending never change. Its task name, tag and note can change at any time, and a session can be deleted (kept as a tombstone). There's still no adding sessions by hand and no changing times. [4.5]
- **Why:** A note written in the break already changes a finished session, so sessions can't be strictly append-only any more. Fixing a wrong name or tag makes History truer, and moves no time.
- **Alternatives:** Keep D-08 as it was, with notes only while the session runs; allow changing times too, which would make History less trustworthy.
- **Sync:** the changeable part syncs like a tag (D-16): the most recent change wins, per session, by server time. Uploading the same session twice still never makes a duplicate, and must not undo an edit or bring back a deleted session.
- **Known limitation:** a note edited on two devices while one is offline keeps only the later version. The other version's text is lost.
- **Extended by D-179:** when a rename counts, what is saved together, and a row you're typing in.

### D-149 Stopping early offers Undo instead of asking first
- **What:** Under 15 minutes, Stop resets the timer at once and says "Sessions under 15 minutes aren't saved." with Undo, which brings the session back, paused. The paused timer waits in memory only, so a reload or another tab taking over ends the chance. How long Undo lasts is in D-152; it does nothing once a new session has started. In the pop-out, "Not saved" and Undo take the place of the dots. From 15 minutes on, Stop works as before: the session is saved, fills a dot and offers the break. [4.2, 4.12]
- **Why:** The same rule as deleting (D-152), and a stray S still costs nothing. Nothing was saved, so Undo only has to put the paused timer back.
- **Alternatives:** Keep the question (D-74); offer Undo after 15 minutes too, which would mean un-saving a session and taking back a break.
- **Extended by D-174:** Undo ends once the session has been paused for an hour.

### D-150 Presets live under the card
- **What:** The preset's name is on the card. Clicking it, or E, slides the presets out from under it: their names in a row, the four numbers of the one in use, and a strip that shows one round. Changes count right away. A number outside its range is held to the nearest limit when you leave the field. Clicking the clock sets one session or one break, "Just this once", in the ranges of spec 3.3. [4.3]
- **Why:** You pick a preset right as you start, and it works the way notes do.
- **Alternatives:** Presets as rows in Settings; buttons above the card; a page where each preset reads like a sentence; a page where presets share a timeline.
- **Extended by D-177:** "Just this once", new presets, focus, and presets that can't be saved or read.

### D-151 Up to 12 presets, in your own order
- **What:** 12 instead of 8. Drag a name to move it, or Alt with the arrow keys. The order is saved and syncs. At 12 the plus goes away. Pomodoro keeps its fixed ID and its rules (D-91).
- **Why:** 12 names fit in three rows, which is where it starts to feel crowded.
- **Alternatives:** 8, in the order they were added; no limit.
- **Extended by D-177:** dragging on a touchscreen, and what is read out after a move.

### D-152 Deleting happens at once, with Undo
- **What:** Tags, presets and sessions go right away, with a message and Undo. Undo puts back only that one thing. Two things still ask first, because they can't be undone: deleting an account, and deleting a device's sessions at the first sign-in. [4.11]
- **Changes the handoff (2026-12-22):** the message still shows for 7 seconds, but the countdown pauses while the pointer or keyboard focus is on it, and Ctrl+Z (Cmd+Z) keeps working after it has gone, until your next change. This also covers Undo after an early stop (D-149) and after moving a session off a tag's page. Nothing looks different.
- **Why:** Faster than asking, and tombstones (D-16) already make it possible. For a deleted session, Undo is the only way back, and 7 seconds is too short for some people: WCAG 2.2.1 (level A) says a time limit must be possible to extend or avoid.
- **Alternatives:** Ask first, with the safe answer focused; a fixed 7 seconds, as first designed.
- **Extended by D-177:** what Undo brings back for a preset after other changes.
- **Extended by D-179:** Undo of a deleted session on every page, and when it can't be saved.

### D-153 History replaces Stats
- **What:** A sentence (this week, the streak), the last 7 days, a grid of half a year with arrows that also move the list below, one line with this year's time, its sessions and the longest streak, then every session by day. Gone from the page on purpose: This month, All time, the completion rate, the full-year view, the legend and the weekday labels. How each session ended is still stored, so a completion rate can come back. [4.6]
- **Why:** You look back to see what you did, not only how much. Bigger squares are easier to read and fit the 640 px column.
- **Alternatives:** Keep the row of totals and the full-year heat map on an 826 px column.

### D-154 Tags live in the sidebar, and each has its own page
- **What:** The sidebar lists your tags with their time today, and New tag is at the bottom. Clicking one opens its page: this week, its streak, its total, the last 7 days and its sessions. You rename it in its title. Tags unused for a month tuck under "Show more". Tags stay in A to Z order (D-102): the pictures show them in the order they were added, but tags store nothing to sort that by. [4.7]
- **Why:** One less page to visit, and a tag's numbers and sessions are one click away.
- **Alternatives:** Keep the Tags page; keep a tag filter on History. With the filter go the "No tag" view and a tag's month, year, longest streak and grid.
- **Extended by D-169 and D-171:** when a tag counts as unused for a month.

### D-155 Settings is one short page, and the theme moves there
- **What:** Alerts, Appearance, Keyboard and Your data on one page, behind an icon at the bottom of the sidebar. The theme is Light, Dark or Auto. Auto follows the device and is the default. It's still saved per device and applied before the page draws (D-53). What Your data shows before accounts is in D-168. [4.8]
- **Why:** You change these rarely, so they don't need room in the main menu.
- **Alternatives:** Settings in the main menu; a theme button in the sidebar.

### D-156 Distraction-free, and a page that goes quiet
- **What:** D shows only the task name, clock, bar, dots and buttons. Everywhere else, everything but the card fades while the clock runs, and comes back when you pause, point at it or tab into it. Quiet text drops to about 3:1 while the clock runs, which is below our 4.5:1 rule (D-58) on purpose. Nothing fades for people whose system asks for more contrast. [3.1, 4.2, 4.9]
- **Why:** Focus without hiding the rest.
- **Alternatives:** Distraction-free that keeps the card; fading nothing.
- **Clarified by D-175:** which parts fade, only on Today, and what happens with more contrast.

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
- **Known limitation (PR #32 review):** in a 320 px window, a tag long enough to push the preset onto its own row leaves both of them 37 to 38 px high for a press, not 44. The rows are 2 px apart in the design. At 375 px and up, only 24 very wide letters do that.

### D-162 One quiet line says when something is wrong or empty
- **What:** It's always in the same place: under the card on Today, under the title on other pages. Where trying again can help, it has a Try again button. A change that can't be saved goes back, and the message at the bottom says so. Empty pages get one line too, and there's no welcome tour. The timer works in every one of these. [4.13]
- **Why:** One place to look, and nothing shifts.
- **Alternatives:** "Not saving" in the sidebar (D-85); boxed notices (D-134); a message beside each control (D-105).
- **Changed by D-170:** in the tab running the timer, once it's out of date, one line takes the place of every other, and changes to names, notes and presets are kept for Use here instead of going back.
- **Extended by D-176:** which line shows when several apply, what each one means, and what Try again does.
- **Changed by D-177:** a preset change that can't be saved doesn't go back. It waits with the timer.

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
- **Changed by D-171:** a tag that was changed in the last 30 days doesn't tuck away either, whatever its sessions.
- **Changed by D-177:** after picking or deleting a preset, or Undo of that, focus goes to the main button.
- **Extended by D-178:** a note without a task name that you're still typing in when the break ends.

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

### D-171 Two small rules: a read that fails later, and when a tag tucks away
- **What:** Two places where the documents disagreed.
  - **Sessions that can't be read later on:** when a read fails after the sessions have already shown, the tab looks as it does when they can't be loaded at all. The list and every number go, and the line says "Your sessions can't be loaded right now." with Try again. The next read that works brings everything back. Nothing saved is lost, and the timer isn't affected. [4.13]
  - **Tucked-away tags (D-154, D-169):** a tag moves under "Show more" when it has no session in the last 30 days and hasn't been changed in the last 30 days either. So a new tag stays in view for its first 30 days, even when its only session is an old one. [4.7]
- **Why:** Keeping the last list (D-135) relied on sessions never changing. Now they can (D-148), so an old list could show a deleted session or an old name. The design says a new tag stays in view for 30 days; tags don't store when they were added, so the last change stands in for it.
- **Alternatives:** Keep the last list and numbers beside the line (nothing disappears, but they could be wrong with no sign of it). For tags: store when each one was added (exact, but one more field to add and sync); count only sessions, as in D-169 (a tag you've just made vanishes at once if you put it on an old session).
- **Side effect:** renaming a tag, or undoing its deletion, keeps it in view for another 30 days.
- **Found by:** Claude Code, PR #25.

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
