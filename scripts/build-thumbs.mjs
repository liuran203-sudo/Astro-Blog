import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const ROOT = process.cwd();
const CACHE_DIR = path.join(ROOT, 'public', 'img', 'cache');
const MANIFEST = path.join(ROOT, 'src', 'data', 'image-thumbs.json');
const WIDTHS = [480, 960, 1440];
const SOURCE = /cover:\s*['"]?(https:\/\/img\.liuranblog\.top\/[^\s'")]+)/g;

async function collectSources() {
  const files = [
    path.join(ROOT, 'site.config.ts'),
    ...(await readdir(path.join(ROOT, 'src', 'content', 'posts')))
      .filter((name) => name.endsWith('.md') || name.endsWith('.mdx'))
      .map((name) => path.join(ROOT, 'src', 'content', 'posts', name)),
    ...(await readdir(path.join(ROOT, 'src', 'content', 'pages')))
      .filter((name) => name.endsWith('.md') || name.endsWith('.mdx'))
      .map((name) => path.join(ROOT, 'src', 'content', 'pages', name)),
  ];

  const urls = new Set();
  for (const file of files) {
    const text = await readFile(file, 'utf8');
    for (const match of text.matchAll(SOURCE)) urls.add(match[1]);
  }
  return [...urls].sort();
}

async function existingManifest() {
  try {
    return JSON.parse(await readFile(MANIFEST, 'utf8'));
  } catch {
    return {};
  }
}

async function main() {
  const sources = await collectSources();
  const manifest = await existingManifest();
  await mkdir(CACHE_DIR, { recursive: true });

  for (const src of sources) {
    const hash = createHash('sha1').update(src).digest('hex').slice(0, 12);
    const variants = manifest[src] ?? {};
    const missing = WIDTHS.filter((width) => !variants[String(width)]);
    if (!missing.length) continue;

    process.stdout.write(`thumbnail: ${src}\n`);
    let buffer;
    try {
      const response = await fetch(src, { signal: AbortSignal.timeout(30000) });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      buffer = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      console.warn(`  skipped: ${error.message}`);
      manifest[src] = variants;
      continue;
    }

    for (const width of missing) {
      const file = `${hash}-${width}.webp`;
      const target = path.join(CACHE_DIR, file);
      try {
        await sharp(buffer)
          .rotate()
          .resize({ width, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 78, effort: 5 })
          .toFile(target);
        variants[String(width)] = `/img/cache/${file}`;
        console.log(`  ${width}w -> ${file}`);
      } catch (error) {
        console.warn(`  ${width}w failed: ${error.message}`);
      }
    }
    manifest[src] = variants;
  }

  const sorted = Object.fromEntries(
    Object.keys(manifest)
      .sort()
      .map((key) => [key, manifest[key]]),
  );
  await writeFile(MANIFEST, `${JSON.stringify(sorted, null, 2)}\n`);
  console.log(`manifest: ${Object.keys(sorted).length} source(s)`);
}

await main();
