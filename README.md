<p align="center">
  <img width="250" height="250" alt="simpleTracker logo" src="apps/web/public/logo.png" />
</p>

<h1 align="center">simpleTracker</h1>

<p align="center">
  A simple, open-source productivity app for managing notes, tasks, and projects. Installable as a PWA with full offline support.
</p>

<p align="center">
  <a href="https://github.com/simplesuite/simpletracker/blob/master/LICENSE"><img src="https://img.shields.io/github/license/simplesuite/simpletracker" alt="License" /></a>
  <a href="https://github.com/simplesuite/simpletracker/stargazers"><img src="https://img.shields.io/github/stars/simplesuite/simpletracker" alt="Stars" /></a>
  <a href="https://github.com/simplesuite/simpletracker/issues"><img src="https://img.shields.io/github/issues/simplesuite/simpletracker" alt="Issues" /></a>
  <a href="https://supabase.com"><img src="https://supabase.com/badge-made-with-supabase.svg" alt="Made with Supabase" /></a>
</p>

---

## What is simpleTracker?

simpleTracker is a free, open-source alternative to Todoist, KeepNote, DoneTick, and Apple Notes for personal productivity. It's a mobile-first progressive web app (PWA) you can install on iOS, Android, or desktop — or self-host with your own Supabase backend.

Built for people who want a straightforward way to manage notes, tasks, and projects with no ads. The hosted version is free with a few limits, and a paid Pro plan lifts them. Self-hosting has every feature, free.

## Features

- **Markdown notes** — Full Markdown support with live preview and formatting toolbar
- **Checklists** — List-type notes with completable items
- **Task management** — Tasks with subtasks, due dates, and completion tracking
- **Recurring tasks** — Configurable recurrence (daily, weekly, monthly) anchored to due date or completion
- **Projects** — Group related notes and tasks together *(free accounts get 3 projects; unlimited on Pro on the hosted version)*
- **Sharing & collaboration** — Share notes or entire projects with other users via QR code *(Pro on the hosted version)*
- **Notifications** — Daily browser reminders for due and overdue tasks
- **Offline-first** — Works without internet, syncs automatically when reconnected
- **CSV export** — Download your notes, tasks, and projects anytime *(Pro on the hosted version)*
- **Dark & light mode** — Respects your preference
- **Installable PWA** — Add to home screen on any device
- **Android app** — A native Expo / React Native app, with APKs attached to each GitHub release
- **Self-hostable** — Point at your own Supabase instance

### Free vs. Pro on the hosted version

Everything not listed here is free on the hosted version. Self-hosted installs always have all features.

| Feature | Free | Pro |
|---------|:----:|:---:|
| Notes, checklists, tasks, recurring tasks | ✅ | ✅ |
| Number of projects | 3 | Unlimited |
| Share notes and projects | | ✅ |
| CSV export | | ✅ |

## Screenshots

The mobile web app in dark mode with sample notes, tasks, and projects.

### Notes

| Notes overview | Filter by project | Search |
|:-:|:-:|:-:|
| ![Notes page](readme_assets/notespage.png) | ![Notes filtered by project](readme_assets/notespage_filt_projectchip.png) | ![Notes search](readme_assets/notespage_filt_searchbar.png) |

| Markdown editor | Checklist note |
|:-:|:-:|
| ![Note detail - markdown](readme_assets/notedetails_note.png) | ![Note detail - checklist](readme_assets/notedetails_list.png) |

### Tasks

| Tasks overview | Filter by project |
|:-:|:-:|
| ![Tasks page](readme_assets/taskspage.png) | ![Tasks filtered by project](readme_assets/taskspage_filt_projectchip.png) |

| Task detail | Recurring |
|:-:|:-:|
| ![Task detail](readme_assets/taskdetails.png) | ![Recurring task - completion anchor](readme_assets/taskdetails_recurring_completed.png) |

### Projects & Settings

| Projects overview | Project detail | Settings |
|:-:|:-:|:-:|
| ![Projects page](readme_assets/projectspage.png) | ![Project detail](readme_assets/projectdetails.png) | ![Settings](readme_assets/settings.png) |

## An Open-Source Alternative To

- Google Keep
- Todoist
- Notion
- Apple Notes / Reminders
- TickTick
- Microsoft To Do

