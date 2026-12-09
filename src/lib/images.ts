/**
 * 封面统一使用图床原图。
 *
 * 不在本地生成缩略图：文章和封面增多后，本地缓存会不断膨胀，
 * 而且每换一张封面都要重新跑一遍生成脚本。等以后迁到支持
 * 图片处理的图床，再在那一层做缩放和格式转换。
 */
export function responsiveImage(
  src: string | undefined,
  _widths?: number[],
) {
  return { src, srcset: undefined };
}
