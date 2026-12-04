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

test.describe('1.4.0', () => {
  test('"/" menu: type to filter, Enter inserts the block', async ({ page }) => {
    await open(page);
    await page.keyboard.type('/');
    const menu = page.locator('.wds-slash');
    await expect(menu).toBeVisible();
    await page.keyboard.type('tab');
    await expect(menu.locator('.wds-slash-item')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(menu).toBeHidden();
    await expect(page.locator('.wds-content table')).toBeVisible();

    // Arrow keys and a mouse click
    await page.evaluate(() => window.editor.setHTML('<p></p>'));
    await page.locator('.wds-content').click();
    await page.keyboard.type('/');
    await page.keyboard.press('ArrowDown');
    await expect(menu.locator('[aria-selected="true"]')).toContainText('Heading 1');
    await menu.locator('.wds-slash-item', { hasText: 'Numbered list' }).click();
    expect(await getHTML(page)).toBe('<ol><li><p></p></li></ol>');
  });

  test('bubble toolbar appears after selecting with the mouse', async ({ page }) => {
    await open(page, '<p>Select these words please</p>');
    const words = page.locator('.wds-content p');
    const box = (await words.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 90, box.y + box.height / 2, { steps: 5 });
    const bubble = page.locator('.wds-bubble');
    await expect(bubble).toBeHidden(); // not while dragging
    await page.mouse.up();
    await expect(bubble).toBeVisible();
    const bubbleBox = (await bubble.boundingBox())!;
    expect(bubbleBox.y + bubbleBox.height).toBeLessThanOrEqual(box.y);
    await bubble.locator('[data-item="italic"]').click();
    expect(await getHTML(page)).toMatch(/^<p><em>Select[^<]*<\/em>/);
    await page.keyboard.press('Escape');
    await expect(bubble).toBeHidden();
  });

  test('code blocks: language picker and colors, Tab inserts spaces', async ({ page }) => {
    await open(page, '<pre><code class="language-javascript">const a = "x";</code></pre>');
    await expect(page.locator('.wds-tok-keyword').first()).toHaveText('const');
    const color = await page.locator('.wds-tok-keyword').first().evaluate((el) => getComputedStyle(el).color);
    expect(color).not.toBe(await page.locator('.wds-content pre').evaluate((el) => getComputedStyle(el).color));
    await page.locator('.wds-code-lang select').selectOption('php');
    expect(await getHTML(page)).toBe('<pre><code class="language-php">const a = "x";</code></pre>');
    await page.locator('.wds-content code').click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    expect(await getHTML(page)).toBe('<pre><code class="language-php">const a = "x";  </code></pre>');
  });

  test('pasting Markdown text formats it', async ({ page }) => {
    await open(page);
    await page.evaluate(() => {
      const data = new DataTransfer();
      data.setData('text/plain', '## Notes\n\n- **one**\n- [two](https://example.com)');
      document.querySelector('.wds-content')!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    expect(await getHTML(page)).toBe('<h2>Notes</h2><ul><li><p><strong>one</strong></p></li><li><p><a href="https://example.com">two</a></p></li></ul>');
    expect(await page.evaluate(() => window.editor.getMarkdown())).toBe('## Notes\n\n- **one**\n- [two](https://example.com)\n');
  });
});
