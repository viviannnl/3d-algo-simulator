import { describe, expect, it } from "vitest";
import { algorithmsBySlug } from "./algorithms";
import type { ArrayView, NetworkView } from "./types";
import { adjacent, barGhosts, barTone, coolingBars, coolingNodes, edgeGhosts, nodeTone } from "./afterglow";

const INPUT = { values: [5, 3, 8, 4, 2, 7, 1], target: 4, nodes: 7, seed: 11 };
const arrays = (slug: string) => algorithmsBySlug[slug].build(INPUT).views as ArrayView[];
const networks = (slug: string) => algorithmsBySlug[slug].build(INPUT).views as NetworkView[];

const view = (over: Partial<ArrayView>): ArrayView => ({
  kind: "array", dataNodes: [3, 1, 2], ids: [0, 1, 2], activeNodes: [], sortedNodes: [], explanation: "", action: "init", ...over,
});

describe("barTone", () => {
  it("names the tone of the pair being compared or swapped", () => {
    expect(barTone(view({ activeNodes: [0, 1], action: "compare" }), 0)).toBe("compare");
    expect(barTone(view({ activeNodes: [0, 1], action: "swap" }), 1)).toBe("swap");
    expect(barTone(view({ activeNodes: [0, 1], action: "compare" }), 2)).toBeNull();
  });
  it("treats a probe as compare and a write as swap", () => {
    expect(barTone(view({ focus: 1, action: "probe" }), 1)).toBe("compare");
    expect(barTone(view({ focus: 1, action: "write" }), 1)).toBe("swap");
  });
  it("a found bar is settled, not lit", () => {
    expect(barTone(view({ focus: 1, found: 1, action: "found" }), 1)).toBeNull();
  });
  it("active bars under any other action still carry the plain beam", () => {
    expect(barTone(view({ activeNodes: [2], action: "init" }), 2)).toBe("beam");
  });
});

describe("barGhosts", () => {
  it("leaves nothing behind when nothing moved", () => {
    expect(barGhosts(view({}), view({ activeNodes: [0, 1], action: "compare" }))).toEqual([]);
  });
  it("a swap leaves both old bars where they stood, at their old heights", () => {
    const before = view({ activeNodes: [0, 1], action: "compare" });
    const after = view({ dataNodes: [1, 3, 2], ids: [1, 0, 2], activeNodes: [0, 1], action: "swap" });
    expect(barGhosts(before, after)).toEqual([{ slot: 0, value: 3, tone: "swap" }, { slot: 1, value: 1, tone: "swap" }]);
  });
  it("stepping back over the swap leaves the mirror image", () => {
    const before = view({ activeNodes: [0, 1], action: "compare" });
    const after = view({ dataNodes: [1, 3, 2], ids: [1, 0, 2], activeNodes: [0, 1], action: "swap" });
    expect(barGhosts(after, before).map((g) => [g.slot, g.value])).toEqual([[0, 1], [1, 3]]);
  });
  it("a value written in place leaves the value it replaced", () => {
    expect(barGhosts(view({}), view({ dataNodes: [3, 9, 2], focus: 1, action: "write" }))).toEqual([{ slot: 1, value: 1, tone: "swap" }]);
  });
  it("frames of different sizes are different pictures", () => {
    expect(barGhosts(view({}), view({ dataNodes: [1, 2], ids: [0, 1] }))).toEqual([]);
  });

  it.each(["bubble-sort", "insertion-sort", "selection-sort", "quick-sort", "heap-sort", "shell-sort"])("%s: every swap step leaves exactly two ghosts, other steps none", (slug) => {
    const frames = arrays(slug);
    let swaps = 0;
    for (let i = 1; i < frames.length; i++) {
      const ghosts = barGhosts(frames[i - 1], frames[i]);
      if (frames[i].action === "swap") {
        swaps++;
        expect(ghosts).toHaveLength(2);
        // the ghosts are the two values that traded places
        expect(ghosts.map((g) => g.value).sort()).toEqual(ghosts.map((g) => frames[i].dataNodes[g.slot]).sort());
      } else {
        expect(ghosts).toEqual([]);
      }
    }
    expect(swaps).toBeGreaterThan(0);
  });

  it("merge sort: a write that changes a slot leaves the overwritten value", () => {
    const frames = arrays("merge-sort");
    let seen = 0;
    for (let i = 1; i < frames.length; i++) {
      for (const g of barGhosts(frames[i - 1], frames[i])) {
        seen++;
        expect(g.value).toBe(frames[i - 1].dataNodes[g.slot]);
      }
    }
    expect(seen).toBeGreaterThan(0);
  });

  it.each(["linear-search", "binary-search"])("%s never moves a bar, so never leaves a ghost", (slug) => {
    const frames = arrays(slug);
    for (let i = 1; i < frames.length; i++) expect(barGhosts(frames[i - 1], frames[i])).toEqual([]);
  });
});

