import { defineSolitudeConfig } from './src/config';

export default defineSolitudeConfig({
  site: 'https://astro.liuranblog.top',
  title: '流然博客',
  description: '天行有常，人心无住',
  locale: 'zh-CN',
  timeZone: 'Asia/Shanghai',
  hasCJKLanguage: true,
  author: {
    name: 'Liuran',
    email: 'liuran203@gmail.com',
  },
  pagination: 10,

  menus: [
    {
      name: '文章',
      icon: 'lucide:library',
      children: [
        { name: '归档', url: '/archives/', icon: 'lucide:archive' },
        { name: '分类', url: '/categories/', icon: 'lucide:folder-tree' },
        { name: '标签', url: '/tags/', icon: 'lucide:tags' },
        { name: '系列', url: '/series/', icon: 'lucide:layers' },
        { name: '小说', url: '/novels/', icon: 'lucide:feather' },
      ],
    },
    { name: '友链', url: '/links/', icon: 'lucide:users-round' },
    {
      name: '我的',
      icon: 'lucide:user',
      children: [
        { name: '书单', url: '/zbook/', icon: 'lucide:book-open' },
        { name: '作品', url: '/projects/', icon: 'lucide:boxes' },
        { name: '日志', url: '/update/', icon: 'lucide:notebook-pen' },
        { name: '相册集', url: '/album/', icon: 'lucide:images' },
      ],
    },
    {
      name: '数码',
      icon: 'lucide:cpu',
      children: [
        { name: 'CPU', url: '/cpu/', icon: 'lucide:cpu' },
        { name: '手机', url: '/cpu/mc/', icon: 'lucide:smartphone' },
      ],
    },
    {
      name: '关于',
      icon: 'lucide:compass',
      children: [
        { name: '关于本人', url: '/about/', icon: 'lucide:user-round' },
        { name: '闲言碎语', url: '/brevity/', icon: 'lucide:message-circle' },
        { name: '我的装备', url: '/equipment/', icon: 'lucide:monitor' },
        { name: '随便逛逛', action: 'randomPost', icon: 'lucide:shuffle' },
      ],
    },
  ],

  theme: {
    site: {
      name: {
        class: 'text',
        custom: '流然博客',
      },
      icon: '/img/logo.webp',
    },

    nav: {
      right: {
        random: true,
        custom: [],
      },
    },

    hometop: {
      enable: true,
      banner: {
        title: '流然博客',
        desc: '天行有常，人心无住',
        icon: {},
      },
      recommendList: [
        {
          color: '#4c9e45',
          title: 'Minecraft Mod 开发：彩色盔甲 HUD',
          description: '给盔甲加一层会呼吸的颜色',
          url: '/p/63418145/',
          cover: 'https://img.liuranblog.top/file/post_4.png',
          label: 'Minecraft',
          enable: true,
        },
        {
          color: '#425aef',
          title: '从零搭建 Hexo 博客并部署到 GitHub',
          description: '记录第一次把想法放到互联网上',
          url: '/p/69726506/',
          cover: 'https://img.liuranblog.top/file/post_1.png',
          label: 'Hexo',
          enable: true,
        },
        {
          color: '#e6a23c',
          title: '让你的 Hexo 博客穿上 Anzhiyu 主题',
          description: '一次主题配置的折腾记录',
          url: '/p/32887984/',
          cover: 'https://img.liuranblog.top/file/post_2.png',
          label: '主题',
          enable: true,
        },
        {
          color: '#d45757',
          title: '中秋安康',
          description: '愿人长久，千里共婵娟',
          url: '/p/99083199/',
          cover: 'https://img.liuranblog.top/file/sp_post_1.png',
          label: '随笔',
          enable: true,
        },
      ],
    },

    aside: {
      position: 1,
      home: {
        noSticky: 'about',
        Sticky: 'newest_comment,allInfo',
      },
      post: {
        noSticky: 'about',
        Sticky: 'newest_comment,newestPost,allInfo',
      },
      page: {
        noSticky: 'about',
        Sticky: 'newest_comment,newestPost,allInfo',
      },
      my_card: {
        cover: '/img/about/game.webp',
        author: {
          img: '/img/avatar.webp',
          emoji: null,
          sticker: null,
        },
        description: '这有关于产品、设计、开发相关的问题和看法，还有文章翻译和分享。',
        content: '相信你可以在这里找到对你有用的知识和教程。',
        state: {
          morning: '早上好',
          noon: '中午好',
          afternoon: '下午好',
          night: '晚上好',
          goodnight: '晚安',
        },
        witty_words: [
          '天行有常，人心无住',
          '保持热爱，奔赴山海',
          '星屹工作室成员',
          'Minecraft Mod 开发者',
        ],
        information: [
          {
            name: 'GitHub',
            url: 'https://github.com/liuran203-sudo',
            icon: 'simple-icons:github',
          },
          {
            name: 'Bilibili',
            url: 'https://space.bilibili.com/3546920256256031',
            icon: 'simple-icons:bilibili',
          },
          {
            name: '邮箱',
            url: 'mailto:liuran203@gmail.com',
            icon: 'lucide:mail',
          },
        ],
      },
      toc: {
        post: true,
        page: true,
        vague: true,
      },
      tags: {
        enable: true,
        limit: 20,
        highlight_list: ['Minecraft', 'Hexo', 'Astro', '模组开发'],
      },
      siteinfo: {
        postcount: true,
        wordcount: true,
        updatetime: true,
        runtimeenable: true,
        runtime: '2023-04-01 00:00:00',
      },
    },

    page: {
      error: true,
      tags: true,
      categories: true,
      archives: 0,
      links: {
        async_threshold: 200,
      },
      default: {
        cover: ['/img/default_cover.jpg'],
      },
    },

    post: {
      default: {
        cover: ['/img/default_cover.jpg'],
        locate: '河南',
        copyright: {
          enable: true,
          author: '/img/avatar.webp',
          author_background: '',
          license: 'CC BY-NC-SA 4.0',
          licenurl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/',
        },
      },
      meta: {
        date: true,
        updated: true,
        locate: true,
        wordcount: true,
        readtime: true,
        pv: false,
        comment: true,
      },
      award: {
        enable: false,
        list: [],
      },
      share: {
        enable: true,
        list: ['wechat', 'weibo', 'qq', 'link'],
      },
      rss: '/index.xml',
      covercolor: {
        enable: true,
        mode: 'local',
        api: 'https://api.qjqq.cn/api/Imgcolor?img=',
        time: 43200000,
      },
    },

    theme_color: {
      dark: '#f2b94b',
      light: '#425aef',
      nav_hover_text: {
        dark: '#1b1c20',
        light: '#ffffff',
      },
    },

    display_mode: {
      type: 'auto',
    },

    font: {
      font_size: '16px',
      code_font_size: '15px',
      font_family:
        "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
      code_font_family:
        "Consolas, Menlo, 'PingFang SC', 'Microsoft YaHei', monospace",
    },

    index_post_list: {
      direction: 'column',
      column: 2,
      cover: 'both',
    },

    related_post: {
      enable: true,
      limit: 6,
      date_type: 'created',
    },

    expire: {
      enable: true,
      time: 365,
      position: 'top',
      text_prev: '本文最后更新于 ',
      text_next: ' 天前，其中的信息可能已经有所变化。',
    },

    right_menu: {
      enable: true,
      exclude: ['music'],
      commentBarrage: true,
      ctrlOriginalMenu: false,
      translate: true,
      music: true,
      limit: 50,
      author: '作者：',
      link: '链接：',
      source: '来源：流然博客',
      info: '',
      img_error: '图片无法下载',
      mode: {
        dark: '深色模式',
        light: '浅色模式',
      },
      barrage: {
        open: '显示评论弹幕',
        close: '隐藏评论弹幕',
      },
      custom_list: [],
    },

    copy: {
      enable: true,
      copyright: {
        enable: true,
        limit: 50,
      },
    },

    mermaid: true,
    chart: true,
    typeit: false,

    console: {
      enable: true,
      recentComment: {
        enable: true,
        storage: 0.2,
      },
      card: {
        tags: true,
        archive: 'month',
      },
    },

    translate: {
      enable: true,
      defaultEncoding: 2,
      translateDelay: 0,
    },

    rightside: {
      enable: true,
      hide: {
        enable: true,
        translate: true,
        mode: true,
        aside: true,
      },
    },

    footer: {
      randomlink: true,
      information: {
        author: '/img/avatar.webp',
        left: [
          {
            name: 'GitHub',
            url: 'https://github.com/liuran203-sudo',
            icon: 'simple-icons:github',
          },
          {
            name: 'Bilibili',
            url: 'https://space.bilibili.com/3546920256256031',
            icon: 'simple-icons:bilibili',
          },
        ],
        right: [
          {
            name: 'RSS',
            url: '/index.xml',
            icon: 'lucide:rss',
          },
          {
            name: '邮箱',
            url: 'mailto:liuran203@gmail.com',
            icon: 'lucide:mail',
          },
        ],
      },
      group: {
        服务: [{ name: '51la统计', url: 'https://v6.51.la/' }],
        工具: [
          { name: '天气', url: '/weather/' },
          { name: '日历', url: '/calendar/' },
          { name: '时间', url: '/time/' },
        ],
        站点: [{ name: '更新日志', url: '/update/' }],
        导航: [
          { name: '即刻短文', url: '/brevity/' },
          { name: '友链', url: '/links/' },
        ],
        协议: [
          { name: '隐私协议', url: '/privacy/' },
          { name: 'Cookies', url: '/cookies/' },
          { name: '版权协议', url: '/copyright/' },
        ],
      },
      links: [],
      beian: [
        {
          name: '豫ICP备2025825917号-1',
          url: 'https://beian.miit.gov.cn/',
        },
      ],
    },

    errorpage: {
      img: '/img/404.jpg',
      text: '请尝试站内搜索寻找文章',
      recommendList: true,
    },

    capsule: {
      enable: false,
      id: '8152976493',
      server: 'netease',
      type: 'playlist',
      volume: 0.8,
    },

    music: {
      enable: false,
      id: '8152976493',
      server: 'netease',
      type: 'playlist',
      volume: 0.8,
      mutex: true,
      order: 'list',
    },

    // 部署 meting-worker/ 后可换成自托管地址，避免公共接口失效：
    // 'https://liuranblog-meting.<子域>.workers.dev/?server=:server&type=:type&id=:id'
    meting_api:
      'https://api.qijieya.cn/meting/?server=:server&type=:type&id=:id',

    keyboard: {
      enable: true,
      list: [
        {
          name: '站内搜索',
          modifier: 'mod',
          key: 'K',
          action: 'openSearch',
        },
        {
          name: '随机文章',
          modifier: 'mod',
          key: 'J',
          action: 'randomPost',
        },
        {
          name: '切换深浅色',
          modifier: 'shift',
          key: 'T',
          action: 'toggleTheme',
        },
      ],
    },

    lazyload: {
      enable: true,
      field: 'site',
      placeholder: '',
      errorimg: '/img/error_load.avif',
    },

    loading: {
      fullpage: true,
      pace: true,
      image: '/img/avatar.webp',
    },

    highlight: {
      enable: true,
      copy: true,
      line_numbers: true,
      themes: {
        light: 'github-light',
        dark: 'github-dark',
      },
      max_height: 360,
    },

    lightbox: 'fancybox',

    memorial: {
      enable: false,
      date: [],
    },

    katex: {
      enable: true,
      per_page: true,
      copytex: true,
    },

    pwa: {
      enable: true,
      manifest: '/manifest.json',
      theme_color: '#425aef',
      mask_icon: '/img/pwa/favicon.png',
      apple_touch_icon: '/img/pwa/favicon.png',
      favicon_32_32: '/img/pwa/favicon_32.png',
      favicon_16_16: '/img/pwa/favicon_16.png',
      bookmark_icon: '/img/pwa/favicon.png',
    },

    comment: {
      use: 'twikoo',
      commentBarrage: true,
      lazyload: true,
      count: true,
      sidebar: true,
      pv: false,
      avatar: 'https://weavatar.com',
      hot_tip: {
        enable: false,
        count: 3,
      },
      newest_comment: {
        enable: true,
        storage: 0.5,
        limit: 5,
      },
    },

    twikoo: {
      envId: 'https://twikoo.liuranblog.top',
      region: '',
      style: true,
      accessToken: '',
      option: {},
    },

    search: {
      enable: true,
      type: 'local',
      tags: ['Hexo', 'Minecraft', 'Astro', '博客'],
      local: {
        preload: false,
        CDN: '/search.xml',
      },
      algolia: {
        appId: '',
        apiKey: '',
        indexName: '',
        hits: {
          per_page: 6,
        },
      },
      docsearch: {
        appId: '',
        apiKey: '',
        indexName: '',
        placeholder: '',
        option: {},
      },
    },

    envelope: {
      enable: true,
      line: 10,
      speed: 20,
      hover: true,
      loop: true,
      page: '/message/',
    },

    brevity: {
      enable: true,
      home_mini: true,
      music: false,
      page: '/brevity/',
      style: 1,
      strip: 30,
    },

    recent_comments: {
      enable: true,
      limit: 50,
      cache: 0.2,
      page: '/recentcomments/',
    },

    // 站内 AI 问答：先按 ai-worker/README.md 部署 Worker，再把地址填到 endpoint 并将 enable 改为 true。
    // 部署完成后 Worker 从 https://astro.liuranblog.top/ai-index.json 读取文章语料。
    ai: {
      enable: false,
      endpoint: '', // 例如 'https://liuranblog-ai.<子域>.workers.dev'
      maxHistory: 6,
    },

    // 在站长平台拿到验证标签后取消注释并填入验证码；Google 当前用 public/googlefcdae42165a97f2e.html 文件验证。
    // Bing: https://www.bing.com/webmasters 百度: https://ziyuan.baidu.com/site/index
    verify_site: [
      // '<meta name="google-site-verification" content="..." />',
      // '<meta name="msvalidate.01" content="..." />',
      // '<meta name="baidu-site-verification" content="codeva-..." />',
    ],

    extends: {
      head: [
        '<link rel="icon" href="/img/favicon.ico?v=20261209" sizes="any" />',
        `<script>
var _hmt = _hmt || [];
(function() {
  var hm = document.createElement("script");
  hm.src = "https://hm.baidu.com/hm.js?18a34d405cfc2715605cfe781e93518f";
  var s = document.getElementsByTagName("script")[0];
  s.parentNode.insertBefore(hm, s);
})();
</script>`,
      ],
      body: [],
    },
  },
});
