/**
 * Pointer-based drag (works with mouse and touch). Drag any element onto a
 * timeline; the nearest gap in that timeline lights up and is picked on release.
 */
export function startDrag(e: React.PointerEvent<HTMLElement>, timelineId: string, onDrop: (gap: number) => void) {
  if (e.button !== 0) return;
  const source = e.currentTarget;
  const rect = source.getBoundingClientRect();
  const startX = e.clientX;
  const startY = e.clientY;
  const offX = e.clientX - rect.left;
  const offY = e.clientY - rect.top;
  let ghost: HTMLElement | null = null;
  let hovered: HTMLElement | null = null;

  const timeline = () => document.querySelector<HTMLElement>(`[data-timeline="${timelineId}"]`);

  const findGap = (x: number, y: number): HTMLElement | null => {
    const tl = timeline();
    if (!tl) return null;
    const r = tl.getBoundingClientRect();
    if (y < r.top - 140 || y > r.bottom + 140) return null;
    let best: HTMLElement | null = null;
    let bestDist = Infinity;
    tl.querySelectorAll<HTMLElement>("[data-gap]:not([data-blocked])").forEach((g) => {
      const gr = g.getBoundingClientRect();
      const d = Math.abs(gr.left + gr.width / 2 - x);
      if (d < bestDist) {
        bestDist = d;
        best = g;
      }
    });
    return best;
  };

  const setHover = (g: HTMLElement | null) => {
    if (g === hovered) return;
    hovered?.classList.remove("drop-hover");
    g?.classList.add("drop-hover");
    hovered = g;
  };

  const move = (ev: PointerEvent) => {
    if (!ghost) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) return;
      ghost = source.cloneNode(true) as HTMLElement;
      ghost.classList.add("drag-ghost");
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      document.body.appendChild(ghost);
      source.classList.add("dragging");
      document.body.classList.add("is-dragging");
    }
    ghost.style.transform = `translate(${ev.clientX - offX}px, ${ev.clientY - offY}px) rotate(-4deg)`;
    setHover(findGap(ev.clientX, ev.clientY));

    // Auto-scroll long timelines when dragging near their edges.
    const tl = timeline();
    if (tl) {
      const r = tl.getBoundingClientRect();
      if (ev.clientX < r.left + 50) tl.scrollLeft -= 12;
      else if (ev.clientX > r.right - 50) tl.scrollLeft += 12;
    }
  };

  const end = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", end);
    window.removeEventListener("pointercancel", end);
    source.classList.remove("dragging");
    document.body.classList.remove("is-dragging");
    ghost?.remove();
    const gap = hovered;
    setHover(null);
    if (ghost && gap) onDrop(Number(gap.dataset.gap));
  };

  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", end);
  window.addEventListener("pointercancel", end);
}
