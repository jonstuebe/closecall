import type { PuzzleRecord } from '../lib/storage';
import type { Focus, Photo } from '../lib/types';
import type { Rules, RulesPuzzle } from './rules';

export interface RoundOptions {
  rules: Rules;
  puzzle: RulesPuzzle;
  photo: Pick<Photo, 'width' | 'height'>;
  focus: Focus;
  src: string;
  record: PuzzleRecord;
  /** After every spent Try, as soon as it's spent: before the animation that tells the player. */
  onRecord: (record: PuzzleRecord) => void;
  onToast: (message: string) => void;
  /** Once, when a finished round reaches the next local midnight. */
  onExpire: () => void;
}

/** Puts one Puzzle in `root` and plays it. Returns what takes it down again. */
export function startRound(root: HTMLElement, options: RoundOptions): () => void;
export function setMuted(muted: boolean): void;
