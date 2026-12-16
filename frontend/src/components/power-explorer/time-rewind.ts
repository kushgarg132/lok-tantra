import type cytoscape from "cytoscape";

// time-rewind (Story 3.4, UX-DR15/17): Offices stay put while occupants cross-fade underneath; ghosts fade in or out.
// Within REWIND_MS; under reduced motion every change is an instant cut. Never runs while lite cards are drawn.

export const REWIND_MS = 400;
const HALF = REWIND_MS / 2;
const PROPS = "text-opacity background-image-opacity opacity";
// The card has three image layers (frame, photo, chip); Cytoscape tweens arrays per element.
const HIDDEN = { "text-opacity": 0, "background-image-opacity": [0, 0, 0] };

export const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** The text, image and node opacity a card's classes give it, with no animation bypass on top. */
const shown = (n: cytoscape.NodeSingular) => ({
  "text-opacity": n.numericStyle("text-opacity"),
  "background-image-opacity": [1, 1, 1],
  opacity: n.numericStyle("opacity"),
});

/**
 * One per canvas. `onShown` gets each node once its new state is fully drawn (to remember its opacity for the next
 * ghost fade). Bypass styles are always removed at the end, so later depth or state classes show.
 */
export function createRewind(onShown: (n: cytoscape.NodeSingular) => void) {
  // A swap's data change waits for the fade-out; settling a node early applies it at once.
  const pending = new Map<string, () => void>();

  const settle = (n: cytoscape.NodeSingular) => {
    n.stop(true, false);
    const apply = pending.get(n.id());
    pending.delete(n.id());
    apply?.();
    n.removeStyle(PROPS);
  };

  const fadeIn = (n: cytoscape.NodeSingular, fromOpacity: number | null) => {
    const to = shown(n);
    onShown(n);
    n.style({ ...HIDDEN, opacity: fromOpacity ?? to.opacity } as unknown as cytoscape.Css.Node);
    n.animate({ style: to as unknown as cytoscape.Css.Node }, { duration: HALF, complete: () => n.removeStyle(PROPS) });
  };

  return {
    settle,
    /** A swap is waiting for its fade-out: new data must settle it first, or the swap's late apply would overwrite it. */
    pending: (n: cytoscape.NodeSingular) => pending.has(n.id()),
    /** Occupant changed on a fully drawn card: the old one fades out, the data swaps, the new one fades in. */
    swap(n: cytoscape.NodeSingular, apply: () => void, motion: boolean) {
      settle(n);
      if (!motion) {
        apply();
        onShown(n);
        return;
      }
      const fromOpacity = n.numericStyle("opacity");
      pending.set(n.id(), apply);
      n.animate({ style: HIDDEN as unknown as cytoscape.Css.Node }, {
        duration: HALF,
        complete: () => {
          if (pending.get(n.id()) !== apply) return;
          pending.delete(n.id());
          apply();
          n.removeStyle(PROPS);
          fadeIn(n, fromOpacity); // a state change (to or from a ghost) also tweens the node's opacity
        },
      });
    },
    /** Lite cards become full cards: text and images fade in; a state changed since the last full draw fades its opacity. */
    reveal(n: cytoscape.NodeSingular, fromOpacity: number | null, motion: boolean) {
      settle(n);
      if (motion) fadeIn(n, fromOpacity);
      else onShown(n);
    },
  };
}
