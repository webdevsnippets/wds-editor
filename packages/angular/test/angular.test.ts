import 'zone.js';
import '@angular/compiler';
import { describe, it, expect, beforeAll, afterEach } from 'vitest';
import { ChangeDetectorRef, Component, ViewChild } from '@angular/core';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { BrowserDynamicTestingModule, platformBrowserDynamicTesting } from '@angular/platform-browser-dynamic/testing';
// The built package (Ivy partial compilation), as users get it from npm
import { WdsEditorComponent, WDSEditor } from '../dist/fesm2022/wds-editor-angular.mjs';

beforeAll(() => {
  TestBed.initTestEnvironment(BrowserDynamicTestingModule, platformBrowserDynamicTesting());
});

afterEach(() => {
  TestBed.resetTestingModule();
  document.body.innerHTML = '';
});

@Component({
  standalone: true,
  imports: [WdsEditorComponent, FormsModule],
  template: `<wds-editor [(ngModel)]="html" [disabled]="disabled" [theme]="theme" [options]="{ toolbar: 'bold italic', wordCount: false }"></wds-editor>`
})
class NgModelHost {
  html = '<p>One</p>';
  disabled = false;
  theme: 'light' | 'dark' = 'light';
  @ViewChild(WdsEditorComponent) component!: WdsEditorComponent;
}

@Component({
  standalone: true,
  imports: [WdsEditorComponent, ReactiveFormsModule],
  template: `<wds-editor [formControl]="control"></wds-editor>`
})
class ReactiveHost {
  control = new FormControl('<p>Form</p>');
  @ViewChild(WdsEditorComponent) component!: WdsEditorComponent;
}

@Component({
  standalone: true,
  imports: [WdsEditorComponent],
  template: `<wds-editor [(value)]="html" (init)="ready = $event"></wds-editor>`
})
class ValueHost {
  html = '<p>Value</p>';
  ready: WDSEditor | null = null;
}

async function create<T>(type: new () => T): Promise<ComponentFixture<T>> {
  const fixture = TestBed.createComponent(type);
  fixture.autoDetectChanges(true);
  await fixture.whenStable();
  return fixture;
}

describe('wds-editor-angular', () => {
  it('works with ngModel, disabled and theme', async () => {
    const fixture = await create(NgModelHost);
    const host = fixture.componentInstance;
    const editor = host.component.editor!;
    expect(fixture.nativeElement.querySelectorAll('.wds-editor')).toHaveLength(1);
    expect(editor.getHTML()).toBe('<p>One</p>');
    expect(editor.root.querySelectorAll(':scope > .wds-toolbar button')).toHaveLength(2);

    editor.insertHTML('<p>Two</p>');
    await fixture.whenStable();
    expect(host.html).toContain('Two');

    host.html = '<h2>Three</h2>';
    host.disabled = true;
    host.theme = 'dark';
    // Newer Angular versions make components OnPush by default: mark the host as changed
    fixture.debugElement.injector.get(ChangeDetectorRef).markForCheck();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(editor.getHTML()).toBe('<h2>Three</h2>');
    expect(editor.isReadOnly()).toBe(true);
    expect(editor.root.dataset.theme).toBe('dark');

    fixture.destroy();
    expect(document.querySelector('.wds-editor')).toBeNull();
  });

  it('works with reactive forms, including disable() and touched', async () => {
    const fixture = await create(ReactiveHost);
    const { control, component } = fixture.componentInstance;
    const editor = component.editor!;
    expect(editor.getHTML()).toBe('<p>Form</p>');

    editor.insertHTML('<p>More</p>');
    expect(control.value).toContain('More');
    expect(control.dirty).toBe(true);

    control.setValue('<p>Reset</p>');
    expect(editor.getHTML()).toBe('<p>Reset</p>');
    expect(control.value).toBe('<p>Reset</p>');

    control.disable();
    expect(editor.isReadOnly()).toBe(true);
    control.enable();
    expect(editor.isReadOnly()).toBe(false);

    editor.view.dom.dispatchEvent(new FocusEvent('blur'));
    expect(control.touched).toBe(true);
  });

  it('supports [(value)] and the init output', async () => {
    const fixture = await create(ValueHost);
    const host = fixture.componentInstance;
    expect(host.ready).toBeInstanceOf(WDSEditor);
    expect(host.ready!.getHTML()).toBe('<p>Value</p>');
    host.ready!.insertHTML('<p>Typed</p>');
    expect(host.html).toContain('Typed');
  });
});
