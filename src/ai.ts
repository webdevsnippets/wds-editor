/**
 * AI assistant, bring your own server: the editor never talks to an AI provider and never sees an API key. It sends
 * { action, text, prompt?, language? } to your endpoint (or calls your function); your server adds the instructions,
 * calls the model it wants and returns Markdown, as JSON { text } or as a stream (text/plain or text/event-stream).
 * Ready servers for ASP.NET Core, Node, Python and PHP are in examples/.
 */

export type AiActionId =
  | 'improve'
  | 'fix'
  | 'shorten'
  | 'lengthen'
  | 'simplify'
  | 'professional'
  | 'friendly'
  | 'summarize'
  | 'translate'
  | 'continue'
  | 'custom';

export interface AiRequest {
  /** What to do. "custom" carries the instruction in prompt. */
  action: AiActionId;
  /** The selected text (or the paragraph with the cursor) as Markdown. For "continue": the text before the cursor. */
  text: string;
  /** Instruction for "custom" (typed by the user, or from a custom action). */
  prompt?: string;
  /** Target language for "translate", as shown in the list ("Deutsch", "English"). */
  language?: string;
  /** The editor's UI language code ("tr"), a hint for the answer's language when the text is very short. */
  locale?: string;
}

/** Your own menu entry: sent as action "custom" with this prompt. */
export interface AiCustomAction {
  label: string;
  prompt: string;
}

export interface AiOptions {
  /** Your endpoint. POST JSON AiRequest; answers JSON { text }, text/plain or text/event-stream with Markdown. */
  url?: string;
  /**
   * Instead of url: your own function. Return the Markdown, a Promise of it, or an async iterable of chunks (streaming).
   * The signal aborts when the user presses Stop or closes the panel.
   */
  request?: (request: AiRequest, signal: AbortSignal) => string | Promise<string> | AsyncIterable<string>;
  /** Extra request headers for url, e.g. { 'X-CSRF-Token': token }. Cookies of your site are sent (same origin). */
  headers?: Record<string, string>;
  /**
   * Menu entries in order: built-in action names, "|" for a separator, or { label, prompt } for your own.
   * Default: improve, fix, shorten, lengthen, simplify, |, professional, friendly, |, summarize, translate, |, continue, custom.
   */
  actions?: Array<AiActionId | '|' | AiCustomAction>;
  /** Target languages of "translate". Default: English, Türkçe, Deutsch, Français, Español, Português, Italiano, Русский, 中文, 日本語, العربية. */
  languages?: string[];
  /** Longest text sent, in characters. Default 12000. */
  maxLength?: number;
}

export const DEFAULT_AI_ACTIONS: Array<AiActionId | '|'> = [
  'improve', 'fix', 'shorten', 'lengthen', 'simplify', '|', 'professional', 'friendly', '|', 'summarize', 'translate', '|', 'continue', 'custom'
];

export const DEFAULT_AI_LANGUAGES = ['English', 'Türkçe', 'Deutsch', 'Français', 'Español', 'Português', 'Italiano', 'Русский', '中文', '日本語', 'العربية'];

const ACTIONS = new Set<string>(['improve', 'fix', 'shorten', 'lengthen', 'simplify', 'professional', 'friendly', 'summarize', 'translate', 'continue', 'custom']);

export interface NormalizedAiOptions {
  url: string | null;
  request: AiOptions['request'] | null;
  headers: Record<string, string>;
  actions: Array<AiActionId | '|' | AiCustomAction>;
  languages: string[];
  maxLength: number;
}

export function normalizeAiOptions(value: AiOptions | undefined): NormalizedAiOptions | null {
  if (!value || (!value.url && typeof value.request !== 'function')) return null;
  const actions = (value.actions ?? DEFAULT_AI_ACTIONS).filter(
    (a) => a === '|' || (typeof a === 'string' ? ACTIONS.has(a) : !!a && typeof a.label === 'string' && typeof a.prompt === 'string' && !!a.prompt.trim())
  );
  // No separators at the ends or twice in a row
  const tidy = actions.filter((a, i) => a !== '|' || (i > 0 && i < actions.length - 1 && actions[i - 1] !== '|'));
  return {
    url: value.url ?? null,
    request: typeof value.request === 'function' ? value.request : null,
    headers: { ...(value.headers ?? {}) },
    actions: tidy,
    languages: value.languages?.filter((l) => typeof l === 'string' && l.trim()) ?? DEFAULT_AI_LANGUAGES,
    maxLength: Math.max(200, value.maxLength ?? 12000)
  };
}

/** Reads text chunks from a fetch response: JSON { text }, text/event-stream ("data:" lines) or plain text. */
export async function* readAiResponse(response: Response): AsyncGenerator<string> {
  const type = response.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const data = (await response.json()) as { text?: unknown; content?: unknown };
    const text = typeof data?.text === 'string' ? data.text : typeof data?.content === 'string' ? data.content : '';
    if (text) yield text;
    return;
  }
  if (!response.body) {
    yield await response.text();
    return;
  }
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  if (!type.includes('text/event-stream')) {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      if (value) yield value;
    }
  }
  // Server-sent events: each "data:" line is a chunk; JSON data may be { text } (or { delta }); [DONE] ends it
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? '';
    const events = buffer.split(/\r?\n\r?\n/);
    buffer = done ? '' : events.pop()!;
    for (const event of events) {
      const data = event
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(line.startsWith('data: ') ? 6 : 5))
        .join('\n');
      if (!data || data === '[DONE]') continue;
      if (/^\s*[{"]/.test(data)) {
        try {
          const parsed = JSON.parse(data) as { text?: unknown; delta?: unknown; error?: unknown } | string;
          if (typeof parsed === 'string') yield parsed;
          else if (typeof parsed?.error === 'string') throw new Error(parsed.error);
          else if (typeof parsed?.text === 'string') yield parsed.text;
          else if (typeof parsed?.delta === 'string') yield parsed.delta;
          continue;
        } catch (error) {
          if (error instanceof SyntaxError) yield data;
          else throw error;
          continue;
        }
      }
      yield data;
    }
    if (done) return;
  }
}

/** Error messages a server may send back: JSON { error } or the response text. */
async function errorMessage(response: Response): Promise<string> {
  const text = (await response.text().catch(() => '')).trim();
  try {
    const data = JSON.parse(text) as { error?: unknown; message?: unknown };
    const message = typeof data.error === 'string' ? data.error : typeof data.message === 'string' ? data.message : '';
    if (message) return message.slice(0, 300);
  } catch {
    // not JSON
  }
  return text && text.length < 300 && !text.startsWith('<') ? text : `HTTP ${response.status}`;
}

/** Runs a request through the configured function or endpoint and yields the answer in chunks. */
export async function* runAi(options: NormalizedAiOptions, request: AiRequest, signal: AbortSignal): AsyncGenerator<string> {
  if (options.request) {
    const result = options.request(request, signal);
    if (result && typeof (result as AsyncIterable<string>)[Symbol.asyncIterator] === 'function') {
      for await (const chunk of result as AsyncIterable<string>) {
        if (signal.aborted) return;
        if (typeof chunk === 'string') yield chunk;
      }
    } else {
      const text = await result;
      if (typeof text === 'string') yield text;
    }
    return;
  }
  const response = await fetch(options.url!, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream, text/plain, application/json', ...options.headers },
    body: JSON.stringify(request),
    signal
  });
  if (!response.ok) throw new Error(await errorMessage(response));
  yield* readAiResponse(response);
}
