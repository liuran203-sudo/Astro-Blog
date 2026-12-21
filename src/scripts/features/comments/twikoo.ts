import { Solitude } from '@/scripts/core/api';
import { createIcon } from '@/scripts/core/icons';
import { lifecycle } from '@/scripts/core/lifecycle';
import { initializeMessageBarrage } from '@/scripts/features/comments/message-barrage';
import {
  commentText,
  formatCommentText,
  setStatus,
} from '@/scripts/features/comments/shared';
import type { NormalizedComment } from '@/scripts/features/comments/valine-data';

interface TwikooRecentComment {
  id?: string;
  url?: string;
  nick?: string;
  avatar?: string;
  mailMd5?: string;
  comment?: string;
  commentText?: string;
  created?: number | string;
}

interface TwikooCount {
  url?: string;
  count?: number;
}

const CACHE_VERSION = 1;
const PAGE_SIZE = 100;
const POST_CARD_AVATAR_LIMIT = 5;

const endpoint = () =>
  String(Solitude.config.twikoo?.envId || '')
    .trim()
    .replace(/\/+$/, '');

export const twikooReady = () => Boolean(endpoint());

const defaultAvatar = () =>
  Solitude.config.comment_runtime?.default_avatar ||
  '/img/default_avatar.avif';

const request = async <T extends { message?: string; data?: unknown }>(
  event: Record<string, unknown>,
): Promise<T> => {
  const base = endpoint();
  if (!base) throw new Error('Twikoo envId is not configured');
  const response = await fetch(base, {
    method: 'POST',
    mode: 'cors',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(event),
  });
  if (!response.ok)
    throw new Error(`Twikoo request failed with ${response.status}`);
  const result = (await response.json()) as T;
  if (result?.message && result.data === undefined)
    throw new Error(result.message);
  return result;
};

const cacheTtl = () => {
  const values = [
    Solitude.config.comment?.newest_comment?.storage,
    Solitude.config.console?.recentComment?.storage,
    Solitude.config.recent_comments?.cache,
  ]
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0);
  return values.length ? Math.min(...values) : 0;
};

const readCache = <T>(key: string): T | undefined => {
  try {
    return Solitude.saveToLocal.get<T>(key);
  } catch {
    return undefined;
  }
};

const writeCache = (key: string, value: unknown) => {
  try {
    Solitude.saveToLocal.set(key, value, cacheTtl());
  } catch {
    // Private mode or a full storage quota should never break rendering.
  }
};

const stableSignature = (source: string) => {
  let hash = 5381;
  for (let index = 0; index < source.length; index += 1) {
    hash = ((hash << 5) + hash) ^ source.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
};

const routeEntries = () =>
  Object.entries(Solitude.config.comment_runtime?.routes || {});

const trimSlash = (path: string) => path.replace(/\/+$/, '') || '/';

// Twikoo 按 location.pathname 原样存储 url，带不带尾斜杠都可能出现。
const variants = (path: string) => {
  const trimmed = trimSlash(path);
  return trimmed === path ? [path] : [path, trimmed];
};

const routeLookup = () => {
  const lookup = new Map<string, { path: string; title: string }>();
  for (const [path, title] of routeEntries()) {
    const entry = { path, title };
    lookup.set(path, entry);
    lookup.set(trimSlash(path), entry);
    lookup.set(`${trimSlash(path)}/`, entry);
  }
  return lookup;
};

const summarize = (source = '') => {
  const image = `[${commentText('image', 'Image')}]`;
  const link = `[${commentText('link', 'Link')}]`;
  const code = `[${commentText('code', 'Code')}]`;
  const emoji = `[${commentText('emoji', 'Emoji')}]`;
  return String(source)
    .replace(/```[\s\S]*?```/g, code)
    .replace(/<pre[\s\S]*?<\/pre>/gi, code)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, image)
    .replace(/<img\b[^>]*>/gi, image)
    .replace(/\[[^\]]*\]\([^)]*\)/g, link)
    .replace(/<a\b[^>]*>[\s\S]*?<\/a>/gi, link)
    .replace(/:[a-z0-9_\u4e00-\u9fa5]+:/gi, emoji)
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 150);
};

