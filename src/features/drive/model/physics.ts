import type { DriveConfig, DrivePulse, DriveTrajectory, FlipRules } from '../../../shared/types';

// 动力模型（随演出文件公布）：
//   J·θ̈ = k_t·V(t) − c·θ̇ − K_m·sin(2θ)        θ ∈ [0, 180°]
//   挡块：θ 越出 [0, π] 时发生碰撞，ω⁺ = −e·ω⁻（回弹系数 e）
//   线圈能耗：E = ∫ V²/R dt
// J 转动惯量 kg·m²，c 粘滞摩擦 N·m·s/rad，K_m 双稳态磁力矩幅值 N·m，
// k_t 力矩常数 N·m/V，R 线圈电阻 Ω，e 挡块回弹系数。
export const DT_BASE = 5e-5;   // 标准步长 0.05 ms
export const DT_FINE = 2.5e-5; // 细化步长，用于收敛性复核
const TARGET = Math.PI;        // 目标面 180°
const DEG = Math.PI / 180;
const REST_OMEGA = 0.3;        // rad/s，低于此撞击速度视为贴合挡块的静止接触，不计反弹

export interface SimImpact { t: number; omega: number } // t 为 ms，omega 为撞击前角速度 rad/s
export interface FlipSimulation {
  settled: boolean; settleTime: number; // ms，稳定判据满足（持续 holdTime 确认）的时刻
  finalAngle: number;                   // 仿真末态角度 deg
  bounces: number;                      // 撞击挡块总次数
  maxImpact: number;                    // 最大撞击角速度 rad/s
  energy: number;                       // 线圈输入能耗 mJ
  peakVoltage: number;                  // 脉冲峰值电压 V
  tEnd: number;                         // 仿真窗口 ms
  dt: number;                           // 步长 s
  angles: number[];                     // 归一化角度 θ/π（record 时逐步记录）
  impacts: SimImpact[];
}

export function pulseEnds(pulse: DrivePulse): number[] {
  const ends: number[] = [];
  let t = 0;
  for (const segment of pulse.segments) { t += segment.duration / 1000; ends.push(t); }
  return ends;
}
export function pulsePeak(pulse: DrivePulse): number {
  return pulse.segments.reduce((peak, s) => Math.max(peak, Math.abs(s.voltage)), 0);
}
function voltageAt(ends: number[], pulse: DrivePulse, t: number): number {
  for (let i = 0; i < ends.length; i++) if (t < ends[i]) return pulse.segments[i].voltage;
  return 0;
}

