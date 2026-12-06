import type { BrevityData } from '@/types/page-data';

const brevity: BrevityData = {
  title: '即刻短文',
  header: {
    description: '咸鱼的日常生活。随时随地，分享生活',
    cover: 'https://img.liuranblog.top/file/1789224950044_1.jpg',
    button: {
      text: '关于我',
      link: '/about/',
    },
  },
  items: [
    {
      date: '2026-09-25',
      content: '中秋安康！',
    },
    {
      date: '2026-09-12',
      content: '写 CPU 的代码写破防了',
    },
  ],
};

export default brevity;
