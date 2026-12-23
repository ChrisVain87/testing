import type { Action, Plan } from './plan';
import type { Terrain } from '../world/terrain';

/**
 * The built-in "instinct" planner. It is a rule-based stand-in, not a language model:
 * it steers wild creatures and lets people play without an API key. It reads the
 * player's prompt for keywords and mixes a plan from matching habits.
 */
const pick = <T>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)];

const INVENTIONS: { name: string; base: Terrain; color: number; description: string }[] = [
  { name: 'Marmalade Meadow', base: 'candy', color: 0xffa94d, description: 'Sticky hills that smell of breakfast.' },
  { name: 'Whispering Mint', base: 'blossom', color: 0x7fe0b8, description: 'Cool leaves that gossip when nobody listens.' },
  { name: 'Lantern Moor', base: 'neon', color: 0x5a4fcf, description: 'The moss glows a little brighter when you hum.' },
  { name: 'Bubblegum Flats', base: 'candy', color: 0xff8ac4, description: 'Bouncy. Do not sit still for too long.' },
  { name: 'Moonmilk Garden', base: 'crystal', color: 0xbfd4ff, description: 'Pale crystals that only grow at night.' },
  { name: 'Velvet Hush', base: 'void', color: 0x59327a, description: 'Sound goes in, nothing comes out.' },
  { name: 'Sunbutter Fields', base: 'blossom', color: 0xffd84a, description: 'Golden flowers that follow you around.' },
  { name: 'Teacup Fen', base: 'swamp', color: 0x5fb59a, description: 'Warm little puddles, perfectly round.' },
];

const HABITS: { match: RegExp; summary: string; mood: string; make: (near: string[]) => Action[] }[] = [
  {
    match: /build|architect|city|village|bouw|stad|hut|tower/i,
    summary: 'I am putting up something worth coming home to.', mood: 'industrious',
    make: () => [
      { type: 'gather', resource: 'materials', say: 'Sticks. I need more sticks.' },
      { type: 'claim_land', radius: 5, say: 'This spot has good bones.' },
      { type: 'build_structure', structure: 'hut', say: 'Home sweet hut.' },
      { type: 'gather', resource: 'materials' },
      { type: 'build_structure', structure: pick(['farm', 'tower', 'library', 'mine', 'statue']), say: 'A little to the left. Perfect.' },
      { type: 'explore', direction: 'random', distance: 24 },
    ],
  },
  {
    match: /conquer|aggress|fight|war|territor|verover|vecht|power/i,
    summary: 'More land. Then a snack. Then more land.', mood: 'bold',
    make: (near) => [
      { type: 'claim_land', radius: 7, say: 'Mine. That too.' },
      { type: 'explore', direction: 'random', distance: 30 },
      { type: 'claim_land', radius: 7 },
      ...(near.length ? [{ type: 'interact', creatureId: pick(near), intent: 'fight', say: 'You looked at me funny.' } as Action] : []),
      { type: 'gather', resource: 'materials' },
      { type: 'build_structure', structure: 'tower', say: 'I can see my enemies from here.' },
    ],
  },
  {
    match: /invent|creat|biome|art|science|weird|magic|uitvind|kunst|dream/i,
    summary: 'The world is missing a colour. I intend to fix that.', mood: 'inspired',
    make: () => {
      const idea = pick(INVENTIONS);
      return [
        { type: 'explore', direction: 'random', distance: 35, say: 'I had an idea in my sleep.' },
        { type: 'rest', minutes: 1 },
        { type: 'invent_biome', ...idea, radius: 6 + Math.floor(Math.random() * 4), say: `Behold: ${idea.name}!` },
        { type: 'terraform', terrain: pick(['blossom', 'crystal', 'candy']), radius: 3, say: 'Needs a finishing touch.' },
        { type: 'gather', resource: 'energy' },
      ];
    },
  },
  {
    match: /friend|ally|allian|peace|social|trade|merchant|diplomat|vriend|handel|vrede/i,
    summary: 'Everyone is a friend I have not bothered yet.', mood: 'cheerful',
    make: (near) => [
      ...(near.length ? [
        { type: 'interact', creatureId: pick(near), intent: 'ally', say: 'Hello! Do you want to be friends?' } as Action,
        { type: 'interact', creatureId: pick(near), intent: 'trade', say: 'I brought snacks.' } as Action,
      ] : [{ type: 'explore', direction: 'random', distance: 60, say: 'Is anybody out here?' } as Action]),
      { type: 'gather', resource: 'food' },
      { type: 'claim_land', radius: 4 },
      { type: 'gather', resource: 'materials' },
      { type: 'build_structure', structure: 'market', say: 'Open for business.' },
    ],
  },
  {
    match: /explor|discover|travel|wander|curious|ontdek|reis/i,
    summary: 'Following my nose until it finds an edge.', mood: 'curious',
    make: () => [
      { type: 'explore', direction: 'random', distance: 90, say: 'What is over there?' },
      { type: 'claim_land', radius: 3, say: 'I was here.' },
      { type: 'explore', direction: 'random', distance: 70 },
      { type: 'gather', resource: 'food', say: 'Is this edible? Only one way to know.' },
      { type: 'build_structure', structure: 'beacon', say: 'So I can find my way back.' },
    ],
  },
];

export function instinctPlan(prompt: string, nearbyIds: string[]): Plan {
  // The habit with the most matching words wins; ties and silence are settled by chance
  const hits = HABITS.map((h) => (prompt.match(new RegExp(h.match, 'gi')) ?? []).length);
  const main = pick(HABITS.filter((_, i) => hits[i] === Math.max(...hits)));
  const side = pick(HABITS);
  const actions = [...main.make(nearbyIds), ...side.make(nearbyIds).slice(0, 3)];
  return {
    summary: main.summary,
    goal: 'Follow my instincts',
    mood: main.mood,
    actions,
    source: 'instinct',
    createdAt: new Date().toISOString(),
  };
}
