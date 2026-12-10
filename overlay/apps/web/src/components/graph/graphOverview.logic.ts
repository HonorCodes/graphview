import type { GraphRect } from "./GraphView.logic";
import { graphLabelScale, type GraphZoomLevel } from "./graphZoom.logic";

/** A topic label at its widest and its height, in screen pixels at its readable size. */
const LABEL_SIZE = { width: 112, height: 24 } as const;

/** The board area the screen shows, in board coordinates. */
export function graphViewRect(
  viewport: { readonly x: number; readonly y: number; readonly zoom: number },
  screen: { readonly width: number; readonly height: number },
): GraphRect {
  return {
    x: -viewport.x / viewport.zoom,
    y: -viewport.y / viewport.zoom,
    width: screen.width / viewport.zoom,
    height: screen.height / viewport.zoom,
  };
}

/**
 * What the board draws for a laid-out card or stack: the box itself, or far out its label, centred
 * on it and as large as the label's counter-scale makes it.
 */
export function graphDrawnRect(box: GraphRect, level: GraphZoomLevel, zoom: number): GraphRect {
  if (level !== "labels") return box;
  const scale = graphLabelScale(zoom);
  const width = LABEL_SIZE.width * scale;
  const height = LABEL_SIZE.height * scale;
  return {
    x: box.x + box.width / 2 - width / 2,
    y: box.y + box.height / 2 - height / 2,
    width,
    height,
  };
}

/** Whether any drawn rectangle meets the view; one touching its edge counts. */
export function graphAnythingInView(view: GraphRect, drawn: readonly GraphRect[]): boolean {
  return drawn.some(
    (rect) =>
      rect.x <= view.x + view.width &&
      rect.x + rect.width >= view.x &&
      rect.y <= view.y + view.height &&
      rect.y + rect.height >= view.y,
  );
}