export function simulateFlip(config: DriveConfig, dt = DT_BASE, record = false): FlipSimulation {
  const { model, pulse, criteria } = config;
  const ends = pulseEnds(pulse);
  const pulseEnd = ends.length ? ends[ends.length - 1] : 0;
  const tol = criteria.angleTolerance * DEG;
  const velLimit = criteria.velocityThreshold * DEG;
  const hold = criteria.holdTime / 1000;
  const deadline = criteria.deadline / 1000;
  const tMax = deadline + hold + 0.2;
  const steps = Math.ceil(tMax / dt);
  const angles: number[] = [];
  const impacts: SimImpact[] = [];
  let theta = 0, omega = 0, energyJ = 0;
  let contact = 0; // 0 自由运动，1 贴合下限挡块，2 贴合目标挡块
  let holdStart = -1, settleTime = -1, maxImpact = 0, endStep = steps;
  if (record) angles.push(0);
  for (let i = 1; i <= steps; i++) {
    const t = i * dt;
    const voltage = voltageAt(ends, pulse, t);
    // 半隐式欧拉：先更新角速度，再更新角度
    const torque = model.torqueConstant * voltage - model.friction * omega - model.magnet * Math.sin(2 * theta);
    omega += (torque / model.inertia) * dt;
    theta += omega * dt;
    energyJ += (voltage * voltage / model.resistance) * dt;
    // 挡块：贴合状态下力矩仍压向挡块则保持静止接触；自由飞行中越界才算一次真实撞击
    if (contact === 1) {
      if (omega < 0) { theta = 0; omega = 0; } else contact = 0;
    } else if (contact === 2) {
      if (omega > 0) { theta = TARGET; omega = 0; } else contact = 0;
    }
    if (contact === 0 && theta <= 0 && omega < 0) {
      theta = 0;
      const speed = Math.abs(omega);
      if (speed >= REST_OMEGA) { impacts.push({ t: t * 1000, omega: speed }); maxImpact = Math.max(maxImpact, speed); omega = model.restitution * speed; }
      else omega = 0;
      if (Math.abs(omega) < REST_OMEGA) { contact = 1; omega = 0; }
    } else if (contact === 0 && theta >= TARGET && omega > 0) {
      theta = TARGET;
      if (omega >= REST_OMEGA) { impacts.push({ t: t * 1000, omega }); maxImpact = Math.max(maxImpact, omega); omega = -model.restitution * omega; }
      else omega = 0;
      if (Math.abs(omega) < REST_OMEGA) { contact = 2; omega = 0; }
    }
    if (record) angles.push(theta / TARGET);
    // 稳定判据：进入目标 ±angleTolerance 且 |ω| 低于阈值，持续 holdTime 方算稳定
    if (settleTime < 0) {
      if (Math.abs(theta - TARGET) <= tol && Math.abs(omega) <= velLimit) {
        if (holdStart < 0) holdStart = t;
        else if (t - holdStart >= hold) settleTime = holdStart + hold;
      } else holdStart = -1;
    }
    if (settleTime > 0 && t >= settleTime + 0.05) { endStep = i; break; }
    if (t > deadline + hold && settleTime < 0) { endStep = i; break; } // 已不可能按期稳定
    if (t > pulseEnd + 0.25 && Math.abs(omega) < 0.2 && Math.abs(theta - TARGET) > 0.2 && settleTime < 0) { endStep = i; break; } // 停回旧稳态
  }
  const settled = settleTime > 0 && settleTime <= deadline;
  return {
    settled, settleTime: settled ? settleTime * 1000 : -1,
    finalAngle: theta / DEG,
    bounces: impacts.length, maxImpact,
    energy: energyJ * 1000, peakVoltage: pulsePeak(pulse),
    tEnd: endStep * dt * 1000, dt, angles, impacts,
  };
}

// 达标判定：稳定、按期、峰值电压与能耗均在约束内
export function qualified(sim: FlipSimulation, config: DriveConfig): boolean {
  return sim.settled && sim.settleTime <= config.criteria.deadline
    && sim.peakVoltage <= config.constraints.peakVoltage + 1e-9
    && sim.energy <= config.constraints.maxEnergy + 1e-9;
}

export interface ConvergenceReport { converged: boolean; reasons: string[]; coarse: FlipSimulation; fine: FlipSimulation }
// 收敛性复核：步长细化后结论（稳定、稳定时间、显著反弹次数、能耗）改变则判未收敛
export function checkConvergence(config: DriveConfig, coarse?: FlipSimulation): ConvergenceReport {
  const base = coarse ?? simulateFlip(config, DT_BASE, true);
  const fine = simulateFlip(config, DT_FINE, false);
  const reasons: string[] = [];
  if (base.settled !== fine.settled) reasons.push('稳定结论');
  else if (base.settled && Math.abs(base.settleTime - fine.settleTime) > 2) reasons.push('稳定时间');
  const significant = (sim: FlipSimulation) => sim.impacts.filter(i => i.omega >= 0.2).length;
  if (significant(base) !== significant(fine)) reasons.push('反弹次数');
  if (Math.abs(base.energy - fine.energy) > Math.max(0.5, 0.01 * Math.abs(fine.energy))) reasons.push('能耗');
  return { converged: reasons.length === 0, reasons, coarse: base, fine };
}

// 确认的驱动轨迹：仅在达标时替换理想翻转，否则返回 null（保留旧规则）
export function resolveDrive(rules: FlipRules): DriveTrajectory | null {
  const config = rules.drive;
  if (!config || !config.pulse.segments.length) return null;
  const sim = simulateFlip(config, DT_BASE, true);
  if (!qualified(sim, config)) return null;
  const settle = sim.settleTime / 1000;
  const cut = Math.max(1, Math.min(sim.angles.length - 1, Math.ceil(settle / sim.dt)));
  return {
    dt: sim.dt, angles: sim.angles.slice(0, cut + 1),
    impacts: sim.impacts.filter(i => i.t <= sim.settleTime).map(i => ({ t: i.t / 1000, omega: i.omega })),
    settleTime: settle, energy: sim.energy, bounces: sim.bounces, maxImpact: sim.maxImpact,
  };
}
