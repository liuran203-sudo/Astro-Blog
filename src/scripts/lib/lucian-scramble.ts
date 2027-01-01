// Lucian UX/UI Prompt #245 · Scramble-decoding headline
// MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#245
// Adapted from document.currentScript single-shot IIFE to idempotent per-root init
// with astro:before-swap cleanup and data-lines driven real text.

const GLYPH = '!<>-_/[]{}=+~^?#%&@$01';
const SPEED = [1800, 1100, 640];

interface Cell {
  el: HTMLElement;
  g: HTMLElement;
  a: number;
  r: number;
  n: number;
  done: boolean;
}

export function setupScrambleHeader(header: HTMLElement): () => void {
  if (header.dataset.scrReady === 'true') return () => {};
  header.dataset.scrReady = 'true';

  const h = header.querySelector<HTMLElement>('.u245-h');
  const st = header.querySelector<HTMLElement>('.u245-st');
  const ps = Array.from(header.querySelectorAll<HTMLButtonElement>('.u245-p'));
  const sps = Array.from(header.querySelectorAll<HTMLButtonElement>('.u245-sp'));
  const rm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lines: string[] = [];
  try {
    const parsed = JSON.parse(header.dataset.lines || '[]');
    if (Array.isArray(parsed)) lines = parsed.map((x) => String(x));
  } catch {
    lines = [];
  }
  if (!h || !lines.length) return () => {};

  let cur = 0;
  let dur = SPEED[1];
  let raf = 0;
  let cells: Cell[] = [];
  let running = false;
  const timers = new Set<number>();
  let disposed = false;

  const later = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  function build(text: string) {
    if (!h) return;
    h.setAttribute('aria-label', text);
    h.textContent = '';
    cells = [];
    text.split(' ').forEach((word, wi) => {
      if (wi) h.appendChild(document.createTextNode(' '));
      const w = document.createElement('span');
      w.className = 'u245-w';
      w.setAttribute('aria-hidden', 'true');
      Array.from(word).forEach((ch) => {
        const c = document.createElement('span');
        const b = document.createElement('b');
        const g = document.createElement('i');
        c.className = 'u245-c z';
        b.textContent = ch;
        c.appendChild(b);
        c.appendChild(g);
        w.appendChild(c);
        cells.push({ el: c, g, a: 0, r: 0, n: 0, done: false });
      });
      h.appendChild(w);
    });
  }

  function run() {
    cancelAnimationFrame(raf);
    const n = cells.length;
    const t0 = performance.now();
    if (rm || n === 0) {
      cells.forEach((c) => {
        c.el.className = 'u245-c';
      });
      running = false;
      header.classList.remove('is-run');
      if (st) st.textContent = 'Decoded';
      return;
    }
    cells.forEach((c, i) => {
      c.a = Math.random() * dur * 0.3;
      c.r = dur * (0.32 + (0.68 * i) / Math.max(1, n - 1)) + Math.random() * 90;
      c.n = 0;
      c.done = false;
      c.el.className = 'u245-c z';
    });
    running = true;
    header.classList.add('is-run');
    if (st) st.textContent = 'Decoding';

    (function f(now: number) {
      if (disposed || !header.isConnected) return;
      const t = now - t0;
      let left = 0;
      cells.forEach((c) => {
        if (c.done) return;
        if (t >= c.r) {
          c.done = true;
          c.el.className = 'u245-c f';
          later(() => c.el.classList.remove('f'), 40);
          return;
        }
        left += 1;
        if (t >= c.a) {
          if (c.el.classList.contains('z')) c.el.className = 'u245-c s';
          if (now - c.n > 55) {
            c.n = now;
            c.g.textContent = GLYPH.charAt((Math.random() * GLYPH.length) | 0);
          }
        }
      });
      if (left) {
        raf = requestAnimationFrame(f);
        return;
      }
      running = false;
      header.classList.remove('is-run');
      if (st) st.textContent = 'Decoded';
    })(t0);
  }

  const cleanups: Array<() => void> = [];
  const on = (el: EventTarget, type: string, fn: EventListener) => {
    el.addEventListener(type, fn);
    cleanups.push(() => el.removeEventListener(type, fn));
  };

  function pick(i: number) {
    if (!lines[i]) return;
    cur = i;
    ps.forEach((b, k) => b.setAttribute('aria-pressed', String(k === cur)));
    build(lines[cur]);
    run();
  }

  ps.forEach((b, i) => on(b, 'click', () => pick(i)));
  sps.forEach((b, i) => {
    on(b, 'click', () => {
      dur = SPEED[i] || SPEED[1];
      sps.forEach((x, k) => x.setAttribute('aria-pressed', String(k === i)));
    });
  });
  on(h, 'pointerenter', (e) => {
    if ((e as PointerEvent).pointerType === 'mouse' && !running) run();
  });

  build(lines[0]);
  run();

  return () => {
    disposed = true;
    cancelAnimationFrame(raf);
    timers.forEach((id) => clearTimeout(id));
    timers.clear();
    cleanups.forEach((fn) => fn());
    delete header.dataset.scrReady;
  };
}
