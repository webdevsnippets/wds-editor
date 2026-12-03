import { describe, it, expect, afterEach } from 'vitest';
import { TextSelection, NodeSelection } from 'prosemirror-state';
import { parseHtml, serializeHtml } from '../src/html';
import { WDSEditor, plainTextSlice } from '../src/editor';
import { insertTable, nextCellOrAddRow, imageToFigure, figureToImage } from '../src/commands';

const roundTrip = (html: string) => serializeHtml(parseHtml(html));

let editor: WDSEditor | null = null;
afterEach(() => {
  editor?.destroy();
  editor = null;
  document.body.innerHTML = '';
});
const make = (html: string) => {
  document.body.innerHTML = `<textarea id="c">${html}</textarea>`;
  editor = WDSEditor.init({ selector: '#c' });
  return editor;
};

describe('tables', () => {
  it('round trips header cells, spans and paragraphs', () => {
    const html = roundTrip('<table><tr><th>A</th><th>B</th></tr><tr><td colspan="2">x <b>y</b></td></tr></table>');
    expect(html).toBe('<table><tbody><tr><th><p>A</p></th><th><p>B</p></th></tr><tr><td colspan="2"><p>x <strong>y</strong></p></td></tr></tbody></table>');
  });

  it('inserts a table with a header row and puts the cursor in the first cell', () => {
    const e = make('<p></p>');
    e.exec(insertTable(2, 3));
    expect(e.getHTML()).toBe('<table><tbody><tr><th><p></p></th><th><p></p></th><th><p></p></th></tr><tr><td><p></p></td><td><p></p></td><td><p></p></td></tr></tbody></table><p></p>');
    expect(e.view.state.selection.$from.parent.type.name).toBe('paragraph');
    expect(e.view.state.selection.$from.node(-1).type.name).toBe('table_header');
  });

  it('Tab in the last cell adds a row', () => {
    const e = make('<table><tr><td>a</td><td>b</td></tr></table><p>after</p>');
    const view = e.view;
    // cursor into "b"
    let posB = 0;
    view.state.doc.descendants((n, p) => {
      if (n.isText && n.text === 'b') posB = p;
    });
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, posB + 1)));
    e.exec(nextCellOrAddRow);
    expect(e.getHTML()).toBe('<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p></p></td><td><p></p></td></tr></tbody></table><p>after</p>');
  });
});

describe('figures', () => {
  it('round trips image, caption and alignment', () => {
    expect(roundTrip('<figure style="float:right"><img src="/a.jpg" alt="A" width="300"><figcaption>Our <em>team</em></figcaption></figure>')).toBe(
      '<figure style="float: right; margin: 0 0 1em 1em"><img src="/a.jpg" alt="A" width="300"><figcaption>Our <em>team</em></figcaption></figure>'
    );
    expect(roundTrip('<figure><img src="/a.jpg"></figure>')).toBe('<figure><img src="/a.jpg" alt=""><figcaption></figcaption></figure>');
  });

  it('drops figures with unsafe images', () => {
    expect(roundTrip('<figure><img src="javascript:alert(1)"><figcaption>x</figcaption></figure><p>ok</p>')).toBe('<p>x</p><p>ok</p>');
  });

  it('converts an image to a figure and back without losing the caption', () => {
    const e = make('<p><img src="/a.jpg" alt="A"></p>');
    const view = e.view;
    const image = view.state.doc.nodeAt(1)!;
    view.dispatch(imageToFigure(view.state.tr, 1, image.attrs));
    expect(e.getHTML()).toBe('<figure><img src="/a.jpg" alt="A"><figcaption></figcaption></figure>');
    view.dispatch(view.state.tr.insertText('Caption'));
    expect(e.getHTML()).toBe('<figure><img src="/a.jpg" alt="A"><figcaption>Caption</figcaption></figure>');
    const figure = view.state.doc.nodeAt(0)!;
    view.dispatch(figureToImage(view.state.tr, 0, figure, figure.attrs));
    expect(e.getHTML()).toBe('<p><img src="/a.jpg" alt="A"></p><p>Caption</p>');
    expect(view.state.selection instanceof NodeSelection).toBe(true);
  });

  it('inserts an image with a caption', () => {
    const e = make('<p>text</p>');
    e.view.dispatch(e.view.state.tr.setSelection(TextSelection.atEnd(e.view.state.doc)));
    e.insertImage({ src: '/b.png', alt: 'B', caption: true });
    expect(e.getHTML()).toBe('<p>text</p><figure><img src="/b.png" alt="B"><figcaption></figcaption></figure>');
  });
});

describe('plain text paste', () => {
  it('turns text into paragraphs and line breaks', () => {
    const slice = plainTextSlice('One\nline two\r\n\r\nSecond <b>para</b>');
    expect(slice.content.childCount).toBe(2);
    expect(slice.content.child(0).childCount).toBe(3);
    expect(slice.content.child(1).textContent).toBe('Second <b>para</b>');
  });

  it('toggles from the toolbar', () => {
    const e = make('<p>a</p>');
    const button = e.root.querySelector<HTMLButtonElement>('[data-item=pasteText]')!;
    button.click();
    expect(e.isPlainPaste()).toBe(true);
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});
