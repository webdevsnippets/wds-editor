import { test, expect, type Page } from '@playwright/test';
import type { WDSEditor, WDSEditorOptions } from '../src/editor';

declare global {
  interface Window {
    editor: WDSEditor;
  }
}

const BLOCKS = {
  blocks: [
    { id: 'info', title: 'Info Callout', group: 'callouts', html: '<div class="alert alert-info mb-4"><h3 class="h6">Heads up</h3><p class="mb-0">Back up first.</p></div>' },
    { id: 'plans', title: 'Three Plans', group: 'pricing', html: '<div class="row g-3 mb-4"><div class="col"><div class="card"><div class="card-body"><h3 class="h5">Basic</h3><p class="mb-0">$9</p></div></div></div></div>' }
  ]
};

/** Replaces the demo editor with one that has the snippet library (block list and CSS served by the test). */
async function open(page: Page, content: string, options: Partial<WDSEditorOptions> = {}) {
  await page.route('**/e2e-blocks.json', (route) => route.fulfill({ json: BLOCKS }));
  await page.route('**/bootstrap.min.css', (route) =>
    route.fulfill({ contentType: 'text/css', body: '.alert{padding:16px;border:1px solid #9cf;background:#eef6ff}.mb-4{margin-bottom:24px}' })
  );
  await page.goto('/');
  await page.waitForFunction(() => !!window.editor);
  await page.evaluate(
    ({ html, opts }: { html: string; opts: Record<string, unknown> }) => {
      const Editor = window.editor.constructor as typeof WDSEditor;
      const host = window.editor.root.parentElement!;
      window.editor.destroy();
      const el = document.createElement('div');
      host.append(el);
      window.editor = Editor.init({ selector: el, content: html, snippets: { url: '/e2e-blocks.json' }, ...opts });
    },
    { html: content, opts: options as Record<string, unknown> }
  );
}

const getHTML = (page: Page) => page.evaluate(() => window.editor.getHTML());

test.describe('1.7.0', () => {
  test('snippet library: pick a block, framework CSS styles it, text stays editable', async ({ page }) => {
    await open(page, '<p></p>');
    await page.locator('.wds-content').click();
    await page.locator('.wds-editor > .wds-toolbar [data-item="snippets"]').click();
    const dialog = page.locator('.wds-snippets');
    await expect(dialog.locator('.wds-snippet')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Pricing' }).click();
    await expect(dialog.locator('.wds-snippet')).toHaveCount(1);
    await dialog.getByRole('button', { name: 'All', exact: true }).click();
    await page.locator('.wds-snippets input[type=search]').fill('callout');
    await expect(dialog.locator('.wds-snippet')).toHaveCount(1);
    await dialog.locator('.wds-snippet').click();
    await expect(dialog).toHaveCount(0);

    const alert = page.locator('.wds-content .alert');
    await expect(alert).toHaveCSS('padding-top', '16px'); // scoped Bootstrap CSS from the route above
    await page.locator('.wds-content .alert p').click();
    await page.keyboard.press('End');
    await page.keyboard.type(' Today.');
    expect(await getHTML(page)).toBe('<div class="alert alert-info mb-4"><h3 class="h6">Heads up</h3><p class="mb-0">Back up first. Today.</p></div>');
  });

  test('block toolbar: outline, move, edit HTML, delete', async ({ page }) => {
    await open(page, '<div class="alert alert-info"><p>First</p></div><div class="alert alert-warning"><p>Second</p></div>');
    await page.locator('.wds-content .alert-warning p').click();
    const bar = page.locator('.wds-blockbar');
    await expect(bar).toBeVisible();
    await expect(page.locator('.wds-content .wds-block-active')).toHaveText('Second');
    // The toolbar sits above the block's top edge
    const barBox = (await bar.boundingBox())!;
    const blockBox = (await page.locator('.wds-content .alert-warning').boundingBox())!;
    expect(barBox.y + barBox.height).toBeLessThanOrEqual(blockBox.y + 1);

    await bar.getByRole('button', { name: 'Move block up' }).click();
    expect(await getHTML(page)).toBe('<div class="alert alert-warning"><p>Second</p></div><div class="alert alert-info"><p>First</p></div>');
    await expect(bar.getByRole('button', { name: 'Move block up' })).toBeDisabled();

    await bar.getByRole('button', { name: 'Edit block HTML' }).click();
    const code = page.locator('textarea.wds-code-input');
    await expect(code).toBeFocused();
    await code.fill('<div class="alert alert-success"><p>Done</p></div>');
    await page.keyboard.press('Control+Enter');
    expect(await getHTML(page)).toBe('<div class="alert alert-success"><p>Done</p></div><div class="alert alert-info"><p>First</p></div>');

    await page.locator('.wds-content .alert-success p').click();
    await bar.getByRole('button', { name: 'Delete block' }).click();
    expect(await getHTML(page)).toBe('<div class="alert alert-info"><p>First</p></div>');

    // Outside any block the toolbar hides
    await page.evaluate(() => window.editor.setHTML('<p>Plain</p>'));
    await page.locator('.wds-content p').click();
    await expect(bar).toBeHidden();
  });
});
