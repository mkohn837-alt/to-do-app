// Keys must match COVER_COLORS in server/src/validation.js. Card labels use the same palette.
// Every color is dark enough for white text on top.
export const COVERS = {
  blue: { label: 'Blue', color: '#0c66e4' },
  teal: { label: 'Teal', color: '#1d7f8c' },
  green: { label: 'Green', color: '#1f845a' },
  orange: { label: 'Orange', color: '#b65c02' },
  red: { label: 'Red', color: '#c9372c' },
  pink: { label: 'Pink', color: '#ae4787' },
  purple: { label: 'Purple', color: '#6e5dc6' },
  gray: { label: 'Gray', color: '#626f86' },
};
export const DEFAULT_COVER = 'blue';

export const coverColor = (id) => (COVERS[id] ?? COVERS[DEFAULT_COVER]).color;
