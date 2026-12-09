// Build-time switches for pages that are not ready for everyone yet.
// `npm run dev` turns every page on; a production build turns on only the names in
// VITE_FEATURES (comma separated, or "all").
export const FEATURE_NAMES = [
  'home',
  'training',
  'predict',
  'doubles',
  'typeTest',
  'quiz',
  'challenge',
];

export function readFlags(env = {}) {
  const listed = String(env.VITE_FEATURES ?? '')
    .split(',')
    .map((name) => name.trim());
  const all = Boolean(env.DEV) || listed.includes('all');
  return Object.fromEntries(FEATURE_NAMES.map((name) => [name, all || listed.includes(name)]));
}

export const flags = readFlags(import.meta.env);
