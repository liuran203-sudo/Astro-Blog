# 上传自己的小说

把每一部小说放在本目录的一个独立子文件夹里，例如：

```
src/content/novels/
  my-novel/
    01-first-chapter.md
    02-second-chapter.md
    03-third-chapter.md
```

- **同一子文件夹**里的所有章节会自动合并成一本书，公开地址为 `/novels/<文件夹名>/`。
- 文件名或文件夹名以 `_` 开头（比如本文件 `_README.md`）会被忽略，不会发布。
- 章节排序：优先按 frontmatter 里的 `order`，其次按文件名开头的数字（如 `01`、`02`），最后按文件名。

## 章节文件格式（Markdown）

```markdown
---
title: 第一章 故事的开始
book: 我的小说名
bookSlug: my-novel      # 可选，URL 里的小说短名（默认用文件夹名）
order: 1                # 可选，章节顺序
genre: 奇幻             # 可选，类型，默认「原创」
status: 连载中          # 「连载中」或「已完结」
cover: /img/my-cover.jpg # 可选，整本书封面图（可写第一章里，或用 https:// 图床链接）
bookDesc: 这是整部小说的简介，会显示在书架卡片和书籍目录页。
author: 流然            # 可选，默认用站点作者名
date: 2027-01-03        # 可选，本章发布日期
tags: [奇幻, 冒险]      # 可选
draft: false            # 草稿开关：true 只在本地 npm run dev 显示，线上隐藏
---

这里是正文，直接像写博客一样写 Markdown 即可。

## 小节标题（可选，两个及以上会生成顶部小节胶囊导航）
```

## 发布流程

1. 本地运行 `npm run dev`，打开 `/novels/` 预览（草稿也会显示，方便校对排版）。
2. 确认后把 `draft: true` 删掉或改为 `false`。
3. 提交代码并重新构建部署，线上 `/novels/` 书架和章节目录就会自动出现。

`example-draft/` 是自带的示例草稿文件夹（`draft: true`，访客看不到），熟悉格式后可以直接删掉。
