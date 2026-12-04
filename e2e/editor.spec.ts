import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

const mod = process.platform === 'darwin' ? 'Meta' : 'Control';

async function open(page: Page, html = '<p></p>') {
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate((h) => window.editor.setHTML(h), html);
  await page.locator('.wds-content').click();
}

const getHTML = (page: Page) => page.evaluate(() => window.editor.getHTML());
const tool = (page: Page, name: string) => page.locator(`.wds-editor > .wds-toolbar [data-item="${name}"]`);

/** A real PNG made by the browser's canvas, as upload payload. */
async function makePng(page: Page, w: number, h: number, label: string) {
  const dataUrl = await page.evaluate(
    ([w, h, label]) => {
      const c = document.createElement('canvas');
      c.width = w as number;
      c.height = h as number;
      const g = c.getContext('2d')!;
      g.fillStyle = '#4f46e5';
      g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#fff';
      g.font = 'bold 48px sans-serif';
      g.fillText(label as string, 20, 80);
      return c.toDataURL('image/png');
    },
    [w, h, label] as const
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

test.describe('typing and formatting', () => {
  test('markdown shortcuts, bold and lists', async ({ page }) => {
    await open(page);
    await page.keyboard.type('## Title');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Hello ');
    await page.keyboard.press(`${mod}+b`);
    await page.keyboard.type('bold');
    await page.keyboard.press(`${mod}+b`);
    await page.keyboard.press('Enter');
    await page.keyboard.type('- one');
    await page.keyboard.press('Enter');
    await page.keyboard.type('two');
    expect(await getHTML(page)).toBe('<h2>Title</h2><p>Hello <strong>bold</strong></p><ul><li><p>one</p></li><li><p>two</p></li></ul>');
    await page.keyboard.press(`${mod}+z`);
    expect(await getHTML(page)).not.toContain('two');
  });

  test('link dialog normalizes the address and rejects javascript:', async ({ page }) => {
    await open(page);
    await page.keyboard.type('Visit us');
    await page.keyboard.press('Shift+Home');
    await page.keyboard.press(`${mod}+k`);
    const dialog = page.locator('dialog.wds-dialog[open]');
    await dialog.locator('input[name=href]').fill('javascript:alert(1)');
    await dialog.locator('button[type=submit]').click();
    await expect(dialog.locator('.wds-dialog-error')).toBeVisible();
    await dialog.locator('input[name=href]').fill('example.com');
    await dialog.locator('input[name=newTab]').check();
    await dialog.locator('button[type=submit]').click();
    await expect(dialog).toHaveCount(0);
    expect(await getHTML(page)).toBe('<p><a href="https://example.com" target="_blank" rel="noopener noreferrer">Visit us</a></p>');
  });

  test('pasted Word HTML is cleaned', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData('text/html', '<p class=MsoNormal style="color:black"><b>Bold</b> <span style="color:#000000">text</span><o:p></o:p></p><script>alert(1)</script>');
      dt.setData('text/plain', 'Bold text');
      window.editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    expect(await getHTML(page)).toBe('<p><strong>Bold</strong> text</p>');
  });

  test('text color and highlight from the palettes', async ({ page }) => {
    await open(page, '<p>colorful words</p>');
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+Home');
    await tool(page, 'textColor').click();
    await page.locator('.wds-color-picker .wds-swatch[aria-label="Blue"]').click();
    await tool(page, 'highlight').click();
    await page.locator('.wds-color-picker .wds-swatch[aria-label="Yellow"]').click();
    // getHTML() writes colors as hex in every browser
    expect(await getHTML(page)).toBe('<p><span style="color: #2563eb"><mark style="background-color: #fef08a">colorful words</mark></span></p>');
    await expect(tool(page, 'textColor')).toHaveAttribute('style', /--wds-swatch:\s*#2563eb/);
    await tool(page, 'textColor').click();
    await page.locator('.wds-color-picker .wds-color-remove').click();
    expect(await getHTML(page)).toBe('<p><mark style="background-color: #fef08a">colorful words</mark></p>');
  });

  test('source view sanitizes edited HTML', async ({ page }) => {
    await open(page, '<p>start</p>');
    await tool(page, 'source').click();
    const source = page.locator('.wds-source');
    await expect(source).toBeVisible();
    await expect(tool(page, 'bold')).toBeDisabled();
    await source.fill('<h3 onclick="x()">Edited</h3><script>alert(1)</script><p>ok</p>');
    await tool(page, 'source').click();
    expect(await getHTML(page)).toBe('<h3>Edited</h3><p>ok</p>');
  });

  test('form submit carries the HTML in the textarea', async ({ page }) => {
    await open(page, '<p>posted <em>value</em></p>');
    await page.getByRole('button', { name: 'Submit form' }).click();
    await expect(page.locator('#out')).toHaveText('POST content=\n<p>posted <em>value</em></p>');
  });

  test('toolbar is one tab stop with arrow key navigation', async ({ page }) => {
    await page.goto('/');
    await page.waitForFunction(() => !!window.editor);
    await page.locator('label[for=content]').click();
    await page.keyboard.press('Tab');
    const focused = () => page.evaluate(() => (document.activeElement as HTMLElement).getAttribute('data-item') ?? document.activeElement!.tagName);
    const first = await focused();
    await page.keyboard.press('ArrowRight');
    expect(await focused()).not.toBe(first);
  });
});

test.describe('tables', () => {
  test('insert from the picker, Tab through cells, merge with the mouse', async ({ page }) => {
    await open(page);
    await tool(page, 'table').click();
    const cells = page.locator('.wds-picker-cell');
    await cells.nth(2 * 10 + 2).hover(); // 3 rows x 3 cols
    await expect(page.locator('.wds-picker-label')).toHaveText('3 × 3 table');
    await cells.nth(2 * 10 + 2).click();
    await page.keyboard.type('Plan');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Price');
    expect(await getHTML(page)).toContain('<tr><th><p>Plan</p></th><th><p>Price</p></th><th><p></p></th></tr>');

    // drag from the first body cell to the second one
    const a = await page.locator('.wds-content td').nth(0).boundingBox();
    const b = await page.locator('.wds-content td').nth(1).boundingBox();
    await page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
    await page.mouse.down();
    await page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(page.locator('.wds-content .selectedCell')).toHaveCount(2);
    await tool(page, 'table').click();
    await page.getByRole('menuitem', { name: 'Merge cells' }).click();
    expect(await getHTML(page)).toContain('<td colspan="2">');

    await tool(page, 'table').click();
    await page.getByRole('menuitem', { name: 'Delete table' }).click();
    expect(await getHTML(page)).not.toContain('<table');
  });
});

test.describe('file manager and images', () => {
  test('upload, insert with caption, resize, edit', async ({ page }) => {
    await open(page, '<p>Intro</p>');
    await page.keyboard.press('End');
    const name = `e2e-${Date.now()}.png`;
    await tool(page, 'image').click();
    const fm = page.locator('dialog.wds-fm[open]');
    await expect(fm).toBeVisible();
    await fm.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await makePng(page, 800, 500, 'E2E') });
    const item = fm.locator('.wds-fm-item.is-selected');
    await expect(item).toContainText(name);
    await expect(fm.locator('.wds-fm-facts')).toContainText('800 × 500');
    await fm.locator('#wds-fm-alt').fill('Test image');
    await fm.locator('#wds-fm-width').fill('400');
    await fm.locator('#wds-fm-caption').check();
    await fm.getByRole('button', { name: 'Insert', exact: true }).click();
    await expect(fm).toHaveCount(0);
    await page.keyboard.type('Caption text');
    expect(await getHTML(page)).toContain(`<figure><img src="/uploads/${name}" alt="Test image" width="400"><figcaption>Caption text</figcaption></figure>`);

    // select the figure by clicking the image, then drag the resize handle 100px to the left
    const img = page.locator('.wds-content figure img');
    await img.click();
    const handle = page.locator('.wds-content figure .wds-resize-handle');
    await expect(handle).toBeVisible();
    const box = await handle.boundingBox();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
    await page.mouse.down();
    await page.mouse.move(box!.x - 100, box!.y, { steps: 6 });
    await page.mouse.up();
    const width = Number(/width="(\d+)"/.exec(await getHTML(page))![1]);
    expect(width).toBeGreaterThan(280);
    expect(width).toBeLessThan(320);

    // double-click: dialog with the current values; remove the caption
    await img.dblclick();
    const dialog = page.locator('dialog.wds-dialog[open]');
    await expect(dialog.locator('input[name=alt]')).toHaveValue('Test image');
    await expect(dialog.locator('input[name=caption]')).toBeChecked();
    await dialog.locator('input[name=caption]').uncheck();
    await dialog.locator('select[name=align]').selectOption('right');
    await dialog.locator('button[type=submit]').click();
    const html = await getHTML(page);
    expect(html).toContain(`<p><img src="/uploads/${name}" alt="Test image" width="${width}" style="float: right; margin: 0 0 1em 1em"></p><p>Caption text</p>`);
  });

  test('rejected file types show an error and delete removes a file', async ({ page }) => {
    await open(page);
    await tool(page, 'image').click();
    const fm = page.locator('dialog.wds-fm[open]');
    await fm.locator('input[type=file]').setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') });
    await expect(fm.locator('.wds-fm-upload-row.is-error')).toContainText('notes.pdf');
    const name = `delete-me-${Date.now()}.png`;
    await fm.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await makePng(page, 120, 80, 'X') });
    await expect(fm.locator('.wds-fm-item.is-selected')).toContainText(name);
    page.once('dialog', (d) => d.accept());
    await fm.locator('.wds-fm-delete').click();
    await expect(fm.locator('.wds-fm-item', { hasText: name })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(fm).toHaveCount(0);
  });

  test('file manager fits a phone screen @mobile', async ({ page }) => {
    await open(page);
    await tool(page, 'image').click();
    const fm = page.locator('dialog.wds-fm[open]');
    await expect(fm).toBeVisible();
    const sizes = await fm.evaluate((d) => ({ scroll: d.scrollWidth, client: d.clientWidth, viewport: window.innerWidth, width: d.getBoundingClientRect().width }));
    expect(sizes.width).toBe(sizes.viewport);
    expect(sizes.scroll).toBeLessThanOrEqual(sizes.client);
  });
});
