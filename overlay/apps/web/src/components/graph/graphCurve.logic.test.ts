import { describe, expect, it } from "vite-plus/test";

import { graphCardsAnchor } from "./graphCurve.logic";
import { graphStackCardRects } from "./GraphView.logic";

describe("graphCardsAnchor", () => {
  it("leaves a two-card stack from its front card's top edge, below the empty band of its tab", () => {
    const cards = graphStackCardRects(2);
    expect(cards).toEqual([
      { x: 0, y: 30, width: 272, height: 96 },
      { x: 10, y: 56, width: 272, height: 96 },
    ]);
    expect(graphCardsAnchor(cards, { x: 141, y: -1000 })).toEqual({ x: 141, y: 30 });
  });

  it("leaves from the farthest card on the line, so a corner gap never takes the end", () => {
    const cards = graphStackCardRects(2);
    expect(graphCardsAnchor(cards, { x: 141, y: 1000 })).toEqual({ x: 141, y: 152 });
    expect(graphCardsAnchor(cards, { x: 1000, y: 91 })).toEqual({ x: 282, y: 91 });
  });

  it("draws at most four cards however deep the stack", () => {
    expect(graphStackCardRects(7)).toHaveLength(4);
    expect(graphStackCardRects(7)[3]).toEqual({ x: 30, y: 108, width: 272, height: 96 });
  });

  it("leaves a single card from the side facing the other end", () => {
    const card = [{ x: 100, y: 200, width: 272, height: 80 }];
    expect(graphCardsAnchor(card, { x: 1236, y: 240 })).toEqual({ x: 372, y: 240 });
    expect(graphCardsAnchor(card, { x: 236, y: 0 })).toEqual({ x: 236, y: 200 });
  });
});
