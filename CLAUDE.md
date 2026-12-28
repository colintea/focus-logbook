# CLAUDE.md

## The design

The redesign in wellspent-design-handoff.md (design/ in the repo) is settled. For anything on screen, and how it behaves, it wins over the spec, the decisions log and the current app. Where its text has a decision number, the text wins over the prototype and the pictures. Don't blend old and new, and don't bring back anything it leaves out.

The spec still decides what you can't see: how time is kept, which sessions count, streaks, saving, accessibility and tests.

If neither covers something, ask me. Don't fill the gap yourself.

- `design/prototype` shows the look and behavior. Match it, but don't copy its code, and don't read `runtime.js`.
- The app is called Wellspent on screen. The repo (`focus-logbook`), the database (`logbook`), storage keys, and lock and channel names keep their names (D-146).

## Project

Wellspent ("Time well spent.") is a multi-user focus tracker: a Pomodoro timer records focus sessions, and stats show focus time over days, weeks and years. It is also a portfolio project for cloud administration, IAM and IT operations, so how it is built, secured and operated matters as much as its features. Web front end: React + TypeScript + Vite. The Azure backend comes in later phases.

## Before any work

Read [docs/spec.md](docs/spec.md) and [docs/decisions-log.md](docs/decisions-log.md). The log starts at D-145, the redesign. D-01 to D-144 are in [docs/decisions-log-before-redesign.md](docs/decisions-log-before-redesign.md), which is for looking up the decisions a brief names. The spec is the source of truth for what you can't see; the design decides the rest (see the top of this file). A change to any rule in the spec must be recorded in the decisions log.

## How changes reach main

- One slice = one branch = one pull request = one commit, squash-merged.
- main is protected: it changes only through pull requests with a passing `ci` check. Never push to main.

## Rules

- Never commit secrets, `.env` files, Terraform state or real `.tfvars` files.
- Don't add dependencies without asking.
- Scripted browser checks close every browser they start and confirm none are left running.
- End every session with a clean `git status`. If anything is left uncommitted, say what and why.
- Build only what the brief asks for. If something outside it looks needed, stop and ask first; a change that needs a new decision gets its number from the project chat before any code is written. The next free number always comes from the project chat.

## Before saying a slice is done

Run all four; each must pass:

```sh
npm run lint -- --deny-warnings
npm run typecheck
npm test
npm run build
```

When asked for verification, paste the raw terminal output, not a summary.

Verification output in any summary must be pasted verbatim from the actual run in the same session: never retyped, edited or reused from an earlier run.

## Environment

Dev machines: a Mac (zsh) and a Windows PC (PowerShell), used in turn. Use the commands of the one you're on. The Node.js version is in `.nvmrc`.
