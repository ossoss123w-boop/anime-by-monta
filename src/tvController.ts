import {
  createGamepadTracker,
  findNextSpatialIndex,
  pollGamepadStep,
  shouldInterceptTvKey,
  type GamepadAction,
  type GamepadTracker,
  type NavDirection,
  type RectLike
} from './utils/tvGamepadNav';

declare global {
  interface Window {
    stepEpisode?: (delta: number) => void;
    goHome?: () => void;
    switchTab?: (tab: string, opts?: { skipHash?: boolean }) => void;
    closeAuthModal?: () => void;
    closePremiumModal?: () => void;
    closeHeaderPopovers?: () => void;
    toggleRoomPlayback?: () => void;
    showToast?: (msg: string) => void;
    __BYMONTA_TV_READY__?: boolean;
  }
}

const FOCUSABLE_CANDIDATE_SELECTOR = [
  '[data-focusable="true"]',
  'button',
  'a[href]',
  'select',
  'input:not([type="hidden"])',
  '[role="button"]',
  '.player-shell'
].join(', ');

const AUTO_FOCUSABLE_SELECTOR = [
  'button',
  'a[href]',
  'select',
  'input:not([type="hidden"])',
  '[role="button"]',
  '.player-shell'
].join(', ');

function isSmartTvUserAgent(): boolean {
  try {
    return /VIDAA|Hisense|SmartTV|SMART-TV|NetCast|Tizen|Web0S|WebOS|HbbTV|PlayStation/i.test(
      navigator.userAgent || ''
    );
  } catch {
    return false;
  }
}

function isElementVisibleAndEnabled(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if ((el as HTMLButtonElement | HTMLInputElement).disabled) return false;
  if (el.getAttribute('aria-disabled') === 'true') return false;
  if (el.classList.contains('hidden')) return false;
  if (el.closest('.hidden')) return false;

  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.pointerEvents === 'none') {
    return false;
  }

  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

function toRectLike(rect: DOMRect): RectLike {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height
  };
}

function syncFocusableAttributes(): void {
  const nodes = document.querySelectorAll<HTMLElement>(AUTO_FOCUSABLE_SELECTOR);
  for (const node of nodes) {
    if (node.getAttribute('data-focusable') === 'false') continue;
    if (!node.hasAttribute('data-focusable')) {
      node.setAttribute('data-focusable', 'true');
    }
    if (node.classList.contains('player-shell') && !node.hasAttribute('tabindex')) {
      node.setAttribute('tabindex', '0');
      if (!node.getAttribute('aria-label')) {
        node.setAttribute('aria-label', 'Reproductor de video');
      }
    }
  }
}

function syncWatchAndTvClasses(): void {
  const watchView = document.getElementById('watch-view');
  const isWatchActive = Boolean(watchView && !watchView.classList.contains('hidden'));
  document.body.classList.toggle('watch-active', isWatchActive);
}

function setTvModeActive(active: boolean): void {
  document.body.classList.toggle('tv-mode-active', active);
  syncWatchAndTvClasses();
}

function isIntroSplashActive(): boolean {
  const splash = document.getElementById('intro-splash');
  return Boolean(splash && !splash.classList.contains('hidden') && !splash.classList.contains('is-exiting'));
}

function getActiveScopeRoot(): HTMLElement {
  const premiumModal = document.getElementById('premium-modal');
  if (premiumModal && !premiumModal.classList.contains('hidden')) {
    return premiumModal;
  }
  const modal = document.getElementById('auth-modal');
  if (modal && !modal.classList.contains('hidden')) {
    return modal;
  }
  return document.body;
}

function getFocusableElements(): HTMLElement[] {
  syncFocusableAttributes();
  const scope = getActiveScopeRoot();
  const candidates = Array.from(scope.querySelectorAll<HTMLElement>('[data-focusable="true"]'));
  return candidates.filter((el) => isElementVisibleAndEnabled(el));
}

function setFocusTarget(target: HTMLElement | null): void {
  if (!target) return;
  for (const prev of document.querySelectorAll<HTMLElement>('.tv-focused')) {
    if (prev !== target) prev.classList.remove('tv-focused');
  }
  target.classList.add('tv-focused');
  if (!target.hasAttribute('tabindex') && target.classList.contains('player-shell')) {
    target.setAttribute('tabindex', '0');
  }
  target.focus({ preventScroll: true });
  try {
    target.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
  } catch {
    target.scrollIntoView();
  }
}

