/**
 * Shown in the "App updated" pop-up after an update installs.
 * Add a new entry at the top with every `eas update`.
 */
export const CHANGELOG: { title: string; notes: string[] }[] = [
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
