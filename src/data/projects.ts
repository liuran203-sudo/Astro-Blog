import type { IconName } from '@/lib/icons';

export interface Project {
  name: string;
  en: string;
  description: string;
  status: '运行中' | '进行中' | '迭代中' | '企划中' | '实验中';
  year: string;
  tags: string[];
  icon: IconName;
  accent: string;
  link?: string;
}

export const projects: Project[] = [
  {
    name: '流然博客',
    en: 'Liuran Blog',
    description:
      '从 Hexo 迁到 Astro + Solitude 的个人站点，用来放文章、书单、相册和那些折腾过程。',
    status: '运行中',
    year: '2023 — 现在',
    tags: ['Astro', 'Solitude', 'Cloudflare'],
    icon: 'lucide:globe-2',
    accent: '#425aef',
    link: 'https://astro.liuranblog.top/',
  },
  {
    name: '磐石之旅',
    en: 'StoneAdventure-JE',
    description:
      '面向 Minecraft Java 版的长期模组企划，包含深渊侵蚀、珠子系统、纹章与自定义地形等内容。',
    status: '进行中',
    year: '2025 — 现在',
    tags: ['NeoForge', '1.21.1', 'Minecraft'],
    icon: 'lucide:pickaxe',
    accent: '#4c9e45',
    link: 'https://www.ctnstudios.top/wiki/works/mods/stone-adventure/',
  },
  {
    name: '自然之行',
    en: 'Journey in Nature',
    description:
      '以自然生态与山海经异兽为灵感的独立企划，尝试把地形生成、生态群系和叙事放进同一个世界。',
    status: '企划中',
    year: '2026 —',
    tags: ['Worldgen', '山海经', 'Concept'],
    icon: 'lucide:trees',
    accent: '#2f8f6b',
  },
];

export default projects;
