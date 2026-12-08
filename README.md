# Logbook

[![CI](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/colintea/focus-logbook/actions/workflows/ci.yml?query=branch%3Amain)

A logbook for your focus.

## About

Logbook is a focus tracker in development. The plan: a Pomodoro-style timer records your focus sessions, and stats show how much focused time you log over days, weeks and years.

It is also a portfolio project for cloud administration, identity and access management (IAM) and IT operations. The backend will be hosted on Azure in a later phase.

## Status

**Phase 1 in progress.** The repository is scaffolded and the app is currently a placeholder page. The phase plan is in the [spec](docs/spec.md) (section 13, "Platforms and roadmap").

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

## How changes reach main

- Every change starts on a feature branch and is opened as a pull request to `main`.
- The [`ci` check](.github/workflows/ci.yml) must pass: lint (warnings fail the check), typecheck, tests and build.
- Pull requests are squash-merged, so each one lands on `main` as a single commit.
- `main` is protected by a repository ruleset with no bypass, including for admins: no direct pushes, force pushes or deletion.
- [Dependabot](.github/dependabot.yml) proposes monthly grouped updates for npm and GitHub Actions; they go through the same `ci` check and are reviewed before merging.

## Documentation

- [Specification](docs/spec.md): the source of truth for features, rules and architecture.
- [Decisions log](docs/decisions-log.md): what was decided, why, and the alternatives considered.

## License

[MIT](LICENSE)
