import { Solitude } from '@/scripts/core/api';
import { lifecycle } from '@/scripts/core/lifecycle';
export function initThemeColor() {
  const currentTop = window.scrollY || document.documentElement.scrollTop;
  const themeColor =
    currentTop > 0
      ? '--efu-card-bg'
      : Solitude.page.is_post
        ? '--efu-main'
        : '--efu-background';
  applyThemeColor(
    getComputedStyle(document.documentElement).getPropertyValue(themeColor),
  );
}

Solitude.initThemeColor = initThemeColor;

export function applyThemeColor(color: string) {
  const themeColorMeta = document.querySelector('meta[name="theme-color"]');
  const appleMobileWebAppMeta = document.querySelector(
    'meta[name="apple-mobile-web-app-status-bar-style"]',
  );
  themeColorMeta?.setAttribute('content', color);
  appleMobileWebAppMeta?.setAttribute('content', color);
  if (window.matchMedia('(display-mode: standalone)').matches) {
    document.body.style.backgroundColor = color;
  }
}

const THEME_PALETTE_KEY = 'solitude-theme-palette';
const THEME_PALETTES = [
  { id: 'default', light: '#425aef', dark: '#f2b94b' },
  { id: 'ocean', light: '#0e8a8a', dark: '#5fd1d4' },
  { id: 'forest', light: '#2f8f6b', dark: '#7ad6a6' },
  { id: 'sunset', light: '#c96a25', dark: '#ffb46b' },
  { id: 'rose', light: '#c94f70', dark: '#ff9db6' },
  { id: 'violet', light: '#6d55c8', dark: '#b9a6ff' },
] as const;

let paletteEventsBound = false;

export function applyThemePalette(id: string, persist = true) {
  const palette =
    THEME_PALETTES.find((item) => item.id === id) ?? THEME_PALETTES[0];
  const root = document.documentElement;
  root.style.setProperty('--solitude-theme-light', palette.light);
  root.style.setProperty('--solitude-theme-dark', palette.dark);
  root.dataset.themePalette = palette.id;

  if (persist) {
    try {
      localStorage.setItem(THEME_PALETTE_KEY, palette.id);
    } catch {
      // Storage may be unavailable in private browsing contexts.
    }
  }

  document
    .querySelectorAll<HTMLElement>('[data-theme-color]')
    .forEach((button) => {
      button.setAttribute(
        'aria-pressed',
        String(button.dataset.themeColor === palette.id),
      );
    });

  initThemeColor();
}

export function initThemePalette() {
  let stored = 'default';
  try {
    stored = localStorage.getItem(THEME_PALETTE_KEY) || 'default';
  } catch {
    // Fall back to the configured default palette.
  }
  applyThemePalette(stored, false);

  if (paletteEventsBound) return;
  paletteEventsBound = true;

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>('[data-theme-color]');
    if (!button) return;
    applyThemePalette(button.dataset.themeColor || 'default');
  });
}

export const handleThemeChange = (mode: 'light' | 'dark') => {
  const themeChange = window.globalFn?.themeChange || {};
  Object.values(themeChange).forEach((fn) => fn(mode));
  lifecycle.emit('themeChange', { theme: mode });
};

export const themeActions = {
  switchDarkMode() {
    const isDarkMode =
      document.documentElement.getAttribute('data-theme') === 'dark';
    const newMode = isDarkMode ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', newMode);
    Solitude.saveToLocal.set('theme', newMode, 0.02);
    Solitude.snackbarShow(Solitude.config.lang.theme[newMode], false, 2000);
    if (Solitude.rightMenu) {
      Solitude.rightMenu.mode(!isDarkMode);
      Solitude.rightMenu.hideRightMenu();
    }
    handleThemeChange(newMode);
  },
};
