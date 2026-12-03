import { describe, it, expect } from 'vitest';
import { formatHtml, parseHtml, serializeHtml } from '../src/html';

const clean = (html: string) => serializeHtml(parseHtml(html));

describe('source view formatting', () => {
  it('indents tables and keeps single-paragraph cells on one line', () => {
    const html = clean('<table><tr><th>Feature</th><th>Free</th></tr><tr><td colspan="2">x <b>y</b></td></tr></table>');
    expect(formatHtml(html)).toBe(
      [
        '<table>',
        '  <tbody>',
        '    <tr>',
        '      <th><p>Feature</p></th>',
        '      <th><p>Free</p></th>',
        '    </tr>',
        '    <tr>',
        '      <td colspan="2"><p>x <strong>y</strong></p></td>',
        '    </tr>',
        '  </tbody>',
        '</table>'
      ].join('\n')
    );
  });

  it('keeps list items on one line and indents nested lists', () => {
    const html = clean('<ul><li>One</li><li>Two<ul><li>Two A</li></ul></li></ul><blockquote><p>Quote</p></blockquote>');
    expect(formatHtml(html)).toBe(
      [
        '<ul>',
        '  <li><p>One</p></li>',
        '  <li>',
        '    <p>Two</p>',
        '    <ul>',
        '      <li><p>Two A</p></li>',
        '    </ul>',
        '  </li>',
        '</ul>',
        '<blockquote>',
        '  <p>Quote</p>',
        '</blockquote>'
      ].join('\n')
    );
  });

  it('opens a cell with several paragraphs', () => {
    expect(formatHtml(clean('<table><tr><td><p>a</p><p>b</p></td></tr></table>'))).toContain('      <td>\n        <p>a</p>\n        <p>b</p>\n      </td>');
  });

  it('parses back to the same document', () => {
    const html = clean(
      '<h2>Title &amp; more</h2><p>Text with <a href="https://x.test">link</a>,&nbsp;space and <code>&lt;tag&gt;</code></p>' +
        '<figure style="float:right"><img src="/a.jpg" alt="A" width="300"><figcaption>Cap <em>tion</em></figcaption></figure>' +
        '<pre><code>line 1\n  line 2</code></pre><hr>' +
        '<ol><li><p>a</p><ul><li>b</li></ul></li></ol>' +
        '<table><tr><th>A</th><th>B</th></tr><tr><td colspan="2"><p>1</p><p>2</p></td></tr></table>' +
        '<blockquote><ul><li>q</li></ul></blockquote><p><img src="/b.png" alt=""></p>'
    );
    expect(clean(formatHtml(html))).toBe(html);
  });

  it('keeps code blocks untouched', () => {
    expect(formatHtml('<pre><code>a\n  b</code></pre>')).toBe('<pre><code>a\n  b</code></pre>');
  });
});
