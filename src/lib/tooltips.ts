/**
 * One shared hover/focus tooltip for the whole app.
 *
 * Shows for:
 *   - any element with `data-tip="…"` (also announced via aria-describedby);
 *   - icon-only buttons and links that have an aria-label but no visible
 *     text (the label already names the control, so it is not repeated to
 *     screen readers);
 *   - elements with a native `title`, which is moved to `data-tip` so the
 *     browser's slow native tooltip does not appear as well.
 * Opt out with `data-tip="off"`.
 *
 * Mouse hover shows after a short delay; keyboard focus shows immediately.
 * Touch input never shows it. Escape, scrolling, or leaving hides it.
 * Styles: styles/shell.css (.app-tooltip).
 */
const SHOW_DELAY_MS = 350;
const EDGE_GAP_PX = 8;
const OFFSET_PX = 8;
const TOOLTIP_ID = 'appTooltip';
const CANDIDATES = '[data-tip], [title], button[aria-label], a[aria-label], [role="button"][aria-label]';

function tipFor(element: Element): { text: string; describe: boolean } | null {
  if (element.getAttribute('data-tip') === 'off') return null;
  const title = element.getAttribute('title');
  if (title && title.trim()) {
    // Keep one tooltip: the custom one. The title stays available as data-tip.
    element.setAttribute('data-tip', title.trim());
    element.removeAttribute('title');
  }
  const tip = element.getAttribute('data-tip')?.trim();
  if (tip) return { text: tip, describe: true };
  const label = element.getAttribute('aria-label')?.trim();
  if (label && !element.textContent?.trim()) return { text: label, describe: false };
  return null;
}

function findTarget(node: EventTarget | null): Element | null {
  let element = node instanceof Element ? node.closest(CANDIDATES) : null;
  while (element) {
    if (tipFor(element)) return element;
    element = element.parentElement?.closest(CANDIDATES) ?? null;
  }
  return null;
}

function isKeyboardFocus(element: Element): boolean {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
}

/** Installs the shared tooltip on `doc`. Returns a cleanup function. Safe to call once per document. */
export function installTooltips(doc: Document = document): () => void {
  const view = doc.defaultView;
  if (!view || doc.getElementById(TOOLTIP_ID)) return () => {};
  const tooltip = doc.createElement('div');
  tooltip.id = TOOLTIP_ID;
  tooltip.className = 'app-tooltip';
  tooltip.setAttribute('role', 'tooltip');
  tooltip.hidden = true;
  doc.body.append(tooltip);

  let target: Element | null = null;
  let timer = 0;
  let describedBefore: string | null = null;

  function position(element: Element) {
    const rect = element.getBoundingClientRect();
    const width = tooltip.offsetWidth;
    const height = tooltip.offsetHeight;
    const viewportWidth = doc.documentElement.clientWidth || view!.innerWidth;
    let top = rect.top - height - OFFSET_PX;
    let placement = 'top';
    if (top < EDGE_GAP_PX) {
      top = rect.bottom + OFFSET_PX;
      placement = 'bottom';
    }
    const left = Math.min(Math.max(rect.left + rect.width / 2 - width / 2, EDGE_GAP_PX), Math.max(EDGE_GAP_PX, viewportWidth - width - EDGE_GAP_PX));
    tooltip.style.top = `${Math.round(top)}px`;
    tooltip.style.left = `${Math.round(left)}px`;
    tooltip.dataset.placement = placement;
  }

  function show(element: Element) {
    const tip = tipFor(element);
    if (!tip) return;
    hide();
    target = element;
    tooltip.textContent = tip.text;
    tooltip.hidden = false;
    position(element);
    if (tip.describe) {
      describedBefore = element.getAttribute('aria-describedby');
      const ids = new Set((describedBefore || '').split(/\s+/).filter(Boolean));
      ids.add(TOOLTIP_ID);
      element.setAttribute('aria-describedby', [...ids].join(' '));
    }
  }

  function hide() {
    view!.clearTimeout(timer);
    timer = 0;
    if (target && target.getAttribute('aria-describedby')?.split(/\s+/).includes(TOOLTIP_ID)) {
      if (describedBefore) target.setAttribute('aria-describedby', describedBefore);
      else target.removeAttribute('aria-describedby');
    }
    describedBefore = null;
    target = null;
    tooltip.hidden = true;
  }

  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType && event.pointerType !== 'mouse' && event.pointerType !== 'pen') return;
    const element = findTarget(event.target);
    if (!element || element === target) return;
    view!.clearTimeout(timer);
    timer = view!.setTimeout(() => show(element), SHOW_DELAY_MS);
  };
  const onPointerOut = (event: PointerEvent) => {
    const element = findTarget(event.target);
    if (!element) return;
    const next = event.relatedTarget;
    if (next instanceof Node && element.contains(next)) return;
    if (element === target || !target) hide();
  };
  const onFocusIn = (event: FocusEvent) => {
    const element = findTarget(event.target);
    if (element && isKeyboardFocus(element)) show(element);
  };
  const onFocusOut = () => hide();
  const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && target) hide(); };
  const onScroll = () => { if (target) hide(); };
  const onPointerDown = () => hide();

  doc.addEventListener('pointerover', onPointerOver);
  doc.addEventListener('pointerout', onPointerOut);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('focusin', onFocusIn);
  doc.addEventListener('focusout', onFocusOut);
  doc.addEventListener('keydown', onKeyDown);
  view.addEventListener('scroll', onScroll, true);

  return () => {
    hide();
    doc.removeEventListener('pointerover', onPointerOver);
    doc.removeEventListener('pointerout', onPointerOut);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.removeEventListener('keydown', onKeyDown);
    view.removeEventListener('scroll', onScroll, true);
    tooltip.remove();
  };
}
