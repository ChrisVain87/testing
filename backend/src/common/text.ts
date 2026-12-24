import { RegExpMatcher, englishDataset, englishRecommendedTransformers } from 'obscenity';

const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });

export const isClean = (text: string) => !matcher.hasMatch(text);

/** Short player- or AI-written label: plain characters, clean, or the fallback. */
export function label(value: unknown, max: number, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const text = value.replace(/[\p{C}<>]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
  return text && isClean(text) ? text : fallback;
}
