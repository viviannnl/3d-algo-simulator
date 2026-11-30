import { useRef } from "react";
import { adjacent, type Tone } from "@/lib/afterglow";

/** Tokens for each tone a trace can be left in. */
export const TONE: Record<Tone, string> = {
  compare: "var(--compare)",
  swap: "var(--swap)",
  beam: "var(--phosphor)",
  sorted: "var(--sorted)",
};

interface Memory<V, K> {
  key: string;
  step: number;
  view: V | undefined;
  /** the frame shown just before this one, when it was one step away; otherwise null */
  prev: V | null;
  /** the tone each element was last lit in — it keeps that colour while its glow dies down */
  tones: Map<K, Tone>;
}

/**
 * Remembers the previous frame on the glass so the stage can draw what it leaves behind.
 *
 * The memory is replaced only when the step or the picture's identity changes, never on
 * an unrelated re-render — a trace has to stay mounted for its whole decay. A new input
 * or lesson (`stageKey`) wipes it: nothing persists across a retune or a channel change.
 */
export function useAfterglow<V, K>(stageKey: string, step: number, view: V | undefined, cooling: (prev: V, next: V) => Map<K, Tone>): Memory<V, K> {
  const memory = useRef<Memory<V, K>>({ key: stageKey, step, view, prev: null, tones: new Map() });
  const m = memory.current;
  if (m.key !== stageKey) {
    memory.current = { key: stageKey, step, view, prev: null, tones: new Map() };
  } else if (m.step !== step) {
    const prev = view !== undefined && m.view !== undefined && adjacent(m.step, step) ? m.view : null;
    const tones = new Map(m.tones);
    if (prev && view !== undefined) for (const [id, tone] of cooling(prev, view)) tones.set(id, tone);
    memory.current = { key: stageKey, step, view, prev, tones };
  } else if (m.view === undefined && view !== undefined) {
    m.view = view; // the first frame arrived (store loaded); nothing came before it
  }
  return memory.current;
}
