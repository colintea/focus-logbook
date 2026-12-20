# CLAUDE.md

## Project

Logbook ("A logbook for your focus.") is a multi-user focus tracker: a Pomodoro timer records focus sessions, and stats show focus time over days, weeks and years. It is also a portfolio project for cloud administration, IAM and IT operations, so how it is built, secured and operated matters as much as its features. Web front end: React + TypeScript + Vite. The Azure backend comes in later phases.

## Before any work

Read [docs/spec.md](docs/spec.md) and [docs/decisions-log.md](docs/decisions-log.md). The spec is the source of truth. A change to any rule in it must be recorded in the decisions log.

## How changes reach main

- One slice = one branch = one pull request = one commit, squash-merged.
- main is protected: it changes only through pull requests with a passing `ci` check. Never push to main.

## Rules

- Never commit secrets, `.env` files, Terraform state or real `.tfvars` files.
- Don't add dependencies without asking.
- Scripted browser checks close every browser they start and confirm none are left running.
- End every session with a clean `git status`. If anything is left uncommitted, say what and why.
- Build only what the brief asks for. If something outside it looks needed, stop and ask first; a change that needs a new decision gets its number from the project chat before any code is written (next free: D-130).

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

Dev machine: Windows + PowerShell. The Node.js version is in `.nvmrc`.
