// Lucian UX/UI Prompt #292 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#292
// Shared filter-and-reflow behavior for Lucian chip filters: chips with aria-pressed,
// a polite count line, .35s exit fade (.is-leaving) and .6s FLIP slide / pop-in with 35ms stagger.
export interface LucianFilterOptions {
  scopeSelector?: string;
  listSelector: string;
  cardSelector: string;
  unit?: string;
  onJumpFirst?: (
    target: HTMLElement,
    helpers: { setFilter: (cat: string) => void; rm: boolean },
  ) => void;
}

export interface LucianFilterHandle {
  refresh: () => void;
  destroy: () => void;
}

export function setupLucianFilter(
  root: HTMLElement,
  options: LucianFilterOptions,
): LucianFilterHandle | null {
  if (root.dataset.filterReady === 'true') {
    return {
      refresh: () => root.dispatchEvent(new CustomEvent('lucian-filter-refresh')),
      destroy: () => {},
    };
  }

  const page =
    root.closest<HTMLElement>(options.scopeSelector || '[data-filter-scope]') ||
    root.parentElement;
  if (!page) return null;
  const list = page.querySelector<HTMLElement>(options.listSelector);
  if (!list) return null;

  root.dataset.filterReady = 'true';

  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-filter-cat]'));
  const countEl = root.querySelector<HTMLElement>('[data-filter-count]');
  const emptyEl = page.querySelector<HTMLElement>('[data-filter-empty]');
  const cards = Array.from(list.querySelectorAll<HTMLElement>(options.cardSelector));
  const unit = options.unit || '项';
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let current = '0';
  let running = false;
  let timer = 0;
  let pendingCat = '0';

  function matches(card: HTMLElement, cat: string) {
    const cats = (card.dataset.cats || '').split(',').filter(Boolean);
    return cat === '0' || cats.includes(cat);
  }

  function countText(shown: number) {
    return `当前显示 ${shown} ${unit}`;
  }

  function applyNow(cat: string) {
    let shown = 0;
    cards.forEach((card) => {
      const keep = matches(card, cat);
      card.hidden = !keep;
      card.classList.remove('is-leaving');
      card.inert = !keep;
      if (keep) {
        card.removeAttribute('aria-hidden');
        shown += 1;
      } else {
        card.setAttribute('aria-hidden', 'true');
      }
    });
    if (countEl) countEl.textContent = countText(shown);
    if (emptyEl) emptyEl.hidden = shown !== 0;
  }

  function setFilter(cat: string, force = false) {
    if (cat === current && !running && !force) return;
    buttons.forEach((b) =>
      b.setAttribute('aria-pressed', String(b.dataset.filterCat === cat)),
    );
    clearTimeout(timer);
    current = cat;

    if (rm) {
      running = false;
      applyNow(cat);
      return;
    }

    // #292 exit phase: non-matching items shrink away (.35s) before remaining ones slide.
    const before = new Map<HTMLElement, DOMRect>();
    cards.forEach((card) => {
      if (!card.hidden) {
        before.set(card, card.getBoundingClientRect());
        if (!matches(card, cat)) card.classList.add('is-leaving');
      }
    });

    pendingCat = cat;
    running = true;
    const shownTarget = cards.filter((card) => matches(card, cat)).length;
    if (countEl) countEl.textContent = countText(shownTarget);
    if (emptyEl) emptyEl.hidden = shownTarget !== 0;

    timer = window.setTimeout(() => {
      applyNow(pendingCat);
      running = false;
      if (!root.isConnected) return;
      // #292 slide / pop-in values: .6s cubic-bezier(.3,1.25,.4,1), n*35ms stagger.
      let n = 0;
      cards.forEach((card) => {
        if (card.hidden) return;
        const prev = before.get(card);
        const now = card.getBoundingClientRect();
        if (prev) {
          const dx = prev.left - now.left;
          const dy = prev.top - now.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            card.animate(
              [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }],
              {
                duration: 600,
                easing: 'cubic-bezier(.3,1.25,.4,1)',
                delay: n * 35,
              },
            );
          }
        } else {
          card.animate(
            [
              { transform: 'scale(0)', opacity: 0 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            {
              duration: 600,
              easing: 'cubic-bezier(.3,1.25,.4,1)',
              delay: n * 35,
            },
          );
        }
        n += 1;
      });
    }, 350);
  }

  const onClick = (b: HTMLButtonElement) => () => {
    const cat = b.dataset.filterCat || '0';
    if (cat !== current || running) setFilter(cat);
  };
  const handlers = buttons.map((b) => {
    const fn = onClick(b);
    b.addEventListener('click', fn);
    return { b, fn };
  });

  // Immediate re-evaluation after external state changes (e.g. favorite toggled).
  const onRefresh = () => {
    if (running) {
      clearTimeout(timer);
      running = false;
    }
    setFilter(current, true);
  };
  root.addEventListener('lucian-filter-refresh', onRefresh);

  const jump = page.querySelector<HTMLAnchorElement>('[data-scroll-first]');
  const onJump = (event: Event) => {
    event.preventDefault();
    const firstVisible = cards.find((c) => !c.hidden) || null;
    const target = cards[0];
    if (!target) return;
    if (target.hidden) setFilter('0');
    if (options.onJumpFirst) {
      options.onJumpFirst(target, { setFilter, rm });
      return;
    }
    (target || firstVisible)?.scrollIntoView({
      behavior: rm ? 'auto' : 'smooth',
      block: 'start',
    });
  };
  jump?.addEventListener('click', onJump);

  const onBeforeSwap = () => {
    clearTimeout(timer);
    handlers.forEach(({ b, fn }) => b.removeEventListener('click', fn));
    jump?.removeEventListener('click', onJump);
    root.removeEventListener('lucian-filter-refresh', onRefresh);
  };
  document.addEventListener('astro:before-swap', onBeforeSwap, { once: true });

  return {
    refresh: () => root.dispatchEvent(new CustomEvent('lucian-filter-refresh')),
    destroy: () => {
      clearTimeout(timer);
      document.removeEventListener('astro:before-swap', onBeforeSwap);
      onBeforeSwap();
    },
  };
}
