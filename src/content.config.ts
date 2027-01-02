import { defineCollection } from 'astro:content';
import { z } from 'astro/zod';
import { glob } from 'astro/loaders';

const common = z
  .object({
    title: z.string(),
    description: z.string().optional(),
    date: z.coerce.date().optional(),
    lastmod: z.coerce.date().optional(),
    slug: z.string().optional(),
    url: z.string().optional(),
    aliases: z.array(z.string()).default([]),
    cover: z.string().optional(),
    categories: z.array(z.string()).default([]),
    tags: z.array(z.string()).default([]),
    series: z.array(z.string()).default([]),
    home: z.boolean().default(true),
    draft: z.boolean().default(false),
    sticky: z.union([z.boolean(), z.number()]).default(false),
    comment: z.boolean().default(true),
    aside: z.boolean().default(true),
    toc: z.boolean().default(true),
    random: z.boolean().default(true),
    type: z.string().optional(),
    not_cover: z.boolean().optional(),
  })
  .passthrough();
export const collections = {
  posts: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/posts' }),
    schema: common.extend({ date: z.coerce.date() }),
  }),
  pages: defineCollection({
    loader: glob({ pattern: '**/*.{md,mdx}', base: './src/content/pages' }),
    schema: common,
  }),
  // 原创小说：放在 src/content/novels/<书slug>/<章节>.md，按文件夹聚合成一本书。
  // 文件名/目录名以 _ 开头（如 _README.md、_模板/）会被忽略，不会发布。
  novels: defineCollection({
    loader: glob({
      pattern: ['**/*.{md,mdx}', '!**/_*.{md,mdx}', '!**/_*/**'],
      base: './src/content/novels',
    }),
    schema: z.object({
      title: z.string(),
      book: z.string(),
      order: z.number().optional(),
      description: z.string().optional(),
      genre: z.string().default('原创'),
      status: z.enum(['连载中', '已完结']).default('连载中'),
      cover: z.string().optional(),
      bookDesc: z.string().optional(),
      tags: z.array(z.string()).default([]),
      date: z.coerce.date().optional(),
      author: z.string().optional(),
      draft: z.boolean().default(false),
      slug: z.string().optional(),
      bookSlug: z.string().optional(),
    }),
  }),
};
