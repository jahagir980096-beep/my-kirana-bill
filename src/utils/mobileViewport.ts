/**
 * Live mobile visualViewport tracker for iOS Safari, Android Chrome, and iframe previews.
 * Keeps `--app-vv-height`, `--app-vv-top`, and `data-keyboard-open` synced so modals and
 * focused inputs never jump, zoom, or get cut off behind the on-screen keyboard.
 */
let initialized = false;

export function initMobileViewportFix(): void {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') {
    return;
  }
  initialized = true;

  const root = document.documentElement;
  let baselineHeight = window.innerHeight || 0;

  const syncViewport = () => {
    const vv = window.visualViewport;
    const rawHeight = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? vv.offsetTop : 0;

    if (!vv && rawHeight > baselineHeight) {
      baselineHeight = rawHeight;
    } else if (vv && !isTextInputFocused() && rawHeight > baselineHeight - 40) {
      baselineHeight = Math.max(baselineHeight, rawHeight);
    }

    const heightPx = Math.max(240, Math.round(rawHeight));
    const topPx = Math.max(0, Math.round(offsetTop));
    const keyboardLikelyOpen =
      isTextInputFocused() && baselineHeight > 0 && baselineHeight - rawHeight > 110;

    root.style.setProperty('--app-vv-height', `${heightPx}px`);
    root.style.setProperty('--app-vv-top', `${topPx}px`);

    if (keyboardLikelyOpen) {
      root.setAttribute('data-keyboard-open', 'true');
    } else {
      root.removeAttribute('data-keyboard-open');
    }
  };

  const isTextInputFocused = (): boolean => {
    const el = document.activeElement;
    if (!el) return false;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (el as HTMLInputElement).type;
      return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range', 'file'].includes(type);
    }
    return false;
  };

  const scrollFocusedFieldIntoView = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) return;
    if (!['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
    if (target.closest('[role="dialog"]') === null) return;

    // Wait briefly for the mobile soft keyboard to finish resizing the visualViewport
    window.setTimeout(() => {
      syncViewport();
      try {
        target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      } catch {
        target.scrollIntoView();
      }
    }, 220);
  };

  syncViewport();

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncViewport);
    window.visualViewport.addEventListener('scroll', syncViewport);
  }
  window.addEventListener('resize', syncViewport);
  window.addEventListener('orientationchange', () => {
    baselineHeight = 0;
    window.setTimeout(syncViewport, 250);
  });

  document.addEventListener('focusin', (e) => {
    syncViewport();
    scrollFocusedFieldIntoView(e.target);
  });

  document.addEventListener('focusout', () => {
    window.setTimeout(() => {
      syncViewport();
      // Gently reset any accidental horizontal scroll offset left by iOS Safari
      if (window.scrollX !== 0) {
        window.scrollTo({ left: 0, top: window.scrollY });
      }
    }, 120);
  });
}
