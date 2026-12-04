import { describe, it, expect, afterEach } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { en, tr, addLanguage, resolveLanguage, resolveMessages, isRtl } from '../src/i18n';
import { WDSEditor } from '../src/editor';

const dir = join(process.cwd(), 'src', 'lang');
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('language files', () => {
  it('ships the planned languages', () => {
    expect(files.map((f) => f.slice(0, -5)).sort()).toEqual(['ar', 'de', 'es', 'fr', 'it', 'ja', 'pt', 'ru', 'zh']);
  });

  it.each(files)('%s has every key, no empty value and the same placeholders', (file) => {
    const messages = JSON.parse(readFileSync(join(dir, file), 'utf-8')) as Record<string, string>;
    expect(Object.keys(messages)).toEqual(Object.keys(en));
    for (const [key, value] of Object.entries(messages)) {
      expect(typeof value, `${file} ${key}`).toBe('string');
      expect(value.trim(), `${file} ${key}`).not.toBe('');
      expect(placeholders(value), `${file} ${key}`).toEqual(placeholders(en[key as keyof typeof en]));
    }
  });

  it('Turkish has every key', () => {
    expect(Object.keys(tr)).toEqual(Object.keys(en));
  });
});

describe('language resolution', () => {
  it('falls back from region codes and unknown languages', () => {
    expect(resolveLanguage('tr-TR')).toBe('tr');
    expect(resolveLanguage('xx')).toBe('en');
    addLanguage('nl', { bold: 'Vet' });
    expect(resolveLanguage('nl-BE')).toBe('nl');
    expect(resolveMessages('nl').bold).toBe('Vet');
    expect(resolveMessages('nl').italic).toBe('Italic');
  });

  it('picks up a language file loaded before the editor script', () => {
    (globalThis as { WDSEditorLang?: Record<string, object> }).WDSEditorLang = { sv: { bold: 'Fet' } };
    expect(resolveMessages('sv').bold).toBe('Fet');
    delete (globalThis as { WDSEditorLang?: unknown }).WDSEditorLang;
  });

  it('knows right-to-left languages', () => {
    expect(isRtl('ar')).toBe(true);
    expect(isRtl('he-IL')).toBe(true);
    expect(isRtl('de')).toBe(false);
  });
});

describe('editor direction', () => {
  let editor: WDSEditor | null = null;
  afterEach(() => {
    editor?.destroy();
    editor = null;
    document.body.innerHTML = '';
  });
  const make = (options: Record<string, unknown>) => {
    document.body.innerHTML = '<textarea id="c"><p>x</p></textarea>';
    editor = WDSEditor.init({ selector: '#c', ...options });
    return editor;
  };

  it('sets lang and dir from the language', () => {
    const ar = JSON.parse(readFileSync(join(dir, 'ar.json'), 'utf-8'));
    WDSEditor.addLanguage('ar', ar);
    const e = make({ language: 'ar' });
    expect(e.root.lang).toBe('ar');
    expect(e.root.dir).toBe('rtl');
    expect(e.root.querySelector('[data-item=bold]')!.getAttribute('aria-label')).toBe(ar.bold);
    expect(e.root.querySelector<HTMLTextAreaElement>('.wds-source')!.dir).toBe('ltr');
  });

  it('leaves the direction to the page for left-to-right languages and honours dir', () => {
    expect(make({ language: 'tr' }).root.dir).toBe('');
    editor!.destroy();
    expect(make({ language: 'en', dir: 'rtl' }).root.dir).toBe('rtl');
  });
});
