export type NavDirection = 'up' | 'down' | 'left' | 'right';

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface GamepadButtonLike {
  pressed?: boolean;
  value?: number;
}

export interface GamepadSnapshot {
  index?: number;
  connected?: boolean;
  id?: string;
  buttons?: ReadonlyArray<GamepadButtonLike | null | undefined>;
  axes?: ReadonlyArray<number>;
}

export type GamepadAction =
  | { type: 'navigate'; direction: NavDirection }
  | { type: 'accept' }
  | { type: 'back' }
  | { type: 'mute' }
  | { type: 'fullscreen' }
  | { type: 'prev_episode' }
  | { type: 'next_episode' };

export interface GamepadTracker {
  prevButtons: Map<number, boolean>;
  xLatch: -1 | 0 | 1;
  yLatch: -1 | 0 | 1;
}

export const STICK_ACTIVATE_THRESHOLD = 0.75;
export const STICK_RESET_THRESHOLD = 0.35;

const BUTTON_ACTION_MAP: ReadonlyArray<readonly [number, GamepadAction]> = [
  [12, { type: 'navigate', direction: 'up' }],
  [13, { type: 'navigate', direction: 'down' }],
  [14, { type: 'navigate', direction: 'left' }],
  [15, { type: 'navigate', direction: 'right' }],
  [0, { type: 'accept' }],
  [1, { type: 'back' }],
  [2, { type: 'mute' }],
  [3, { type: 'fullscreen' }],
  [4, { type: 'prev_episode' }],
  [6, { type: 'prev_episode' }],
  [5, { type: 'next_episode' }],
  [7, { type: 'next_episode' }]
];

export function createGamepadTracker(): GamepadTracker {
  return {
    prevButtons: new Map<number, boolean>(),
    xLatch: 0,
    yLatch: 0
  };
}

function isButtonPressed(btn: GamepadButtonLike | null | undefined): boolean {
  if (!btn) return false;
  if (btn.pressed) return true;
  return typeof btn.value === 'number' && btn.value > 0.5;
}

export function pollGamepadStep(
  tracker: GamepadTracker,
  snapshot: GamepadSnapshot | null | undefined
): GamepadAction[] {
  if (!snapshot || snapshot.connected === false) return [];
  const actions: GamepadAction[] = [];
  const buttons = snapshot.buttons || [];

  for (const [btnIndex, action] of BUTTON_ACTION_MAP) {
    const pressed = isButtonPressed(buttons[btnIndex]);
    const wasPressed = tracker.prevButtons.get(btnIndex) === true;
    tracker.prevButtons.set(btnIndex, pressed);
    if (pressed && !wasPressed) {
      actions.push(action);
    }
  }

  const axes = snapshot.axes || [];
  const rawX = typeof axes[0] === 'number' && Number.isFinite(axes[0]) ? axes[0] : 0;
  const rawY = typeof axes[1] === 'number' && Number.isFinite(axes[1]) ? axes[1] : 0;

  if (tracker.xLatch === 0) {
    if (rawX >= STICK_ACTIVATE_THRESHOLD) {
      tracker.xLatch = 1;
      actions.push({ type: 'navigate', direction: 'right' });
    } else if (rawX <= -STICK_ACTIVATE_THRESHOLD) {
      tracker.xLatch = -1;
      actions.push({ type: 'navigate', direction: 'left' });
    }
  } else if (Math.abs(rawX) < STICK_RESET_THRESHOLD) {
    tracker.xLatch = 0;
  }

  if (tracker.yLatch === 0) {
    if (rawY >= STICK_ACTIVATE_THRESHOLD) {
      tracker.yLatch = 1;
      actions.push({ type: 'navigate', direction: 'down' });
    } else if (rawY <= -STICK_ACTIVATE_THRESHOLD) {
      tracker.yLatch = -1;
      actions.push({ type: 'navigate', direction: 'up' });
    }
  } else if (Math.abs(rawY) < STICK_RESET_THRESHOLD) {
    tracker.yLatch = 0;
  }

  return actions;
}

function getCenter(r: RectLike): { x: number; y: number } {
  return {
    x: r.left + r.width / 2,
    y: r.top + r.height / 2
  };
}

function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd < bStart) return bStart - aEnd;
  if (bEnd < aStart) return aStart - bEnd;
  return 0;
}

