import { useEffect, useRef } from 'react';
import type { DriveConfig } from '../../../shared/types';
import { pulseEnds, type FlipSimulation } from '../model/physics';

const W = 560, H = 208;
const ANGLE_H = 150, PULSE_H = 34, PAD_L = 34, PAD_R = 8, GAP = 8;

interface Props { sim: FlipSimulation; config: DriveConfig }

// 上半：实际角度 θ(t) 与目标 ±容差带、撞击点、最迟时刻；下半：分段电压脉冲
export function TrajectoryChart({ sim, config }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx) return;
    const { criteria, constraints, pulse } = config;
    const tMax = Math.max(sim.tEnd, criteria.deadline * 1.05, 1);
    const x = (t: number) => PAD_L + (t / tMax) * (W - PAD_L - PAD_R);
    const y = (deg: number) => 4 + (1 - (deg + 8) / 196) * (ANGLE_H - 8);
    ctx.clearRect(0, 0, W, H);
    ctx.font = '9px "IBM Plex Mono", monospace';

    // 目标 ±容差带（默认 ±1°）
    const bandTop = y(180 + criteria.angleTolerance), bandBottom = y(180 - criteria.angleTolerance);
    ctx.fillStyle = 'rgba(91,140,112,0.18)';
    ctx.fillRect(PAD_L, bandTop, W - PAD_L - PAD_R, Math.max(2, bandBottom - bandTop));
    // 角度网格
    ctx.strokeStyle = '#dbe4e5'; ctx.fillStyle = '#8ba0a7'; ctx.lineWidth = 1;
    for (const deg of [0, 90, 180]) {
      ctx.beginPath(); ctx.moveTo(PAD_L, y(deg)); ctx.lineTo(W - PAD_R, y(deg));
      ctx.strokeStyle = deg === 0 || deg === 180 ? '#b9c9cc' : '#dbe4e5'; ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(`${deg}°`, PAD_L - 4, y(deg) + 3);
    }
    // 最迟稳定时刻
    ctx.strokeStyle = '#b0563e'; ctx.setLineDash([4, 3]);
    ctx.beginPath(); ctx.moveTo(x(criteria.deadline), 2); ctx.lineTo(x(criteria.deadline), ANGLE_H + GAP + PULSE_H); ctx.stroke();
    ctx.setLineDash([]); ctx.fillStyle = '#b0563e'; ctx.textAlign = 'left';
    ctx.fillText(`最迟 ${criteria.deadline}ms`, Math.min(x(criteria.deadline) + 3, W - 70), 10);

    // 角度轨迹（抽样绘制）
    if (sim.angles.length > 1) {
      ctx.strokeStyle = '#244c60'; ctx.lineWidth = 1.6; ctx.beginPath();
      const stride = Math.max(1, Math.floor(sim.angles.length / 900));
      for (let i = 0; i < sim.angles.length; i += stride) {
        const px = x(i * sim.dt * 1000), py = y(sim.angles[i] * 180);
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // 稳定确认时刻
    if (sim.settled) {
      ctx.strokeStyle = '#4d7c62'; ctx.setLineDash([2, 2]);
      ctx.beginPath(); ctx.moveTo(x(sim.settleTime), 2); ctx.lineTo(x(sim.settleTime), ANGLE_H); ctx.stroke();
      ctx.setLineDash([]); ctx.fillStyle = '#4d7c62';
      ctx.fillText(`稳定 ${Math.round(sim.settleTime)}ms`, Math.min(x(sim.settleTime) + 3, W - 70), 20);
    }
    // 真实撞击点
    ctx.fillStyle = '#c26a3d';
    for (const impact of sim.impacts) {
      const idx = Math.min(sim.angles.length - 1, Math.max(0, Math.round(impact.t / 1000 / sim.dt)));
      const deg = sim.angles.length ? sim.angles[idx] * 180 : 180;
      ctx.beginPath(); ctx.arc(x(impact.t), y(deg), 2.4, 0, Math.PI * 2); ctx.fill();
    }

    // 电压脉冲条
    const stripTop = ANGLE_H + GAP, stripMid = stripTop + PULSE_H / 2;
    const vScale = (PULSE_H / 2 - 3) / Math.max(constraints.peakVoltage, sim.peakVoltage, 1);
    ctx.strokeStyle = '#b9c9cc'; ctx.beginPath(); ctx.moveTo(PAD_L, stripMid); ctx.lineTo(W - PAD_R, stripMid); ctx.stroke();
    ctx.fillStyle = '#8ba0a7'; ctx.textAlign = 'right'; ctx.fillText('V', PAD_L - 4, stripMid + 3);
    const ends = pulseEnds(pulse);
    let start = 0;
    ctx.fillStyle = 'rgba(216,179,78,0.45)'; ctx.strokeStyle = '#b39c57';
    for (let i = 0; i < pulse.segments.length; i++) {
      const seg = pulse.segments[i];
      const x0 = x(start * 1000), x1 = x(ends[i] * 1000);
      const h = seg.voltage * vScale;
      ctx.fillRect(x0, h > 0 ? stripMid - h : stripMid, Math.max(1, x1 - x0), Math.max(1.5, Math.abs(h)));
      ctx.strokeRect(x0 + 0.5, (h > 0 ? stripMid - h : stripMid) + 0.5, Math.max(1, x1 - x0) - 1, Math.max(1.5, Math.abs(h)) - 1);
      start = ends[i];
    }
    // 时间轴
    ctx.fillStyle = '#8ba0a7'; ctx.textAlign = 'center';
    for (let t = 0; t <= tMax; t += Math.max(50, Math.ceil(tMax / 6 / 50) * 50)) ctx.fillText(`${Math.round(t)}`, x(t), H - 2);
    ctx.textAlign = 'right'; ctx.fillText('ms', W - PAD_R, H - 12);
  }, [sim, config]);
  return <canvas ref={canvas} width={W} height={H} className="trajectory-chart" aria-label="实际角度轨迹与驱动脉冲图"/>;
}
