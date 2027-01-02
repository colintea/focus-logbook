# Wellspent

[![CI](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml?query=branch%3Amain)

Time well spent. A focus timer that remembers what you worked on.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/focus-dark.png">
  <img src="docs/screenshots/focus-light.png" width="1200" alt="The Focus page before a session. A card shows the task &quot;Study for AZ-104&quot; with its tag, a 25:00 clock, a blue note icon and a Start focus button. Under it is a list of the four sessions finished today, 1 hour 33 minutes in all. A sidebar lists Focus, History and five tags.">
</picture>
</p>

## What it is

Wellspent is a Pomodoro timer for the browser. You say what you're working on and start the clock, and each finished session is kept with its name, tag and note. History then shows where your focus time went, by day, by week and over half a year.

It's also my portfolio project for cloud administration, identity and access management (IAM) and IT operations, so how it's built, secured and run matters as much as what it does.

The repo is still called `focus-logbook`, from before the app was named Wellspent.

## Status

**Nothing runs on Azure yet, and there's no live demo.** You can [run it locally](#run-it-locally).

| Part | Status |
| --- | --- |
| The web app: timer, tags, notes, History, pop-out | Built |
| Accounts and sync: Microsoft Entra External ID, an API in TypeScript, SQL | Next |
| Azure: Container Apps, Azure SQL, Key Vault, managed identities, Terraform, monitoring | Planned |
| Architecture diagram, security write-up, practice incident | Planned |

The full plan is in the [spec, section 13](docs/spec.md#13-platforms-and-roadmap).

## What it does

- A session can have a name, a tag and a note, and each finished one keeps its note.
- Presets for the lengths you use often, and a length for just this once.
- Undo after deleting a session, tag or preset, after stopping in the first 15 minutes, and after moving a session off a tag's page.
- History: the week, half a year at a glance, and every session.
- A page for each tag.
- Distraction-free: only the timer.
- The pop-out: a small window that stays on top (Chrome and Edge 116+, Firefox 151+; not in Safari).
- Keyboard shortcuts, light and dark themes, and built to work with screen readers.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/history-dark.png">
  <img src="docs/screenshots/history-light.png" width="1200" alt="The History page. It says 2 hours 23 minutes this week and 9 days in a row. Under that are a bar chart of the last seven days, a grid of July to December 2026 with a darker or brighter square for a day with more focus time, the year's total of 219 hours in 430 sessions, and the start of the list of sessions.">
</picture>
</p>

<p>
  <img src="docs/screenshots/phone.png" width="150" align="top" alt="The Focus page in a phone-sized window: the same card with the clock under the task's name, and today's four sessions on two lines each.">
  <img src="docs/screenshots/distraction-free.png" width="300" align="top" alt="Distraction-free in the dark theme: only the task's name, a large clock at 16:23, a progress bar, four dots, and the buttons for the note, Pause and Stop.">
  <img src="docs/screenshots/pop-out.png" width="260" align="top" alt="The pop-out window: a small card with the task's name, the clock at 16:23, four dots, the buttons for the note, Stop and Pause, and a progress bar along the bottom.">
</p>

The pictures show sample data.

## How it's run today

- **Protected `main`, with no bypass, for me too.** Every change is a pull request with a passing check ([ruleset](https://github.com/colintea/focus-logbook/rules/29054598)).
- **The check** runs lint, types, tests and the build. Its token is read-only, and its actions are pinned to full commit hashes ([ci.yml](.github/workflows/ci.yml)).
- **Updates:** Dependabot proposes them every month and skips releases newer than 7 days, and I review them ([dependabot.yml](.github/dependabot.yml)).
- **Decisions:** every decision is written down with its reasons and its alternatives ([decisions log](docs/decisions-log.md)), and the [spec](docs/spec.md) says what each rule is.
- **Untrusted input:** free text and stored data are treated as untrusted. Task names and notes never go in a console warning or a notification ([spec, section 9](docs/spec.md#9-security-requirements)).
- **Ready for a strict Content Security Policy:** there are no inline scripts and nothing is loaded from other hosts ([index.html](index.html)), so one can be turned on in Azure.

I plan each change, make the decisions and review the result. Claude Code writes most of the code, by the rules in [CLAUDE.md](CLAUDE.md).

## Planned for Azure and identity

None of this is built yet. The plan:

- **Sign-in** with Microsoft Entra External ID.
- **Step-up MFA:** an emailed code before exporting data, changing the email or deleting the account.
- **Authorization:** the API will take the user from the validated token, never from the request.
- **Secrets:** managed identities, and no secrets in code.
- **Access:** least privilege for people and for the app.
- **Cost:** a budget alert before any other Azure resource.

The details are in the spec: [users and access](docs/spec.md#2-users-and-access), [security](docs/spec.md#9-security-requirements) and [architecture](docs/spec.md#10-architecture-and-tech-stack).

## Your data

Until there are accounts, your sessions are in this browser only. Clearing the browser's data erases them.

## Run it locally

You need [Node.js](https://nodejs.org/) 26, as set in [`.nvmrc`](.nvmrc), and npm, which comes with it.

```sh
npm ci
npm run dev
```

Then open the address that Vite prints (by default http://localhost:5173).

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server with hot reload. |
| `npm run build` | Type-check, then build the production bundle into `dist/`. |
| `npm run preview` | Serve the production build from `dist/` locally. |
| `npm run lint` | Lint the code with Oxlint. |
| `npm run typecheck` | Type-check all TypeScript projects without emitting files. |
| `npm test` | Run the tests once with Vitest. |
| `npm run test:watch` | Run Vitest in watch mode, re-running tests when files change. |

## Colors and themes

- **One file:** every color is a token in [`src/styles/tokens.css`](src/styles/tokens.css), with a light and a dark value.
- **Contrast is tested:** [`contrast.test.ts`](src/styles/contrast.test.ts) fails the check if text drops below 4.5:1, or progress bars, outlines and switches below 3:1, in either theme. Text that goes quiet while the clock runs has to keep 3:1.
- **Light, Dark or Auto** is picked in Settings. Auto follows the device.
- **Why localStorage:** the choice is saved there, as `logbook.theme`, because it can be read before the first paint. From IndexedDB it would come too late, and a dark page would flash white on every reload.

## Documentation

- [Spec](docs/spec.md): how time is kept, which sessions count, security and architecture.
- [Decisions log](docs/decisions-log.md): from the redesign on. The earlier ones are in the [log before the redesign](docs/decisions-log-before-redesign.md).
- [`design/`](design/): the [handoff](design/wellspent-design-handoff.md), which decides what's on screen, a [prototype](design/prototype/) and [its pictures](design/screens/).

## License

[MIT](LICENSE)
