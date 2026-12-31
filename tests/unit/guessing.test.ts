import { describe, expect, it } from 'vitest';
import { normalize } from '../../src/lib/guessing';

describe('normalize', () => {
  it.each([
    ['Raccoon', 'raccoon'],
    ['  TRASH   PANDA ', 'trash panda'],
    ['a cat', 'cat'],
    ['An otter', 'otter'],
    ['the dog', 'dog'],
    ['Flamingo!', 'flamingo'],
    ['Ñandú', 'nandu'],
  ])('folds %s to %s', (input, expected) => {
    expect(normalize(input)).toBe(expected);
  });

  it('keeps an article that is part of the word', () => {
    expect(normalize('anteater')).toBe('anteater');
  });
});
