import type { AboutData } from '@/types/about';

const about: AboutData = {
  title: '流然',
  sections: [
    {
      type: 'intro',
      greeting: '你好，我是',
      name_prefix: '',
      name: '流然',
      description: '一名学生、独立开发者',
      pursuit: {
        label: '追求',
        lines: ['源于热爱而去', '感受生活'],
        rotating_words: ['学习', '生活', '程序', '体验'],
      },
    },
    {
      type: 'skills_career',
      skills: {
        label: '技能',
        title: '开启创造力',
        items: [
          { name: 'Java', image: '/img/skills/java.jpg', color: '#fff' },
          { name: 'Docker', image: '/img/skills/docker.png', color: '#57b6e6' },
          { name: 'Photoshop', image: '/img/skills/photoshop.png', color: '#4082c3' },
          { name: 'Node', image: '/img/skills/node.svg', color: '#333' },
          { name: 'Webpack', image: '/img/skills/webpack.png', color: '#2e3a41' },
          { name: 'Pinia', image: '/img/skills/pinia.svg', color: '#fff' },
          { name: 'Python', image: '/img/skills/python.png', color: '#fff' },
          { name: 'Vite', image: '/img/skills/vite.svg', color: '#937df7' },
          { name: 'Flutter', image: '/img/skills/flutter.png', color: '#4499e4' },
          { name: 'Vue', image: '/img/skills/vue.png', color: '#b8f0ae' },
          { name: 'CSS3', image: '/img/skills/css3.png', color: '#2c51db' },
          { name: 'JS', image: '/img/skills/js.png', color: '#f7cb4f' },
          { name: 'HTML', image: '/img/skills/html.png', color: '#e9572b' },
          { name: 'Git', image: '/img/skills/git.webp', color: '#df5b40' },
          { name: 'Minecraft', icon: 'lucide:pickaxe', color: '#323232' },
          { name: 'Apifox', image: '/img/skills/apifox.png', color: '#e65164' },
        ],
      },
      career: {
        label: '经历',
        title: '正在书写',
        summary: [
          { name: '学生', color: '#425aef' },
          { name: '独立开发者', color: '#4c9e45' },
          { name: 'Minecraft Mod 开发', color: '#e6a23c' },
        ],
        timeline: {
          start: 2023,
          end: 2026,
          start_label: '2023',
          end_label: '2026',
          track_label: '成长轨迹',
          events: [
            {
              label: '开始写博客',
              from: 2023,
              to: 2024,
              period: '2023 — 2024',
              color: '#425aef',
            },
            {
              label: '独立开发',
              from: 2024,
              to: 2025,
              period: '2024 — 2025',
              color: '#4c9e45',
            },
            {
              label: '星屹工作室',
              from: 2025,
              to: 2026,
              period: '2025 — 2026',
              color: '#e6a23c',
            },
            {
              label: 'StoneAdventure-JE',
              from: 2026,
              period: '2026 —',
              color: '#8b5cf6',
            },
          ],
        },
      },
    },
    {
      type: 'personality_photo',
      personality: {
        label: '性格',
        title: '活动家',
        type: 'ENFP-T',
        color: '#357ef5',
        image: '/img/about/personality-enfp.png',
        image_alt: 'ENFP-T',
        link: {
          text: '16personalities',
          url: 'https://www.16personalities.com/ch/enfp-人格',
          external: true,
        },
      },
      photo: {
        image: '/img/about/myphoto.webp',
        alt: '流然的照片',
        badge: '/img/logo.webp',
      },
    },
    {
      type: 'values',
      motto: {
        label: '座右铭',
        prefix: '天行有常，',
        content: '人心无住。',
      },
      expertise: {
        label: '现状',
        prefix: '星屹工作室成员',
        specialist: '',
        content: '参与 StoneCraft-JE 的维护与 StoneAdventure-JE 的开发',
        level: '',
      },
    },
    {
      type: 'interests',
      items: [
        {
          variant: 'game',
          label: '爱好游戏',
          title: 'Minecraft',
          subtitle: 'UID: Liuran2024',
          background: '/img/about/game.webp',
          color: '#4c9e45',
          mode: {
            name: 'Minecraft',
            image: '/img/skills/minecraft.svg',
            tooltip: 'Minecraft',
          },
          right_text: '保持热爱',
          right_tip: '在方块世界里继续折腾',
        },
        {
          variant: 'media',
          label: '爱好小说',
          title_lines: ['遮天 · 雪中', '诡秘之主'],
          subtitle: '最近在追的书',
          background: '/img/books/book-08.webp',
          color: '#425aef',
          right_text: '20 本',
          right_tip: '书单持续更新',
          button: {
            text: '查看书单',
            url: '/zbook/',
            icon: 'lucide:book-open',
          },
        },
      ],
    },
    {
      type: 'stats_profile',
      statistics: {
        label: '站点数据',
        title: '持续记录',
        metrics: [
          { label: '文章', field: 'posts', fallback: '6' },
          { label: '分类', field: 'categories', fallback: '4' },
          { label: '标签', field: 'tags', fallback: '10' },
        ],
        button: {
          url: '/archives/',
          text: '浏览文章',
        },
      },
      location: {
        label: '坐标',
        title: '中国，郑州',
        map_light: '/img/map/map_light.webp',
        map_dark: '/img/map/map_dark.webp',
      },
      profile: {
        label: '档案',
        title: '关于我',
        items: [
          { icon: 'lucide:cake', label: '生日', value: '2010' },
          { icon: 'lucide:school', label: '学校', value: '郑州一中' },
          { icon: 'lucide:book-marked', label: '年级', value: '高二' },
          { icon: 'lucide:badge-check', label: '身份', value: '学生 / 独立开发者' },
        ],
      },
    },
    {
      type: 'story',
      label: '关于本站',
      title: '为什么是流然博客？',
      content: `
从 2023 年开始折腾博客，写过 Hexo，也换过不少主题。每一次重建，都是把散落在各处的想法重新收拢起来的过程。

现在这里使用 **Astro + Solitude**，页面更轻，打开更快。内容还是那些内容：学习记录、生活碎片、一些不太成熟的技术折腾，以及 Minecraft 模组开发里的踩坑笔记。

如果你也在做类似的事情，欢迎通过友链或邮箱找我聊聊。
`,
    },
  ],
};

export default about;
