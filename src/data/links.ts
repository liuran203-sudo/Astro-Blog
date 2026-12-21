import type { LinksData } from '@/types/page-data';

const links: LinksData = {
  banner_suffix: '/img/brand/solitude-banner.webp',
  links: [
    {
      class_name: '框架',
      class_desc: '建站框架与主题',
      type: 'card',
      link_list: [
        {
          name: 'Astro',
          link: 'https://astro.build/',
          avatar: '/img/brand/astro.svg',
          topimg: '/img/brand/astro.svg',
          descr: '现代静态站点框架，内容优先、默认零 JS',
        },
        {
          name: 'Solitude',
          link: 'https://solitude.js.org/',
          avatar: '/img/brand/solitude.svg',
          topimg: '/img/brand/solitude-banner.webp',
          descr: 'Astro 主题，快速、优雅、功能丰富',
        },
      ],
    },
    {
      class_name: '推荐网站',
      class_desc: '值得一看的站点',
      type: 'card',
      link_list: [
        {
          name: '安知鱼',
          link: 'https://blog.anheyu.com/',
          avatar:
            'https://npm.elemecdn.com/anzhiyu-blog-static@1.0.4/img/avatar.jpg',
          topimg:
            'https://npm.elemecdn.com/anzhiyu-theme-static@1.1.6/img/blog.anheyu.com.jpg',
          descr: '生活明朗，万物可爱',
          color: 'vip',
          tag: '技术',
        },
        {
          name: '星屹工作室',
          link: 'https://www.ctnstudios.top/',
          avatar: 'https://img.liuranblog.top/file/1796449300700_ctn_logo.png',
          topimg: 'https://img.liuranblog.top/file/1796449078228_ctn.png',
          descr: '群「星」闪耀 始终如「屹」',
        },
        {
          name: '张洪 Heo',
          link: 'https://blog.zhheo.com/',
          avatar: 'https://p.adil.com.cn/uPic/hNbKXA.jpg',
          topimg: 'https://p.adil.com.cn/uPic/hNbKXA.jpg',
          descr: '产品设计师，独立开发者，设计和科技分享',
        },
      ],
    },
    {
      class_name: '友情链接',
      class_desc: '友情互助',
      type: 'card',
      link_list: [
        {
          name: '星屹工作室',
          link: 'https://www.ctnstudios.top/',
          avatar: 'https://img.liuranblog.top/file/1796449300700_ctn_logo.png',
          topimg: 'https://img.liuranblog.top/file/1796449300700_ctn_logo.png',
          descr: '群「星」闪耀 始终如「屹」',
          color: 'vip',
          tag: '推荐',
        },
        {
          name: '苦力怕论坛',
          link: 'https://www.klpbbs.com/',
          avatar: 'https://img.liuranblog.top/file/1796450664300_klpbbs.png',
          topimg: 'https://img.liuranblog.top/file/1796450664300_klpbbs.png',
          descr: '苦力怕论坛',
          color: 'vip',
          tag: '论坛',
        },
        {
          name: 'NewBee',
          link: 'https://yesnewbeebar.github.io/newbee-personal-website/',
          avatar:
            'https://yesnewbeebar.github.io/newbee-personal-website/avatar.jpg',
          topimg:
            'https://yesnewbeebar.github.io/newbee-personal-website/avatar.jpg',
          descr: '新世纪AI驾驶员，钱包空空的AI的主人',
        },
      ],
    },
  ],
};

export default links;
