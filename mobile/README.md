# Offline Music (Android)

A basic offline music player built with Expo / React Native. It finds the audio files
already on your phone and plays them, including in the background and with
lock-screen / notification controls.

## Project layout

| File | What it does |
| --- | --- |
| `App.tsx` | Permission screen, song list, wiring |
| `src/library.ts` | Scans the phone's audio files (Android MediaStore) |
| `src/usePlayer.ts` | Native playlist, background audio, lock-screen controls |
| `src/NowPlayingBar.tsx` | Bottom bar: title, progress, prev / play-pause / next |
| `src/theme.ts` | Colors |
| `app.json` | App name, Android package, permissions (via config plugins) |
| `eas.json` | Cloud build profiles (APK) |

## Install on your phone (no Android Studio needed)

```bash
npm install
npx eas-cli@latest login
npx eas-cli@latest build --platform android --profile preview
```

When the build finishes, open the link it prints on your phone, download the APK and
install it (allow "install unknown apps" when Android asks).

## Develop locally (needs Android Studio + a phone with USB debugging)

```bash
npm install
npx expo run:android
```

Expo Go is **not** enough, because background playback needs native code that
Expo Go doesn't ship.
