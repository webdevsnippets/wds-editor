import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor, WDSEditorOptions } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

/** Replaces the demo editor with one built from these options. */
async function open(page: Page, content: string, options: Partial<WDSEditorOptions> & Record<string, unknown> = {}) {
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate(
    ({ html, opts }: { html: string; opts: Record<string, unknown> }) => {
      const Editor = window.editor.constructor as typeof WDSEditor;
      const host = window.editor.root.parentElement!;
      window.editor.destroy();
      const el = document.createElement('div');
      host.append(el);
      window.editor = Editor.init({ selector: el, content: html, ...opts });
    },
    { html: content, opts: options as Record<string, unknown> }
  );
}

const content = (page: Page) => page.locator('.wds-editor .wds-content').last();
const getHTML = (page: Page) => page.evaluate(() => window.editor.getHTML());

test.describe('1.8.0', () => {
  test('typing stops at maxLength and the counter turns red', async ({ page }) => {
    await open(page, '<p>12345</p>', { maxLength: 8 });
    await content(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type('abcdef');
    expect(await page.evaluate(() => window.editor.getText())).toBe('12345abc');
    await expect(page.locator('.wds-counter')).toHaveClass(/is-full/);
    await expect(page.locator('.wds-counter')).toContainText('8 / 8');
    // A paste is cut to the room left after deleting some text
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', 'XYZXYZ');
      window.editor.view.dom.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    expect(await page.evaluate(() => window.editor.getText())).toBe('12345aXY');
  });

  test('mentions: @ opens the list, arrows and Enter pick a person', async ({ page }) => {
    await open(page, '<p>Hello</p>', {
      mentions: [
        { source: [{ id: 'u1', label: 'Ayşe Yılmaz', description: 'Editor' }, { id: 'u2', label: 'Ali Ayaz' }], url: '/users/{id}' },
        { trigger: '#', source: '/tags', allowNew: true }
      ]
    });
    await page.route('**/tags?q=*', (route) => route.fulfill({ json: [{ id: 'news', label: 'news' }] }));
    await content(page).click();
    await page.keyboard.press('End');
    await page.keyboard.type(' @a');
    const list = page.locator('.wds-mentions:not([hidden])');
    await expect(list.locator('.wds-mention-item')).toHaveCount(2);
    await expect(list.locator('.wds-mention-desc')).toHaveText('Editor');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.keyboard.type('and #ne');
    await expect(list.locator('.wds-mention-label').first()).toHaveText('news');
    await page.keyboard.press('Enter');
    expect(await getHTML(page)).toBe(
      '<p>Hello <a class="mention" data-mention="@" data-id="u2" href="/users/u2">@Ali Ayaz</a> and <span class="hashtag" data-mention="#" data-id="news">#news</span> </p>'
    );
    await page.screenshot({ path: 'test-results/v180-mentions.png' });
  });

  test('AI: streams from the endpoint, refines and replaces the paragraph', async ({ page }) => {
    const bodies: unknown[] = [];
    await page.route('**/api/ai', async (route) => {
      const body = route.request().postDataJSON() as { action: string; prompt?: string };
      bodies.push(body);
      const answer = body.action === 'custom' ? 'Short **and** clear.' : 'Hello **world**, this is better.';
      await route.fulfill({
        contentType: 'text/event-stream',
        body: answer.split(' ').map((w, i) => `data: ${JSON.stringify({ text: (i ? ' ' : '') + w })}\n\n`).join('') + 'data: [DONE]\n\n'
      });
    });
    await open(page, '<p>helo wrld this is bad</p><p>Keep me</p>', { ai: { url: '/api/ai' } });
    await content(page).locator('p').first().click();
    await page.locator('.wds-toolbar [aria-label="AI assistant"]').first().click();
    await page.locator('.wds-menu-item', { hasText: 'Improve writing' }).click();
    const dialog = page.locator('dialog.wds-ai');
    await expect(dialog.locator('.wds-ai-result strong')).toHaveText('world');
    expect(bodies[0]).toMatchObject({ action: 'improve', text: 'helo wrld this is bad' });
    await page.screenshot({ path: 'test-results/v180-ai-panel.png' });

    await dialog.locator('.wds-ai-refine input').fill('Make it shorter');
    await dialog.locator('.wds-ai-refine input').press('Enter');
    await expect(dialog.locator('.wds-ai-result')).toContainText('Short and clear.');
    expect(bodies[1]).toMatchObject({ action: 'custom', prompt: 'Make it shorter', text: 'Hello **world**, this is better.' });

    await dialog.locator('.wds-dialog-footer .wds-button-primary').click();
    await expect(dialog).toHaveCount(0);
    expect(await getHTML(page)).toBe('<p>Short <strong>and</strong> clear.</p><p>Keep me</p>');
    // One undo brings the original back
    await page.keyboard.press('Control+z');
    expect(await getHTML(page)).toBe('<p>helo wrld this is bad</p><p>Keep me</p>');
  });

  test('AI: server errors show in the panel and Escape closes it', async ({ page }) => {
    await page.route('**/api/ai', (route) => route.fulfill({ status: 429, json: { error: 'Too many requests, try again in a moment.' } }));
    await open(page, '<p>Some text</p>', { ai: { url: '/api/ai' } });
    await content(page).click();
    await page.evaluate(() => window.editor.runAi('summarize'));
    const status = page.locator('dialog.wds-ai .wds-ai-status');
    await expect(status).toHaveClass(/is-error/);
    await expect(status).toContainText('Too many requests');
    await page.keyboard.press('Escape');
    await expect(page.locator('dialog.wds-ai')).toHaveCount(0);
    expect(await getHTML(page)).toBe('<p>Some text</p>');
  });
});
