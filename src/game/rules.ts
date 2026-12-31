import wasmUrl from './closecall.wasm?url';
import { normalize } from '../lib/guessing';
import { tryResults } from '../lib/share';
import type { PuzzleRecord } from '../lib/storage';
import type { Puzzle, TryResult } from '../lib/types';

/** What the page asks of the rules in blood/src. */
export interface RulesEvent {
  kind: 'show' | 'input' | 'down' | 'up' | 'pick' | 'close' | 'guess' | 'skip';
  text?: string;
  /** `text` lowercased with its accents split off: the one step Blood's std can't do. */
  folded?: string;
  n?: number;
}

/** Everything the page shows; mirrors `Screen` in blood/src/round.blood. */
export interface Screen {
  number: string;
  date: string;
  phase: PuzzleRecord['status'];
  status: string;
  spent: number;
  zoom: number;
  readout: string;
  alt: string;
  steps: { zoom: string; kind: TryResult | 'now' | 'ahead' }[];
  log: { number: number; zoom: string; text: string; kind: TryResult }[];
  text: string;
  items: string[];
  active: number;
  hint: string;
  ending: { title: string; sub: string; fact: string; credit: string; share: string };
}

export interface Reply {
  /** The round as JSON, to hand back with the next event. */
  state: string;
  beat: TryResult | 'refused' | 'pick' | '';
  say: string;
  screen: Screen;
}

export interface RulesPuzzle {
  number: number;
  date: string;
  display: string;
  accept: string[];
  credit: string;
  zooms: number[];
  fact: string;
}

export type Rules = (state: string, event: RulesEvent, puzzle: RulesPuzzle) => Reply;

interface Exports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors?: () => void;
  blood_alloc(size: number, align: number): number;
  blood_free(at: number, size: number): void;
  step(at: number, size: number, out: number, room: number): number;
}

const ROOM = 1 << 16;

export async function createRules(bytes: BufferSource): Promise<Rules> {
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const blood = instance.exports as unknown as Exports;
  blood.__wasm_call_ctors?.();
  const out = blood.blood_alloc(ROOM, 16) >>> 0;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  return (state, event, puzzle) => {
    const call = encoder.encode(JSON.stringify({ state, event: { text: '', folded: '', n: 0, ...event }, puzzle }));
    const at = blood.blood_alloc(call.length, 16) >>> 0;
    new Uint8Array(blood.memory.buffer).set(call, at);
    const size = blood.step(at, call.length, out, ROOM) >>> 0;
    blood.blood_free(at, call.length);
    if (!size) throw new Error(`The rules refused "${event.kind}"`);
    return JSON.parse(decoder.decode(new Uint8Array(blood.memory.buffer, out, size))) as Reply;
  };
}

let loading: Promise<Rules> | null = null;

/** Fetches and starts the rules once; a failure can be retried. */
export function loadRules(): Promise<Rules> {
  loading ??= fetch(wasmUrl)
    .then((res) => {
      if (!res.ok) throw new Error(`Rules: ${res.status}`);
      return res.arrayBuffer();
    })
    .then(createRules)
    .catch((err: unknown) => {
      loading = null;
      throw err;
    });
  return loading;
}

export const fold = (raw: string): string => raw.toLowerCase().normalize('NFKD');

export function rulesPuzzle(puzzle: Puzzle, number: number, date: string): RulesPuzzle {
  const { display, accept, photo, zooms, fact } = puzzle;
  return { number, date, display, accept, credit: photo.credit, zooms, fact: fact ?? '' };
}

/** A saved Puzzle as the rules keep it, so a game carries on where it was left. */
export function stateOf(record: PuzzleRecord): string {
  const results = tryResults(record.guesses, record.status === 'won');
  const tries = record.guesses.map((guess, i) => ({ kind: results[i], text: guess ?? '', key: guess === null ? '' : normalize(guess) }));
  return JSON.stringify({ status: record.status, tries, text: '', folded: '', items: [], active: -1, hint: '' });
}

/** The part of the rules' state worth saving. */
export function recordOf(state: string): PuzzleRecord {
  const { status, tries } = JSON.parse(state) as { status: PuzzleRecord['status']; tries: { kind: TryResult; text: string }[] };
  return { guesses: tries.map((t) => (t.kind === 'skip' ? null : t.text)), status };
}
