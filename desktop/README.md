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

## How it's organized

| Folder | What runs there |
| --- | --- |
| `src/main/` | **Main process** (Node.js): creates the window, reads files, edits tags. |
| `src/preload/` | **Bridge**: exposes a small set of safe functions to the UI as `window.api`. |
| `src/renderer/` | **UI** (React): what you see. It can't touch files directly; it asks the main process through `window.api`. |
| `src/shared/` | Types shared by both sides, e.g. the list of `window.api` functions. |
