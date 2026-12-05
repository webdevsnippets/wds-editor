import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor } from '../src/editor';

declare global {
  interface Window {
    WDSEditor: typeof WDSEditor;
    editor: WDSEditor;
    warnings: string[];
  }
}

/** A blank page with only the built lite file (npm run build first). */
async function lite(page: Page, options = '{}') {
  await page.setContent('<!DOCTYPE html><html><head></head><body><textarea id="t"><h2>Hello</h2><p>Lite text.</p></textarea></body></html>');
  await page.evaluate(() => {
    window.warnings = [];
    const warn = console.warn.bind(console);
    console.warn = (...args: unknown[]) => {
      window.warnings.push(args.map(String).join(' '));
      warn(...args);
    };
  });
  await page.addStyleTag({ path: 'dist/wds-editor.min.css' });
  await page.addScriptTag({ path: 'dist/wds-editor.lite.min.js' });
  await page.evaluate((code) => {
    // eslint-disable-next-line no-new-func
    window.editor = window.WDSEditor.init({ selector: '#t', ...new Function(`return ${code}`)() });
  }, options);
}

const items = (page: Page) => page.locator('.wds-editor > .wds-toolbar [data-item]').evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.item));

test.describe('lite build', () => {
  test('starts with the core toolbar and edits text', async ({ page }) => {
    await lite(page);
    expect(await page.evaluate(() => [window.WDSEditor.lite, window.WDSEditor.version])).toEqual([true, expect.stringMatching(/^\d+\.\d+\.\d+$/)]);
    const names = await items(page);
    for (const name of ['bold', 'italic', 'link', 'image', 'video', 'table', 'taskList', 'textColor', 'fontFamily', 'source', 'fullscreen']) expect(names, name).toContain(name);
    for (const name of ['emoji', 'charmap', 'a11y', 'ai', 'versions', 'export', 'template', 'snippets', 'shortcode']) expect(names, name).not.toContain(name);

    await page.locator('.wds-content p').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' More');
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+b');
    expect(await page.evaluate(() => window.editor.getHTML())).toBe('<h2><strong>Hello</strong></h2><p><strong>Lite text. More</strong></p>');
    expect(await page.evaluate(() => window.warnings)).toEqual([]);
  });

  test('tables, checklists and code blocks work; code has no colors', async ({ page }) => {
    await lite(page);
    await page.evaluate(() => window.editor.setHTML('<pre><code class="language-js">const a = 1;</code></pre><ul data-type="taskList"><li data-checked="true"><p>Done</p></li></ul>'));
    await expect(page.locator('.wds-content pre code')).toHaveText('const a = 1;');
    await expect(page.locator('.wds-content pre .wds-token, .wds-content select')).toHaveCount(0);
    await page.locator('.wds-toolbar [data-item="table"]').click();
    await page.locator('.wds-picker-cell').nth(2 * 10 + 2).click();
    await expect(page.locator('.wds-content table')).toHaveCount(1);
    expect(await page.evaluate(() => window.editor.getHTML())).toContain('<pre><code class="language-js">const a = 1;</code></pre>');
  });

  test('left-out options warn once and their API explains it', async ({ page }) => {
    await lite(page, "{ versions: true, ai: { url: '/ai' }, mentions: [{ trigger: '@', source: [] }], snippets: true, templates: [{ title: 'T', html: '<p>x</p>' }] }");
    const warnings = await page.evaluate(() => window.warnings);
    for (const name of ['versions', 'ai', 'mentions', 'snippets']) expect(warnings.join('\n'), name).toContain(`The ${name} option is not part of the lite build`);
    const names = await items(page);
    expect(names).not.toContain('versions');
    expect(names).not.toContain('template');
    const error = await page.evaluate(() => {
      try {
        window.editor.setMarkdown('# Hi');
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    });
    expect(error).toContain('Markdown is not part of the lite build');
    // Markdown text is pasted as text
    expect(await page.evaluate(() => window.editor.hasVersions())).toBe(false);
  });

  test('presets still work', async ({ page }) => {
    await lite(page, "{ preset: 'basic' }");
    expect(await items(page)).toEqual(['undo', 'redo', 'bold', 'italic', 'underline', 'strike', 'link', 'bulletList', 'orderedList', 'blockquote', 'clear']);
  });
});