function pickInitialFocusElement(elements: HTMLElement[]): HTMLElement | null {
  if (!elements.length) return null;
  const watchView = document.getElementById('watch-view');
  if (watchView && !watchView.classList.contains('hidden')) {
    const shell = watchView.querySelector<HTMLElement>('.player-shell[data-focusable="true"]');
    if (shell && elements.includes(shell)) return shell;
    const activeEp = watchView.querySelector<HTMLElement>('.ep-btn.active[data-focusable="true"]');
    if (activeEp && elements.includes(activeEp)) return activeEp;
  }
  const heroWatch = document.getElementById('hero-watch-btn');
  if (heroWatch && elements.includes(heroWatch)) return heroWatch;
  return elements[0];
}

function moveSpatialFocus(direction: NavDirection): void {
  setTvModeActive(true);
  const elements = getFocusableElements();
  if (!elements.length) return;

  const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const current = activeEl && elements.includes(activeEl) ? activeEl : null;

  if (!current) {
    setFocusTarget(pickInitialFocusElement(elements));
    return;
  }

  const currentIdx = elements.indexOf(current);
  const originRect = toRectLike(current.getBoundingClientRect());
  const candidateRects = elements.map((el) => toRectLike(el.getBoundingClientRect()));
  const nextIdx = findNextSpatialIndex(originRect, candidateRects, direction, currentIdx);

  if (nextIdx >= 0 && elements[nextIdx]) {
    setFocusTarget(elements[nextIdx]);
  }
}

function toggleNativeVideoPlayPause(): boolean {
  const video = document.getElementById('native-video') as HTMLVideoElement | null;
  if (!video || video.classList.contains('hidden')) {
    const w2gBtn = document.getElementById('w2g-play-btn');
    if (w2gBtn && !w2gBtn.closest('.hidden') && typeof window.toggleRoomPlayback === 'function') {
      window.toggleRoomPlayback();
      return true;
    }
    return false;
  }

  if (video.paused) {
    video.play().catch(() => {});
  } else {
    video.pause();
  }
  return true;
}

function toggleNativeVideoMute(): void {
  const video = document.getElementById('native-video') as HTMLVideoElement | null;
  if (!video || video.classList.contains('hidden')) {
    window.showToast?.('Silenciar disponible en el reproductor HTML5');
    return;
  }
  video.muted = !video.muted;
  window.showToast?.(video.muted ? 'Audio silenciado' : 'Sonido activado');
}

function togglePlayerFullscreen(): void {
  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }
  const watchView = document.getElementById('watch-view');
  if (!watchView || watchView.classList.contains('hidden')) return;

  const video = document.getElementById('native-video') as HTMLVideoElement | null;
  const shell = watchView.querySelector<HTMLElement>('.player-shell');
  const target = video && !video.classList.contains('hidden') ? shell || video : shell;
  if (!target || typeof target.requestFullscreen !== 'function') return;
  target.requestFullscreen().catch(() => {
    if (video && target !== video && typeof video.requestFullscreen === 'function') {
      video.requestFullscreen().catch(() => {});
    }
  });
}

function triggerAcceptAction(fromGamepad = false): void {
  const watchView = document.getElementById('watch-view');
  const isWatchActive = Boolean(watchView && !watchView.classList.contains('hidden'));
  const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const scope = getActiveScopeRoot();
  const inScope = activeEl && scope.contains(activeEl) && isElementVisibleAndEnabled(activeEl);

  if (inScope && activeEl) {
    if (activeEl.classList.contains('player-shell') || activeEl.id === 'native-video') {
      toggleNativeVideoPlayPause();
      return;
    }

    const tag = activeEl.tagName.toUpperCase();
    if (tag === 'INPUT') {
      const type = (activeEl as HTMLInputElement).type.toLowerCase();
      if (['button', 'submit', 'reset', 'checkbox', 'radio', 'file'].includes(type)) {
        activeEl.click();
      } else {
        activeEl.focus();
      }
      return;
    }

    if (tag === 'SELECT') {
      activeEl.focus();
      return;
    }

    if (activeEl.matches(FOCUSABLE_CANDIDATE_SELECTOR)) {
      activeEl.click();
      return;
    }
  }

  if (isWatchActive) {
    if (!toggleNativeVideoPlayPause() && fromGamepad) {
      const elements = getFocusableElements();
      setFocusTarget(pickInitialFocusElement(elements));
    }
    return;
  }

  const elements = getFocusableElements();
  setFocusTarget(pickInitialFocusElement(elements));
}

