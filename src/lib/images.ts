import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { config } from '@/lib/site';

/**
 * 封面响应式变体。
 *
 * 原图仍由外部图床提供，`src` 保持原图做兜底；构建期
 * `scripts/responsive-covers.mjs` 会把文章封面、首页推荐封面等下载并压缩成
 * `public/covers/<hash>-<width>.webp`（已加入 .gitignore），存在对应宽度时
 * 自动拼出 srcset。变体缺失（例如离线构建且无缓存）时退回单张原图。
 */
const WIDTHS = [320, 480, 768, 960, 1440];
const coversDir = resolve(process.cwd(), 'public/covers');
const base = config.base.endsWith('/') ? config.base : `${config.base}/`;

const variantKey = (src: string) =>
  createHash('sha1').update(src).digest('hex').slice(0, 10);

export function responsiveImage(
  src: string | undefined,
  widths: number[] = WIDTHS,
) {
  if (!src) return { src, srcset: undefined };
  const key = variantKey(src);
  const available = WIDTHS.filter((width) => widths.includes(width)).filter(
    (width) => existsSync(resolve(coversDir, `${key}-${width}.webp`)),
  );
  if (!available.length) return { src, srcset: undefined };
  const srcset = available
    .map((width) => `${base}covers/${key}-${width}.webp ${width}w`)
    .join(', ');
  return { src, srcset };
}

const dimensionCache = new Map<string, { width: number; height: number } | null>();

/**
 * 读取 `public/` 下本地图片的原始尺寸（构建期，用于给 `<img>` 补 width/height，
 * 让瀑布流在图片加载前就拿到正确的宽高比，避免布局抖动）。远程图片返回 undefined。
 */
export async function imageDimensions(
  src: string | undefined,
): Promise<{ width: number; height: number } | undefined> {
  if (!src || /^(?:[a-z][a-z\d+.-]*:)?\/\//i.test(src)) return undefined;
  const clean = src.split(/[?#]/)[0];
  const cached = dimensionCache.get(clean);
  if (cached !== undefined) return cached ?? undefined;
  const file = clean.startsWith('/')
    ? resolve(process.cwd(), 'public', `.${clean}`)
    : resolve(process.cwd(), 'public', clean);
  if (!existsSync(file)) {
    dimensionCache.set(clean, null);
    return undefined;
  }
  try {
    const { width, height } = await sharp(file).metadata();
    if (!width || !height) {
      dimensionCache.set(clean, null);
      return undefined;
    }
    const size = { width, height };
    dimensionCache.set(clean, size);
    return size;
  } catch {
    dimensionCache.set(clean, null);
    return undefined;
  }
}
