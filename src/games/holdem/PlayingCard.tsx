import { SUIT_SYMBOLS, isRedSuit, rankLabel, type Card } from './engine/cards';

export interface PlayingCardProps {
  card?: Card | null;
  faceDown?: boolean;
  size?: 'board' | 'hero' | 'mini';
  /** part of the winning five (gold glow) */
  win?: boolean;
  /** shown at showdown but not part of the winning five */
  dim?: boolean;
  /** flip-in animation delay in ms */
  delay?: number;
}

/** Ivory face card or navy/gold back. Size comes from CSS variables of the parent. */
export function PlayingCard({ card, faceDown, size = 'board', win, dim, delay = 0 }: PlayingCardProps) {
  const cls = ['hd-card', `hd-card-${size}`, win ? 'is-win' : '', dim ? 'is-dim' : ''].filter(Boolean).join(' ');
  if (!card || faceDown) {
    return (
      <div className={`${cls} hd-card-back`} style={{ animationDelay: `${delay}ms` }} aria-label="carta coperta">
        <span className="hd-card-back-mark">A</span>
      </div>
    );
  }
  const red = isRedSuit(card.s);
  return (
    <div
      className={`${cls} ${red ? 'is-red' : 'is-black'}`}
      style={{ animationDelay: `${delay}ms` }}
      aria-label={`${rankLabel(card.r)} ${SUIT_SYMBOLS[card.s]}`}
      data-card={`${rankLabel(card.r)}${SUIT_SYMBOLS[card.s]}`}
    >
      <span className="hd-card-rank">{rankLabel(card.r)}</span>
      <span className="hd-card-suit">{SUIT_SYMBOLS[card.s]}</span>
      <span className="hd-card-pip">{SUIT_SYMBOLS[card.s]}</span>
    </div>
  );
}

export function EmptyCardSlot() {
  return <div className="hd-card hd-card-board hd-card-slot" aria-hidden="true" />;
}