function triggerBackAction(): void {
  const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA' || activeEl.isContentEditable)) {
    activeEl.blur();
    return;
  }

  if (document.fullscreenElement) {
    document.exitFullscreen().catch(() => {});
    return;
  }

  const premiumModal = document.getElementById('premium-modal');
  if (premiumModal && !premiumModal.classList.contains('hidden')) {
    window.closePremiumModal?.();
    return;
  }

  const authModal = document.getElementById('auth-modal');
  if (authModal && !authModal.classList.contains('hidden')) {
    window.closeAuthModal?.();
    return;
  }

  const catMenu = document.getElementById('categories-dropdown');
  const profMenu = document.getElementById('profile-dropdown');
  if ((catMenu && !catMenu.classList.contains('hidden')) || (profMenu && !profMenu.classList.contains('hidden'))) {
    window.closeHeaderPopovers?.();
    return;
  }

  const watchView = document.getElementById('watch-view');
  if (watchView && !watchView.classList.contains('hidden')) {
    window.goHome?.();
    requestAnimationFrame(() => {
      const heroWatch = document.getElementById('hero-watch-btn');
      if (heroWatch && isElementVisibleAndEnabled(heroWatch)) {
        setFocusTarget(heroWatch);
      }
    });
    return;
  }

  const homeTab = document.getElementById('tab-home');
  if (homeTab && homeTab.classList.contains('hidden')) {
    window.switchTab?.('home');
    requestAnimationFrame(() => {
      const navHome = document.getElementById('nav-home');
      if (navHome && isElementVisibleAndEnabled(navHome)) {
        setFocusTarget(navHome);
      }
    });
  }
}

function dispatchGamepadAction(action: GamepadAction): void {
  setTvModeActive(true);
  switch (action.type) {
    case 'navigate':
      moveSpatialFocus(action.direction);
      break;
    case 'accept':
      triggerAcceptAction(true);
      break;
    case 'back':
      triggerBackAction();
      break;
    case 'mute':
      toggleNativeVideoMute();
      break;
    case 'fullscreen':
      togglePlayerFullscreen();
      break;
    case 'prev_episode': {
      const watchView = document.getElementById('watch-view');
      if (watchView && !watchView.classList.contains('hidden')) {
        window.stepEpisode?.(-1);
      }
      break;
    }
    case 'next_episode': {
      const watchView = document.getElementById('watch-view');
      if (watchView && !watchView.classList.contains('hidden')) {
        window.stepEpisode?.(1);
      }
      break;
    }
  }
}