const normalize = (records: TwikooRecentComment[]) => {
  const lookup = routeLookup();
  const normalized = new Map<string, NormalizedComment>();
  records.forEach((record) => {
    if (!record || typeof record !== 'object') return;
    const route = lookup.get(String(record.url || '').trim());
    if (!route) return;
    const nick =
      String(record.nick || '').trim() || commentText('anonymous', 'Anonymous');
    const mailMd5 = String(record.mailMd5 || '')
      .trim()
      .toLowerCase();
    const created =
      typeof record.created === 'number'
        ? record.created
        : Date.parse(String(record.created || '')) || Date.now();
    const content =
      String(record.commentText || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 150) || summarize(record.comment);
    const id =
      String(record.id || '') || `${route.path}-${created}-${nick}`;
    if (normalized.has(id)) return;
    normalized.set(id, {
      id,
      nick,
      participantKey: mailMd5
        ? `mail:${mailMd5}`
        : `nick:${nick.toLocaleLowerCase()}`,
      content,
      url: route.path,
      title: route.title,
      avatar: String(record.avatar || '').trim() || defaultAvatar(),
      date: new Date(created).toISOString(),
    });
  });
  return [...normalized.values()].sort(
    (left, right) => Date.parse(right.date) - Date.parse(left.date),
  );
};

/* ---------- 数据请求 ---------- */

const recentRequests = new Map<string, Promise<NormalizedComment[]>>();

const fetchSiteRecent = (includeReply: boolean) => {
  const cached = readCache<NormalizedComment[]>(
    `twikoo-recent:v${CACHE_VERSION}:${location.host}:${includeReply ? 'all' : 'top'}`,
  );
  if (Array.isArray(cached)) {
    const allowed = new Set(routeEntries().map(([path]) => path));
    return Promise.resolve(cached.filter((item) => allowed.has(item.url)));
  }
  const key = includeReply ? 'all' : 'top';
  const active = recentRequests.get(key);
  if (active) return active;
  const pending = (async () => {
    const response = await request<{ data?: TwikooRecentComment[] }>({
      event: 'GET_RECENT_COMMENTS',
      pageSize: PAGE_SIZE,
      includeReply,
    });
    const comments = normalize(response.data || []);
    writeCache(
      `twikoo-recent:v${CACHE_VERSION}:${location.host}:${key}`,
      comments,
    );
    return comments;
  })();
  recentRequests.set(key, pending);
  void pending.catch(() => recentRequests.delete(key));
  return pending;
};

const postCardRequests = new Map<string, Promise<NormalizedComment[]>>();

const fetchPostCardComments = (paths: string[]) => {
  const canonicalPaths = [...new Set(paths)].sort();
  if (!canonicalPaths.length) return Promise.resolve([]);
  const signature = stableSignature(canonicalPaths.join('|'));
  const cacheKey = `twikoo-cards:v${CACHE_VERSION}:${location.host}:${signature}`;
  const cached = readCache<NormalizedComment[]>(cacheKey);
  if (Array.isArray(cached)) {
    return Promise.resolve(
      cached.filter((item) => canonicalPaths.includes(item.url)),
    );
  }
  const active = postCardRequests.get(signature);
  if (active) return active;
  const pending = (async () => {
    const response = await request<{ data?: TwikooRecentComment[] }>({
      event: 'GET_RECENT_COMMENTS',
      urls: [...new Set(canonicalPaths.flatMap(variants))],
      includeReply: true,
      pageSize: PAGE_SIZE,
    });
    const comments = normalize(response.data || []);
    writeCache(cacheKey, comments);
    return comments;
  })();
  postCardRequests.set(signature, pending);
  void pending.catch(() => postCardRequests.delete(signature));
  return pending;
};

const fetchPageComments = async (path: string) => {
  const response = await request<{ data?: TwikooRecentComment[] }>({
    event: 'GET_RECENT_COMMENTS',
    urls: variants(path),
    includeReply: true,
    pageSize: PAGE_SIZE,
  });
  return normalize(response.data || []);
};

