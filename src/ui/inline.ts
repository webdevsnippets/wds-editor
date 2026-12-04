/**
 * Inline mode chrome: the toolbar panel floats above the edited element while the editor has focus and sticks to
 * the top of the window when the element is taller than the screen. Without focus only the page content is seen.
 */
export class InlineChrome {
  private hideTimer = 0;
  private frame = 0;
  private readonly onFocusIn = () => this.show();
  private readonly onFocusOut = () => {
    window.clearTimeout(this.hideTimer);
    // Focus moves between the content, the toolbar, menus and dialogs, which all live inside the root
    this.hideTimer = window.setTimeout(() => {
      if (!this.keepOpen()) this.hide();
    }, 120);
  };
  private readonly onPointerDown = () => window.clearTimeout(this.hideTimer);
  private readonly onMove = () => {
    if (!this.root.classList.contains('is-active') || this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.place();
    });
  };

  constructor(
    private readonly root: HTMLElement,
    private readonly panel: HTMLElement,
    private readonly canEdit: () => boolean
  ) {
    root.addEventListener('focusin', this.onFocusIn);
    root.addEventListener('focusout', this.onFocusOut);
    root.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('scroll', this.onMove, true);
    window.addEventListener('resize', this.onMove);
  }

  private keepOpen(): boolean {
    const active = document.activeElement;
    if (active && this.root.contains(active)) return true;
    return !!this.root.querySelector('dialog[open], .wds-menu:not([hidden])');
  }

  show(): void {
    window.clearTimeout(this.hideTimer);
    if (!this.canEdit()) return this.hide();
    this.root.classList.add('is-active');
    this.place();
  }

  hide(): void {
    this.root.classList.remove('is-active', 'is-stuck');
    this.panel.style.removeProperty('left');
    this.panel.style.removeProperty('width');
  }

  /** Above the element; fixed at the top of the window while the element's top is scrolled out of view. */
  place(): void {
    const rect = this.root.getBoundingClientRect();
    const height = this.panel.offsetHeight;
    const gap = 8;
    const stuck = rect.top < height + gap * 2 && rect.bottom > height + gap * 4;
    this.root.classList.toggle('is-stuck', stuck);
    if (stuck) {
      this.panel.style.left = `${Math.max(gap, rect.left)}px`;
      this.panel.style.width = `${Math.min(rect.width, window.innerWidth - gap * 2)}px`;
    } else {
      this.panel.style.removeProperty('left');
      this.panel.style.removeProperty('width');
    }
  }

  destroy(): void {
    window.clearTimeout(this.hideTimer);
    cancelAnimationFrame(this.frame);
    this.root.removeEventListener('focusin', this.onFocusIn);
    this.root.removeEventListener('focusout', this.onFocusOut);
    this.root.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('scroll', this.onMove, true);
    window.removeEventListener('resize', this.onMove);
  }
}
