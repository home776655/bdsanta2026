import { useEffect, useState } from 'react';

export interface GamepadSnapshot {
  connected: boolean;
  x: number;
  y: number;
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  actionA: boolean;
  actionB: boolean;
  pausePressed: boolean;
}

const DEFAULT_DEADZONE = 0.2;
const DIGITAL_AXIS_THRESHOLD = 0.35;

function createEmptySnapshot(): GamepadSnapshot {
  return {
    connected: false,
    x: 0,
    y: 0,
    up: false,
    down: false,
    left: false,
    right: false,
    actionA: false,
    actionB: false,
    pausePressed: false,
  };
}

function readConnectedGamepads(): Gamepad[] {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') {
    return [];
  }
  try {
    const rawList = navigator.getGamepads();
    if (!rawList) {
      return [];
    }
    const connected: Gamepad[] = [];
    for (let i = 0; i < rawList.length; i += 1) {
      const gp = rawList[i];
      if (gp && gp.connected) {
        connected.push(gp);
      }
    }
    return connected;
  } catch {
    return [];
  }
}

function findPrimaryGamepad(): Gamepad | null {
  const connected = readConnectedGamepads();
  if (connected.length === 0) {
    return null;
  }
  const standard = connected.find((gp) => gp.mapping === 'standard');
  return standard ?? connected[0] ?? null;
}

function applyDeadzone(value: number, deadzone: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  const clampedDeadzone = Math.max(0, Math.min(0.95, deadzone));
  const abs = Math.abs(value);
  if (abs <= clampedDeadzone) {
    return 0;
  }
  const scaled = (abs - clampedDeadzone) / (1 - clampedDeadzone);
  return Math.max(-1, Math.min(1, Math.sign(value) * scaled));
}

export function pollPrimaryGamepad(deadzone: number = DEFAULT_DEADZONE): GamepadSnapshot {
  const gp = findPrimaryGamepad();
  if (!gp) {
    return createEmptySnapshot();
  }

  const rawX = gp.axes[0] ?? 0;
  const rawY = gp.axes[1] ?? 0;
  const axisX = applyDeadzone(rawX, deadzone);
  const axisY = applyDeadzone(rawY, deadzone);

  const dpadUp = Boolean(gp.buttons[12]?.pressed);
  const dpadDown = Boolean(gp.buttons[13]?.pressed);
  const dpadLeft = Boolean(gp.buttons[14]?.pressed);
  const dpadRight = Boolean(gp.buttons[15]?.pressed);

  let x = axisX;
  if (dpadLeft && !dpadRight) {
    x = -1;
  } else if (dpadRight && !dpadLeft) {
    x = 1;
  }

  let y = axisY;
  if (dpadUp && !dpadDown) {
    y = -1;
  } else if (dpadDown && !dpadUp) {
    y = 1;
  }

  const up = dpadUp || axisY < -DIGITAL_AXIS_THRESHOLD;
  const down = dpadDown || axisY > DIGITAL_AXIS_THRESHOLD;
  const left = dpadLeft || axisX < -DIGITAL_AXIS_THRESHOLD;
  const right = dpadRight || axisX > DIGITAL_AXIS_THRESHOLD;

  const actionA = Boolean(gp.buttons[0]?.pressed);
  const actionB = Boolean(gp.buttons[1]?.pressed || gp.buttons[2]?.pressed);
  const pausePressed = Boolean(gp.buttons[9]?.pressed);

  return {
    connected: true,
    x,
    y,
    up,
    down,
    left,
    right,
    actionA,
    actionB,
    pausePressed,
  };
}

export function useGamepadConnected(): boolean {
  const [connected, setConnected] = useState<boolean>(() => findPrimaryGamepad() !== null);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const sync = () => {
      const next = findPrimaryGamepad() !== null;
      setConnected((prev) => (prev === next ? prev : next));
    };

    sync();

    window.addEventListener('gamepadconnected', sync);
    window.addEventListener('gamepaddisconnected', sync);
    window.addEventListener('focus', sync);
    const intervalId = window.setInterval(sync, 1500);

    return () => {
      window.removeEventListener('gamepadconnected', sync);
      window.removeEventListener('gamepaddisconnected', sync);
      window.removeEventListener('focus', sync);
      window.clearInterval(intervalId);
    };
  }, []);

  return connected;
}
