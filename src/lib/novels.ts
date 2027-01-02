import type { CollectionEntry } from 'astro:content';
import { config } from '@/lib/site';
import { published, wordCount, plainText } from '@/lib/content';

export type NovelChapterEntry = CollectionEntry<'novels'>;

export interface NovelChapterItem {
  entry: NovelChapterEntry;
  slug: string;
  path: string;
  title: string;
  order: number;
  words: number;
  excerpt: string;
  date?: Date;
}

export interface NovelBook {
  slug: string;
  title: string;
  author: string;
  genre: string;
  status: '连载中' | '已完结';
  cover?: string;
  description: string;
  tags: string[];
  date?: Date;
  updated?: Date;
  path: string;
  totalWords: number;
  chapters: NovelChapterItem[];
}

const cleanSegment = (value: string, fallback: string) => {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '');
  return cleaned || fallback;
};

let cache: Promise<NovelBook[]> | null = null;

async function loadNovelBooks(): Promise<NovelBook[]> {
  const { getCollection } = await import('astro:content');
  const entries = published(
    await getCollection('novels'),
    import.meta.env.DEV,
  );
  const grouped = new Map<string, NovelChapterEntry[]>();
  for (const entry of entries) {
    const folder = entry.id.split('/')[0] || 'novel';
    const bookSlug = cleanSegment(entry.data.bookSlug ?? folder, 'novel');
    grouped.set(bookSlug, [...(grouped.get(bookSlug) ?? []), entry]);
  }

  const books: NovelBook[] = [];
  for (const [slug, list] of grouped) {
    const sorted = [...list].sort((a, b) => {
      const ao = a.data.order ?? Number(/^(\d+)/.exec(a.id.split('/').pop() ?? '')?.[1] ?? NaN);
      const bo = b.data.order ?? Number(/^(\d+)/.exec(b.id.split('/').pop() ?? '')?.[1] ?? NaN);
      const af = Number.isFinite(ao) ? ao : Number.MAX_SAFE_INTEGER;
      const bf = Number.isFinite(bo) ? bo : Number.MAX_SAFE_INTEGER;
      return af - bf || a.id.localeCompare(b.id, 'zh-CN');
    });
    const first = sorted[0];
    const latest = sorted[sorted.length - 1];
    const usedSlugs = new Set<string>();
    const chapters: NovelChapterItem[] = sorted.map((entry, idx) => {
      const rawBase = entry.id.split('/').pop() ?? `chapter-${idx + 1}`;
      const baseName = rawBase.replace(/^\d+[-_]?/, '') || rawBase;
      const baseSlug = cleanSegment(
        entry.data.slug ?? baseName,
        `chapter-${idx + 1}`,
      );
      let chapterSlug = baseSlug;
      let suffix = 2;
      while (usedSlugs.has(chapterSlug)) chapterSlug = `${baseSlug}-${suffix++}`;
      usedSlugs.add(chapterSlug);
      const words = wordCount(entry.body ?? '');
      return {
        entry,
        slug: chapterSlug,
        path: `/novels/${encodeURIComponent(slug)}/${encodeURIComponent(chapterSlug)}/`,
        title: entry.data.title,
        order: entry.data.order ?? idx + 1,
        words,
        excerpt:
          entry.data.description?.trim() ||
          plainText(entry.body ?? '').slice(0, 90),
        date: entry.data.date,
      };
    });
    const totalWords = chapters.reduce((s, c) => s + c.words, 0);
    const description =
      sorted.map((e) => e.data.bookDesc?.trim()).find(Boolean) ||
      first?.data.description?.trim() ||
      chapters[0]?.excerpt ||
      '这是一位作者正在写的故事。';
    const dates = sorted
      .map((e) => e.data.date)
      .filter((d): d is Date => Boolean(d));
    books.push({
      slug,
      title: first.data.book,
      author: first.data.author || config.author.name,
      genre: first.data.genre || '原创',
      status: first.data.status || '连载中',
      cover: first.data.cover,
      description,
      tags: [...new Set(sorted.flatMap((e) => e.data.tags))],
      date: first.data.date,
      updated: dates.length
        ? new Date(Math.max(...dates.map(Number)))
        : latest?.data.date,
      path: `/novels/${encodeURIComponent(slug)}/`,
      totalWords,
      chapters,
    });
  }

  return books.sort(
    (a, b) =>
      +(b.updated ?? 0) - +(a.updated ?? 0) || a.title.localeCompare(b.title, 'zh-CN'),
  );
}

export function getNovelBooks(): Promise<NovelBook[]> {
  if (!cache) cache = loadNovelBooks();
  return cache;
}
