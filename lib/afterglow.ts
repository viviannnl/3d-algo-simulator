import type { ArrayView, EdgeState, NetworkView, NodeState } from "./types";

/**
 * Phosphor persistence. A CRT's coating keeps glowing for a moment after the beam has
 * moved on, so the last thing drawn lingers as a fading trace. Here that is also the
 * most useful thing to show: what the algorithm touched one step ago.
 *
 * Two kinds of trace, both pure functions of two adjacent frames:
 *  - a *ghost*: the old picture left behind where something moved away
 *    (the bar that was in this slot, the edge that was just examined);
 *  - a *cooling* mark: an element that stays where it is but is no longer lit,
 *    which keeps the colour it was lit in while its glow dies down.
 *
 * Only adjacent frames leave a trace (a step, forwards or back). A scrub that jumps
 * several steps leaves none — the beam was never on the frames in between.
 */

/** The colour family something was lit in. Mapped to tokens by the stage. */
export type Tone = "compare" | "swap" | "beam" | "sorted";

export interface BarGhost {
  /** column the old bar stood in */
  slot: number;
  /** the value it had — the ghost keeps that height */
  value: number;
  tone: Tone;
}

/** How bar `idx` is lit in this frame, or null when the beam is not on it. */
export function barTone(view: ArrayView, idx: number): Tone | null {
  if (view.activeNodes.includes(idx)) return view.action === "swap" ? "swap" : view.action === "compare" ? "compare" : "beam";
  if (view.focus === idx && view.found !== idx) return view.action === "write" ? "swap" : "compare";
  return null;
}

/** Old bars left behind by the move from `prev` to `next`: every slot whose occupant changed. */
export function barGhosts(prev: ArrayView, next: ArrayView): BarGhost[] {
  if (prev.dataNodes.length !== next.dataNodes.length) return [];
  const ghosts: BarGhost[] = [];
  for (let slot = 0; slot < next.dataNodes.length; slot++) {
    const moved = prev.ids[slot] !== next.ids[slot];
    const rewritten = prev.dataNodes[slot] !== next.dataNodes[slot];
    if (!moved && !rewritten) continue;
    // a bar that slid away was being swapped; a value overwritten in place was written
    ghosts.push({ slot, value: prev.dataNodes[slot], tone: "swap" });
  }
  return ghosts;
}

/** Bars lit in `prev` and dark in `next`, keyed by stable bar id, with the tone they cool from. */
export function coolingBars(prev: ArrayView, next: ArrayView): Map<number, Tone> {
  const out = new Map<number, Tone>();
  prev.ids.forEach((id, idx) => {
    const was = barTone(prev, idx);
    if (!was) return;
    const now = next.ids.indexOf(id);
    if (now === -1 || barTone(next, now) === null) out.set(id, was);
  });
  return out;
}

const NODE_TONE: Partial<Record<NodeState, Tone>> = { frontier: "compare", current: "swap", found: "sorted" };

/** The tone a node glows in for its state, or null for states that do not glow. */
export const nodeTone = (state: NodeState | undefined): Tone | null => (state ? NODE_TONE[state] ?? null : null);

/** Nodes that glowed in `prev` and do not in `next` (still on the glass), with the tone they cool from. */
export function coolingNodes(prev: NetworkView, next: NetworkView): Map<string, Tone> {
  const out = new Map<string, Tone>();
  for (const n of next.nodes) {
    const was = nodeTone(prev.nodeState[n.id]);
    const state = next.nodeState[n.id];
    if (was && state !== "hidden" && state !== undefined && nodeTone(state) === null) out.set(n.id, was);
  }
  return out;
}

const isLive = (s: EdgeState | undefined) => s === "active";

/** Edges the beam was on in `prev` and has left in `next` (still drawn), by edge key. */
export function edgeGhosts(prev: NetworkView, next: NetworkView): string[] {
  return Object.keys(next.edgeState).filter((k) => isLive(prev.edgeState[k]) && !isLive(next.edgeState[k]) && next.edgeState[k] !== "hidden");
}

/** True when two frame indices are one step apart — the only moves that leave a trace. */
export const adjacent = (from: number, to: number) => Math.abs(from - to) === 1;