const fetchCounts = async (paths: string[]) => {
  const canonicalPaths = [...new Set(paths)].sort();
  const totals = new Map<string, number>();
  if (!canonicalPaths.length) return totals;
  const cacheKey = `twikoo-counts:v${CACHE_VERSION}:${location.host}:${stableSignature(canonicalPaths.join('|'))}`;
  const cached = readCache<Record<string, number>>(cacheKey);
  if (cached && typeof cached === 'object') {
    Object.entries(cached).forEach(([path, count]) =>
      totals.set(path, Number(count) || 0),
    );
    return totals;
  }
  const lookup = routeLookup();
  const response = await request<{ data?: TwikooCount[] }>({
    event: 'GET_COMMENTS_COUNT',
    urls: [...new Set(canonicalPaths.flatMap(variants))],
    includeReply: true,
  });
  (response.data || []).forEach((item) => {
    const route = lookup.get(String(item.url || ''));
    if (!route) return;
    totals.set(route.path, (totals.get(route.path) || 0) + (Number(item.count) || 0));
  });
  writeCache(cacheKey, Object.fromEntries(totals));
  return totals;
};

/* ---------- 渲染 ---------- */

const createAvatar = (comment: NormalizedComment) => {
  const image = document.createElement('img');
  image.className = 'nolazyload';
  image.src = comment.avatar || defaultAvatar();
  image.alt = '';
  image.loading = 'lazy';
  image.addEventListener(
    'error',
    () => {
      image.src = defaultAvatar();
    },
    { once: true },
  );
  return image;
};

const refreshTimes = (container: Element) => {
  Solitude.changeTimeFormat?.(container.querySelectorAll('time'));
  window.lazyLoadInstance?.update?.();
  Solitude.pjax?.refresh?.();
};

const renderAside = (
  container: Element,
  comments: NormalizedComment[],
) => {
  const limit = Number(Solitude.config.comment?.newest_comment?.limit || 5);
  const items = comments.slice(0, limit);
  container.setAttribute('aria-busy', 'false');
  if (!items.length) {
    setStatus(container, commentText('empty', 'No comments yet'), 'empty');
    return;
  }
  const fragment = document.createDocumentFragment();
  items.forEach((comment) => {
    const item = document.createElement('a');
    item.className = 'aside-list-item';
    item.href = comment.url;
    item.title = comment.title;
    const thumbnail = document.createElement('div');
    thumbnail.className = 'thumbnail';
    const avatar = createAvatar(comment);
    thumbnail.append(avatar);
    const content = document.createElement('div');
    content.className = 'content';
    const meta = document.createElement('div');
    meta.className = 'comment-meta';
    const author = document.createElement('span');
    author.className = 'comment-author';
    author.textContent = comment.nick;
    const time = document.createElement('time');
    time.className = 'datetime';
    time.dateTime = comment.date;
    meta.append(author, time);
    const summary = document.createElement('div');
    summary.className = 'comment';
    summary.textContent =
      comment.content || commentText('empty', 'No comments yet');
    const source = document.createElement('div');
    source.className = 'comment-source';
    const sourceIcon = createIcon('lucide:file-text');
    const sourceTitle = document.createElement('span');
    sourceTitle.textContent = comment.title;
    source.append(sourceIcon, sourceTitle);
    content.append(meta, summary, source);
    item.append(thumbnail, content);
    fragment.append(item);
  });
  container.replaceChildren(fragment);
  refreshTimes(container);
};

const createCommentCard = (comment: NormalizedComment) => {
  const card = document.createElement('div');
  card.className = 'comment-card';
  card.title = comment.title;
  card.dataset.solitudeAction = 'navigateTo';
  card.dataset.solitudeUrl = comment.url;
  const info = document.createElement('div');
  info.className = 'comment-info';
  info.append(createAvatar(comment));
  const user = document.createElement('span');
  user.className = 'comment-user';
  user.textContent = comment.nick;
  const userMeta = document.createElement('div');
  userMeta.append(user);
  const time = document.createElement('time');
  time.className = 'comment-time';
  time.dateTime = comment.date;
  info.append(userMeta, time);
  const content = document.createElement('div');
  content.className = 'comment-content';
  content.textContent =
    comment.content || commentText('empty', 'No comments yet');
  const title = document.createElement('div');
  title.className = 'comment-title';
  const icon = createIcon('lucide:message-circle');
  title.append(icon, document.createTextNode(` ${comment.title}`));
  card.append(info, content, title);
  return card;
};

