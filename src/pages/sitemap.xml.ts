import { getRoutes } from '@/lib/routing';
import { xml } from '@/lib/content/feeds';
import { absolute } from '@/lib/site';
export async function GET() {
  const routes = (await getRoutes()).filter((r) => r.kind !== 'redirect');
  const urls = routes
    .map((r) => {
      const updated = r.entry?.data.lastmod ?? r.entry?.data.date;
      return `<url><loc>${xml(absolute(r.path))}</loc>${
        updated ? `<lastmod>${updated.toISOString()}</lastmod>` : ''
      }</url>`;
    })
    .join('');
  return new Response(
    `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`,
    { headers: { 'Content-Type': 'application/xml; charset=utf-8' } },
  );
}
