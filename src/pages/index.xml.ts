import { getPosts } from '@/lib/content';
import { absolute } from '@/lib/site';
import { rss } from '@/lib/content/feeds';
export async function GET() {
  return new Response(
    rss(await getPosts(), undefined, absolute('/index.xml')),
    {
      headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
    },
  );
}
