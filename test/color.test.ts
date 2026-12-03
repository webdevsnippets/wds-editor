import { describe, it, expect, afterEach } from 'vitest';
import { TextSelection } from 'prosemirror-state';
import { normalizeColor, highlightFromCss } from '../src/color';
import { parseHtml, serializeHtml } from '../src/html';
import { WDSEditor } from '../src/editor';
import { setMarkColor, markColor } from '../src/commands';

// jsdom rewrites style attributes as "rgb(...);" - browsers keep the hex value; compare in hex
const norm = (html: string) =>
  html.replace(/rgb\((\d+), (\d+), (\d+)\)/g, (_m, r, g, b) => '#' + [r, g, b].map((n: string) => (+n).toString(16).padStart(2, '0')).join('')).replace(/;"/g, '"');
const roundTrip = (html: string) => norm(serializeHtml(parseHtml(html)));

describe('color values', () => {
  it('normalizes hex, rgb and names', () => {
    expect(normalizeColor('#F00')).toBe('#ff0000');
    expect(normalizeColor('#2563EB')).toBe('#2563eb');
    expect(normalizeColor('rgb(37, 99, 235)')).toBe('#2563eb');
    expect(normalizeColor('rgb(37 99 235 / 100%)')).toBe('#2563eb');
    expect(normalizeColor('rgba(0, 0, 0, 0)')).toBeNull();
    expect(normalizeColor('transparent')).toBeNull();
    expect(normalizeColor('Red')).toBe('#ff0000');
    expect(normalizeColor('expression(alert(1))')).toBeNull();
    expect(highlightFromCss('yellow none repeat scroll 0% 0%')).toBe('#ffff00');
  });
});

describe('color marks in HTML', () => {
  it('round trips text color and highlight', () => {
    expect(roundTrip('<p><span style="color:#DC2626">red</span> <mark style="background-color:#bbf7d0">hl</mark> <mark>plain</mark></p>')).toBe(
      '<p><span style="color: #dc2626">red</span> <mark style="background-color: #bbf7d0">hl</mark> <mark style="background-color: #fef08a">plain</mark></p>'
    );
  });

  it('drops office defaults (black text, transparent / white backgrounds)', () => {
    expect(roundTrip('<p><span style="color:#000000;background-color:transparent">a</span><span style="color:windowtext">b</span><span style="background:white">c</span></p>')).toBe('<p>abc</p>');
  });

  it('keeps Word highlights and font colors', () => {
    expect(roundTrip('<p><span style="background:yellow">w</span><font color="#2563eb">f</font></p>')).toBe(
      '<p><mark style="background-color: #ffff00">w</mark><span style="color: #2563eb">f</span></p>'
    );
  });

  it('does not turn link colors into color marks', () => {
    expect(roundTrip('<p><a href="https://a.co" style="color:#0563c1">link</a></p>')).toBe('<p><a href="https://a.co">link</a></p>');
  });

  it('never outputs unsafe style values', () => {
    expect(roundTrip('<p><span style="color: red; background: url(javascript:alert(1))">x</span></p>')).toBe('<p><span style="color: #ff0000">x</span></p>');
  });
});

describe('color commands', () => {
  // jsdom has no layout: scrollIntoView() needs these on text nodes and ranges
  const stub = { getClientRects: () => [], getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }) };
  for (const proto of [Text.prototype, Range.prototype] as unknown as Record<string, unknown>[]) {
    for (const [k, v] of Object.entries(stub)) if (!(k in proto)) proto[k] = v;
  }
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
  });

  it('applies, reports and removes colors', () => {
    document.body.innerHTML = '<textarea id="c"><p>hello world</p></textarea>';
    const e = (editor = WDSEditor.init({ selector: '#c' }));
    const view = e.view;
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 6)));
    e.exec(setMarkColor('textColor', '#2563eb'));
    e.exec(setMarkColor('highlight', '#fef08a'));
    expect(markColor(view.state, 'textColor')).toBe('#2563eb');
    expect(norm(e.getHTML())).toBe('<p><span style="color: #2563eb"><mark style="background-color: #fef08a">hello</mark></span> world</p>');
    expect(e.root.querySelector<HTMLElement>('[data-item=textColor]')!.style.getPropertyValue('--wds-swatch')).toBe('#2563eb');
    e.exec(setMarkColor('textColor', null));
    expect(norm(e.getHTML())).toBe('<p><mark style="background-color: #fef08a">hello</mark> world</p>');
    // mixed selection -> null
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1, 12)));
    expect(markColor(view.state, 'highlight')).toBeNull();
  });
});
