import { CELL_COUNT, COLS, ROWS, type DriveConfig, type ShowDocument } from './types';

export function defaultDriveConfig(): DriveConfig {
  return {
    pulse: { segments: [{ duration: 40, voltage: 12 }, { duration: 20, voltage: -6 }] },
    model: { inertia: 5e-7, friction: 2e-5, magnet: 4e-4, restitution: 0.35, torqueConstant: 2e-4, resistance: 60 },
    criteria: { angleTolerance: 1, velocityThreshold: 25, holdTime: 50, deadline: 400 },
    constraints: { peakVoltage: 24, maxEnergy: 400 },
  };
}

export function createDocument(): ShowDocument {
  const bars = Array.from({ length: CELL_COUNT }, (_, i) => {
    const x = i % COLS, y = Math.floor(i / COLS);
    return Number((x + y * 2) % 9 < 3 && y > 1 && y < ROWS - 2);
  });
  return {
    version: 1, title: '黄铜序曲',
    scenes: [
      { id: 'opening', name: '开场 · 斜向涟漪', cells: bars, hold: 1.2 },
      { id: 'signal', name: '信号 · 矩形回声', cells: Array.from({ length: CELL_COUNT }, (_, i) => {
        const x = i % COLS, y = Math.floor(i / COLS);
        return Number(x > 4 && x < 27 && y > 1 && y < 10 && (x < 7 || x > 24 || y < 4 || y > 7));
      }), hold: 1.4 },
      { id: 'close', name: '谢幕 · 全屏脉冲', cells: Array(CELL_COUNT).fill(1), hold: 1.0 },
    ],
    rules: { order: 'radial', capacity: 18, duration: 180, stagger: 12 },
    sound: { enabled: true, volume: 0.32, tone: 0.55, spread: 0.8 },
  };
}
