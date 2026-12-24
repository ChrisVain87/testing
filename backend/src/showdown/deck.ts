/** What a round is about. Written for adults: dry, a bit silly, never explicit. */
export const THEMES = [
  'The office party, the morning after', 'A monument to whoever invented meetings', 'Rush hour on Mars', 'The worst holiday home on the internet',
  'A vending machine for adults with problems', 'What your landlord calls cosy', 'The last snack on earth', 'A spaceship built by the lowest bidder',
  'Headquarters of a very small dictator', 'A dating profile, as a building', 'The gym nobody goes to', 'A bank robbery gone wrong',
  'Something your grandmother would call modern art', 'The throne of the group chat', 'A festival on day three', 'A luxury yacht for one duck',
  'The haunted IKEA', 'A machine that solves the wrong problem', 'The bar at the end of the world', 'Your alarm clock, if it were honest',
  'A temple for the holy coffee machine', 'The pet that ate the furniture', 'A traffic jam in the Middle Ages', 'The startup that burned all the money',
  'A lighthouse with trust issues', 'The secret lair of the tax office', 'A cake for someone you do not like', 'The first pub on the moon',
  'A dragon with a desk job', 'The museum of bad ideas', 'A getaway vehicle', 'The dentist, as seen by a six-year-old',
  'Public transport for giants', 'A garden with a dark secret', 'The world championship of doing nothing', 'A wedding that got out of hand',
];
export const TWISTS = [
  'and it is on wheels', 'but everything is far too small', 'and nobody checked the budget', 'but it is sinking', 'and it has a drive-through',
  'but it was designed by a committee', 'and it is secretly alive', 'but there is only one chair', 'and it glows in the dark', 'but made entirely of food',
  'and it is held together with rope', 'but upside down', 'and the ducks are in charge', 'but it is far too tall', 'and something is on fire',
  'but it had to fit under a bridge', 'and it is trying to look expensive', 'but winter came early', 'and it is two hundred years old', 'but the plumber left halfway',
];
export function deal<T>(deck: T[], used: T[]): T {
  const left = deck.filter((x) => !used.includes(x));
  const from = left.length ? left : deck;
  return from[Math.floor(Math.random() * from.length)];
}
