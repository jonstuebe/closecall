import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createRules, fold, recordOf, rulesPuzzle, stateOf, type Reply, type Rules, type RulesEvent } from '../../src/game/rules';
import { ANIMALS } from '../../src/lib/animals';
import type { Puzzle } from '../../src/lib/types';
import { puzzle } from './fixtures';

// The rules exactly as the page runs them: blood/src compiled to wasm.
let rules: Rules;
beforeAll(async () => {
  rules = await createRules(readFileSync('src/game/closecall.wasm'));
});

/** Plays from the start, or from a saved game. A string is typed and sent; null zooms out. */
function play(guesses: (string | null)[], p: Puzzle = puzzle(), from = '') {
  let state = from;
  let last: Reply | undefined;
  const send = (event: RulesEvent) => {
    last = rules(state, event, rulesPuzzle(p, 7, 'Thursday, Dec 31'));
    state = last.state;
  };
  send({ kind: 'show' });
  for (const guess of guesses) {
    if (guess === null) send({ kind: 'skip' });
    else {
      send({ kind: 'input', text: guess, folded: fold(guess) });
      send({ kind: 'guess', text: guess.trim().toLowerCase() });
    }
  }
  return last!;
}
const suggest = (text: string, tried: (string | null)[] = []) =>
  rules(play(tried).state, { kind: 'input', text, folded: fold(text) }, rulesPuzzle(puzzle(), 7, '')).screen.items;

describe('guessing', () => {
  it.each(['raccoon', 'Raccoon', 'a RACCOON', '  The Trash  Panda!', 'raccoons', 'ráccoon'])('accepts %s', (guess) => {
    expect(play([guess]).screen.phase).toBe('won');
  });

  it.each(['fox', 'rac coon'])('counts %s as a miss', (guess) => {
    const { screen, beat, say } = play([guess]);
    expect([beat, screen.phase, screen.status, say]).toEqual(['miss', 'playing', 'Try 2 of 6', `Not ${guess}. Zooming out.`]);
  });

  it('tolerates an -es plural the author never listed', () => {
    expect(play(['foxes'], puzzle({ accept: ['fox'] })).screen.phase).toBe('won');
  });

  it.each(['', '   ', '123'])('refuses "%s" without spending a Try', (guess) => {
    const { screen, beat } = play([guess]);
    expect([beat, screen.spent, screen.hint]).toEqual(['refused', 0, 'Type an animal, or zoom out without guessing.']);
  });

  it.each(['fox', 'FOX', 'the fox'])('refuses %s after a fox, however it is typed', (guess) => {
    const { screen, beat } = play(['Fox', null, guess]);
    expect([beat, screen.spent, screen.hint]).toEqual(['refused', 2, 'You already tried that one.']);
  });
});

describe('the zoom ladder', () => {
  it('opens one step a Try, guess or not, and ends on the whole Photo', () => {
    const p = puzzle();
    const tries = ['fox', null, 'owl', null, 'bee', null];
    expect(tries.map((_, i) => play(tries.slice(0, i)).screen.zoom)).toEqual(p.zooms);
    expect(play(tries).screen).toMatchObject({ zoom: 1, phase: 'lost', status: 'Out of tries' });
  });

  it('shows the whole Photo on a win, however early', () => {
    expect(play(['raccoon']).screen).toMatchObject({ zoom: 1, status: 'Got it on 1' });
  });
});

describe('the ending', () => {
  it('stays off the page until the round is over', () => {
    expect(JSON.stringify(play(['fox']).screen).toLowerCase()).not.toContain('raccoon');
    expect(play(['fox', 'raccoon']).screen.ending).toMatchObject({ title: 'A raccoon!', fact: 'Raccoons are clever.', credit: 'Photo: Test photo' });
  });

  it('shares a win without spoiling it', () => {
    expect(play(['fox', null, 'raccoon']).screen.ending.share).toBe('Close Call #7 3/6\n\n🔍 🟥⬜🟩⬛⬛⬛\n\nclosecall.jonstuebe.com');
  });

  it('shares a loss as X', () => {
    expect(play([null, null, null, null, null, 'fox']).screen.ending.share).toBe('Close Call #7 X/6\n\n🔍 ⬜⬜⬜⬜⬜🟥\n\nclosecall.jonstuebe.com');
  });
});

describe('saved games', () => {
  it('carry on where they were left', () => {
    const saved = recordOf(play(['Fox', null]).state);
    expect(saved).toEqual({ guesses: ['fox', null], status: 'playing' });
    const resumed = stateOf(saved);
    expect(play([], undefined, resumed).screen).toEqual(play(['Fox', null]).screen);
    expect(play(['a fox'], undefined, resumed).beat).toBe('refused');
    expect(recordOf(play(['raccoon'], undefined, resumed).state)).toEqual({ guesses: ['fox', null, 'raccoon'], status: 'won' });
  });

  it.each([
    [['fox', 'raccoon'], 'won'],
    [['fox', 'owl', 'bee', null, null, 'ox'], 'lost'],
  ] as const)('show a finished game as it finished: %s, %s', (guesses, status) => {
    expect(play([], undefined, stateOf({ guesses: [...guesses], status })).screen).toEqual(play([...guesses]).screen);
  });
});

describe('suggestions', () => {
  it('say nothing for an empty query, nonsense, or a name already typed in full', () => {
    expect([suggest('  '), suggest('xyz'), suggest('raccoon')]).toEqual([[], [], []]);
  });

  it('put names that start with the query first, then later words', () => {
    expect(suggest('lio')).toEqual(['lion', 'sea lion']);
  });

  it('stop at five', () => {
    expect(suggest('c')).toHaveLength(5);
  });

  it('drop animals already guessed, but not zoom-outs', () => {
    expect(suggest('lio', ['A Lion', null])).toEqual(['sea lion']);
  });

  it.each([
    ['girafe', 'giraffe'],
    ['elefant', 'elephant'],
    ['pengiun', 'penguin'],
    ['squirel', 'squirrel'],
    ['hipo', 'hippo'],
    ['dolfin', 'dolphin'],
    ['lepoard', 'leopard'],
    ['chetah', 'cheetah'],
  ])('forgive a typo: %s', (typo, animal) => {
    expect(suggest(typo)[0]).toBe(animal);
  });

  it('do not pad a real prefix with lookalikes', () => {
    expect(suggest('ot')).toEqual(['otter']);
  });
});

describe('the vocabulary', () => {
  it('is sorted, unique, and already normalized', () => {
    expect([...ANIMALS]).toEqual([...ANIMALS].sort());
    expect(new Set(ANIMALS).size).toBe(ANIMALS.length);
    expect(ANIMALS.every((a) => a === a.toLowerCase().trim())).toBe(true);
  });

  it('is the same list in blood/src/rules.blood', () => {
    expect(/ANIMALS: str = "([^"]*)"/.exec(readFileSync('blood/src/rules.blood', 'utf8'))![1].split(',')).toEqual([...ANIMALS]);
  });
});
