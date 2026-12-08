# Logbook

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

| Command             | What it does                                                         |
| ------------------- | -------------------------------------------------------------------- |
| `npm run dev`       | Start the Vite dev server with hot reload.                           |
| `npm run build`     | Type-check, then build the production bundle into `dist/`.           |
| `npm run preview`   | Serve the production build from `dist/` locally.                     |
| `npm run lint`      | Lint the code with Oxlint.                                           |
| `npm run typecheck` | Type-check all TypeScript projects without emitting files.           |

## Documentation

- [Specification](docs/spec.md): the source of truth for features, rules and architecture.
- [Decisions log](docs/decisions-log.md): what was decided, why, and the alternatives considered.

## License

[MIT](LICENSE)
