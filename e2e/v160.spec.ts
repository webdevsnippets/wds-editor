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
const select = (page: Page, name: string) => page.locator(`.wds-editor > .wds-toolbar .wds-select-${name}`);

test.describe('1.6.0', () => {
  test('font, size, line spacing and superscript from the toolbar', async ({ page }) => {
    await open(page, '<p>Hello world</p>');
    await page.keyboard.press('Control+A');
    await select(page, 'fontFamily').selectOption({ label: 'Georgia' });
    await page.keyboard.press('Control+A');
    await select(page, 'fontSize').selectOption('24px');
    await select(page, 'lineHeight').selectOption('1.5');
    const html = await getHTML(page);
    expect(html).toContain('font-family: Georgia, serif');
    expect(html).toContain('font-size: 24px');
    expect(html).toContain('line-height: 1.5');
    await page.locator('.wds-content').click();
    await page.keyboard.press('End');
    await tool(page, 'superscript').click();
    await page.keyboard.type('2');
    expect(await getHTML(page)).toContain('<sup>2</sup>');
  });

  test('checklist: typed shortcut, Enter, click on the checkbox', async ({ page }) => {
    await open(page);
    await page.keyboard.type('[ ] Buy milk');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Call Ali');
    await page.locator('.wds-task-check input').first().click();
    const html = await getHTML(page);
    expect(html).toMatch(/<li data-checked="true"[^>]*>.*Buy milk/s);
    expect(html).toMatch(/<li data-checked="false"[^>]*>.*Call Ali/s);
    // Typing goes on in the second item after the click
    await page.keyboard.type('!');
    expect(await getHTML(page)).toContain('Call Ali!');
  });

  test('special characters picker inserts a character', async ({ page }) => {
    await open(page, '<p>Price</p>');
    await page.keyboard.press('End');
    await tool(page, 'charmap').click();
    const picker = page.locator('.wds-charmap');
    await expect(picker).toBeVisible();
    await picker.locator('input[type="search"]').fill('euro');
    await picker.locator('.wds-emoji').first().click();
    expect(await getHTML(page)).toBe('<p>Price€</p>');
  });

  test('file manager: new folder and rename', async ({ page }) => {
    await open(page);
    await tool(page, 'file').click();
    const fm = page.locator('.wds-fm');
    await expect(fm).toBeVisible();
    const name = `e2e ${Date.now()}`;
    await fm.getByRole('button', { name: 'New folder' }).click();
    await fm.locator('.wds-fm-inline input').fill(name);
    await fm.locator('.wds-fm-inline').getByRole('button', { name: 'Create' }).click();
    const folder = fm.locator('.wds-fm-item.is-folder', { hasText: name.toLowerCase().replace(/\s+/g, '-') });
    await expect(folder).toBeVisible();
    await folder.click();
    await expect(fm.locator('.wds-fm-crumb.is-current')).toContainText(name.toLowerCase().replace(/\s+/g, '-'));
    // Upload a text file into the new folder and rename it
    await fm.locator('input[type="file"]').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
    await expect(fm.locator('.wds-fm-filename')).toHaveText('notes.txt');
    await fm.getByRole('button', { name: 'Rename' }).click();
    await fm.locator('.wds-fm-inline input').fill('readme.php');
    await fm.locator('.wds-fm-inline input').press('Enter');
    await expect(fm.locator('.wds-fm-filename')).toHaveText(/readme.*\.txt$/);
    await expect(fm).toBeVisible();
  });
});
