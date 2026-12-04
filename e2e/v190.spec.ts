import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

/** Replaces the demo with a page section edited inline (or a normal editor with the given options). */
async function setup(page: Page, script: string) {
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate((code) => {
    const Editor = window.editor.constructor as typeof WDSEditor;
    window.editor.destroy();
    localStorage.clear();
    document.body.innerHTML = '';
    // eslint-disable-next-line no-new-func
    new Function('Editor', code)(Editor);
  }, script);
}

test.describe('1.9.0', () => {
  test('presets: basic shows a short toolbar', async ({ page }) => {
    await setup(page, `
      const el = document.createElement('div'); document.body.append(el);
      window.editor = Editor.init({ selector: el, content: '<p>Hi</p>', preset: 'basic' });`);
    await expect(page.locator('.wds-editor > .wds-toolbar [data-item]')).toHaveCount(12);
  });

  test('inline: page styles stay, the toolbar floats while focused and sticks when scrolling', async ({ page }) => {
    await setup(page, `
      const style = document.createElement('style');
      style.textContent = 'body{margin:0;font-family:Georgia,serif} .post{max-width:640px;margin:160px auto 0;color:rgb(40,40,90)} .post h2{color:rgb(200,0,0)} .spacer{height:2000px}';
      document.head.append(style);
      const post = document.createElement('article');
      post.className = 'post';
      post.innerHTML = '<h2>Inline title</h2>' + '<p>Paragraph text.</p>'.repeat(40);
      const spacer = document.createElement('div'); spacer.className = 'spacer';
      document.body.append(post, spacer);
      window.editor = Editor.init({ selector: post, inline: true, preset: 'standard' });`);
    const panel = page.locator('.wds-inline-panel');
    await expect(panel).toBeHidden();
    const heading = page.locator('.post .wds-content h2');
    await expect(heading).toHaveCSS('color', 'rgb(200, 0, 0)');
    await expect(page.locator('.post .wds-content p').first()).toHaveCSS('font-family', /Georgia/);

    await page.locator('.post .wds-content p').first().click();
    await expect(panel).toBeVisible();
    const box = (await panel.boundingBox())!;
    const content = (await page.locator('.post .wds-content').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(content.y);
    await page.keyboard.type(' More');
    await page.locator('.wds-inline-panel [data-item="bold"]').click();
    await expect(panel).toBeVisible();

    await page.mouse.wheel(0, 700);
    await expect(page.locator('.wds-inline')).toHaveClass(/is-stuck/);
    await expect.poll(async () => (await panel.boundingBox())!.y).toBeLessThan(20);
    await page.screenshot({ path: 'test-results/v190-inline.png' });

    await page.mouse.click(5, 5);
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => window.editor.getHTML())).toContain('Paragraph text. More');
  });

  test('versions: save, compare and restore from the dialog', async ({ page }) => {
    await setup(page, `
      const el = document.createElement('div'); document.body.append(el);
      window.editor = Editor.init({ selector: el, content: '<h2>Plan</h2><p>Ship on Monday.</p>', versions: { key: 'e2e' } });`);
    await page.locator('.wds-content p').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Then rest.');
    await page.locator('.wds-toolbar [data-item="versions"]').click();
    const dialog = page.locator('dialog.wds-versions');
    await expect(dialog.locator('.wds-versions-item')).toHaveCount(1);
    await expect(dialog.locator('.wds-versions-item').first()).toContainText('When the page was opened');
    await expect(dialog.locator('.wds-versions-preview del')).toHaveText(' Then rest.');

    await dialog.getByRole('button', { name: 'Save version' }).click();
    await expect(dialog.locator('.wds-versions-item')).toHaveCount(2);
    await expect(dialog.locator('.wds-versions-summary')).toHaveText('Same as the current content.');
    await expect(dialog.getByRole('button', { name: 'Restore this version' })).toBeDisabled();

    await dialog.locator('.wds-versions-item').nth(1).click();
    await page.screenshot({ path: 'test-results/v190-versions.png' });
    await dialog.getByRole('button', { name: 'Restore this version' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => window.editor.getHTML())).toBe('<h2>Plan</h2><p>Ship on Monday.</p>');
    await page.keyboard.press('Control+z');
    expect(await page.evaluate(() => window.editor.getHTML())).toBe('<h2>Plan</h2><p>Ship on Monday. Then rest.</p>');
  });
});
