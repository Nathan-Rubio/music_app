/** Taken from the app icon: charcoal, with a glow from pale gold down to red-orange. */
export const colors = {
  background: '#131313',
  surface: '#1c1a19',
  surfaceRaised: '#272422',
  border: '#393431',
  text: '#f7f2ec',
  muted: '#9f958c',
  accent: '#ff910f',
  accentLight: '#fed282',
  accentDeep: '#ff4a02',
  /** Pinker than the accent, so a warning doesn't look like a highlight. */
  danger: '#ff6b81',
  backdrop: 'rgba(0,0,0,0.65)',
};

/** The icon's colors, for `backgroundImage`. Text on top should use `colors.background`. */
export const gradients = {
  vertical: 'linear-gradient(to bottom, #ffb440, #ff910f 50%, #ff5a02)',
  horizontal: 'linear-gradient(to right, #ffb440, #ff910f 50%, #ff5a02)',
};
