#!/usr/bin/env node
// 构建期生成分享卡片：1200×630，标题 + 系列 + 日期 + 站点名。
// 产物写到 public/og/<slug>.jpg，Base.astro 里按 post 路径取同名文件。
// 找不到中文字体时直接跳过，不影响构建。

import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const root = path.resolve(import.meta.dirname, '..');
const postsDir = path.join(root, 'src/content/posts');
const outDir = path.join(root, 'public/og');

const SITE = '流然博客';
const DOMAIN = 'astro.liuranblog.top';
const TZ = 'Asia/Shanghai';

const FONT_CANDIDATES = [
  'C:/Windows/Fonts/msyh.ttc',
  'C:/Windows/Fonts/msyh.ttf',
  'C:/Windows/Fonts/msyhbd.ttc',
  '/System/Library/Fonts/PingFang.ttc',
  '/System/Library/Fonts/STHeiti Medium.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/opentype/noto/NotoSansCJKsc-Regular.otf',
  '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/google-noto-cjk/NotoSansCJK-Regular.ttc',
];

const hasFont = FONT_CANDIDATES.some((file) => {
  try {
    return fs.existsSync(file);
  } catch {
    return false;
  }
});

if (!hasFont) {
  console.warn(
    '[og] 未找到中文字体，跳过分享卡片生成（CI 请安装 fonts-noto-cjk）',
  );
  process.exit(0);
}

/* ---------- frontmatter ---------- */

const unquote = (value) => {
  const text = value.trim();
  if (
    (text.startsWith('"') && text.endsWith('"')) ||
    (text.startsWith("'") && text.endsWith("'"))
  ) {
    return text.slice(1, -1);
  }
  return text;
};

const parseValue = (raw) => {
  const value = raw.trim();
  if (!value) return '';
  if (value.startsWith('[') && value.endsWith(']')) {
    return value
      .slice(1, -1)
      .split(',')
      .map((item) => unquote(item))
      .filter(Boolean);
  }
  return unquote(value);
};

const parseFrontmatter = (text) => {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!match) return {};
  const data = {};
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line.trim());
    if (kv) data[kv[1]] = parseValue(kv[2]);
  }
  return data;
};

/* 和 src/lib/content/index.ts 的 autoPostSlug 保持一致：url > slug > 文件名哈希 */
const autoPostSlug = (id) => {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return String(((hash >>> 0) % 90000000) + 10000000);
};

const postSlug = (id, data) => {
  if (data.url) {
    const segment = data.url.split('/').filter(Boolean).pop();
    if (segment) return segment;
  }
  return data.slug || autoPostSlug(id);
};

/* ---------- 文案排版 ---------- */

const escapeXml = (text) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const isWide = (ch) => /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/.test(ch);

const charWidth = (ch, size) => {
  if (isWide(ch)) return size;
  if (ch === ' ') return size * 0.3;
  if (/[A-Z]/.test(ch)) return size * 0.66;
  if (/[a-z]/.test(ch)) return size * 0.52;
  if (/[0-9]/.test(ch)) return size * 0.56;
  return size * 0.46;
};

const FONT_FAMILY =
  "'Microsoft YaHei', 'PingFang SC', 'Noto Sans CJK SC', 'Noto Sans SC', 'Source Han Sans SC', Arial, sans-serif";

