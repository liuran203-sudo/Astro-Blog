export interface SolarTerm {
  name: string;
  date: string;
  description: string;
  index: number;
}

export interface SolarTermInfo {
  today: string;
  year: number;
  current: SolarTerm | null;
  next: SolarTerm;
  previous: SolarTerm;
  daysUntilNext: number;
  progress: number;
}

export const SOLAR_TERM_NAMES = [
  '小寒',
  '大寒',
  '立春',
  '雨水',
  '惊蛰',
  '春分',
  '清明',
  '谷雨',
  '立夏',
  '小满',
  '芒种',
  '夏至',
  '小暑',
  '大暑',
  '立秋',
  '处暑',
  '白露',
  '秋分',
  '寒露',
  '霜降',
  '立冬',
  '小雪',
  '大雪',
  '冬至',
] as const;

const TERM_MINUTES = [
  0, 21208, 42467, 63836, 85337, 107014, 128867, 150921, 173149, 195551,
  218072, 240693, 263343, 285989, 308563, 331033, 353350, 375494, 397447,
  419210, 440795, 462224, 483532, 504758,
];

const TERM_DESCRIPTIONS: Record<string, string> = {
  小寒: '一年中最冷的日子开始了。',
  大寒: '寒气到顶点，春天已经不远。',
  立春: '东风解冻，万物开始复苏。',
  雨水: '降水渐多，草木悄悄萌动。',
  惊蛰: '春雷响起，蛰伏的虫鸟醒来。',
  春分: '昼夜平分，春色正好。',
  清明: '气清景明，万物都显出颜色。',
  谷雨: '雨生百谷，春天走到尾声。',
  立夏: '万物生长，夏天正式开场。',
  小满: '麦粒渐满，将满未满。',
  芒种: '有芒之谷，忙种也忙收。',
  夏至: '白昼最长，盛夏即将到来。',
  小暑: '热气渐盛，但还不是最热。',
  大暑: '一年中最热的时段。',
  立秋: '暑意未退，秋气已经开始。',
  处暑: '暑气到此为止，秋凉渐近。',
  白露: '露水凝白，秋意越来越浓。',
  秋分: '昼夜均分，秋色也平分。',
  寒露: '露气寒冷，快要凝成霜。',
  霜降: '天气渐冷，初霜出现。',
  立冬: '万物收藏，冬天由此开始。',
  小雪: '寒气渐深，初雪将至。',
  大雪: '仲冬开始，雪意更浓。',
  冬至: '白昼最短，数九寒天开始。',
};

const SHANGHAI_OFFSET = 8 * 60 * 60 * 1000;
const DAY = 24 * 60 * 60 * 1000;
const YEAR_MS = 31556925974.7;

const pad = (value: number) => String(value).padStart(2, '0');

const shanghaiDate = (date: Date): string => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
};

const termDate = (year: number, index: number): string => {
  const timestamp =
    Date.UTC(1900, 0, 6, 2, 5) +
    YEAR_MS * (year - 1900) +
    TERM_MINUTES[index] * 60_000 +
    SHANGHAI_OFFSET;
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(
    date.getUTCDate(),
  )}`;
};

const toUtcDay = (date: string): number => {
  const [year, month, day] = date.split('-').map(Number);
  return Date.UTC(year, month - 1, day);
};

const daysBetween = (later: string, earlier: string): number =>
  Math.round((toUtcDay(later) - toUtcDay(earlier)) / DAY);

export const formatSolarDate = (date: string): string =>
  `${Number(date.slice(5, 7))}月${Number(date.slice(8, 10))}日`;

export const getShanghaiDate = (now = new Date()): string =>
  shanghaiDate(now);

export const getSolarTerms = (year: number): SolarTerm[] =>
  SOLAR_TERM_NAMES.map((name, index) => ({
    name,
    date: termDate(year, index),
    description: TERM_DESCRIPTIONS[name],
    index,
  }));

export const getSolarTermInfo = (now = new Date()): SolarTermInfo => {
  const today = shanghaiDate(now);
  const year = Number(today.slice(0, 4));
  const terms = [
    ...getSolarTerms(year - 1),
    ...getSolarTerms(year),
    ...getSolarTerms(year + 1),
  ].sort((a, b) => a.date.localeCompare(b.date));

  const current = terms.find((term) => term.date === today) ?? null;
  const next =
    terms.find((term) => term.date > today) ??
    getSolarTerms(year + 2)[0];
  const previous =
    [...terms].reverse().find((term) => term.date <= today) ?? terms[0];

  const span = Math.max(daysBetween(next.date, previous.date), 1);
  const progress = Math.max(
    0,
    Math.min(
      100,
      Math.round((daysBetween(today, previous.date) / span) * 100),
    ),
  );

  return {
    today,
    year,
    current,
    next,
    previous,
    daysUntilNext: Math.max(daysBetween(next.date, today), 0),
    progress,
  };
};
