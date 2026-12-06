export interface LogEntry {
  date: string;
  title: string;
  tag: string;
  summary?: string;
  items: string[];
}

const logs: LogEntry[] = [
  {
    date: '2026-12-06',
    title: '更换博客框架',
    tag: '建站',
    summary:
      '从 Hexo + AnZhiYu 迁到 Astro + Solitude，顺手把内容、图片和部署重新理了一遍。',
    items: [
      '更换博客框架：Hexo + AnZhiYu → Astro + Solitude。',
      '迁移文章、关于、友链、装备、短文、相册、CPU 等页面内容，补齐文章封面图床地址。',
      '恢复 CPU 手机/电脑卡片布局，重做日志时间线和书单分类、平台筛选。',
      '适配 Cloudflare Workers 静态资源部署，站点重新上线。',
    ],
  },
  {
    date: '2026-09-25',
    title: '解决问题',
    tag: '维护',
    items: [
      '开放 CPU 页内的手机 SoC 部分，并完成高通骁龙处理器的内容。',
      '电脑 CPU 部分和手机页暂未解决，请勿点击。',
    ],
  },
  {
    date: '2026-09-19',
    title: '添加新页面',
    tag: '页面',
    items: ['新增隐私政策、Cookies、版权协议三个页面。', '更新日志页样式。'],
  },
  {
    date: '2026-09-06',
    title: '博客功能迭代',
    tag: '功能',
    items: [
      '新增日志页。',
      '开启 Font Awesome 图标配置。',
      '新增「数码」标签，下有 CPU、手机和电脑三个页面（待启用）。',
    ],
  },
  {
    date: '2026-09-03',
    title: '博客功能迭代',
    tag: '功能',
    items: [
      '新增小说书单页面，按小说平台分组展示书籍卡片。',
      '修复相册页面 yml 缺失导致 Hexo 构建崩溃问题。',
      '调整侧边栏各项配置，注释整理配置说明。',
    ],
  },
  {
    date: '2026-09-01',
    title: '页面与配置优化',
    tag: '配置',
    items: [
      '整理主题 yml 配置，补充大量注释。',
      '调试相册集各项参数，优化图片懒加载。',
      '完善 zbook 书单 yml 字段：author、status、subgenre。',
    ],
  },
  {
    date: '2026-08-30',
    title: '第七次正式建站完成',
    tag: '建站',
    items: [
      'Hexo + AnZhiYu 主题部署完成。',
      '绑定 liuranblog.top 域名。',
      '完成关于本人、装备、相册、友链、闲言碎语等基础页面。',
    ],
  },
];

export default logs;
