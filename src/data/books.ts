export interface Book {
  title: string;
  author: string;
  status: string;
  category: string;
  subcategory: string;
  platform: '起点中文网' | '纵横中文网' | '番茄小说' | '其他平台';
  cover: string;
  url: string;
  description: string;
}

const books: Book[] = [
  {
    "title": "诡秘之主",
    "author": "爱潜水的乌贼",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "西方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-01.webp",
    "url": "https://www.qidian.com/bqd/enwzlwhv/",
    "description": "蒸汽与机械的浪潮中，谁能触及非凡？历史和黑暗的迷雾里，又是谁在耳语？"
  },
  {
    "title": "宿命之环",
    "author": "爱潜水的乌贼",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "西方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-02.webp",
    "url": "https://www.qidian.com/book/1036370336/",
    "description": "心潮澎湃，无限幻想，迎风挥击千层浪，少年不败热血！"
  },
  {
    "title": "玄鉴仙族",
    "author": "季越人",
    "status": "连载中",
    "category": "仙侠",
    "subcategory": "玄幻仙侠",
    "platform": "起点中文网",
    "cover": "/img/books/book-03.webp",
    "url": "https://www.qidian.com/book/1035420986/",
    "description": "凶险难测的大黎山，眉尺河旁小小的村落，一个小家族拾到了这枚镜子，于是传仙道授仙法，开启波澜壮阔的新时代。"
  },
  {
    "title": "神秘复苏",
    "author": "佛前献花",
    "status": "已完结",
    "category": "灵异",
    "subcategory": "悬疑灵异",
    "platform": "起点中文网",
    "cover": "/img/books/book-04.webp",
    "url": "https://www.qidian.com/book/1012584111/",
    "description": "“我叫杨间，当你看到这句话的时候我已经死了......”"
  },
  {
    "title": "道诡异仙",
    "author": "狐尾的笔",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "克苏鲁",
    "platform": "起点中文网",
    "cover": "/img/books/book-05.webp",
    "url": "https://www.qidian.com/book/1031794030/",
    "description": "诡异的天道，异常的仙佛，是真？是假？陷入迷惘的李火旺无法分辨"
  },
  {
    "title": "将夜",
    "author": "猫腻",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-06.webp",
    "url": "https://www.qidian.com/book/2083259/",
    "description": "与天斗，其乐无穷。"
  },
  {
    "title": "庆余年",
    "author": "猫腻",
    "status": "已完结",
    "category": "历史",
    "subcategory": "架空历史",
    "platform": "起点中文网",
    "cover": "/img/books/book-07.webp",
    "url": "https://www.qidian.com/book/114559/",
    "description": "醒掌天下权，醉卧美人膝，五千年风华烟雨，是非成败转头空！"
  },
  {
    "title": "遮天",
    "author": "辰东",
    "status": "已完结",
    "category": "仙侠",
    "subcategory": "玄幻仙侠",
    "platform": "起点中文网",
    "cover": "/img/books/book-08.webp",
    "url": "https://www.qidian.com/book/1735921/",
    "description": "登天路，踏歌行，弹指遮天。"
  },
  {
    "title": "完美世界",
    "author": "辰东",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-09.webp",
    "url": "https://www.qidian.com/book/2952453/",
    "description": "一粒尘可填海，一根草斩尽日月星辰，弹指间天翻地覆。"
  },
  {
    "title": "圣墟",
    "author": "辰东",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-10.webp",
    "url": "https://www.qidian.com/book/1004608738/",
    "description": "在破败中崛起，在寂灭中复苏。沧海成尘，雷电枯竭，那一缕幽雾又一次临近大地，世间的枷锁被打开了，一个全新的世界就此揭开神秘的一角……"
  },
  {
    "title": "深空彼岸",
    "author": "辰东",
    "status": "已完结",
    "category": "都市",
    "subcategory": "都市异能",
    "platform": "起点中文网",
    "cover": "/img/books/book-11.webp",
    "url": "https://www.qidian.com/book/1027339371/",
    "description": "浩瀚的宇宙中，一片星系的生灭，也不过是刹那的斑驳流光。"
  },
  {
    "title": "斗破苍穹",
    "author": "天蚕土豆",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "传统玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-12.webp",
    "url": "https://www.qidian.com/book/1209977/",
    "description": "三十年河东，三十年河西，莫欺少年穷！"
  },
  {
    "title": "元尊",
    "author": "天蚕土豆",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-13.webp",
    "url": "https://www.qidian.com/book/1027339371/",
    "description": "少年执笔，龙蛇舞动；劈开乱世，点亮苍穹。"
  },
  {
    "title": "雪中悍刀行",
    "author": "烽火戏诸侯",
    "status": "已完结",
    "category": "武侠",
    "subcategory": "玄幻武侠",
    "platform": "纵横中文网",
    "cover": "/img/books/book-14.webp",
    "url": "https://www.zongheng.com/detail/189169",
    "description": "江湖是一张珠帘。大人物小人物，是珠子，大故事小故事，是串线。情义二字，则是那些珠子的精气神。开始收官中。最终章将以那一声“小二上酒”结尾。"
  },
  {
    "title": "我不是戏神",
    "author": "三九音域",
    "status": "已完结",
    "category": "都市",
    "subcategory": "都市高武",
    "platform": "番茄小说",
    "cover": "/img/books/book-15.webp",
    "url": "https://fanqienovel.com/page/7276384138653862966",
    "description": "灰色的世界随着赤色流星降临，像是镜面后的鬼魅倒影，将文明世界一点点拖入无序的深渊。"
  },
  {
    "title": "青山",
    "author": "会说话的肘子",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东方玄幻",
    "platform": "起点中文网",
    "cover": "/img/books/book-16.webp",
    "url": "https://www.qidian.com/book/1033014772/",
    "description": "当今名利已斩天下九分侠气，诸位，这是天下最后一分侠气的故事。"
  },
  {
    "title": "第一序列",
    "author": "会说话的肘子",
    "status": "已完结",
    "category": "都市",
    "subcategory": "都市异能",
    "platform": "起点中文网",
    "cover": "/img/books/book-17.webp",
    "url": "https://www.qidian.com/book/1013562540/",
    "description": "废土之上，人类文明得以苟延残喘。一座座壁垒拔地而起，秩序却不断崩坏。"
  },
  {
    "title": "绍宋",
    "author": "榴弹怕水",
    "status": "已完结",
    "category": "历史",
    "subcategory": "架空历史",
    "platform": "起点中文网",
    "cover": "/img/books/book-18.webp",
    "url": "https://www.qidian.com/book/1017281778/",
    "description": "这是一个来自于九百年后灵魂的真诚呐喊，他在无可奈何继承了大宋的名号后，更要将这个朝廷与天下导向一条新路。"
  },
  {
    "title": "赘婿",
    "author": "愤怒的香蕉",
    "status": "连载中",
    "category": "历史",
    "subcategory": "架空历史",
    "platform": "起点中文网",
    "cover": "/img/books/book-19.webp",
    "url": "https://www.qidian.com/book/1979049/",
    "description": "武朝末年，岁月峥嵘，天下纷乱，金辽相抗，局势动荡，百年屈辱，终于望见结束的第"
  },
  {
    "title": "吞噬星空",
    "author": "我吃西红柿",
    "status": "已完结",
    "category": "科幻",
    "subcategory": "未来世界",
    "platform": "起点中文网",
    "cover": "/img/books/book-20.webp",
    "url": "https://www.qidian.com/book/1639199/",
    "description": "星海漫游，时空穿梭，机械科技，目标是未知的星辰大海！"
  },
  {
    "title": "十日终焉",
    "author": "杀虫队队员",
    "status": "已完结",
    "category": "悬疑",
    "subcategory": "无限流",
    "platform": "番茄小说",
    "cover": "/img/books/book-21.webp",
    "url": "https://fanqienovel.com/page/7143038691944959011",
    "description": "当我以为这只是寻常的一天时，却发现自己被捉到了终焉之地。 当我以为只需要不断的参加死亡游戏就可以逃脱时，却发现众人开始觉醒超自然之力。 当我以为这里是「造神之地」时，一切却又奔着湮灭走去。"
  },
  {
    "title": "诸神愚戏",
    "author": "一月九十秋",
    "status": "已完结",
    "category": "都市",
    "subcategory": "都市高武",
    "platform": "番茄小说",
    "cover": "/img/books/book-22.webp",
    "url": "https://fanqienovel.com/page/7338034838672247833",
    "description": "我做人有2个原则： 1.从不骗人 2.从不相信任何人说的话，包括我自己 “"
  },
  {
    "title": "神墓",
    "author": "辰东",
    "status": "已完结",
    "category": "玄幻",
    "subcategory": "东西结合",
    "platform": "起点中文网",
    "cover": "/img/books/book-23.webp",
    "url": "https://www.qidian.com/book/63856/",
    "description": "一个死去万载岁月的平凡青年从远古神墓中复活而出……"
  }
];

export default books;
