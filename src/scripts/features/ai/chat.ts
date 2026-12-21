import { Solitude } from '@/scripts/core/api';
import { lifecycle } from '@/scripts/core/lifecycle';
import { modalSession } from '@/scripts/core/modal';

interface AiSource {
  title: string;
  url: string;
}

interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
  sources: AiSource[];
}

interface RenderedTurn {
  row: HTMLElement;
  text: HTMLElement;
  bubble: HTMLElement;
  typing: HTMLElement | null;
}

const safeUrl = (value: unknown) => {
  if (typeof value !== 'string') return null;
  const raw = value.trim();
  if (!raw) return null;
  if (raw.startsWith('/')) return raw;
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:'
      ? url.href
      : null;
  } catch {
    return null;
  }
};

const readSources = (value: unknown): AiSource[] => {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== 'object') return [];
    const record = item as Record<string, unknown>;
    const url = safeUrl(record.url ?? record.link);
    const title =
      typeof record.title === 'string' && record.title.trim()
        ? record.title.trim()
        : typeof record.name === 'string' && record.name.trim()
          ? record.name.trim()
          : url;
    if (!url || !title) return [];
    return [{ title, url }];
  });
};

const streamText = (payload: unknown): string => {
  if (typeof payload === 'string') return payload;
  if (!payload || typeof payload !== 'object') return '';
  const record = payload as Record<string, unknown>;
  if (typeof record.text === 'string') return record.text;
  if (typeof record.response === 'string') return record.response;
  return '';
};

