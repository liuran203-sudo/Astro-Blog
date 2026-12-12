import { Solitude } from '@/scripts/core/api';

const languageNames: Record<string, string> = {
  plaintext: 'Text',
  text: 'Text',
  bash: 'Bash',
  shell: 'Shell',
  sh: 'Shell',
  zsh: 'Zsh',
  powershell: 'PowerShell',
  ps1: 'PowerShell',
  cmd: 'CMD',
  bat: 'Batch',
  batch: 'Batch',
  rust: 'Rust',
  rs: 'Rust',
  javascript: 'JavaScript',
  js: 'JavaScript',
  typescript: 'TypeScript',
  ts: 'TypeScript',
  jsx: 'JSX',
  tsx: 'TSX',
  html: 'HTML',
  xml: 'XML',
  css: 'CSS',
  scss: 'SCSS',
  json: 'JSON',
  jsonc: 'JSON',
  yaml: 'YAML',
  yml: 'YAML',
  toml: 'TOML',
  ini: 'INI',
  java: 'Java',
  kotlin: 'Kotlin',
  csharp: 'C#',
  cs: 'C#',
  cpp: 'C++',
  'c++': 'C++',
  c: 'C',
  go: 'Go',
  python: 'Python',
  py: 'Python',
  ruby: 'Ruby',
  php: 'PHP',
  sql: 'SQL',
  markdown: 'Markdown',
  md: 'Markdown',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  gradle: 'Gradle',
  groovy: 'Groovy',
  properties: 'Properties',
  graphql: 'GraphQL',
  vue: 'Vue',
  svelte: 'Svelte',
};

function languageLabel(language: string) {
  return languageNames[language.toLowerCase()] || language;
}

function copyIcon(state: 'copy' | 'success' | 'error') {
  if (state === 'success')
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12 4.2 4.2L19 6.5" /></svg>';
  if (state === 'error')
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8v5" /><path d="M12 17h.01" /><circle cx="12" cy="12" r="9" /></svg>';
  return '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>';
}

export async function initializeCodeBlocks(signal: AbortSignal) {
  const config = Solitude.config.highlight;
  if (!config?.enable) return;
  const labels = Solitude.config.lang.code;
  document
    .querySelectorAll<HTMLPreElement>('article pre:not(.chartjs-src)')
    .forEach((pre) => {
      if (pre.closest('[data-code-block]')) return;
      const code = pre.querySelector('code');
      const source = code?.textContent ?? pre.textContent ?? '';
      const language =
        pre.dataset.language ||
        code?.className.replace('language-', '') ||
        'text';
      const block = document.createElement('figure');
      block.className = 'solitude-code code-block';
      block.toggleAttribute('data-code-block', true);
      block.dataset.language = language;
      block.dataset.codeLightTheme = config.themes.light;
      block.dataset.codeDarkTheme = config.themes.dark;
      block.classList.toggle(
        'code-block--line-numbers',
        config.line_numbers !== false,
      );
      const maxHeight = Math.max(0, Number(config.max_height) || 0);
      block.style.setProperty('--code-block-max-height', `${maxHeight}px`);
      for (const theme of ['light', 'dark']) {
        const background = pre.style.getPropertyValue(`--shiki-${theme}-bg`);
        if (background)
          block.style.setProperty(`--code-block-${theme}-theme-bg`, background);
      }
      const toolbar = document.createElement('figcaption');
      toolbar.className = 'code-block__toolbar';
      const controls = document.createElement('span');
      controls.className = 'code-block__controls';
      controls.setAttribute('aria-hidden', 'true');
      for (const control of ['close', 'minimize', 'zoom']) {
        const dot = document.createElement('span');
        dot.className = `code-block__dot code-block__dot--${control}`;
        controls.append(dot);
      }
      const label = document.createElement('span');
      label.className = 'code-block__language';
      label.textContent = languageLabel(language);
      toolbar.append(controls, label);
      if (config.copy !== false) {
        const copy = document.createElement('button');
        copy.className = 'code-block__copy';
        copy.type = 'button';
        copy.dataset.codeCopy = '';
        const renderCopy = (state: 'copy' | 'success' | 'error') => {
          copy.innerHTML = copyIcon(state);
          const text = document.createElement('span');
          text.textContent = state === 'success' ? labels.copied : labels.copy;
          copy.append(text);
        };
        renderCopy('copy');
        copy.setAttribute('aria-label', labels.copy);
        copy.setAttribute('aria-live', 'polite');
        let resetTimer: ReturnType<typeof setTimeout> | undefined;
        Solitude.onPageCleanup(() => clearTimeout(resetTimer));
        copy.addEventListener(
          'click',
          async () => {
            try {
              await navigator.clipboard.writeText(source);
              if (signal.aborted) return;
              copy.dataset.copyState = 'success';
              renderCopy('success');
              copy.setAttribute('aria-label', labels.copied);
            } catch {
              if (signal.aborted) return;
              copy.dataset.copyState = 'error';
              renderCopy('error');
              copy.setAttribute('aria-label', labels.copy);
              Solitude.snackbarShow(
                Solitude.config.lang.copy.error,
                false,
                2000,
              );
            }
            clearTimeout(resetTimer);
            resetTimer = setTimeout(() => {
              delete copy.dataset.copyState;
              renderCopy('copy');
              copy.setAttribute('aria-label', labels.copy);
            }, 2000);
          },
          { signal },
        );
        toolbar.append(copy);
      }
      const viewport = document.createElement('div');
      viewport.className = 'code-block__viewport';
      const expand = document.createElement('button');
      expand.className = 'code-block__expand';
      expand.type = 'button';
      expand.dataset.codeExpand = '';
      const expandLabel = document.createElement('span');
      expandLabel.className = 'code-block__expand-label';
      expandLabel.innerHTML =
        '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>';
      const expandText = document.createElement('span');
      expandText.textContent = labels.expand;
      expandLabel.append(expandText);
      expand.append(expandLabel);
      expand.hidden = true;
      expand.setAttribute('aria-expanded', 'false');
      expand.addEventListener(
        'click',
        () => {
          block.classList.add('is-expanded');
          expand.setAttribute('aria-expanded', 'true');
          expand.hidden = true;
        },
        { signal },
      );
      pre.replaceWith(block);
      pre.classList.add('shiki');
      pre.tabIndex = 0;
      viewport.append(pre);
      block.append(toolbar, viewport, expand);
      const measure = () => {
        if (signal.aborted || !block.isConnected) return;
        const collapsible = maxHeight > 0 && viewport.scrollHeight > maxHeight;
        block.classList.toggle('is-collapsible', collapsible);
        expand.hidden = !collapsible || block.classList.contains('is-expanded');
      };
      const frame = requestAnimationFrame(measure);
      Solitude.onPageCleanup(() => cancelAnimationFrame(frame));
      void document.fonts.ready.then(measure);
    });
}
