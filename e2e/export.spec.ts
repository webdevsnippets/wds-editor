import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

/** Rich content with a PNG and a WebP image (made on a canvas, so no network is needed). */
async function setup(page: Page) {
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate(async () => {
    const Editor = window.editor.constructor as typeof WDSEditor;
    window.editor.destroy();
    localStorage.clear();
    document.body.innerHTML = '';
    const image = async (type: string, color: string) => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 320;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, 640, 320);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 48px sans-serif';
      ctx.fillText(type, 40, 180);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type));
      return URL.createObjectURL(blob!);
    };
    const png = await image('image/png', '#2563eb');
    const webp = await image('image/webp', '#16a34a');
    const host = document.createElement('div');
    document.body.append(host);
    window.editor = Editor.init({
      selector: host,
      content:
        '<h1>Quarterly report</h1>' +
        '<p>Text with <strong>bold</strong>, <em>italic</em>, <u>underline</u>, <s>strike</s>, <span style="color: #dc2626">red</span>, ' +
        '<mark style="background-color: #fef08a">highlight</mark>, H<sub>2</sub>O, x<sup>2</sup>, <code>code()</code> and <a href="https://webdevsnippets.com/wds-editor">a link</a>.</p>' +
        '<h2>Lists</h2><ul><li><p>First</p><ul><li><p>Nested</p></li></ul></li><li><p>Second</p></li></ul>' +
        '<ol start="3"><li><p>Three</p></li><li><p>Four</p></li></ol>' +
        '<ul data-type="taskList"><li data-checked="true"><p>Done</p></li><li data-checked="false"><p>Open</p></li></ul>' +
        '<blockquote><p>A quote.</p></blockquote>' +
        '<pre><code class="language-js">const a = 1;\nconsole.log(a);</code></pre>' +
        '<h2>Table</h2><table><tr><th>Region</th><th>Q1</th><th>Q2</th></tr><tr><td colspan="2"><p>Merged</p></td><td rowspan="2"><p>Tall</p></td></tr><tr><td><p>EU</p></td><td><p>12</p></td></tr></table>' +
        `<h2>Images</h2><p style="text-align: center"><img src="${png}" alt="Blue PNG" width="320"></p>` +
        `<figure style="display: table; margin-left: auto; margin-right: auto"><img src="${webp}" alt="Green WebP"><figcaption>A WebP image, converted</figcaption></figure>` +
        '<hr><p style="text-align: right">The end.</p>'
    });
  });
}

test.describe('export', () => {
  test('Word: the export menu downloads a .docx with every part and both images', async ({ page }) => {
    await setup(page);
    await page.locator('.wds-editor > .wds-toolbar [data-item="export"]').click();
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Word document (.docx)', 'PDF or print', 'HTML file']);
    const [download] = await Promise.all([page.waitForEvent('download'), menu.getByRole('menuitem', { name: 'Word document (.docx)' }).click()]);
    expect(download.suggestedFilename()).toBe('Quarterly-report.docx');
    const path = test.info().outputPath('Quarterly-report.docx');
    await download.saveAs(path);
    const { readFileSync } = await import('node:fs');
    const bytes = readFileSync(path);
    expect(bytes.subarray(0, 2).toString()).toBe('PK');
    const names = bytes.toString('latin1').match(/word\/media\/image\d\.(?:png|jpg|gif)/g) ?? [];
    expect(new Set(names)).toEqual(new Set(['word/media/image1.png', 'word/media/image2.png']));
    // keep a copy for opening in Word
    const { copyFileSync, mkdirSync } = await import('node:fs');
    mkdirSync('test-results', { recursive: true });
    copyFileSync(path, 'test-results/export-sample.docx');
  });

  test('HTML: downloads a standalone page', async ({ page }) => {
    await setup(page);
    const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.editor.downloadHtml())]);
    expect(download.suggestedFilename()).toBe('Quarterly-report.html');
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(await download.path(), 'utf8');
    expect(html).toContain('<title>Quarterly report</title>');
    expect(html).toContain('<h1>Quarterly report</h1>');
  });

  test('PDF: prints the content from a hidden frame', async ({ page }) => {
    await setup(page);
    // The print dialog cannot be driven, so window.print in the frame is replaced to look at what would print
    const result = await page.evaluate(async () => {
      const seen: { title: string; text: string; images: number; css: boolean }[] = [];
      const observer = new MutationObserver(() => {
        const frame = document.querySelector('iframe[aria-hidden="true"]') as HTMLIFrameElement | null;
        const win = frame?.contentWindow as (Window & { __patched?: boolean }) | null;
        if (win && !win.__patched) {
          win.__patched = true;
          win.print = () => {
            const doc = frame!.contentDocument!;
            seen.push({
              title: doc.title,
              text: doc.body.textContent ?? '',
              images: [...doc.images].filter((img) => img.complete && img.naturalWidth > 0).length,
              css: doc.adoptedStyleSheets.length > 0
            });
          };
        }
      });
      observer.observe(document.body, { childList: true });
      await window.editor.print();
      observer.disconnect();
      return seen;
    });
    expect(result).toHaveLength(1);
    expect(result[0].title).toBe('Quarterly report');
    expect(result[0].text).toContain('The end.');
    expect(result[0].images).toBe(2);
    expect(result[0].css).toBe(true);
  });
});
