'use client';

import { createElement, forwardRef, useEffect, useRef, type CSSProperties, type ForwardedRef } from 'react';
import { WDSEditor, type Theme, type WDSEditorOptions } from 'wds-editor';

export { WDSEditor };

/** Editor options without the ones the component manages itself. */
export type WdsEditorOptions = Omit<WDSEditorOptions, 'selector' | 'content' | 'onChange' | 'readOnly' | 'theme'>;

export interface WdsEditorProps {
  /** HTML content (controlled). Pair it with onChange. */
  value?: string;
  /** Initial HTML for an uncontrolled editor. */
  defaultValue?: string;
  /** Called with the clean HTML after every change. */
  onChange?: (html: string, editor: WDSEditor) => void;
  /** Called once the editor exists (also after it is re-created). */
  onInit?: (editor: WDSEditor) => void;
  onFocus?: (editor: WDSEditor) => void;
  onBlur?: (editor: WDSEditor) => void;
  /** Read-only mode; can change at any time. */
  disabled?: boolean;
  /** "light", "dark" or "auto"; can change at any time. */
  theme?: Theme;
  /** All other WDS Editor options. They are read when the editor is created: change the component key to apply new ones. */
  options?: WdsEditorOptions;
  /** id of the host element; also used as the autosave key. */
  id?: string;
  className?: string;
  style?: CSSProperties;
}

function assignRef<T>(ref: ForwardedRef<T>, value: T): void {
  if (typeof ref === 'function') ref(value);
  else if (ref) ref.current = value;
}

/**
 * WDS Editor as a React component.
 *
 * ```tsx
 * const [html, setHtml] = useState('<p>Hello</p>');
 * <WdsEditor value={html} onChange={setHtml} options={{ height: 400 }} />
 * ```
 */
export const WdsEditor = forwardRef<WDSEditor | null, WdsEditorProps>(function WdsEditor(props, ref) {
  const host = useRef<HTMLDivElement>(null);
  const editorRef = useRef<WDSEditor | null>(null);
  // The latest props for the editor's callbacks, so they never call a stale handler
  const latest = useRef(props);
  latest.current = props;
  // The HTML the editor holds: a value prop equal to it needs no update (no cursor jump)
  const html = useRef<string>(props.value ?? props.defaultValue ?? '');
  // True while the value prop is written into the editor: that is not a user change
  const applying = useRef(false);

  useEffect(() => {
    const p = latest.current;
    const editor = new WDSEditor(host.current!, {
      ...p.options,
      content: html.current,
      readOnly: !!p.disabled,
      theme: p.theme,
      onChange: (value, instance) => {
        html.current = value;
        if (!applying.current) latest.current.onChange?.(value, instance);
      }
    });
    editor.on('focus', (e) => latest.current.onFocus?.(e));
    editor.on('blur', (e) => latest.current.onBlur?.(e));
    editorRef.current = editor;
    assignRef(ref, editor);
    p.onInit?.(editor);
    return () => {
      // onChange keeps html current, so a re-mount (React StrictMode) starts with the latest content
      editor.destroy();
      editorRef.current = null;
      assignRef(ref, null);
    };
    // Options are read once; the key prop re-creates the editor
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const editor = editorRef.current;
    if (!editor || props.value === undefined || props.value === html.current) return;
    html.current = props.value;
    applying.current = true;
    try {
      editor.setHTML(props.value);
    } finally {
      applying.current = false;
    }
  }, [props.value]);

  useEffect(() => {
    const editor = editorRef.current;
    if (editor && editor.isReadOnly() !== !!props.disabled) editor.setReadOnly(!!props.disabled);
  }, [props.disabled]);

  useEffect(() => {
    if (editorRef.current && props.theme) editorRef.current.root.dataset.theme = props.theme;
  }, [props.theme]);

  return createElement('div', { ref: host, id: props.id, className: props.className, style: props.style });
});

export default WdsEditor;