export function findNextSpatialIndex(
  originRect: RectLike,
  candidateRects: ReadonlyArray<RectLike>,
  direction: NavDirection,
  excludeIndex = -1
): number {
  if (!candidateRects.length) return -1;
  const originCenter = getCenter(originRect);

  let bestIndex = -1;
  let bestScore = Infinity;

  for (let i = 0; i < candidateRects.length; i++) {
    if (i === excludeIndex) continue;
    const cand = candidateRects[i];
    if (!cand || cand.width <= 0 || cand.height <= 0) continue;

    const candCenter = getCenter(cand);
    const dx = candCenter.x - originCenter.x;
    const dy = candCenter.y - originCenter.y;

    let inDirection = false;
    let primaryDist = 0;
    let perpCenterDist = 0;
    let perpEdgeGap = 0;

    if (direction === 'right') {
      inDirection = dx > 2 && cand.left >= originRect.left + 2;
      primaryDist = Math.max(0, cand.left - originRect.right, dx * 0.5);
      perpCenterDist = Math.abs(dy);
      perpEdgeGap = intervalGap(originRect.top, originRect.bottom, cand.top, cand.bottom);
    } else if (direction === 'left') {
      inDirection = dx < -2 && cand.right <= originRect.right - 2;
      primaryDist = Math.max(0, originRect.left - cand.right, -dx * 0.5);
      perpCenterDist = Math.abs(dy);
      perpEdgeGap = intervalGap(originRect.top, originRect.bottom, cand.top, cand.bottom);
    } else if (direction === 'down') {
      inDirection = dy > 2 && cand.top >= originRect.top + 2;
      primaryDist = Math.max(0, cand.top - originRect.bottom, dy * 0.5);
      perpCenterDist = Math.abs(dx);
      perpEdgeGap = intervalGap(originRect.left, originRect.right, cand.left, cand.right);
    } else {
      inDirection = dy < -2 && cand.bottom <= originRect.bottom - 2;
      primaryDist = Math.max(0, originRect.top - cand.bottom, -dy * 0.5);
      perpCenterDist = Math.abs(dx);
      perpEdgeGap = intervalGap(originRect.left, originRect.right, cand.left, cand.right);
    }

    if (!inDirection) continue;

    // Heavily favor elements aligned in the same row/column (perpEdgeGap === 0)
    const alignmentPenalty = perpEdgeGap > 0 ? perpEdgeGap * 2.8 + 40 : perpCenterDist * 0.18;
    const score = primaryDist + alignmentPenalty;

    if (score < bestScore) {
      bestScore = score;
      bestIndex = i;
    }
  }

  return bestIndex;
}

export interface KeyInterceptParams {
  key: string;
  keyCode?: number;
  activeTagName?: string;
  inputType?: string;
  isContentEditable?: boolean;
  introActive?: boolean;
}

export type TvKeyAction =
  | { intercept: false }
  | { intercept: true; action: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' };

export function shouldInterceptTvKey(params: KeyInterceptParams): TvKeyAction {
  const key = params.key || '';
  const keyCode = params.keyCode || 0;
  const tag = (params.activeTagName || '').toUpperCase();
  const inputType = (params.inputType || '').toLowerCase();

  let normalizedAction: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back' | null = null;
  if (key === 'ArrowUp') normalizedAction = 'up';
  else if (key === 'ArrowDown') normalizedAction = 'down';
  else if (key === 'ArrowLeft') normalizedAction = 'left';
  else if (key === 'ArrowRight') normalizedAction = 'right';
  else if (key === 'Enter') normalizedAction = 'enter';
  else if (
    key === 'Escape' ||
    key === 'Backspace' ||
    key === 'XF86Back' ||
    key === 'GoBack' ||
    key === 'BrowserBack' ||
    keyCode === 461 ||
    keyCode === 10009
  ) {
    normalizedAction = 'back';
  }

  if (!normalizedAction) {
    return { intercept: false };
  }

  if (params.introActive) {
    return { intercept: false };
  }

  const isTextInput =
    tag === 'TEXTAREA' ||
    Boolean(params.isContentEditable) ||
    (tag === 'INPUT' &&
      !['button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'range'].includes(inputType));

  if (isTextInput) {
    // Allow normal text editing (Backspace, Left/Right caret, Enter form submit),
    // except Escape blurs/closes cleanly, and Up/Down leaves single-line inputs
    if (key === 'Escape') {
      return { intercept: true, action: 'back' };
    }
    if (tag === 'INPUT' && inputType !== 'number' && (normalizedAction === 'up' || normalizedAction === 'down')) {
      return { intercept: true, action: normalizedAction };
    }
    return { intercept: false };
  }

  if (tag === 'SELECT' && (normalizedAction === 'up' || normalizedAction === 'down' || normalizedAction === 'enter')) {
    return { intercept: false };
  }

  return { intercept: true, action: normalizedAction };
}