const renderCards = (
  container: Element,
  comments: NormalizedComment[],
  limit: number,
) => {
  const items = comments.slice(0, limit);
  container.setAttribute('aria-busy', 'false');
  if (!items.length) {
    container.textContent = commentText('empty', 'No comments yet');
    return;
  }
  container.replaceChildren(...items.map(createCommentCard));
  Solitude.diffDateFormat?.(container.querySelectorAll('time.comment-time'));
  window.lazyLoadInstance?.update?.();
  Solitude.pjax?.refresh?.();
};

const renderCounts = async () => {
  const countTargets = [
    ...document.querySelectorAll<HTMLElement>('.comment-count[data-xid]'),
  ];
  const allTarget = document.getElementById('valine_allcount');
  if (!countTargets.length && !allTarget) return;
  // 始终按站点全部有评论的路径取数，让同一份缓存跨页面复用。
  const wanted = [
    ...new Set([
      ...routeEntries().map(([path]) => path),
      ...countTargets.map((target) => target.dataset.xid || ''),
    ]),
  ].filter(Boolean);
  if (!wanted.length) return;
  try {
    const counts = await fetchCounts(wanted);
    const signal = lifecycle.signal;
    if (signal.aborted) return;
    countTargets.forEach((target) => {
      if (!target.isConnected) return;
      const count = counts.get(target.dataset.xid || '');
      if (count !== undefined) target.textContent = String(count);
    });
    if (allTarget?.isConnected) {
      const total = routeEntries().reduce(
        (sum, [path]) => sum + (counts.get(path) || 0),
        0,
      );
      allTarget.textContent = String(total);
    }
  } catch {
    if (allTarget?.isConnected) {
      allTarget.textContent = '–';
      allTarget.title = commentText('error', 'Unable to load comments');
    }
    countTargets.forEach((target) => {
      target.title = commentText('error', 'Unable to load comments');
    });
  }
};

const renderRecentSurfaces = async () => {
  const aside = [
    ...document.querySelectorAll<HTMLElement>(
      '.card-recent-comment .aside-list',
    ),
  ];
  const consoleList = document.querySelector<HTMLElement>(
    '#console .console_recentcomments',
  );
  const recentPage = document.querySelector<HTMLElement>(
    '#page .console_recentcomments.recent-comments-list',
  );
  if (!aside.length && !consoleList && !recentPage) return;
  try {
    const comments = await fetchSiteRecent(false);
    const signal = lifecycle.signal;
    if (signal.aborted) return;
    aside.forEach((container) => {
      if (container.isConnected) renderAside(container, comments);
    });
    if (consoleList?.isConnected) renderCards(consoleList, comments, 6);
    if (recentPage?.isConnected)
      renderCards(
        recentPage,
        comments,
        Number(Solitude.config.recent_comments?.limit || 50),
      );
  } catch {
    aside.forEach((container) => {
      container.setAttribute('aria-busy', 'false');
      setStatus(
        container,
        commentText('error', 'Unable to load comments'),
        'error',
      );
    });
    [consoleList, recentPage]
      .filter((container): container is HTMLElement => Boolean(container))
      .forEach((container) => {
        container.setAttribute('aria-busy', 'false');
        container.textContent = commentText('error', 'Unable to load comments');
      });
  }
};

