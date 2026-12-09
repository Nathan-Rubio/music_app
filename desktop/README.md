# Offline Music – Desktop (Windows)

Desktop companion for the Offline Music phone app: manage your music folder, fix song
info (artist, album, cover, lyrics) and, later, sync songs and playlists to the phone.

Built with Electron, React and TypeScript.

## Run it (Windows)

Requires [Node.js](https://nodejs.org) 22 or newer.

```bash
cd desktop
npm install
npm run dev
```

`npm run dev` opens the app and reloads it automatically when the code changes.

The dev server uses port **5197** (not Vite's usual 5173), so it can run alongside other
projects. To pick another port for one run:

```bash
# Command Prompt
set DESKTOP_DEV_PORT=6000 && npm run dev
# PowerShell
$env:DESKTOP_DEV_PORT=6000; npm run dev
```

## How it's organized

| Folder | What runs there |
| --- | --- |
| `src/main/` | **Main process** (Node.js): creates the window, reads files, edits tags. |
| `src/preload/` | **Bridge**: exposes a small set of safe functions to the UI as `window.api`. |
| `src/renderer/` | **UI** (React): what you see. It can't touch files directly; it asks the main process through `window.api`. |
| `src/shared/` | Types shared by both sides, e.g. the list of `window.api` functions. |

## Troubleshooting

**`Error: Electron uninstall`**: the Electron program itself (about 100 MB) wasn't downloaded. `npm install` does this automatically now; to do it by hand, run this in the `desktop` folder:

```
npx install-electron
```

## Settings

The app remembers your music folder in `%APPDATA%\offline-music-desktop\settings.json`. Delete that file to start fresh.
