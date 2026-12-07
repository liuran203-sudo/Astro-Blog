import manifest from '@/data/image-thumbs.json';

type VariantMap = Record<string, string>;
const thumbs = manifest as Record<string, VariantMap>;

export function responsiveImage(
  src: string | undefined,
  widths: number[] = [480, 960, 1440],
) {
  if (!src) return { src, srcset: undefined };
  const variants = thumbs[src];
  if (!variants) return { src, srcset: undefined };

  const available = widths
    .map((width) => [width, variants[String(width)]] as const)
    .filter((entry): entry is readonly [number, string] => Boolean(entry[1]));
  if (!available.length) return { src, srcset: undefined };

  const fallback = available[available.length - 1][1];
  return {
    src: fallback,
    srcset: available.map(([width, path]) => `${path} ${width}w`).join(', '),
  };
}