const renderPostCardParticipants = async () => {
  const containers = [
    ...document.querySelectorAll<HTMLElement>(
      '.post-card-commenters[data-comment-path]',
    ),
  ].filter((container) => !container.dataset.commentState);
  if (!containers.length) return;
  containers.forEach((container) => {
    container.dataset.commentState = 'loading';
  });
  try {
    const comments = await fetchPostCardComments(
      containers.map((container) => container.dataset.commentPath || ''),
    );
    const participantsByPath = new Map<
      string,
      Map<string, NormalizedComment>
    >();
    comments.forEach((comment) => {
      const participants =
        participantsByPath.get(comment.url) ||
        new Map<string, NormalizedComment>();
      if (!participants.has(comment.participantKey)) {
        participants.set(comment.participantKey, comment);
      }
      participantsByPath.set(comment.url, participants);
    });
    const signal = lifecycle.signal;
    if (signal.aborted) return;
    containers.forEach((container) => {
      if (!container.isConnected) return;
      const participants = [
        ...(participantsByPath.get(container.dataset.commentPath || '')?.values() ||
          []),
      ];
      if (!participants.length) {
        container.dataset.commentState = 'empty';
        return;
      }
      const visible = participants.slice(0, POST_CARD_AVATAR_LIMIT);
      const remaining = participants.length - visible.length;
      const fragment = document.createDocumentFragment();
      visible.forEach((comment) => {
        const item = document.createElement('span');
        item.className = 'post-card-commenter';
        item.title = comment.nick;
        item.setAttribute('aria-hidden', 'true');
        item.append(createAvatar(comment));
        fragment.append(item);
      });
      const moreText = remaining
        ? formatCommentText('moreParticipants', '${count} more participants', {
            count: remaining,
          })
        : '';
      if (remaining) {
        const more = document.createElement('span');
        more.className = 'post-card-commenter-more';
        more.textContent = `+${remaining}`;
        more.title = moreText;
        more.setAttribute('aria-hidden', 'true');
        fragment.append(more);
      }
      const names = visible.map((comment) => comment.nick).join(', ');
      const participantText = formatCommentText(
        'participants',
        'Comment participants: ${names}',
        { names },
      );
      container.setAttribute('role', 'group');
      container.setAttribute(
        'aria-label',
        moreText ? `${participantText}; ${moreText}` : participantText,
      );
      container.replaceChildren(fragment);
      container.hidden = false;
      container.dataset.commentState = 'ready';
      container.parentElement
        ?.querySelector<HTMLElement>('.article-meta.tags')
        ?.setAttribute('hidden', '');
    });
    window.lazyLoadInstance?.update?.();
  } catch {
    containers.forEach((container) => {
      if (container.isConnected) container.dataset.commentState = 'error';
    });
  }
};

const renderMessageBarrage = async () => {
  const container = document.querySelector<HTMLElement>(
    '#barrage[data-native-barrage]',
  );
  const status = document.getElementById('message-barrage-status');
  if (!container || !status) return;
  try {
    const comments = await fetchSiteRecent(true);
    if (lifecycle.signal.aborted || !container.isConnected) return;
    status.textContent = comments.length
      ? ''
      : commentText('empty', 'No comments yet');
    status.setAttribute('aria-busy', 'false');
    initializeMessageBarrage(container, comments, createAvatar);
  } catch {
    if (lifecycle.signal.aborted || !container.isConnected) return;
    status.setAttribute('aria-busy', 'false');
    status.textContent = commentText('error', 'Unable to load comments');
  }
};

const initializePageBarrage = async () => {
  if (!Solitude.config.comment?.commentBarrage) return;
  if (!document.getElementById('twikoo')) return;
  if (document.querySelector<HTMLElement>('#barrage[data-native-barrage]'))
    return;
  if (!document.querySelector<HTMLElement>('.comment-barrage')) return;
  const script = Solitude.config.comment_runtime?.barrage_script;
  if (!script) return;
  try {
    const comments = await fetchPageComments(location.pathname);
    await Solitude.loadScript(script);
    if (lifecycle.signal.aborted) return;
    if (!document.querySelector('.comment-barrage')) return;
    window.initializeCommentBarrage?.(
      comments.map((comment) => ({
        content: comment.content,
        nick: comment.nick,
        avatar: comment.avatar,
        id: comment.id,
        url: comment.url,
      })),
    );
  } catch {
    document.querySelector('.comment-barrage')?.replaceChildren();
  }
};

export const initializeTwikooExtras = () => {
  if (!twikooReady()) return;
  void renderCounts();
  void renderRecentSurfaces();
  void renderPostCardParticipants();
  void renderMessageBarrage();
  void initializePageBarrage();
};