const wrapTitle = (text, size, maxWidth) => {
  const tokens = text.match(/[A-Za-z0-9][A-Za-z0-9._\-+/#]*|\s+|[\s\S]/g) ?? [];
  const lines = [];
  let line = '';
  let width = 0;
  for (const token of tokens) {
    const tokenWidth = [...token].reduce(
      (sum, ch) => sum + charWidth(ch, size),
      0,
    );
    if (width + tokenWidth > maxWidth && line.trim()) {
      lines.push(line.trimEnd());
      line = token.trimStart();
      width = [...line].reduce((sum, ch) => sum + charWidth(ch, size), 0);
      continue;
    }
    if (tokenWidth > maxWidth) {
      for (const ch of token) {
        const w = charWidth(ch, size);
        if (width + w > maxWidth && line.trim()) {
          lines.push(line.trimEnd());
          line = '';
          width = 0;
        }
        line += ch;
        width += w;
      }
      continue;
    }
    line += token;
    width += tokenWidth;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines;
};

const layoutTitle = (text) => {
  const maxWidth = 1010;
  const bandHeight = 238;
  for (const size of [76, 68, 62, 56, 50, 45]) {
    const lines = wrapTitle(text, size, maxWidth);
    const lineHeight = Math.round(size * 1.32);
    if (lines.length <= 3 && lines.length * lineHeight <= bandHeight) {
      return { size, lines };
    }
  }
  const size = 45;
  const lines = wrapTitle(text, size, maxWidth).slice(0, 3);
  lines[2] = `${lines[2].slice(0, -1)}…`;
  return { size, lines };
};

const formatDate = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(+date)) return '';
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
  return parts.replaceAll('-', '.');
};

/* ---------- 卡片 ---------- */

const buildSvg = ({ title, label, date }) => {
  const { size, lines } = layoutTitle(title);
  const lineHeight = Math.round(size * 1.32);
  const blockHeight = lines.length * lineHeight;
  const titleTop = Math.round(262 + (238 - blockHeight) / 2 + lineHeight * 0.78);
  const titleSvg = lines
    .map(
      (line, index) =>
        `<text x="84" y="${titleTop + index * lineHeight}" font-size="${size}" font-weight="700" fill="#f6f1e7">${escapeXml(line)}</text>`,
    )
    .join('');

  const chipText = label.length > 22 ? `${label.slice(0, 21)}…` : label;
  const chipWidth = Math.min(
    560,
    [...chipText].reduce((sum, ch) => sum + charWidth(ch, 24), 0) + 56,
  );

  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" font-family="${FONT_FAMILY}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#16120d"/>
      <stop offset="0.55" stop-color="#0f1012"/>
      <stop offset="1" stop-color="#0a0b0d"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.85" cy="0.05" r="0.75">
      <stop offset="0" stop-color="#c98d4e" stop-opacity="0.30"/>
      <stop offset="0.6" stop-color="#c98d4e" stop-opacity="0.07"/>
      <stop offset="1" stop-color="#c98d4e" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="bar" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#e0ad6e"/>
      <stop offset="1" stop-color="#8a5c2f"/>
    </linearGradient>
  </defs>

  <rect width="1200" height="630" fill="url(#bg)"/>
  <rect width="1200" height="630" fill="url(#glow)"/>

  <g stroke="#ffffff" stroke-opacity="0.035">
    ${Array.from({ length: 9 }, (_, i) => `<line x1="${i * 140}" y1="0" x2="${i * 140}" y2="630"/>`).join('\n    ')}
  </g>

  <rect x="84" y="96" width="6" height="58" rx="3" fill="url(#bar)"/>
  <text x="110" y="126" font-size="27" font-weight="600" fill="#efe6d6" letter-spacing="3">${escapeXml(SITE)}</text>
  <text x="110" y="153" font-size="15" fill="#8b8578" letter-spacing="4">${DOMAIN.toUpperCase()}</text>

  <rect x="84" y="200" width="${chipWidth}" height="46" rx="23" fill="#c98d4e" fill-opacity="0.13" stroke="#c98d4e" stroke-opacity="0.45"/>
  <text x="${84 + 28}" y="230" font-size="24" fill="#dcaa72">${escapeXml(chipText)}</text>

  ${titleSvg}

  <line x1="84" y1="512" x2="1116" y2="512" stroke="#ffffff" stroke-opacity="0.09"/>
  <text x="84" y="559" font-size="22" fill="#9a9488">${escapeXml(date)}</text>
  <text x="1116" y="559" font-size="22" fill="#9a9488" text-anchor="end">${escapeXml(DOMAIN)}</text>
</svg>`;
};

/* ---------- 主流程 ---------- */

const files = fs
  .readdirSync(postsDir)
  .filter((name) => /\.mdx?$/i.test(name))
  .map((name) => path.join(postsDir, name));

fs.mkdirSync(outDir, { recursive: true });

let created = 0;
let skipped = 0;
let failed = 0;
const keep = new Set();

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const data = parseFrontmatter(source);
  if (!data.title || data.draft === 'true') {
    skipped++;
    continue;
  }
  const id = path.basename(file).replace(/\.mdx?$/i, '');
  const slug = postSlug(id, data);
  const target = path.join(outDir, `${slug}.jpg`);
  keep.add(`${slug}.jpg`);

  // 未来日期的文章按站点规则不上线，卡片也不生成，避免提前泄露标题。
  const publishAt = data.date ? new Date(data.date) : null;
  if (publishAt && !Number.isNaN(+publishAt) && +publishAt > Date.now()) {
    if (fs.existsSync(target)) fs.unlinkSync(target);
    skipped++;
    continue;
  }

  if (
    fs.existsSync(target) &&
    fs.statSync(target).mtimeMs > fs.statSync(file).mtimeMs
  ) {
    skipped++;
    continue;
  }

  const label =
    (Array.isArray(data.series) && data.series[0]) ||
    (Array.isArray(data.categories) && data.categories[0]) ||
    '文章';

  const svg = buildSvg({
    title: String(data.title).trim(),
    label: String(label).trim(),
    date: formatDate(data.date),
  });

  try {
    const buffer = await sharp(Buffer.from(svg))
      .jpeg({ quality: 88, chromaSubsampling: '4:4:4', mozjpeg: true })
      .toBuffer();
    fs.writeFileSync(target, buffer);
    created++;
  } catch (error) {
    console.error(`[og] ${id} 生成失败：${error.message}`);
    failed++;
  }
}

// 清掉没有对应文章的旧卡片
for (const name of fs.readdirSync(outDir)) {
  if (!name.endsWith('.jpg') || keep.has(name)) continue;
  fs.unlinkSync(path.join(outDir, name));
}

console.log(`[og] 生成 ${created} 张，跳过 ${skipped} 张，失败 ${failed} 张`);