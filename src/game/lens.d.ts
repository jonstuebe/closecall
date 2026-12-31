import type { Focus, Photo } from '../lib/types';

export class Lens {
  constructor(view: HTMLElement, img: HTMLElement, deal: { puzzle: { zooms: number[] }; photo: Pick<Photo, 'width' | 'height'>; focus: Focus });
  /** The zoom right now, and the widest it may open. */
  z: number;
  limit: number;
  at(zoom: number): [x: number, y: number];
  set(zoom: number): void;
  stop(): void;
}
