import { Fragment, useEffect, useRef } from "react";
import type { Card, TeamState } from "../../../shared/types.ts";
import { startDrag } from "../drag.ts";

export function decadeHue(year: number) {
  // 1950 -> warm orange, sweeping through pink and violet to teal for the 2020s.
  const t = Math.min(1, Math.max(0, (year - 1950) / 75));
  return Math.round(25 - t * 200 + 360) % 360;
}

export function SongCard({ card, isNew, small }: { card: Card; isNew?: boolean; small?: boolean }) {
  return (
    <div
      className={`song-card ${isNew ? "new" : ""} ${small ? "small" : ""}`}
      style={{ "--hue": decadeHue(card.year) } as React.CSSProperties}
      title={`${card.title} by ${card.artist} (${card.year})`}
    >
      <div className="sc-year">{card.year}</div>
      <div className="sc-title">{card.title}</div>
      <div className="sc-artist">{card.artist}</div>
    </div>
  );
}

export function MysteryCard({ draggable, onPointerDown, label = "?" }: { draggable?: boolean; onPointerDown?: (e: React.PointerEvent<HTMLElement>) => void; label?: string }) {
  return (
    <div className={`mystery-card ${draggable ? "draggable" : ""}`} onPointerDown={onPointerDown}>
      <div className="mc-q">{label}</div>
      <div className="mc-wave"><i /><i /><i /><i /><i /></div>
    </div>
  );
}

interface Props {
  id: string;
  team: TeamState;
  teamIndex: 0 | 1;
  /** Gap where the active team put the mystery card. */
  pendingIndex: number | null;
  /** Gap where the opposing team put their steal token. */
  stealIndex: number | null;
  /** Which kind of interaction this viewer can do on this timeline. */
  interact: "place" | "steal" | null;
  onPick: (gap: number) => void;
  highlightSongId?: string;
  compact?: boolean;
  label?: React.ReactNode;
  active?: boolean;
}

export function Timeline({ id, team, teamIndex, pendingIndex, stealIndex, interact, onPick, highlightSongId, compact, label, active }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const cards = team.timeline;

  // Keep the mystery card / steal token / newest card in view.
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>(".mystery-card, .steal-token, .song-card.new");
    el?.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [pendingIndex, stealIndex, highlightSongId, cards.length]);

  const gaps = cards.length + 1;

  return (
    <div className={`timeline-wrap team-${teamIndex} ${compact ? "compact" : ""} ${active ? "active" : ""} ${interact ? `interact-${interact}` : ""}`}>
      {label}
      <div className="timeline" ref={ref} data-timeline={id}>
        <div className="timeline-track">
          {Array.from({ length: gaps }, (_, i) => {
            const blocked = interact === "steal" && i === pendingIndex;
            const hasMystery = pendingIndex === i;
            const hasSteal = stealIndex === i;
            const clickable = !!interact && !blocked;
            return (
              <Fragment key={i}>
                <div
                  className={`gap ${clickable ? "clickable" : ""} ${hasMystery || hasSteal ? "filled" : ""}`}
                  data-gap={i}
                  data-blocked={blocked || !interact ? "" : undefined}
                  onClick={clickable ? () => onPick(i) : undefined}
                  role={clickable ? "button" : undefined}
                  aria-label={clickable ? gapLabel(cards, i) : undefined}
                  tabIndex={clickable ? 0 : undefined}
                  onKeyDown={clickable ? (e) => (e.key === "Enter" || e.key === " ") && onPick(i) : undefined}
                >
                  {hasMystery && (
                    <MysteryCard
                      draggable={interact === "place"}
                      onPointerDown={interact === "place" ? (e) => startDrag(e, id, onPick) : undefined}
                    />
                  )}
                  {hasSteal && (
                    <div
                      className={`steal-token ${interact === "steal" ? "draggable" : ""}`}
                      onPointerDown={interact === "steal" ? (e) => startDrag(e, id, onPick) : undefined}
                      title="Steal attempt"
                    >
                      <TokenIcon />
                    </div>
                  )}
                  {clickable && !hasMystery && !hasSteal && <span className="gap-plus">+</span>}
                </div>
                {i < cards.length && <SongCard card={cards[i]} isNew={cards[i].songId === highlightSongId} small={compact} />}
              </Fragment>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function gapLabel(cards: Card[], i: number) {
  if (cards.length === 0) return "Place here";
  if (i === 0) return `Before ${cards[0].year}`;
  if (i === cards.length) return `After ${cards[cards.length - 1].year}`;
  return `Between ${cards[i - 1].year} and ${cards[i].year}`;
}

export function TokenIcon() {
  return (
    <svg viewBox="0 0 24 24" className="token-icon" aria-hidden>
      <circle cx="12" cy="12" r="10" />
      <path d="M11 8 L6 12 L11 16 Z M18 8 L13 12 L18 16 Z" />
    </svg>
  );
}

export function Tokens({ count, max = 5 }: { count: number; max?: number }) {
  return (
    <span className="tokens" title={`${count} token${count === 1 ? "" : "s"}`}>
      {Array.from({ length: max }, (_, i) => (
        <span key={i} className={`tok ${i < count ? "on" : ""}`}>
          <TokenIcon />
        </span>
      ))}
    </span>
  );
}
