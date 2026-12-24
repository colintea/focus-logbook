# Logbook

[![CI](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml?query=branch%3Amain)

A logbook for your focus.

## About

Logbook is a focus tracker in development. The plan: a Pomodoro-style timer records your focus sessions, and stats show how much focused time you log over days, weeks and years.

It is also a portfolio project for cloud administration, identity and access management (IAM) and IT operations. The backend will be hosted on Azure in a later phase.

## Status

**Phase 1 in progress.** The timer runs in the browser, with focus sessions and breaks, time editing and keyboard shortcuts. Counted sessions (15 minutes or more) are saved in this browser, and the timer footer shows Today's total. A running timer survives a reload, and with Logbook open in several tabs, one tab runs the timer. The phase plan is in the [spec](docs/spec.md) (section 13, "Platforms and roadmap").

**Where your data lives:** in this browser only (IndexedDB), until sync arrives with accounts in phase 3.

## Prerequisites

- [Node.js](https://nodejs.org/) 26, as set in [`.nvmrc`](.nvmrc) (use the latest 26.x release). `package.json` requires Node 26 or newer.
- npm (included with Node.js).

## Run locally

```sh
npm ci
npm run dev
```

Then open the local URL that Vite prints (by default http://localhost:5173).

## Scripts

| Command              | What it does                                                         |
| -------------------- | -------------------------------------------------------------------- |
| `npm run dev`        | Start the Vite dev server with hot reload.                           |
| `npm run build`      | Type-check, then build the production bundle into `dist/`.           |
| `npm run preview`    | Serve the production build from `dist/` locally.                     |
| `npm run lint`       | Lint the code with Oxlint.                                           |
| `npm run typecheck`  | Type-check all TypeScript projects without emitting files.           |
| `npm test`           | Run the tests once with Vitest.                                      |
| `npm run test:watch` | Run Vitest in watch mode, re-running tests when files change.        |

## Design tokens and themes

- **Where the tokens live:** every color, plus spacing, radius and the type scale, is a CSS custom property in [`src/styles/tokens.css`](src/styles/tokens.css). Light values are on `:root`, dark values on `:root[data-theme="dark"]`. Components use the tokens, never hard-coded colors, so every screen supports both themes.
- **Contrast is tested:** [`src/styles/contrast.test.ts`](src/styles/contrast.test.ts) reads the tokens and fails CI if any text/background pair drops below 4.5:1 (WCAG AA) in either theme.
- **How the theme is chosen:** [`public/theme-init.js`](public/theme-init.js) runs in the page `<head>` before anything is drawn. It uses the choice saved by the sun/moon toggle if there is one, otherwise the device's light/dark setting, and sets `data-theme` on `<html>`. Until you choose a theme, the app follows changes to the device setting live.
- **Why localStorage:** the choice is saved under the key `logbook.theme` in this browser only; it isn't synced. localStorage can be read instantly, before the first paint. IndexedDB answers asynchronously, so a dark-theme user would see a white flash on every reload. The script is a file rather than an inline `<script>`, so a strict Content Security Policy stays possible ([D-53](docs/decisions-log-before-redesign.md)).

## How changes reach main

- Every change starts on a feature branch and is opened as a pull request to `main`.
- The [`ci` check](.github/workflows/ci.yml) must pass: lint (warnings fail the check), typecheck, tests and build.
- Pull requests are squash-merged, so each one lands on `main` as a single commit.
- `main` is protected by a repository ruleset with no bypass, including for admins: no direct pushes, force pushes or deletion.
- [Dependabot](.github/dependabot.yml) proposes monthly grouped updates for npm and GitHub Actions; they go through the same `ci` check and are reviewed before merging.

## Documentation

- [Specification](docs/spec.md): the source of truth for features, rules and architecture.
- [Decisions log](docs/decisions-log.md): what was decided, why, and the alternatives considered, from the redesign on (D-145 and later).
- [Decisions log: before the redesign](docs/decisions-log-before-redesign.md): the same for D-01 to D-144.

## License

[MIT](LICENSE)
