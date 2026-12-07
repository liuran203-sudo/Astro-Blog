import { lifecycle } from '@/scripts/core/lifecycle';

export function initReadingProgress() {
  const article = document.querySelector<HTMLElement>('.post-content');
  const track = document.querySelector<HTMLElement>('[data-reading-progress]');
  const bar = track?.querySelector<HTMLElement>('[data-reading-progress-bar]');

  if (!article || !track || !bar) return;

  let frame = 0;

  const update = () => {
    const rect = article.getBoundingClientRect();
    const articleTop = window.scrollY + rect.top;
    const readableDistance = Math.max(
      rect.height - window.innerHeight,
      1,
    );
    const value = Math.round(
      Math.max(
        0,
        Math.min(1, (window.scrollY - articleTop) / readableDistance),
      ) * 100,
    );

    track.style.setProperty('--reading-progress', `${value}%`);
    track.setAttribute('aria-valuenow', String(value));
    track.classList.toggle('is-complete', value >= 99);
  };

  const onScroll = () => {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      update();
    });
  };

  lifecycle.listen(window, 'scroll', onScroll, { passive: true });
  lifecycle.listen(window, 'resize', onScroll, { passive: true });
  update();
}
