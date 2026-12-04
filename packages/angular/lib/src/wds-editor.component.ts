import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  Output,
  PLATFORM_ID,
  forwardRef,
  inject,
  type AfterViewInit,
  type OnChanges,
  type OnDestroy,
  type SimpleChanges
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { NG_VALUE_ACCESSOR, type ControlValueAccessor } from '@angular/forms';
import { WDSEditor, type Theme, type WDSEditorOptions } from 'wds-editor';

/** Editor options without the ones the component manages itself. */
export type WdsEditorOptions = Omit<WDSEditorOptions, 'selector' | 'content' | 'onChange' | 'readOnly' | 'theme'>;

/**
 * WDS Editor as an Angular standalone component. Works with [(value)], [(ngModel)] and reactive forms.
 *
 * ```html
 * <wds-editor [(ngModel)]="html" [options]="{ height: 400 }"></wds-editor>
 * ```
 */
@Component({
  selector: 'wds-editor',
  standalone: true,
  template: '',
  styles: [':host { display: block; }'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => WdsEditorComponent), multi: true }]
})
export class WdsEditorComponent implements AfterViewInit, OnChanges, OnDestroy, ControlValueAccessor {
  /** HTML content; use [(value)] or a form binding. */
  @Input() value: string | null | undefined;
  /** Read-only mode; can change at any time. */
  @Input() disabled = false;
  /** "light", "dark" or "auto"; can change at any time. */
  @Input() theme: Theme | undefined;
  /** All other WDS Editor options. They are read when the editor is created. */
  @Input() options: WdsEditorOptions | undefined;

  @Output() readonly valueChange = new EventEmitter<string>();
  @Output() readonly init = new EventEmitter<WDSEditor>();
  @Output() readonly editorFocus = new EventEmitter<WDSEditor>();
  @Output() readonly editorBlur = new EventEmitter<WDSEditor>();

  /** The WDSEditor instance (null before the view is ready and on the server). */
  editor: WDSEditor | null = null;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private readonly browser = isPlatformBrowser(inject(PLATFORM_ID));
  // The HTML the editor holds: a value equal to it needs no update (no cursor jump)
  private html = '';
  // True while a value from outside is written into the editor: that is not a user change
  private applying = false;
  private onChange: (value: string) => void = () => {};
  private onTouched: () => void = () => {};

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['value']) this.apply(this.value ?? '');
    if (changes['disabled'] && this.editor) this.editor.setReadOnly(this.disabled);
    if (changes['theme'] && this.editor && this.theme) this.editor.root.dataset.theme = this.theme;
  }

  ngAfterViewInit(): void {
    if (!this.browser) return;
    const mount = document.createElement('div');
    this.host.nativeElement.append(mount);
    // ProseMirror events run outside Angular; only the outputs enter the zone
    const editor = this.zone.runOutsideAngular(
      () =>
        new WDSEditor(mount, {
          ...this.options,
          content: this.html,
          readOnly: this.disabled,
          theme: this.theme,
          onChange: (html) => {
            this.html = html;
            if (this.applying) return;
            this.zone.run(() => {
              this.onChange(html);
              this.valueChange.emit(html);
            });
          }
        })
    );
    editor.on('focus', (e) => this.zone.run(() => this.editorFocus.emit(e)));
    editor.on('blur', (e) =>
      this.zone.run(() => {
        this.onTouched();
        this.editorBlur.emit(e);
      })
    );
    this.editor = editor;
    this.init.emit(editor);
  }

  ngOnDestroy(): void {
    this.editor?.destroy();
    this.editor = null;
  }

  // ---------- ControlValueAccessor ----------

  writeValue(value: string | null): void {
    this.apply(value ?? '');
  }

  registerOnChange(fn: (value: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled = disabled;
    this.editor?.setReadOnly(disabled);
  }

  private apply(html: string): void {
    if (html === this.html) return;
    this.html = html;
    if (!this.editor) return;
    this.applying = true;
    try {
      this.zone.runOutsideAngular(() => this.editor!.setHTML(html));
    } finally {
      this.applying = false;
    }
  }
}
