import { getPosts, taxonomy } from '@/lib/content';
import { absolute, t } from '@/lib/site';
import { rss } from '@/lib/content/feeds';
export async function getStaticPaths() {
  const posts = await getPosts();
  return [
    { params: { feed: 'posts' }, props: { posts, title: t('allPosts') } },
    ...(['categories', 'tags', 'series'] as const).flatMap((kind) => [
      { params: { feed: kind }, props: { posts, title: t(kind) } },
      ...taxonomy(posts, kind).map((g) => ({
        params: { feed: decodeURI(g.path).replace(/^\/|\/$/g, '') },
        props: { posts: g.posts, title: g.name },
      })),
    ]),
  ];
}
export function GET({
  props,
  params,
}: {
  props: { posts: Awaited<ReturnType<typeof getPosts>>; title: string };
  params: { feed: string };
}) {
  const selfPath = String(params.feed || 'posts')
    .split('/')
    .map(encodeURIComponent)
    .join('/');
  return new Response(
    rss(props.posts, props.title, absolute(`/${selfPath}/index.xml`)),
    {
      headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
    },
  );
}
