# Contributing to simpleTracker

Thanks for your interest in contributing! This document covers the basics for getting started.

## Getting Started

simpleTracker is a pnpm monorepo: the web app is in `apps/web`, the Expo / React Native app is in `apps/mobile`, and shared code is in `packages/core` and `packages/ui`.

1. Fork the repository and clone your fork
2. Install dependencies from the repo root: `pnpm install`
3. Start the web dev server: `pnpm web`
4. Run tests: `pnpm test`
5. Type-check: `pnpm typecheck`
6. Build the web app for production: `pnpm web:build`

You'll need Node.js 22 and [pnpm](https://pnpm.io/installation). See the README for mobile development.

## Development Workflow

1. Create a branch from `master` for your work
2. Make your changes, keeping commits focused and well-described
3. Run `pnpm test` and `pnpm typecheck` to make sure they pass
4. If you're adding new logic in `packages/core/src/lib/`, add tests alongside it in `packages/core/src/lib/__tests__/`
5. Run `pnpm web:build` to verify the production build succeeds
6. Open a pull request against `master`

## Project Conventions

- **TypeScript** — All source files use TypeScript. Avoid `any` where possible.
- **React** — Functional components with hooks only. No class components.
- **Shared code** — Logic used by both web and mobile (stores, types, validation, sharing, recurrence, CSV) lives in `packages/core`. Keep platform-specific code in `apps/web` or `apps/mobile`.
- **State** — Zustand stores live in `packages/core/src/store/` (notes, tasks, projects, offline) and `apps/web/src/store/` (web-only UI state). Keep store logic out of components.
- **UI** — MUI (Material UI) components on web. Follow existing patterns for styling with the `sx` prop.
- **Offline-first** — Non-shared mutations go through the offline queue (`packages/core/src/store/offlineStore.ts`). Shared items require connectivity.
- **Validation** — Input validation lives in `packages/core/src/lib/validation.ts`. Use it in both UI and store layers.
- **Testing** — Vitest with happy-dom. Property-based tests use fast-check. Tests live in `__tests__/` directories next to the code they test.

## What to Contribute

- Bug fixes (check existing issues or file a new one using the bug report template)
- Feature requests (open an issue using the feature request template first to discuss)
- Performance improvements
- Accessibility improvements
- Documentation improvements
- Test coverage for uncovered logic

## Pull Request Guidelines

- Keep PRs focused on a single change
- Include a clear description of what changed and why
- Reference any related issues
- Make sure tests pass and the build succeeds
- Don't introduce new dependencies without discussion in an issue first

## Reporting Bugs

Use the [bug report template](https://github.com/simplesuite/simpletracker/issues/new?template=bug_report.md) to file issues. Include steps to reproduce, expected behavior, and screenshots if applicable.

## Code of Conduct

Be respectful and constructive. We're all here to build something useful together.

## License

By contributing, you agree that your contributions will be licensed under the [AGPL-3.0](LICENSE) license.
