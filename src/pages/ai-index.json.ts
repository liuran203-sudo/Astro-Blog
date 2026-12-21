import { absolute, config } from '@/lib/site';
import { contentPath, getPosts, plainText } from '@/lib/content';

/**
 * 站内 AI 问答 Worker（ai-worker/）使用的检索语料。
 * 只包含已发布文章的纯文本正文与元信息，由 Worker 按关键词挑选片段后交给 Workers AI。
 */
export async function GET() {
  const posts = await getPosts();
  const entries = posts.map((post) => {
    const date = post.data.date;
    return {
      title: post.data.title,
      url: absolute(contentPath(post)),
      description: post.data.description ?? '',
      date: date.toISOString().slice(0, 10),
      updated: (post.data.lastmod ?? date).toISOString().slice(0, 10),
      categories: post.data.categories,
      tags: post.data.tags,
      cover: post.data.cover ? absolute(post.data.cover) : null,
      content: plainText(post.body ?? ''),
    };
  });
  return new Response(
    JSON.stringify({
      site: config.title,
      description: config.description,
      url: absolute('/'),
      generated: new Date().toISOString(),
      entries,
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=300',
      },
    },
  );
}