describe("coolingBars", () => {
  it("a pair that was compared and is now idle cools from compare", () => {
    const before = view({ activeNodes: [0, 1], action: "compare" });
    const after = view({ activeNodes: [1, 2], action: "compare" });
    expect([...coolingBars(before, after)]).toEqual([[0, "compare"]]);
  });
  it("follows the bar, not the slot, across a swap", () => {
    const before = view({ activeNodes: [0, 1], action: "swap", dataNodes: [1, 3, 2], ids: [1, 0, 2] });
    const after = view({ activeNodes: [], action: "init", dataNodes: [1, 3, 2], ids: [1, 0, 2] });
    expect([...coolingBars(before, after)].sort()).toEqual([[0, "swap"], [1, "swap"]]);
  });
  it("nothing cools while it is still lit", () => {
    const lit = view({ activeNodes: [0, 1], action: "compare" });
    expect(coolingBars(lit, view({ activeNodes: [0, 1], action: "swap" })).size).toBe(0);
  });
  it("in a real trace, every cooling bar was lit one frame earlier and is dark now", () => {
    const frames = arrays("bubble-sort");
    let total = 0;
    for (let i = 1; i < frames.length; i++) {
      for (const [id, tone] of coolingBars(frames[i - 1], frames[i])) {
        total++;
        expect(barTone(frames[i - 1], frames[i - 1].ids.indexOf(id))).toBe(tone);
        expect(barTone(frames[i], frames[i].ids.indexOf(id))).toBeNull();
      }
    }
    expect(total).toBeGreaterThan(0);
  });
});

describe("network traces", () => {
  it("only frontier, current and found nodes glow", () => {
    expect(nodeTone("frontier")).toBe("compare");
    expect(nodeTone("current")).toBe("swap");
    expect(nodeTone("found")).toBe("sorted");
    expect(nodeTone("visited")).toBeNull();
    expect(nodeTone("idle")).toBeNull();
    expect(nodeTone("hidden")).toBeNull();
    expect(nodeTone(undefined)).toBeNull();
  });

  it.each(["bfs", "dfs", "dijkstra"])("%s: a node that stops glowing cools from the tone it had", (slug) => {
    const frames = networks(slug);
    let total = 0;
    for (let i = 1; i < frames.length; i++) {
      for (const [id, tone] of coolingNodes(frames[i - 1], frames[i])) {
        total++;
        expect(nodeTone(frames[i - 1].nodeState[id])).toBe(tone);
        expect(nodeTone(frames[i].nodeState[id])).toBeNull();
      }
    }
    expect(total).toBeGreaterThan(0);
  });

  it.each(["bfs", "dfs", "dijkstra"])("%s: an edge the beam has left keeps a trace, and only then", (slug) => {
    const frames = networks(slug);
    let total = 0;
    for (let i = 1; i < frames.length; i++) {
      const ghosts = edgeGhosts(frames[i - 1], frames[i]);
      total += ghosts.length;
      for (const k of ghosts) {
        expect(frames[i - 1].edgeState[k]).toBe("active");
        expect(frames[i].edgeState[k]).not.toBe("active");
        expect(frames[i].edgeState[k]).not.toBe("hidden");
      }
    }
    expect(total).toBeGreaterThan(0);
  });

  it("a node that is not on the glass leaves nothing", () => {
    const base = networks("bst-insert");
    for (let i = 1; i < base.length; i++) {
      for (const id of coolingNodes(base[i - 1], base[i]).keys()) expect(base[i].nodeState[id]).not.toBe("hidden");
    }
  });
});

describe("adjacent", () => {
  it("a single step either way leaves a trace; a jump or a repaint does not", () => {
    expect(adjacent(4, 5)).toBe(true);
    expect(adjacent(5, 4)).toBe(true);
    expect(adjacent(5, 5)).toBe(false);
    expect(adjacent(2, 9)).toBe(false);
  });
});
