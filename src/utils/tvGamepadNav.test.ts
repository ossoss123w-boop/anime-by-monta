import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGamepadTracker,
  pollGamepadStep,
  findNextSpatialIndex,
  shouldInterceptTvKey,
  type RectLike
} from './tvGamepadNav.ts';

function rect(left: number, top: number, width = 100, height = 50): RectLike {
  return { left, top, width, height, right: left + width, bottom: top + height };
}

test('pollGamepadStep triggers rising edges only for W3C DualShock 4 buttons', () => {
  const tracker = createGamepadTracker();
  const makeButtons = (pressedIndices: number[]) =>
    Array.from({ length: 16 }, (_, i) => ({
      pressed: pressedIndices.includes(i),
      value: pressedIndices.includes(i) ? 1 : 0
    }));

  // Frame 1: D-pad right (15) + Square mute (2) + L1 (4) pressed -> emits all 3
  const step1 = pollGamepadStep(tracker, {
    connected: true,
    buttons: makeButtons([15, 2, 4]),
    axes: [0, 0]
  });
  assert.deepEqual(step1, [
    { type: 'navigate', direction: 'right' },
    { type: 'mute' },
    { type: 'prev_episode' }
  ]);

  // Frame 2: Buttons held down -> NO duplicate events
  const step2 = pollGamepadStep(tracker, {
    connected: true,
    buttons: makeButtons([15, 2, 4]),
    axes: [0, 0]
  });
  assert.deepEqual(step2, []);

  // Frame 3: Released -> NO events
  const step3 = pollGamepadStep(tracker, {
    connected: true,
    buttons: makeButtons([]),
    axes: [0, 0]
  });
  assert.deepEqual(step3, []);

  // Frame 4: Pressed X (0), O (1), Triangle (3), R2 (7), Up (12), Down (13), Left (14) -> emits rising edges
  const step4 = pollGamepadStep(tracker, {
    connected: true,
    buttons: makeButtons([0, 1, 3, 7, 12, 13, 14]),
    axes: [0, 0]
  });
  assert.deepEqual(step4, [
    { type: 'navigate', direction: 'up' },
    { type: 'navigate', direction: 'down' },
    { type: 'navigate', direction: 'left' },
    { type: 'accept' },
    { type: 'back' },
    { type: 'fullscreen' },
    { type: 'next_episode' }
  ]);
});

test('pollGamepadStep applies +-0.75 activate and <0.35 reset hysteresis on left analog stick', () => {
  const tracker = createGamepadTracker();
  const neutral = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));

  // Below threshold: ignored
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.74, -0.74] }), []);

  // Cross +0.75 right: fires once
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.76, 0] }), [
    { type: 'navigate', direction: 'right' }
  ]);

  // Still holding or hovering at 0.50 (above 0.35): must NOT reset or refire
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.95, 0] }), []);
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.36, 0] }), []);
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.85, 0] }), []);

  // Drop below 0.35 deadzone: resets latch without firing
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.34, 0] }), []);

  // Now pushing >= 0.75 fires again; also test vertical -0.80 up
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.8, -0.8] }), [
    { type: 'navigate', direction: 'right' },
    { type: 'navigate', direction: 'up' }
  ]);

  // Release vertical below 0.35 and push +0.75 down
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [0.1, -0.2] }), []);
  assert.deepEqual(pollGamepadStep(tracker, { connected: true, buttons: neutral, axes: [-0.75, 0.75] }), [
    { type: 'navigate', direction: 'left' },
    { type: 'navigate', direction: 'down' }
  ]);
});

test('findNextSpatialIndex picks nearest element in pressed direction using bounding rects', () => {
  // 2x2 grid of cards:
  // [0: (0,0)]   [1: (120,0)]
  // [2: (0,80)]  [3: (120,80)]
  const rects = [rect(0, 0), rect(120, 0), rect(0, 80), rect(120, 80)];

  assert.equal(findNextSpatialIndex(rects[0], rects, 'right', 0), 1);
  assert.equal(findNextSpatialIndex(rects[0], rects, 'down', 0), 2);
  assert.equal(findNextSpatialIndex(rects[0], rects, 'left', 0), -1);
  assert.equal(findNextSpatialIndex(rects[0], rects, 'up', 0), -1);
  assert.equal(findNextSpatialIndex(rects[3], rects, 'left', 3), 2);
  assert.equal(findNextSpatialIndex(rects[3], rects, 'up', 3), 1);
});

test('shouldInterceptTvKey blocks arrow/enter/back outside text inputs while preserving text typing', () => {
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'ArrowRight', activeTagName: 'BUTTON' }),
    { intercept: true, action: 'right' }
  );
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'Backspace', activeTagName: 'BODY' }),
    { intercept: true, action: 'back' }
  );
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'Enter', activeTagName: 'BUTTON' }),
    { intercept: true, action: 'enter' }
  );
  // Search input lets Backspace / ArrowLeft / Enter type and submit normally
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'Backspace', activeTagName: 'INPUT', inputType: 'search' }),
    { intercept: false }
  );
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'ArrowLeft', activeTagName: 'INPUT', inputType: 'text' }),
    { intercept: false }
  );
  assert.deepEqual(
    shouldInterceptTvKey({ key: 'Escape', activeTagName: 'INPUT', inputType: 'search' }),
    { intercept: true, action: 'back' }
  );
});
