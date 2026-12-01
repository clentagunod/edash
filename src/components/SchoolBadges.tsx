import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { schoolBadges, type SchoolBadgeDefinition } from '../../shared/school-badges.mjs';
import '../styles/components/school-badges.css';

type Shape = 'circle' | 'shield' | 'hexagon' | 'rosette' | 'burst' | 'seal';
interface BadgeDesign { shape: Shape; tone: string; emblem: ReactNode; ribbon?: string }

/** A wavy or pointed outline around the 48×48 medal centre. */
function radialPath(points: number, outer: number, inner: number, curved: boolean): string {
  const step = Math.PI / points;
  const at = (radius: number, angle: number) => `${(24 + radius * Math.sin(angle)).toFixed(2)} ${(24 - radius * Math.cos(angle)).toFixed(2)}`;
  let path = `M${at(outer, 0)}`;
  for (let index = 0; index < points; index++) {
    const angle = index * 2 * step;
    path += curved ? ` Q${at(inner * 0.86 + outer * 0.14, angle + step)} ${at(outer, angle + 2 * step)}` : ` L${at(inner, angle + step)} L${at(outer, angle + 2 * step)}`;
  }
  return `${path} Z`;
}

const SHAPES: Record<Shape, string> = {
  circle: 'M24 2a22 22 0 1 1 0 44a22 22 0 1 1 0-44Z',
  shield: 'M24 2.5 42 8.6v13.6c0 11.2-7.4 19.4-18 23.3C13.4 41.6 6 33.4 6 22.2V8.6Z',
  hexagon: 'M24 2.2 43 13.1v21.8L24 45.8 5 34.9V13.1Z',
  rosette: radialPath(12, 22.5, 19.2, true),
  burst: radialPath(10, 23, 17.2, false),
  seal: radialPath(16, 22.5, 20.4, true),
};

const stroke = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.4, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
const label = (text: string, size: number, y = 28.2) => <text x="24" y={y} textAnchor="middle" fontSize={size} fontWeight={800} fill="currentColor" letterSpacing="-0.02em">{text}</text>;
const laurel = <g {...stroke} strokeWidth={1.6} opacity={0.9}>
  <path d="M13.5 32.5c-3.6-4.6-3.9-11-.8-16" strokeDasharray="2.6 2.2" />
  <path d="M34.5 32.5c3.6-4.6 3.9-11 .8-16" strokeDasharray="2.6 2.2" />
</g>;
const sparkle = (cx: number, cy: number, r: number) => <path fill="currentColor"
  d={`M${cx} ${cy - r}L${cx + r * 0.28} ${cy - r * 0.28}L${cx + r} ${cy}L${cx + r * 0.28} ${cy + r * 0.28}L${cx} ${cy + r}L${cx - r * 0.28} ${cy + r * 0.28}L${cx - r} ${cy}L${cx - r * 0.28} ${cy - r * 0.28}Z`} />;
const check = <path {...stroke} strokeWidth={3} d="M16 24.6 21.6 30 32.4 18.6" />;

