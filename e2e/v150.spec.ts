import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

async function open(page: Page, html = '<p></p>') {
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate((h) => window.editor.setHTML(h), html);
  await page.locator('.wds-content').click();
}

const getHTML = (page: Page) => page.evaluate(() => window.editor.getHTML());
const tool = (page: Page, name: string) => page.locator(`.wds-editor > .wds-toolbar [data-item="${name}"]`);

async function makePng(page: Page, w: number, h: number) {
  const dataUrl = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d')!;
      g.fillStyle = '#4f46e5';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#f59e0b';
      g.fillRect(0, 0, w / 4, h / 4);
      return c.toDataURL('image/png');
    },
    [w, h] as const
  );
  return Buffer.from(dataUrl.split(',')[1], 'base64');
}

test.describe('1.5.0', () => {
  test('image editor from the file manager: rotate, crop 1:1, WebP, saved as a copy', async ({ page }) => {
    await open(page);
    const name = `e2e-ie-${Date.now()}.png`;
    await tool(page, 'image').click();
    const fm = page.locator('dialog.wds-fm[open]');
    await fm.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await makePng(page, 800, 500) });
    await expect(fm.locator('.wds-fm-item.is-selected')).toContainText(name);
    await fm.locator('.wds-fm-edit').click();

    const ie = page.locator('dialog.wds-ie[open]');
    await expect(ie).toBeVisible();
    const save = ie.getByRole('button', { name: 'Save as new image' });
    await expect(save).toBeEnabled();
    await ie.getByRole('button', { name: 'Rotate right' }).click();
    await ie.locator('select[id$="-aspect"]').selectOption('1:1');
    await expect(ie.locator('.wds-ie-crop')).toBeVisible();
    await expect(ie.locator('.wds-ie-width')).toHaveValue('500');
    await expect(ie.locator('.wds-ie-height')).toHaveText('Height: 500 px');

    // Keyboard: Shift + ArrowLeft makes the square smaller
    await ie.locator('.wds-ie-crop').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('Shift+ArrowLeft');
    const width = Number(await ie.locator('.wds-ie-width').inputValue());
    expect(width).toBeLessThan(500);
    await expect(ie.locator('.wds-ie-height')).toHaveText(`Height: ${width} px`);

    await ie.locator('select[id$="-format"]').selectOption('webp');
    await expect(ie.locator('.wds-ie-quality')).toBeVisible();
    await save.click();
    await expect(ie).toHaveCount(0);

    const selected = fm.locator('.wds-fm-item.is-selected');
    await expect(selected).toContainText(name.replace('.png', '-edited.webp'));
    await expect(fm.locator('.wds-fm-facts')).toContainText(`${width} × ${width}`);
    // The original is still there
    await expect(fm.locator('.wds-fm-item', { hasText: name })).toHaveCount(1);
  });

  test('image dialog "Edit image" replaces the source and keeps a smaller width', async ({ page }) => {
    await open(page);
    const name = `e2e-ie2-${Date.now()}.png`;
    await tool(page, 'image').click();
    const fm = page.locator('dialog.wds-fm[open]');
    await fm.locator('input[type=file]').setInputFiles({ name, mimeType: 'image/png', buffer: await makePng(page, 600, 400) });
    await expect(fm.locator('.wds-fm-item.is-selected')).toContainText(name);
    await fm.locator('#wds-fm-alt').fill('Box');
    await fm.locator('#wds-fm-width').fill('300');
    await fm.getByRole('button', { name: 'Insert', exact: true }).click();

    await page.locator('.wds-content img[src]').dblclick();
    const dialog = page.locator('dialog.wds-dialog[open]');
    await dialog.getByRole('button', { name: 'Edit image' }).click();
    const ie = page.locator('dialog.wds-ie[open]');
    await expect(ie.getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
    await ie.getByRole('button', { name: 'Flip horizontally' }).click();
    await expect(ie.getByRole('button', { name: 'Flip horizontally' })).toHaveAttribute('aria-pressed', 'true');
    await ie.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(ie).toHaveCount(0);
    await expect.poll(() => getHTML(page)).toContain(name.replace('.png', '-edited.png'));
    expect(await getHTML(page)).toMatch(/alt="Box" width="300"/);

    // Flipped: the orange corner is now top right
    const pixel = await page.locator('.wds-content img[src]').evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      return [...g.getImageData(img.naturalWidth - 5, 5, 1, 1).data.slice(0, 3)];
    });
    expect(pixel).toEqual([245, 158, 11]);
  });

  test('accessibility check: count, quick fixes, show', async ({ page }) => {
    await open(page, '<h2>Intro</h2><h4>Details</h4><p><img src="/missing.png"> <a href="/x">click here</a></p>');
    await tool(page, 'a11y').click();
    const panel = page.locator('dialog.wds-a11y[open]');
    await expect(panel.locator('.wds-a11y-summary')).toHaveText('Problems found: 3');
    await panel.locator('.is-image-alt input').fill('Company logo');
    await panel.locator('.is-image-alt input').press('Enter');
    await expect(panel.locator('.wds-a11y-summary')).toHaveText('Problems found: 2');
    await panel.getByRole('button', { name: 'Change to H3' }).click();
    await expect(panel.locator('.wds-a11y-summary')).toHaveText('Problems found: 1');
    await panel.locator('.is-link-text').getByRole('button', { name: 'Show' }).click();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => getSelection()?.toString())).toBe('click here');
    const html = await getHTML(page);
    expect(html).toContain('alt="Company logo"');
    expect(html).toContain('<h3>Details</h3>');
  });

  test('custom toolbar button and "/" menu entry', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      window.editor.addButton('stamp', { label: 'Stamp', onClick: (e) => e.insertHTML('<p>Approved</p>') });
      window.editor.addSlashItem({ label: 'Signature', keywords: 'sign', run: (e) => e.insertHTML('<p>— The team</p>') });
    });
    await tool(page, 'stamp').click();
    await expect(page.locator('.wds-content')).toContainText('Approved');
    await page.locator('.wds-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/sign');
    await expect(page.locator('.wds-slash .wds-slash-item')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(page.locator('.wds-content')).toContainText('— The team');
  });
});
