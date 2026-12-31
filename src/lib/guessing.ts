/** Tries per Puzzle. A guess and a deliberate zoom-out each cost one. */
export const MAX_TRIES = 6;

/**
 * Folds a typed guess to the form stored in `accept`: lowercase, unaccented,
 * letters and single spaces only, with a leading article dropped.
 */
export function normalize(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(an?|the) /, '');
}