/** Each badge has its own outline, palette and emblem so they read apart at small sizes. */
const DESIGNS: Record<string, BadgeDesign> = {
  newcomer: { shape: 'circle', tone: 'mint', emblem: <>{sparkle(24, 23, 9)}{sparkle(32.5, 15, 3.2)}</> },
  pioneer: { shape: 'shield', tone: 'pioneer', emblem: <g {...stroke}><path d="M18 34V14" /><path d="M18 15h12.5l-3 4.5 3 4.5H18" fill="currentColor" /></g> },
  'first-es': { shape: 'rosette', tone: 'es', emblem: label('ES', 12, 26.5), ribbon: '1ST' },
  'first-jhs': { shape: 'rosette', tone: 'jhs', emblem: label('JHS', 10, 26.5), ribbon: '1ST' },
  'first-jhs-shs': { shape: 'rosette', tone: 'jhsshs', emblem: <>{label('JHS', 7.6, 21.4)}{label('+SHS', 7.6, 29.6)}</>, ribbon: '1ST' },
  'first-shs': { shape: 'rosette', tone: 'shs', emblem: label('SHS', 10, 26.5), ribbon: '1ST' },
  'first-is': { shape: 'rosette', tone: 'is', emblem: label('IS', 12, 26.5), ribbon: '1ST' },
  'year-1': { shape: 'circle', tone: 'bronze', emblem: <>{laurel}{label('1', 15, 29.2)}</>, ribbon: 'YEAR' },
  'year-5': { shape: 'circle', tone: 'silver', emblem: <>{laurel}{label('5', 15, 29.2)}</>, ribbon: 'YEARS' },
  'year-10': { shape: 'circle', tone: 'gold', emblem: <>{laurel}{label('10', 13, 28.6)}</>, ribbon: 'YEARS' },
  'top-performer': { shape: 'burst', tone: 'top', emblem: <g {...stroke} strokeWidth={2.2}>
    <path d="M18.5 14.5h11v5a5.5 5.5 0 0 1-11 0Z" fill="currentColor" /><path d="M18.5 16H15.5a3 3 0 0 0 3.4 4.4M29.5 16h3a3 3 0 0 1-3.4 4.4M24 25v4.5M19.5 32.5h9" />
  </g> },
  'complete-profiles': { shape: 'hexagon', tone: 'emerald', emblem: <g {...stroke}><path d="M16 16h9M16 21h6" /><path d="M21 28.5l3.4 3.4 7.6-8.4" strokeWidth={3} /></g> },
  verified: { shape: 'seal', tone: 'azure', emblem: check },
  'eduai-early-adopter': { shape: 'hexagon', tone: 'violet', emblem: <>{sparkle(22, 25, 9.5)}{sparkle(31.5, 15.5, 4)}{sparkle(32, 31, 2.6)}</> },
  'feedback-champion': { shape: 'circle', tone: 'coral', emblem: <g>
    <path {...stroke} d="M14.5 17.5a3.5 3.5 0 0 1 3.5-3.5h12a3.5 3.5 0 0 1 3.5 3.5v8a3.5 3.5 0 0 1-3.5 3.5h-6.5L18.5 33v-4H18a3.5 3.5 0 0 1-3.5-3.5Z" />
    <path fill="currentColor" d="M24 25.8l-3.2-3.1a2 2 0 0 1 2.9-2.8l.3.3.3-.3a2 2 0 0 1 2.9 2.8Z" />
  </g> },
};

/** A decorative medallion. Meaning is supplied separately as text. */
export function SchoolBadgeMedal({ id, className = '' }: { id: string; className?: string }) {
  const gradient = `school-badge-${useId().replace(/:/g, '')}`;
  const design = DESIGNS[id];
  if (!design) return null;
  return <svg className={`school-badge-medal school-badge-medal--${design.tone} ${className}`.trim()} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id={gradient} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" className="school-badge-stop-from" /><stop offset="1" className="school-badge-stop-to" />
      </linearGradient>
    </defs>
    <path d={SHAPES[design.shape]} fill={`url(#${gradient})`} className="school-badge-rim" />
    <path d={SHAPES[design.shape]} transform="translate(24 24) scale(.8) translate(-24 -24)" className="school-badge-inner" />
    <ellipse cx="19" cy="11.5" rx="11" ry="5" className="school-badge-shine" />
    <g className="school-badge-emblem">{design.emblem}</g>
    {design.ribbon && <g className="school-badge-ribbon">
      <rect x={24 - (design.ribbon.length * 2.6 + 5)} y="36.6" width={design.ribbon.length * 5.2 + 10} height="8.4" rx="4.2" />
      <text x="24" y="42.9" textAnchor="middle" fontSize="6" fontWeight={800} letterSpacing="0.06em">{design.ribbon}</text>
    </g>}
  </svg>;
}

const MAX_VISIBLE = 3;
const TIP_GAP = 12;
const VIEWPORT_MARGIN = 8;
const canHover = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(hover: hover)').matches;

/**
 * Screen-reader text for a card's badges. Render it outside the card button and
 * point the button's aria-describedby at it, so it describes rather than names.
 */
export function SchoolBadgeDescription({ badges, id }: { badges: unknown; id: string }) {
  const list = schoolBadges(badges);
  if (!list.length) return null;
  return <span id={id} className="visually-hidden">{`Badges: ${list.map(badge => `${badge.label}. ${badge.description}`).join(' ')}`}</span>;
}

type TipSide = 'left' | 'right' | 'bottom';
interface TipPlacement { x: number; y: number; side: TipSide; arrow: number }
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, Math.max(min, max)));

/**
 * The card clips its own overflow, so the tooltip is drawn on document.body and
 * positioned against the badge: to its left when there is room, otherwise to
 * its right, otherwise below, always kept inside the viewport.
 */
