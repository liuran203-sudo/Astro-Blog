import type { SiteConfig } from '@/config';

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

// ```mermaid / ```chart 在进 markdown 管线前就换成主题的图表容器，
// 这样 .md 里也能直接写，不必用 MDX 组件。
const fence =
  /^```(mermaid|chart|chartjs)[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/gm;

const transform = (source: string, config: SiteConfig) =>
  source.replace(fence, (whole, lang: string, body: string) => {
    if (lang === 'mermaid') {
      if (!config.theme.mermaid) return whole;
      return `<div class="solitude-tag tag-mermaid mermaid">${escapeHtml(body.trim())}</div>`;
    }
    if (!config.theme.chart) return whole;
    return `<div class="solitude-tag chartjs-container tag-chart"><pre class="chartjs-src" hidden>${escapeHtml(body.trim())}</pre></div>`;
  });

type Processor = {
  name: string;
  options: Record<string, unknown>;
  createRenderer: (shared: Record<string, unknown>) => Promise<{
    render: (
      content: string,
      opts?: Record<string, unknown>,
    ) => Promise<{ code: string; metadata?: unknown }>;
  }>;
  createMdxRenderer?: (
    shared: Record<string, unknown>,
    mdx: unknown,
  ) => Promise<unknown>;
};

export function withDiagramFences(
  processor: Processor,
  config: SiteConfig,
): Processor {
  return {
    name: `${processor.name}-diagram-fences`,
    options: processor.options,
    async createRenderer(shared) {
      const renderer = await processor.createRenderer(shared);
      return {
        async render(content, opts) {
          const result = await renderer.render(transform(content, config), opts);
          return result;
        },
      };
    },
    createMdxRenderer: processor.createMdxRenderer
      ? (shared, mdx) => processor.createMdxRenderer!(shared, mdx)
      : undefined,
  };
}