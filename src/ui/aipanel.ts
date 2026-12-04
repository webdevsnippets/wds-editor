import { icons } from './icons';
import { format, type Messages } from '../i18n';
import { runAi, type AiActionId, type AiRequest, type NormalizedAiOptions } from '../ai';

export interface AiPanelOptions {
  t: Messages;
  ai: NormalizedAiOptions;
  /** Panel title: the chosen action's label. */
  title: string;
  action: AiActionId;
  /** Instruction of a custom menu entry (action "custom" without a prompt field). */
  prompt?: string;
  /** Markdown sent as text. */
  text: string;
  locale: string;
  /** "replace": the answer replaces the text (or goes below it); "insert": the answer goes at the cursor (continue). */
  mode: 'replace' | 'insert';
  /** Markdown → clean HTML for the preview (through the editor schema). */
  preview: (markdown: string) => string;
  onApply: (markdown: string, where: 'replace' | 'below') => void;
  onClose: () => void;
}

let uid = 0;

/**
 * The assistant panel: shows the answer while it streams in, then lets the user replace the text, insert the answer
 * below it, try again or ask for a change. Nothing reaches the document before the user chooses.
 */
export function openAiPanel(host: HTMLElement, o: AiPanelOptions): () => void {
  const t = o.t;
  const id = `wds-ai-${++uid}`;
  const dialog = document.createElement('dialog');
  dialog.className = 'wds-dialog wds-ai';
  dialog.setAttribute('aria-labelledby', `${id}-title`);

  const header = document.createElement('div');
  header.className = 'wds-dialog-header';
  const title = document.createElement('h2');
  title.id = `${id}-title`;
  title.innerHTML = icons.ai;
  title.append(document.createTextNode(o.title));
  const closeButton = iconButton(icons.close, t.close);
  header.append(title, closeButton);

  const body = document.createElement('div');
  body.className = 'wds-dialog-body wds-ai-body';

  // What the request needs before it can start: a language for "translate", an instruction for "custom"
  const ask = document.createElement('form');
  ask.className = 'wds-ai-ask';
  let language: HTMLSelectElement | null = null;
  let instruction: HTMLTextAreaElement | null = null;
  if (o.action === 'translate') {
    language = document.createElement('select');
    language.className = 'wds-input';
    language.id = `${id}-lang`;
    for (const name of o.ai.languages) language.append(new Option(name, name));
    ask.append(label(t.aiLanguageLabel, language.id), language);
  } else if (o.action === 'custom' && !o.prompt) {
    instruction = document.createElement('textarea');
    instruction.className = 'wds-input wds-ai-prompt';
    instruction.id = `${id}-prompt`;
    instruction.rows = 2;
    instruction.maxLength = 1000;
    instruction.placeholder = t.aiPromptPlaceholder;
    instruction.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        ask.requestSubmit();
      }
    });
    ask.append(label(t.aiPromptLabel, instruction.id), instruction);
  }
  const send = button(t.aiSend, 'wds-button wds-button-primary');
  send.type = 'submit';
  ask.append(send);

  // The text the assistant works on, folded away
  const original = document.createElement('details');
  original.className = 'wds-ai-original';
  const summary = document.createElement('summary');
  summary.textContent = t.aiSource;
  const originalText = document.createElement('div');
  originalText.className = 'wds-ai-original-text';
  originalText.textContent = o.text;
  original.append(summary, originalText);

  const result = document.createElement('div');
  result.className = 'wds-ai-result wds-content';
  result.setAttribute('aria-live', 'polite');
  result.setAttribute('aria-busy', 'false');
  result.hidden = true;

  const status = document.createElement('p');
  status.className = 'wds-ai-status';
  status.setAttribute('role', 'status');

  const refine = document.createElement('form');
  refine.className = 'wds-ai-refine';
  refine.hidden = true;
  const refineInput = document.createElement('input');
  refineInput.className = 'wds-input';
  refineInput.type = 'text';
  refineInput.maxLength = 1000;
  refineInput.placeholder = t.aiRefinePlaceholder;
  refineInput.setAttribute('aria-label', t.aiRefinePlaceholder);
  const refineSend = button(t.aiSend, 'wds-button');
  refineSend.type = 'submit';
  refine.append(refineInput, refineSend);

  const note = document.createElement('p');
  note.className = 'wds-hint wds-ai-note';
  note.textContent = t.aiNotice;

  if (ask.childElementCount > 1) body.append(ask);
  if (o.text) body.append(original);
  body.append(result, status, refine, note);

  const footer = document.createElement('div');
  footer.className = 'wds-dialog-footer';
  const retry = button(t.aiRetry, 'wds-button');
  const spacer = document.createElement('span');
  spacer.className = 'wds-spacer';
  const discard = button(t.aiDiscard, 'wds-button');
  const below = button(t.aiInsertBelow, 'wds-button');
  const apply = button(o.mode === 'insert' ? t.insert : t.aiReplace, 'wds-button wds-button-primary');
  const stop = button(t.aiStop, 'wds-button');
  footer.append(retry, spacer, discard, ...(o.mode === 'replace' ? [below] : []), stop, apply);

  dialog.append(header, body, footer);
  host.append(dialog);

  let answer = '';
  let controller: AbortController | null = null;
  let last: AiRequest | null = null;
  let frame = 0;
  let closed = false;

  const setBusy = (busy: boolean) => {
    result.setAttribute('aria-busy', String(busy));
    dialog.classList.toggle('is-busy', busy);
    stop.hidden = !busy;
    apply.hidden = busy;
    const ready = !busy && !!answer.trim();
    apply.disabled = below.disabled = !ready;
    below.hidden = busy;
    retry.disabled = busy || !last;
    refine.hidden = !ready;
    send.disabled = busy;
  };

  const paint = () => {
    frame = 0;
    result.hidden = !answer;
    result.innerHTML = o.preview(answer);
    result.scrollTop = result.scrollHeight;
  };

  const start = async (request: AiRequest) => {
    controller?.abort();
    const own = new AbortController();
    controller = own;
    last = request;
    answer = '';
    paint();
    status.textContent = t.aiWorking;
    status.classList.remove('is-error');
    setBusy(true);
    try {
      for await (const chunk of runAi(o.ai, request, own.signal)) {
        if (own.signal.aborted || closed) return;
        answer += chunk;
        if (!frame) frame = requestAnimationFrame(paint);
      }
      if (own.signal.aborted || closed) return;
      cancelAnimationFrame(frame);
      paint();
      status.textContent = answer.trim() ? '' : t.aiEmpty;
    } catch (error) {
      if (own.signal.aborted || closed) return;
      status.textContent = format(t.aiFailed, { error: error instanceof Error ? error.message : String(error) });
      status.classList.add('is-error');
    } finally {
      if (controller === own) {
        controller = null;
        if (!closed) {
          setBusy(false);
          (answer.trim() ? apply : retry).focus();
        }
      }
    }
  };

  const firstRequest = (): AiRequest | null => {
    const request: AiRequest = { action: o.action, text: o.text, locale: o.locale };
    if (language) request.language = language.value;
    if (o.prompt) request.prompt = o.prompt;
    if (instruction) {
      const value = instruction.value.trim();
      if (!value) {
        instruction.focus();
        return null;
      }
      request.prompt = value;
    }
    return request;
  };

  function close(): void {
    if (closed) return;
    closed = true;
    controller?.abort();
    cancelAnimationFrame(frame);
    if (dialog.open) dialog.close();
    dialog.remove();
    o.onClose();
  }

  ask.addEventListener('submit', (event) => {
    event.preventDefault();
    const request = firstRequest();
    if (request) void start(request);
  });
  refine.addEventListener('submit', (event) => {
    event.preventDefault();
    const value = refineInput.value.trim();
    if (!value || !answer.trim()) return;
    refineInput.value = '';
    // A change to the answer: the current answer becomes the text, the request is the instruction
    void start({ action: 'custom', text: answer, prompt: value, locale: o.locale });
  });
  retry.addEventListener('click', () => last && void start(last));
  stop.addEventListener('click', () => {
    controller?.abort();
    controller = null;
    status.textContent = '';
    setBusy(false);
  });
  apply.addEventListener('click', () => {
    if (!answer.trim()) return;
    const text = answer;
    close();
    o.onApply(text, 'replace');
  });
  below.addEventListener('click', () => {
    if (!answer.trim()) return;
    const text = answer;
    close();
    o.onApply(text, 'below');
  });
  discard.addEventListener('click', close);
  closeButton.addEventListener('click', close);
  dialog.addEventListener('close', close);
  dialog.addEventListener('cancel', (event) => {
    // Escape first stops a running answer, the second Escape closes
    if (controller) {
      event.preventDefault();
      stop.click();
    }
  });

  dialog.showModal();
  setBusy(false);
  retry.disabled = true;
  if (ask.childElementCount > 1) (instruction ?? language)!.focus();
  else {
    const request = firstRequest();
    if (request) void start(request);
  }
  return close;
}

function button(text: string, className: string): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = className;
  el.textContent = text;
  return el;
}

function iconButton(icon: string, text: string): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'wds-icon-button';
  el.setAttribute('aria-label', text);
  el.innerHTML = icon;
  return el;
}

function label(text: string, htmlFor: string): HTMLLabelElement {
  const el = document.createElement('label');
  el.className = 'wds-label';
  el.htmlFor = htmlFor;
  el.textContent = text;
  return el;
}