function initTvAndGamepadController(): void {
  if (typeof window === 'undefined' || window.__BYMONTA_TV_READY__) return;
  window.__BYMONTA_TV_READY__ = true;

  if (isSmartTvUserAgent()) {
    setTvModeActive(true);
  }

  syncFocusableAttributes();
  syncWatchAndTvClasses();

  // Observe dynamic DOM updates (cards, episodes, servers, watch-view visibility)
  let syncPending = false;
  const observer = new MutationObserver(() => {
    syncWatchAndTvClasses();
    if (syncPending) return;
    syncPending = true;
    requestAnimationFrame(() => {
      syncPending = false;
      syncFocusableAttributes();
    });
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['class']
  });

  // Track focus styling cleanly
  document.addEventListener(
    'focusin',
    (ev) => {
      const target = ev.target instanceof HTMLElement ? ev.target : null;
      for (const prev of document.querySelectorAll<HTMLElement>('.tv-focused')) {
        if (prev !== target) prev.classList.remove('tv-focused');
      }
      if (target && target.getAttribute('data-focusable') === 'true' && document.body.classList.contains('tv-mode-active')) {
        target.classList.add('tv-focused');
      }
    },
    true
  );

  // Restore mouse cursor if pointer moves outside Smart TV mode / desktop idle
  let lastMouseX = -1;
  let lastMouseY = -1;
  window.addEventListener(
    'mousemove',
    (ev) => {
      if (isSmartTvUserAgent()) return;
      const dx = lastMouseX < 0 ? 0 : Math.abs(ev.clientX - lastMouseX);
      const dy = lastMouseY < 0 ? 0 : Math.abs(ev.clientY - lastMouseY);
      lastMouseX = ev.clientX;
      lastMouseY = ev.clientY;
      if (dx + dy > 16 && !document.body.classList.contains('watch-active')) {
        for (const el of document.querySelectorAll<HTMLElement>('.tv-focused')) {
          el.classList.remove('tv-focused');
        }
        setTvModeActive(false);
      }
    },
    { passive: true }
  );

  // Capture-phase keydown & keyup interception ONLY on Smart TVs (e.g. Hisense VIDAA)
  // On PC/Chromebook/Mac/Mobile, arrow keys & Enter/Backspace behave natively (video seek ±5s, volume, etc.)
  const handleCapturedKey = (ev: KeyboardEvent, isKeyDown: boolean) => {
    if (!isSmartTvUserAgent()) return;

    const activeEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const verdict = shouldInterceptTvKey({
      key: ev.key,
      keyCode: ev.keyCode,
      activeTagName: activeEl?.tagName || 'BODY',
      inputType: activeEl && activeEl.tagName === 'INPUT' ? (activeEl as HTMLInputElement).type : '',
      isContentEditable: Boolean(activeEl?.isContentEditable),
      introActive: isIntroSplashActive()
    });

    if (!verdict.intercept) return;

    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();

    if (!isKeyDown) return;

    if (verdict.action === 'up' || verdict.action === 'down' || verdict.action === 'left' || verdict.action === 'right') {
      moveSpatialFocus(verdict.action);
    } else if (verdict.action === 'enter') {
      setTvModeActive(true);
      triggerAcceptAction(false);
    } else if (verdict.action === 'back') {
      setTvModeActive(true);
      triggerBackAction();
    }
  };

  window.addEventListener('keydown', (ev) => handleCapturedKey(ev, true), { capture: true });
  window.addEventListener('keyup', (ev) => handleCapturedKey(ev, false), { capture: true });

  // Gamepad API polling loop (DualShock 4 / W3C standard mapping)
  const trackers = new Map<number, GamepadTracker>();
  let rafId: number | null = null;

  const hasConnectedGamepad = (): boolean => {
    if (typeof navigator.getGamepads !== 'function') return false;
    try {
      const list = navigator.getGamepads();
      for (let i = 0; i < list.length; i++) {
        if (list[i] && list[i]?.connected !== false) return true;
      }
    } catch {
      return false;
    }
    return false;
  };

  const pollFrame = () => {
    if (typeof navigator.getGamepads !== 'function') {
      rafId = null;
      return;
    }
    let anyActive = false;
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        const pad = pads[i];
        if (!pad || pad.connected === false) continue;
        anyActive = true;
        const padIdx = typeof pad.index === 'number' ? pad.index : i;
        let tracker = trackers.get(padIdx);
        if (!tracker) {
          tracker = createGamepadTracker();
          trackers.set(padIdx, tracker);
        }
        const actions = pollGamepadStep(tracker, pad);
        for (const action of actions) {
          dispatchGamepadAction(action);
        }
      }
    } catch {}

    if (anyActive) {
      rafId = requestAnimationFrame(pollFrame);
    } else {
      rafId = null;
    }
  };

  const startGamepadLoop = () => {
    setTvModeActive(true);
    if (rafId === null) {
      rafId = requestAnimationFrame(pollFrame);
    }
  };

  window.addEventListener('gamepadconnected', (ev: GamepadEvent) => {
    const padIdx = typeof ev.gamepad?.index === 'number' ? ev.gamepad.index : 0;
    trackers.set(padIdx, createGamepadTracker());
    startGamepadLoop();
  });

  window.addEventListener('gamepaddisconnected', (ev: GamepadEvent) => {
    const padIdx = typeof ev.gamepad?.index === 'number' ? ev.gamepad.index : 0;
    trackers.delete(padIdx);
    if (!hasConnectedGamepad() && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  });

  if (hasConnectedGamepad()) {
    startGamepadLoop();
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initTvAndGamepadController, { once: true });
} else {
  initTvAndGamepadController();
}
