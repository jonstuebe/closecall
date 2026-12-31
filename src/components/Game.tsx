import { useEffect, useRef } from 'react';
import { photoUrl } from '../lib/daily';
import type { PuzzleRecord } from '../lib/storage';
import type { Puzzle } from '../lib/types';
import { rulesPuzzle, type Rules } from '../game/rules';
import { startRound } from '../game/round.js';

interface GameProps {
  rules: Rules;
  puzzle: Puzzle;
  puzzleNumber: number;
  date: string;
  record: PuzzleRecord;
  onRecord: (record: PuzzleRecord) => void;
  onToast: (message: string) => void;
  onExpire: () => void;
}

/**
 * Hands one Puzzle to src/game, which owns everything inside this element from then on. Props are read once, at
 * the start: give it a new `key` for a new Puzzle.
 */
export function Game(props: GameProps) {
  const root = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  useEffect(() => {
    latest.current = props;
  });
  useEffect(() => {
    const { rules, puzzle, puzzleNumber, date, record } = latest.current;
    return startRound(root.current!, {
      rules,
      puzzle: rulesPuzzle(puzzle, puzzleNumber, date),
      photo: puzzle.photo,
      focus: puzzle.focus,
      src: photoUrl(puzzle),
      record,
      onRecord: (next) => latest.current.onRecord(next),
      onToast: (message) => latest.current.onToast(message),
      onExpire: () => latest.current.onExpire(),
    });
  }, []);
  return <div ref={root} />;
}
