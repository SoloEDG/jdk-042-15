import type { DriveConfig, DrivePulse } from '../../../shared/types';
import { DT_FINE, qualified, simulateFlip, type FlipSimulation } from './physics';

export interface Candidate { pulse: DrivePulse; sim: FlipSimulation; score: number }
export interface SearchOutcome {
  short: Candidate | null;   // 短强脉冲最优
  braked: Candidate | null;  // 带制动段最优
  tested: number; qualified: number;
}

// 低碰撞优先：反弹次数与最大撞击角速度主导，其次能耗与稳定时间
function score(sim: FlipSimulation): number {
  return 25 * sim.bounces + 1.5 * sim.maxImpact + 0.02 * sim.energy + 0.01 * Math.max(0, sim.settleTime);
}

// 在峰值电压与输入能量受限、最迟时刻前稳定到目标面的方案中自动寻找低碰撞脉冲。
// 结论以细化步长复核，未收敛的候选不计入合格方案。
export async function searchPulse(config: DriveConfig, onProgress?: (done: number, total: number) => void): Promise<SearchOutcome> {
  const { criteria, constraints } = config;
  const peak = constraints.peakVoltage;
  const deadline = criteria.deadline;
  const voltages = Array.from({ length: 9 }, (_, i) => peak * (0.35 + 0.65 * i / 8));
  const shortDurations = Array.from({ length: 24 }, (_, i) => 15 + (Math.min(0.85 * deadline, 350) - 15) * i / 23);
  const driveVoltages = [0.45, 0.6, 0.75, 0.9, 1].map(f => peak * f);
  const driveDurations = Array.from({ length: 10 }, (_, i) => 15 + (Math.min(0.6 * deadline, 260) - 15) * i / 9);
  const brakeRatios = [0.3, 0.5, 0.7, 1];
  const brakeDurations = Array.from({ length: 8 }, (_, i) => 5 + 115 * i / 7);
  const total = voltages.length * shortDurations.length + driveVoltages.length * driveDurations.length * brakeRatios.length * brakeDurations.length;
  const shortPool: Candidate[] = [], brakedPool: Candidate[] = [];
  let tested = 0, qualifiedCount = 0, sinceYield = 0;

  function tryPulse(pulse: DrivePulse, pool: Candidate[]) {
    const trial: DriveConfig = { ...config, pulse };
    const sim = simulateFlip(trial);
    tested++;
    if (!qualified(sim, trial)) return;
    qualifiedCount++;
    pool.push({ pulse, sim, score: score(sim) });
  }

  for (const voltage of voltages) for (const duration of shortDurations) {
    tryPulse({ segments: [{ duration, voltage }] }, shortPool);
    if (++sinceYield >= 150) { sinceYield = 0; onProgress?.(tested, total); await new Promise(r => setTimeout(r, 0)); }
  }
  for (const v1 of driveVoltages) for (const d1 of driveDurations) for (const ratio of brakeRatios) for (const d2 of brakeDurations) {
    tryPulse({ segments: [{ duration: d1, voltage: v1 }, { duration: d2, voltage: -v1 * ratio }] }, brakedPool);
    if (++sinceYield >= 150) { sinceYield = 0; onProgress?.(tested, total); await new Promise(r => setTimeout(r, 0)); }
  }
  onProgress?.(total, total);

  // 每族取粗网格下最优的前若干名，用细化步长复核：结论改变（未收敛）则淘汰
  async function verify(pool: Candidate[]): Promise<Candidate | null> {
    pool.sort((a, b) => a.score - b.score);
    for (const candidate of pool.slice(0, 6)) {
      const trial: DriveConfig = { ...config, pulse: candidate.pulse };
      const coarse = simulateFlip(trial);
      const fine = simulateFlip(trial, DT_FINE);
      const sameSettle = coarse.settled === fine.settled
        && (!coarse.settled || Math.abs(coarse.settleTime - fine.settleTime) <= 2);
      const sameBounces = coarse.impacts.filter(i => i.omega >= 0.2).length === fine.impacts.filter(i => i.omega >= 0.2).length;
      if (sameSettle && sameBounces && qualified(fine, trial)) {
        return { pulse: candidate.pulse, sim: simulateFlip(trial, DT_FINE, true), score: score(fine) };
      }
      await new Promise(r => setTimeout(r, 0));
    }
    return null;
  }
  const short = await verify(shortPool);
  const braked = await verify(brakedPool);
  return { short, braked, tested, qualified: qualifiedCount };
}

export function describePulse(pulse: DrivePulse): string {
  return pulse.segments.map(s => `${s.voltage > 0 ? '+' : ''}${Math.round(s.voltage * 10) / 10}V×${Math.round(s.duration)}ms`).join(' → ');
}
