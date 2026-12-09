// Full-screen "working" box shown while the product API responds, with elapsed
// time and a Cancel button.

export class LoadingOverlay {
  private readonly text: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly cancel: HTMLButtonElement;
  private timer: ReturnType<typeof setInterval> | undefined;

  constructor(private readonly el: HTMLElement) {
    el.className = 'fixed inset-0 z-50 hidden items-center justify-center bg-slate-900/30 backdrop-blur-[1px]';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      <div class="panel w-80 p-6 text-center shadow-lg">
        <div class="spinner"></div>
        <div class="mt-3 text-sm font-medium" data-part="text"></div>
        <div class="mt-1 text-xs text-slate-500" data-part="detail"></div>
        <button class="btn btn-outline mt-4">Cancel</button>
      </div>`;
    this.text = el.querySelector('[data-part=text]')!;
    this.detail = el.querySelector('[data-part=detail]')!;
    this.cancel = el.querySelector('button')!;
  }

  get visible(): boolean {
    return !this.el.classList.contains('hidden');
  }

  /** Show with a message; Cancel aborts the controller. */
  show(text: string, ctrl: AbortController): void {
    const started = Date.now();
    this.setText(text);
    this.el.classList.replace('hidden', 'flex');
    this.cancel.onclick = () => ctrl.abort();
    clearInterval(this.timer);
    this.timer = setInterval(() => {
      const s = Math.round((Date.now() - started) / 1000);
      if (s >= 3) this.setDetail(`${s}s`);
    }, 1000);
  }

  setText(text: string): void {
    this.text.textContent = text;
    this.setDetail('');
  }

  setDetail(text: string): void {
    this.detail.textContent = text;
  }

  hide(): void {
    clearInterval(this.timer);
    this.el.classList.replace('flex', 'hidden');
  }
}
