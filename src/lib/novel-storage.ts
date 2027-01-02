export const NOVEL_KEYS = {
  favs: 'lr-novel-favs',
  progress: 'lr-novel-progress',
  last: 'lr-novel-last',
  prefs: 'lr-novel-reader-prefs',
} as const;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or private mode */
  }
}

export const getFavs = () => readJson<string[]>(NOVEL_KEYS.favs, []);
export const setFavs = (list: string[]) => writeJson(NOVEL_KEYS.favs, list);

export type ProgressMap = Record<string, number>;
export const getProgressMap = () =>
  readJson<ProgressMap>(NOVEL_KEYS.progress, {});
export const saveProgress = (bookSlug: string, chapterSlug: string, p: number) => {
  const map = getProgressMap();
  const key = `${bookSlug}/${chapterSlug}`;
  const prev = map[key] ?? 0;
  map[key] = Math.max(prev, Math.max(0, Math.min(1, Number(p.toFixed(3)))));
  writeJson(NOVEL_KEYS.progress, map);
};

export type LastMap = Record<string, string>;
export const getLastMap = () => readJson<LastMap>(NOVEL_KEYS.last, {});
export const saveLast = (bookSlug: string, path: string) => {
  const map = getLastMap();
  map[bookSlug] = path;
  writeJson(NOVEL_KEYS.last, map);
};

export interface ReaderPrefs {
  k: number;
  on: boolean[];
}
export const getPrefs = (): ReaderPrefs => {
  const raw = readJson<Partial<ReaderPrefs>>(NOVEL_KEYS.prefs, {});
  return {
    k: typeof raw.k === 'number' && raw.k >= 0 && raw.k <= 3 ? raw.k : 1,
    on: Array.isArray(raw.on)
      ? [0, 1, 2].map((i) => Boolean(raw.on![i]))
      : [false, false, false],
  };
};
export const savePrefs = (prefs: ReaderPrefs) =>
  writeJson(NOVEL_KEYS.prefs, prefs);