export function initializeAiChat() {
  const dialog = document.getElementById('ai-chat');
  const trigger = document.getElementById('ai-chat-trigger');
  const mask = document.getElementById('ai-chat-mask');
  const form = document.getElementById('ai-chat-form');
  const input = document.getElementById('ai-chat-input');
  const send = document.getElementById('ai-chat-send');
  const messages = document.getElementById('ai-chat-messages');
  const empty = document.getElementById('ai-chat-empty');
  const suggestions = document.getElementById('ai-chat-suggestions');
  const clearButton = document.getElementById('ai-chat-clear');
  const closeButton = document.getElementById('ai-chat-close');
  if (
    !dialog ||
    !trigger ||
    !mask ||
    !messages ||
    !empty ||
    !clearButton ||
    !closeButton ||
    !(form instanceof HTMLFormElement) ||
    !(input instanceof HTMLTextAreaElement) ||
    !(send instanceof HTMLButtonElement)
  )
    return;

  const config = Solitude.config.ai;
  const endpoint = `${String(config.endpoint ?? '')
    .trim()
    .replace(/\/+$/, '')}/ask`;
  const maxHistory = Math.min(
    12,
    Math.max(0, Number(config.maxHistory) || 6),
  );
  const turns: ChatTurn[] = [];
  let open = false;
  let busy = false;
  let composing = false;
  let generation = 0;
  let controller: AbortController | null = null;
  let releaseModal: ((restoreFocus?: boolean) => void) | null = null;

  const nearBottom = () =>
    messages.scrollHeight - messages.scrollTop - messages.clientHeight < 96;
  const scrollToBottom = () => {
    messages.scrollTop = messages.scrollHeight;
  };
  const autoGrow = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  };
  const setBusy = (value: boolean) => {
    busy = value;
    send.disabled = value;
    input.setAttribute('aria-busy', String(value));
  };

  const createTurn = (
    role: ChatTurn['role'],
    content: string,
    sources: AiSource[] = [],
    pending = false,
  ): RenderedTurn => {
    const row = document.createElement('div');
    row.className = `ai-chat-msg ai-chat-msg--${role}`;
    if (pending) row.classList.add('is-pending');
    const bubble = document.createElement('div');
    bubble.className = 'ai-chat-bubble';
    const text = document.createElement('div');
    text.className = 'ai-chat-text';
    text.textContent = content;
    bubble.append(text);
    let typing: HTMLElement | null = null;
    if (role === 'assistant') {
      typing = document.createElement('span');
      typing.className = 'ai-chat-typing';
      typing.setAttribute('aria-hidden', 'true');
      typing.append(
        document.createElement('i'),
        document.createElement('i'),
        document.createElement('i'),
      );
      bubble.append(typing);
    }
    if (role === 'assistant' && sources.length) {
      bubble.append(renderSources(sources));
    }
    row.append(bubble);
    return { row, text, bubble, typing };
  };

  const renderSources = (sources: AiSource[]) => {
    const list = document.createElement('div');
    list.className = 'ai-chat-sources';
    const label = document.createElement('span');
    label.className = 'ai-chat-sources-label';
    label.textContent = '参考文章';
    list.append(label);
    sources.forEach((source, index) => {
      const link = document.createElement('a');
      link.className = 'ai-chat-source';
      link.href = source.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const badge = document.createElement('span');
      badge.className = 'ai-chat-source-index';
      badge.textContent = String(index + 1);
      const title = document.createElement('span');
      title.className = 'ai-chat-source-title';
      title.textContent = source.title;
      link.append(badge, title);
      list.append(link);
    });
    return list;
  };

  const openChat = () => {
    if (open || !dialog.isConnected) return;
    open = true;
    dialog.classList.add('is-open');
    mask.classList.add('is-open');
    document.documentElement.classList.add('ai-chat-open');
    releaseModal = modalSession(dialog, closeChat, [mask]);
    window.requestAnimationFrame(() => {
      if (open) input.focus({ preventScroll: true });
    });
  };

  const closeChat = (restoreFocus = true) => {
    if (!open) return;
    open = false;
    dialog.classList.remove('is-open');
    mask.classList.remove('is-open');
    document.documentElement.classList.remove('ai-chat-open');
    releaseModal?.(restoreFocus);
    releaseModal = null;
  };

  const consumeStream = async (
    response: Response,
    onEvent: (event: string, data: unknown) => void,
  ) => {
    if (!response.body) throw new Error('浏览器不支持流式响应');
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let eventName = 'message';
    let dataLines: string[] = [];
    const dispatch = () => {
      if (!dataLines.length) {
        eventName = 'message';
        return;
      }
      const raw = dataLines.join('\n');
      dataLines = [];
      let data: unknown = raw;
      try {
        data = JSON.parse(raw);
      } catch {
        /* 保留原始文本 */
      }
      onEvent(eventName, data);
      eventName = 'message';
    };
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
          const line = buffer.slice(0, newline).replace(/\r$/, '');
          buffer = buffer.slice(newline + 1);
          if (line === '') dispatch();
          else if (line.startsWith('event:'))
            eventName = line.slice(6).trim() || 'message';
          else if (line.startsWith('data:'))
            dataLines.push(line.slice(5).trimStart());
          newline = buffer.indexOf('\n');
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        const line = buffer.replace(/\r$/, '');
        if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
        dispatch();
      } else if (dataLines.length) {
        dispatch();
      }
    } finally {
      reader.releaseLock?.();
    }
  };

  const finishTurn = (turn: ChatTurn, rendered: RenderedTurn) => {
    rendered.row.classList.remove('is-pending');
    rendered.typing?.remove();
    if (turn.role === 'assistant' && turn.sources.length) {
      rendered.bubble.append(renderSources(turn.sources));
    }
    rendered.text.textContent = turn.content;
  };

  const ask = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || busy) return;
    if (!open) openChat();
    empty.classList.add('is-hidden');
    setBusy(true);
    input.value = '';
    autoGrow();

    const history = turns.slice(-maxHistory).map(({ role, content }) => ({
      role,
      content,
    }));
    const userTurn: ChatTurn = { role: 'user', content: question, sources: [] };
    turns.push(userTurn);
    messages.append(createTurn('user', question).row);
    scrollToBottom();

    const assistantTurn: ChatTurn = {
      role: 'assistant',
      content: '',
      sources: [],
    };
    const rendered = createTurn('assistant', '', [], true);
    messages.append(rendered.row);
    scrollToBottom();

    controller = new AbortController();
    const requestGeneration = generation;
    let failed = false;
    let finished = false;
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        },
        body: JSON.stringify({ question, history, stream: true }),
        signal: controller.signal,
      });
      if (!response.ok) {
        let message = `请求失败（HTTP ${response.status}）`;
        try {
          const payload = (await response.json()) as {
            error?: string;
            message?: string;
          };
          message = payload?.error || payload?.message || message;
        } catch {
          /* 忽略非 JSON 错误体 */
        }
        throw new Error(message);
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('text/event-stream') || !response.body) {
        const payload = (await response.json()) as {
          answer?: string;
          response?: string;
          sources?: unknown;
        };
        assistantTurn.content = String(
          payload?.answer ?? payload?.response ?? '',
        ).trim();
        assistantTurn.sources = readSources(payload?.sources);
        finished = true;
      } else {
        await consumeStream(response, (event, data) => {
          if (event === 'sources') {
            assistantTurn.sources = readSources(data);
            return;
          }
          if (event === 'delta') {
            const chunk = streamText(data);
            if (!chunk) return;
            const stick = nearBottom();
            assistantTurn.content += chunk;
            rendered.row.classList.remove('is-pending');
            rendered.typing?.remove();
            rendered.text.textContent = assistantTurn.content;
            if (stick) scrollToBottom();
            return;
          }
          if (event === 'error') {
            const record =
              data && typeof data === 'object'
                ? (data as Record<string, unknown>)
                : {};
            throw new Error(
              typeof record.message === 'string'
                ? record.message
                : 'AI 回答生成中断，请稍后重试。',
            );
          }
          if (event === 'done') {
            finished = true;
          }
        });
        if (!finished) finished = true;
      }
      if (!assistantTurn.content.trim()) {
        assistantTurn.content = '（没有收到回答，请稍后再试）';
      }
    } catch (error) {
      const aborted =
        error instanceof DOMException && error.name === 'AbortError';
      if (aborted) {
        if (!assistantTurn.content.trim()) {
          assistantTurn.content = '已停止生成。';
        }
        finished = Boolean(assistantTurn.content.trim()) && !failed;
      } else {
        failed = true;
        console.error('[ai-chat] request failed:', error);
        const message =
          error instanceof Error ? error.message : '请稍后再试';
        assistantTurn.content = `请求失败：${message}`;
      }
    } finally {
      controller = null;
      finishTurn(assistantTurn, rendered);
      if (
        requestGeneration === generation &&
        assistantTurn.content.trim() &&
        !failed
      )
        turns.push(assistantTurn);
      scrollToBottom();
      setBusy(false);
      if (open) input.focus({ preventScroll: true });
    }
  };

  lifecycle.listen(trigger, 'click', () => {
    if (open) closeChat();
    else openChat();
  });
  lifecycle.listen(mask, 'click', () => closeChat());
  lifecycle.listen(closeButton, 'click', () => closeChat());
  lifecycle.listen(clearButton, 'click', () => {
    generation++;
    controller?.abort();
    turns.length = 0;
    messages
      .querySelectorAll('.ai-chat-msg')
      .forEach((node) => node.remove());
    empty.classList.remove('is-hidden');
    setBusy(false);
    input.value = '';
    autoGrow();
    input.focus();
  });
  lifecycle.listen(suggestions, 'click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLButtonElement>('.ai-chat-suggestion');
    const question = button?.dataset.question?.trim();
    if (question) void ask(question);
  });
  lifecycle.listen(input, 'compositionstart', () => {
    composing = true;
  });
  lifecycle.listen(input, 'compositionend', () => {
    composing = false;
  });
  lifecycle.listen(input, 'input', autoGrow);
  lifecycle.listen(input, 'keydown', (event) => {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.isComposing &&
      !composing
    ) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  lifecycle.listen(form, 'submit', (event) => {
    event.preventDefault();
    if (busy) return;
    const question = input.value.trim();
    if (question) void ask(question);
  });
  lifecycle.listen(dialog, 'keydown', (event) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeChat();
    }
  });
  lifecycle.add(() => {
    controller?.abort();
    if (open) closeChat(false);
  });
  autoGrow();
}
