#!/usr/bin/env node
// 构建期生成封面响应式变体：读取文章封面、首页推荐封面与默认封面，
// 输出 public/covers/<hash>-<width>.webp，供 src/lib/images.ts 拼 srcset。
// 下载或 sharp 失败时只告警不中断构建；没有变体的封面会退回原图。
// 用法：node scripts/responsive-covers.mjs [--force]

import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = path.resolve(import.meta.dirname, '..');
const outDir = path.join(root, 'public/covers');
const manifestPath = path.join(outDir, 'manifest.json');
const WIDTHS = [320, 480, 768, 960, 1440];
const QUALITY = 76;
const MANIFEST_VERSION = 1;
const force = process.argv.includes('--force');

const hashSource = (src) =>
  createHash('sha1').update(src).digest('hex').slice(0, 10);

const isCoverUrl = (value) =>
  /^https?:\/\//i.test(value) || value.startsWith('/');

/* ---------- 收集封面来源 ---------- */

const sources = new Set();

const collectPosts = () => {
  const postsDir = path.join(root, 'src/content/posts');
  for (const name of fs.readdirSync(postsDir)) {
    if (!/\.mdx?$/i.test(name)) continue;
    const text = fs.readFileSync(path.join(postsDir, name), 'utf8');
    const block = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1];
    if (!block) continue;
    for (const line of block.split(/\r?\n/)) {
      const match = /^cover:\s*(.*)$/.exec(line.trim());
      if (!match) continue;
      const value = match[1]
        .trim()
        .replace(/^["']|["']$/g, '')
        .trim();
      if (isCoverUrl(value)) sources.add(value);
    }
  }
};

const collectSiteConfig = () => {
  const file = path.join(root, 'site.config.ts');
  const text = fs.readFileSync(file, 'utf8');
  // recommendList 的 cover 与 post.default.cover 都是单引号或双引号字符串。
  const patterns = [
    /cover:\s*\[\s*['"]([^'"]+)['"]/g,
    /cover:\s*['"]([^'"]+)['"]/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const value = match[1].trim();
      if (isCoverUrl(value)) sources.add(value);
    }
  }
};

collectPosts();
collectSiteConfig();

/* ---------- 读取清单 ---------- */

const readManifest = () => {
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed?.version !== MANIFEST_VERSION || !parsed.sources)
      return { version: MANIFEST_VERSION, sources: {} };
    return parsed;
  } catch {
    return { version: MANIFEST_VERSION, sources: {} };
  }
};

const manifest = readManifest();
const keep = new Set();

/* ---------- 生成 ---------- */

let sharp;
try {
  sharp = (await import('sharp')).default;
} catch (error) {
  console.warn(`[covers] 无法加载 sharp，跳过封面变体生成：${error.message}`);
  process.exit(0);
}

const loadBuffer = async (src, entry) => {
  if (src.startsWith('/')) {
    const file = path.join(root, 'public', src.replace(/^\/+/, ''));
    if (!fs.existsSync(file)) throw new Error(`本地封面不存在：${src}`);
    const stat = fs.statSync(file);
    // 本地文件未变化且变体齐全时直接复用。
    if (
      !force &&
      entry?.localMtime === stat.mtimeMs &&
      entry.variants?.length &&
      entry.variants.every((w) =>
        fs.existsSync(path.join(outDir, `${entry.hash}-${w}.webp`)),
      )
    ) {
      return { cached: true, entry };
    }
    return { buffer: fs.readFileSync(file), localMtime: stat.mtimeMs };
  }
  if (
    !force &&
    entry?.variants?.length &&
    entry.variants.every((w) =>
      fs.existsSync(path.join(outDir, `${entry.hash}-${w}.webp`)),
    )
  ) {
    return { cached: true, entry };
  }
  const response = await fetch(src, { signal: AbortSignal.timeout(30000) });
  if (!response.ok)
    throw new Error(`下载失败 HTTP ${response.status}：${src}`);
  return { buffer: Buffer.from(await response.arrayBuffer()) };
};

fs.mkdirSync(outDir, { recursive: true });

let created = 0;
let reused = 0;
let failed = 0;
let variantsCreated = 0;

for (const src of [...sources].sort()) {
  const key = hashSource(src);
  const previous = manifest.sources[src];
  try {
    const loaded = await loadBuffer(src, previous);
    if (loaded.cached) {
      reused++;
      previous.variants.forEach((w) => keep.add(`${key}-${w}.webp`));
      continue;
    }
    const image = sharp(loaded.buffer, { failOn: 'none' });
    const meta = await image.metadata();
    if (!meta.width || !meta.height)
      throw new Error(`无法读取图片尺寸：${src}`);
    const widths = WIDTHS.filter((w) => w <= meta.width);
    if (!widths.length) {
      console.log(`[covers] 跳过过小的封面：${src} (${meta.width}px)`);
      continue;
    }
    for (const width of widths) {
      const target = path.join(outDir, `${key}-${width}.webp`);
      await sharp(loaded.buffer, { failOn: 'none' })
        .resize({ width, withoutEnlargement: true })
        .webp({ quality: QUALITY, effort: 4 })
        .toFile(target);
      keep.add(`${key}-${width}.webp`);
      variantsCreated++;
    }
    manifest.sources[src] = {
      hash: key,
      width: meta.width,
      height: meta.height,
      variants: widths,
      ...(loaded.localMtime ? { localMtime: loaded.localMtime } : {}),
    };
    created++;
  } catch (error) {
    failed++;
    console.warn(`[covers] ${src} 处理失败：${error.message}`);
    // 保留上一次成功的变体，保证离线构建仍能使用。
    if (previous?.variants?.length) {
      const intact = previous.variants.every((w) =>
        fs.existsSync(path.join(outDir, `${previous.hash}-${w}.webp`)),
      );
      if (intact) {
        previous.variants.forEach((w) => keep.add(`${previous.hash}-${w}.webp`));
        manifest.sources[src] = previous;
      } else {
        delete manifest.sources[src];
      }
    }
  }
}

// 清理不再被引用的旧变体与清单条目。
for (const name of fs.readdirSync(outDir)) {
  if (!name.endsWith('.webp') || keep.has(name)) continue;
  fs.unlinkSync(path.join(outDir, name));
}
for (const [src, entry] of Object.entries(manifest.sources)) {
  const intact =
    entry?.variants?.length &&
    entry.variants.every((w) => keep.has(`${entry.hash}-${w}.webp`));
  if (!sources.has(src) || !intact) delete manifest.sources[src];
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

console.log(
  `[covers] 来源 ${sources.size}：处理 ${created}，复用 ${reused}，失败 ${failed}，写入变体 ${variantsCreated}`,
);