## Data notice

Your data is protected by RLS policies within Supabase. Only you and those you share it with can view it.

Your data will never be sold, marketed, given away, whatever. It STAYS in simpleTracker and will never leave. If you are extra concerned about data privacy / security, please self-host the backend - and the front end if you want.

## Background of this Project / Disclaimers

This has thus far been a solo project. Not gonna lie, lots of AI has gotten this project to it's feet. I used spec-driven development, not pure vibes. I have made a number of React-based projects before, and this follows all my normal guidelines. Still though, I did not write a lot of this code. Take that as you will.

I did NOT make this to make money. Hear me - I made this to have an easy to use notes/tasks app.

The hosted version's Pro plan is ONLY there to cover hosting fees from supabase and vercel. The core features are free on the hosted version, and if you self-host the backend, every feature is free - FOREVER.

I couldn't stand having an app for notes, and another app for tasks, and another app for bigger notes. That's literally what I had, lol. I also did NOT like using public apps where I didn't know what they were doing with my data (especially with Google Tasks / Keep Note - I used those heavily)

So, I took my favorite apps, smooshed them together, and only took the features I wanted. I call it simpleTracker.

From there, I went through and added some nice-to-have features.

You may notice there aren't any issues in here. Feel free to add some if you wish. I just typically keep my list elsewhere. If people start actually using this, I will transfer to issues for tracking.


## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript, Vite 8 |
| UI | MUI 9 (Material UI) |
| State | Zustand 5, Legend State |
| Backend | Supabase (Auth, PostgreSQL, RLS) |
| Routing | react-router-dom v7 |
| Editor | CodeMirror 6 (Markdown) |
| QR Codes | qrcode.react + html5-qrcode |
| PWA | vite-plugin-pwa + Workbox |
| Mobile | Expo / React Native |
| Monorepo | pnpm workspaces |
| Testing | Vitest + fast-check (property-based) |

## Getting Started

