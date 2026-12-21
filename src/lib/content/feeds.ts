import { config, cfg, absolute, url } from '@/lib/site';
import { contentPath, plainText, type Post } from '@/lib/content';
export const xml = (s: unknown) =>
  String(s ?? '').replace(
    /[<>&"']/g,
    (c) =>
      ({
        '<': '&lt;',
        '>': '&gt;',
        '&': '&amp;',
        '"': '&quot;',
        "'": '&apos;',
      })[c]!,
  );
const cdata = (s: unknown) =>
  `<![CDATA[${String(s ?? '').replace(/]]>/g, ']]]]><![CDATA[>')}]]>`;
const coverMime = (cover?: string) => {
  const ext = String(cover ?? '')
    .split(/[?#]/)[0]
    .split('.')
    .pop()
    ?.toLowerCase();
  return (
    {
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      png: 'image/png',
      webp: 'image/webp',
      avif: 'image/avif',
      gif: 'image/gif',
    }[ext ?? ''] ?? 'image/jpeg'
  );
};
export function rss(
  posts: Post[],
  title = config.title,
  selfUrl = absolute('/index.xml'),
) {
  const siteUrl = absolute('/');
  const latest = posts.reduce(
    (max, p) => Math.max(max, +(p.data.lastmod ?? p.data.date)),
    0,
  );
  const lastBuildDate = new Date(latest || Date.now()).toUTCString();
  const icon = cfg.site.icon ? absolute(cfg.site.icon) : '';
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/"><channel><title>${xml(title)}</title><link>${xml(siteUrl)}</link><atom:link href="${xml(selfUrl)}" rel="self" type="application/rss+xml" /><description>${xml(config.description)}</description><language>${xml(config.locale.toLowerCase())}</language><lastBuildDate>${lastBuildDate}</lastBuildDate><generator>Astro Solitude</generator><ttl>60</ttl>${
    icon
      ? `<image><url>${xml(icon)}</url><title>${xml(title)}</title><link>${xml(siteUrl)}</link></image>`
      : ''
  }${posts
    .map((p) => {
      const fullText = plainText(p.body ?? '');
      const excerpt = p.data.description ?? fullText.slice(0, 300);
      const link = absolute(contentPath(p));
      const coverSource = p.data.cover ?? cfg.post.default.cover[0];
      const cover = coverSource ? absolute(coverSource) : '';
      const categories = [...new Set([...p.data.categories, ...p.data.tags])]
        .map((name) => `<category>${xml(name)}</category>`)
        .join('');
      return `<item><title>${xml(p.data.title)}</title><link>${xml(link)}</link><guid isPermaLink="true">${xml(link)}</guid><pubDate>${p.data.date.toUTCString()}</pubDate>${
        p.data.lastmod
          ? `<dc:date>${xml(new Date(p.data.lastmod).toISOString())}</dc:date>`
          : ''
      }<dc:creator>${xml(config.author.name)}</dc:creator><description>${xml(excerpt)}</description><content:encoded>${cdata(fullText)}</content:encoded>${categories}${
        cover
          ? `<enclosure url="${xml(cover)}" length="0" type="${coverMime(coverSource)}" />`
          : ''
      }</item>`;
    })
    .join('')}</channel></rss>`;
}
export function searchXml(posts: Post[]) {
  return `<?xml version="1.0" encoding="UTF-8"?><search>${posts.map((p) => `<entry><title>${xml(p.data.title)}</title><url>${xml(url(contentPath(p)))}</url><content>${xml(plainText(p.body ?? ''))}</content></entry>`).join('')}</search>`;
}