function BadgeTooltip({ items, anchor }: { items: readonly SchoolBadgeDefinition[]; anchor: HTMLElement }) {
  const tip = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<TipPlacement | null>(null);
  useLayoutEffect(() => {
    if (!tip.current) return;
    const badge = anchor.getBoundingClientRect();
    const width = tip.current.offsetWidth, height = tip.current.offsetHeight;
    const viewportWidth = window.innerWidth, viewportHeight = window.innerHeight;
    let side: TipSide = 'left';
    let x = badge.left - TIP_GAP - width;
    let y = badge.top + badge.height / 2 - height / 2;
    if (x < VIEWPORT_MARGIN) { side = 'right'; x = badge.right + TIP_GAP; }
    if (side === 'right' && x + width > viewportWidth - VIEWPORT_MARGIN) {
      side = 'bottom'; x = badge.left + badge.width / 2 - width / 2; y = badge.bottom + TIP_GAP;
    }
    x = clamp(x, VIEWPORT_MARGIN, viewportWidth - width - VIEWPORT_MARGIN);
    y = clamp(y, VIEWPORT_MARGIN, viewportHeight - height - VIEWPORT_MARGIN);
    // The arrow keeps pointing at the badge even when the box is shifted to fit.
    const arrow = side === 'bottom' ? badge.left + badge.width / 2 - x : badge.top + badge.height / 2 - y;
    setPlacement({ x, y, side, arrow });
  }, [anchor, items]);
  return createPortal(<div ref={tip} className={`school-badge-tip${placement ? ' is-placed' : ''}`} data-side={placement?.side || 'left'} aria-hidden="true"
    style={{ left: placement?.x ?? 0, top: placement?.y ?? 0, '--school-badge-tip-arrow': `${placement?.arrow ?? 0}px` } as CSSProperties}>
    {items.map(item => <span key={item.id}><strong>{item.label}</strong>{item.description}</span>)}
  </div>, document.body);
}

/**
 * Badges on a school card. The card is a button, so the badges are decorative
 * and not separately focusable; SchoolBadgeDescription carries their meaning.
 * Hovering shows a badge's meaning. On touch screens, tapping a badge shows it
 * instead of opening the school.
 */
export function SchoolCardBadges({ badges }: { badges: unknown }) {
  const list = schoolBadges(badges);
  const [active, setActive] = useState<{ key: string; anchor: HTMLElement; pinned: boolean } | null>(null);
  const rail = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!active) return;
    // A fixed tooltip would drift from its badge, so close it on scroll or resize.
    const dismiss = () => setActive(null);
    const outside = (event: PointerEvent) => { if (!rail.current?.contains(event.target as Node)) setActive(null); };
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    document.addEventListener('pointerdown', outside);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('pointerdown', outside);
    };
  }, [active]);
  if (!list.length) return null;
  const visible = list.length > MAX_VISIBLE ? list.slice(0, MAX_VISIBLE - 1) : list;
  const hidden = list.slice(visible.length);
  const itemsFor = (key: string) => key === 'more' ? hidden : list.filter(badge => badge.id === key);
  const handlers = (key: string) => ({
    onMouseEnter: (event: MouseEvent<HTMLSpanElement>) => {
      const anchor = event.currentTarget;
      setActive(current => current?.pinned ? current : { key, anchor, pinned: false });
    },
    onMouseLeave: () => setActive(current => current?.pinned ? current : null),
    onClick: (event: MouseEvent<HTMLSpanElement>) => {
      if (canHover()) return; // A click opens the school; hovering already shows the meaning.
      event.preventDefault(); event.stopPropagation();
      const anchor = event.currentTarget;
      setActive(current => current?.key === key && current.pinned ? null : { key, anchor, pinned: true });
    },
  });
  return <span ref={rail} className="school-card-medals" aria-hidden="true">
    {visible.map(badge => <span key={badge.id} className={`school-badge${active?.key === badge.id ? ' is-open' : ''}`} data-badge={badge.id} {...handlers(badge.id)}>
      <SchoolBadgeMedal id={badge.id} />
    </span>)}
    {!!hidden.length && <span className={`school-badge school-badge--more${active?.key === 'more' ? ' is-open' : ''}`} {...handlers('more')}>
      <span className="school-badge-more-count">+{hidden.length}</span>
    </span>}
    {active && <BadgeTooltip items={itemsFor(active.key)} anchor={active.anchor} />}
  </span>;
}