This is a pnpm monorepo. Use Node.js 22 and [pnpm](https://pnpm.io/installation).

```bash
# Clone the repo
git clone https://github.com/simplesuite/simpletracker.git
cd simpletracker

# Install dependencies
pnpm install

# Start the web dev server (http://localhost:3000)
pnpm web
```

### Environment Variables

Create a `.env.local` file in `apps/web/`:

```env
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_KEY=your-anon-key-here
```

If no env vars are set, the app falls back to the built-in production backend.

## Self-Hosting

To self-host simpleTracker (along with the other simpleSuite apps and the Supabase backend), see the **[simplesuite-selfhost](https://github.com/simplesuite/simplesuite-selfhost)** repository. It has everything needed to run each frontend and the backend on your own infrastructure.

simpleTracker also supports pointing at your own Supabase instance without the full selfhost setup:

1. **Global config (recommended):** Edit `apps/web/public/config.js` to set `window.__SUPABASE_CONFIG__` with your Supabase URL and anon key.
2. **Per-user override:** Navigate to `/backend-config` in the app to enter a custom Supabase URL and key (stored in localStorage).
3. **Build-time env vars:** Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_KEY` before building.

Priority order: config.js > localStorage override > env vars > production defaults.

## Offline Architecture

The app uses an offline-first approach for non-shared items:

- All mutations are queued in IndexedDB immediately, then synced in the background
- Cached data renders instantly on startup while fresh data loads
- Sync triggers: browser `online` event, 30-second heartbeat, app visibility change
- "Lie-fi" detection pings Supabase to verify real connectivity beyond `navigator.onLine`
- Shared items require connectivity since they involve multi-user state

## Project Structure

```
apps/
├── web/                 # React PWA
│   ├── public/          # Static assets and config.js (runtime backend config)
│   └── src/
│       ├── components/  # Pages, modals, and shared UI
│       ├── store/       # Web-specific Zustand stores (global, modal, notifications, PWA)
│       ├── lib/         # Supabase client, checkout/entitlements, notifications, push
│       └── sw.ts        # Service worker
└── mobile/              # Expo / React Native app
packages/
├── core/                # Shared logic: stores, types, offline queue/sync, sharing, recurrence, CSV
└── ui/                  # Shared UI primitives
```

## Mobile Development

The mobile app (`apps/mobile`) is an [Expo](https://expo.dev) / React Native project using the prebuild workflow. The native `android/` directory is generated by `expo prebuild` and is not committed. The app has native-only dependencies (e.g. `expo-notifications`), so it requires a **development build**. Expo Go is not supported.

### Prerequisites

- Node.js and the monorepo dependencies installed. Run `pnpm install` from the **repo root**, since the mobile app depends on workspace packages (`@simpletracker/core`, `@simpletracker/ui`).
- **Android:** [Android Studio](https://developer.android.com/studio) with the Android SDK and an emulator (or a physical device with USB debugging enabled).
- **iOS:** macOS with Xcode and the iOS Simulator.

### First run

The first run compiles and installs the native development client on your device/emulator:

```bash
cd apps/mobile

# Android
pnpm run android

# iOS (macOS only)
pnpm run ios
```

### Subsequent runs

Once the dev client is installed, start the Metro bundler for fast JS-only reloads with Fast Refresh:

```bash
cd apps/mobile
pnpm start
# then press 'a' for Android or 'i' for iOS
```

### Backend configuration

By default the app connects to the production Supabase backend. To point at your own instance, either set `extra.supabaseUrl` and `extra.supabaseAnonKey` in `apps/mobile/app.json`, or use the in-app backend config screen. See [Self-Hosting](#self-hosting) for more.

## Building the Android APK

The native `android/` directory is generated by `expo prebuild` and is not committed, so generate it first and then build the APK with the Gradle wrapper. The script `apps/mobile/scripts/build-android-release.sh` does all of this in one step.

```bash
# Generate the native android/ directory (once, or after changing native config)
cd apps/mobile
pnpm exec expo prebuild --platform android --no-install

# Then, from the generated android directory
cd android

# Build a release APK
./gradlew assembleRelease
```

The APK is written to:

```
apps/mobile/android/app/build/outputs/apk/release/app-release.apk
```

Notes:

- For a debug build, run `./gradlew assembleDebug` instead (output under `apk/debug/`).
- To build and install directly onto a connected device or emulator, run `pnpm run android` from `apps/mobile`.
- The release build is currently signed with the debug keystore that `expo prebuild` generates, which keeps updates installable over earlier builds. Before publishing to the Play Store, generate your own keystore and update the `release` `signingConfig` in the generated `apps/mobile/android/app/build.gradle`. See the [React Native signed APK guide](https://reactnative.dev/docs/signed-apk-android).

### Release builds on GitHub

Publishing a GitHub release builds the Android APK with the **Android release** workflow and attaches `simpletracker-<version>.apk` to that release. The tag sets the version, for example `v1.2.3` gives version name `1.2.3` and version code `10203` (`major*10000 + minor*100 + patch`), so each release must use a higher version than the one before. Pull requests that touch the mobile app run the same build as a check.

To follow releases automatically, add this repository in [Obtainium](https://obtainium.imranr.dev/). The APK is built the same way as a local `./gradlew assembleRelease` and uses the same debug signing key, so it installs over earlier builds. That key is public, so anyone can sign an app with it. Install updates only from this repository's releases. To build the same APK locally, run `apps/mobile/scripts/build-android-release.sh`.

## Scripts

### Web and monorepo (repo root)

| Command | Description |
|---------|-------------|
| `pnpm web` | Start the web development server |
| `pnpm web:build` | Production build of the web app |
| `pnpm mobile` | Start the Expo dev server |
| `pnpm test` | Run unit tests in every package |
| `pnpm typecheck` | Type-check every package |

### Mobile (`apps/mobile`)

| Command | Description |
|---------|-------------|
| `pnpm start` | Start the Expo dev server |
| `pnpm run android` | Build and run on Android device/emulator |
| `pnpm run ios` | Build and run on iOS simulator |
| `pnpm run typecheck` | Type-check with `tsc --noEmit` |
| `pnpm test` | Run the mobile unit tests |
| `./gradlew assembleRelease` | Build a release APK (run from `apps/mobile/android`) |
| `./gradlew assembleDebug` | Build a debug APK (run from `apps/mobile/android`) |

## Contributing

Contributions are welcome! Please open an issue or submit a pull request.

## License

This project is licensed under the [GNU AGPL v3](LICENSE).
