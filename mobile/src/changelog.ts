/**
 * Shown in the "App updated" pop-up after an update installs.
 * Add a new entry at the top with every `eas update`.
 */
export const CHANGELOG: { title: string; notes: string[] }[] = [
  {
    title: 'Lyrics',
    notes: [
      'Songs with lyrics have a "Lyrics" button in the full-screen player',
      'Most follow the music line by line: tap a line to jump to it',
      'Lyrics come from the desktop app, inside the songs, so they work offline',
    ],
  },
  {
    title: 'Sound effects & new look',
    notes: [
      'Change the speed, reverb and bass of your music: tap "Effects" in the full-screen player',
      'Drag the pad sideways for speed and up for reverb, or pick a preset like "Slowed + reverb"',
      'Equalizer with five bands and presets, on the second tab of "Effects"',
      'Your music files are never changed. "Normal" and "Flat" turn it all off',
      'Sleep timer: tap "Sleep" in the player to fade the music out after a while, or at the end of the song',
      'New and changed songs show up by themselves, without rescanning',
      'New icon, colors and details to match it',
    ],
  },
  {
    title: 'Albums, artists & sorting',
    notes: [
      'New Albums and Artists tabs: tap one to see and play its songs',
      'Sort your songs by title, artist, album or date added: tap "Sort" above the list',
      'In the full-screen player, swipe the cover left for the next song or right for the previous one',
    ],
  },
  {
    title: 'Playlists keep their songs',
    notes: [
      'Songs stay in your playlists, favorites and hidden list when you move them to another folder or update their tags',
    ],
  },
  {
    title: 'Resume & hide songs',
    notes: [
      'The app now remembers your queue, song and position, ready to continue',
      'Hide audios that aren\'t music: ⋮ next to a song → Hide song',
      'See and unhide them under ⋮ (top right) → Hidden songs',
    ],
  },
  {
    title: 'Swipe up to open the player',
    notes: ['Swipe up on the bar at the bottom to open the full-screen player'],
  },
  {
    title: 'Favorites, search & more',
    notes: [
      'Search your songs by title',
      'Favorites: tap ♡ in the player or use the ⋮ menu',
      'Reorder songs in a playlist by dragging',
      'Swipe down to close the full-screen player',
      'Update notifications like this one',
    ],
  },
];
