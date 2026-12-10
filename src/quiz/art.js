// Pixel-art loops for the rules quiz and the type test, drawn with pixelcore at 96 x 96 px and
// saved as GIFs in public/art. Each quiz question gets the scene of the station or rule it asks
// about: the station named in its id first, then its topic.
const path = (name) => `/art/${name}.gif`;

const STATIONS = [
  ['ski', 'engine'],
  ['sled-push', 'beast'],
  ['sled-pull', 'sledpull'],
  ['bbj', 'bbj'],
  ['row', 'row'],
  ['farmers', 'farmers'],
  ['kettlebell', 'farmers'],
  ['lunge', 'lunge'],
  ['sandbag', 'lunge'],
  ['wall-ball', 'technician'],
  ['last-station', 'technician'],
  ['finish', 'survivor'],
  ['penalty', 'referee'],
  ['run', 'runner'],
  ['lap', 'runner'],
  ['lane', 'runner'],
  ['pace', 'runner'],
];

const TOPICS = {
  basics: 'rulebook',
  stations: 'beast',
  doubles: 'doubles',
  penalties: 'referee',
};

export const QUIZ_INTRO_ART = path('rulebook');

export function questionArt(question) {
  const id = question.id;
  if (question.category === 'penalties' && !id.includes('wall-ball') && !id.includes('sandbag'))
    return path('referee');
  if (question.category === 'doubles' && !STATIONS.some(([key]) => id.includes(key)))
    return path('doubles');
  const station = STATIONS.find(([key]) => id.includes(key));
  return path(station ? station[1] : (TOPICS[question.category] ?? 'rulebook'));
}

// A full score crosses the finish line; anything less goes back to the rulebook.
export const scoreArt = (correct, total) => path(correct === total ? 'survivor' : 'rulebook');

export const typeArt = (type) => path(type.toLowerCase());
