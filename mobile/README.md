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

## Shipping changes

**JavaScript-only changes** (screens, features, styling) go out as an over-the-air update,
which doesn't use a build:

```bash
npx eas-cli@latest update --channel preview --message "What changed"
```

The app downloads it the next time it opens with internet, and uses it from the launch after.

**Native changes** (a new library with native code, permissions, icon, Expo upgrade) need a
new build. Bump `version` and `android.versionCode` in `app.json` first, so old builds never
receive updates meant for the new one, then run the build command above.

### Sound effects and the expo-audio patch

Reverb, bass, the equalizer and even volume run in `modules/audio-effects` (the sound itself is in `EffectsEngine.java`).
Even volume reads each file's ReplayGain tags (`SongLoudness.kt`); songs without them are left alone.
expo-audio has no way to add audio processing, so `patches/expo-audio+*.patch` adds a small hook.
`npm install` applies it, and `package.json` tells Expo to build expo-audio from source so the
patch is used. When upgrading expo-audio, check that the patch still applies and that the media3
version in `modules/audio-effects/android/build.gradle` matches expo-audio's.

### Lyrics

`src/lyrics.ts` reads the lyrics tag (ID3 `USLT`, plain or LRC text) from the MP3 itself when a song is shown in the
player. The desktop app's **Lyrics…** button puts them there. It's JavaScript only, so changes can go out with `eas update`.

## Develop locally (needs Android Studio + a phone with USB debugging)

```bash
npm install
npx expo run:android
```

Expo Go is **not** enough, because background playback needs native code that
Expo Go doesn't ship.
