/**
 * Shown in the "App updated" pop-up after an update installs.
 * Add a new entry at the top with every `eas update`.
 */
export const CHANGELOG: { title: string; notes: string[] }[] = [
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
