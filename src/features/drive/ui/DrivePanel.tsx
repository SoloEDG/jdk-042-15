import { useEffect, useMemo, useState } from 'react';
import type { DriveConfig, DiscModel, PulseSegment, SettleCriteria } from '../../../shared/types';
import { defaultDriveConfig } from '../../../shared/defaults';
import { DT_BASE, checkConvergence, pulsePeak, qualified, simulateFlip } from '../model/physics';
import { describePulse, searchPulse, type SearchOutcome } from '../model/search';
import { TrajectoryChart } from './TrajectoryChart';

interface Props {
  drive: DriveConfig | undefined;              // 已确认并随演出保存的驱动配置
  disabled: boolean;
  onApply: (drive: DriveConfig | null) => void; // null 表示恢复理想翻转
  onNotice: (message: string) => void;
}

const MODEL_FIELDS: { key: keyof DiscModel; label: string; scale: number; min: number; max: number; step: number; unit: string }[] = [
  { key: 'inertia', label: '转动惯量 J', scale: 1e-7, min: 1, max: 50, step: 0.5, unit: '×10⁻⁷ kg·m²' },
  { key: 'friction', label: '粘滞摩擦 c', scale: 1e-6, min: 0, max: 100, step: 1, unit: '×10⁻⁶ N·m·s' },
  { key: 'magnet', label: '双稳态磁力 K_m', scale: 1e-4, min: 0.5, max: 20, step: 0.1, unit: '×10⁻⁴ N·m' },
  { key: 'torqueConstant', label: '力矩常数 k_t', scale: 1e-4, min: 0.5, max: 20, step: 0.1, unit: '×10⁻⁴ N·m/V' },
  { key: 'resistance', label: '线圈电阻 R', scale: 1, min: 5, max: 200, step: 1, unit: 'Ω' },
  { key: 'restitution', label: '挡块回弹 e', scale: 1, min: 0, max: 0.9, step: 0.01, unit: '' },
];
const CRITERIA_FIELDS: { key: keyof SettleCriteria; label: string; min: number; max: number; step: number; unit: string }[] = [
  { key: 'angleTolerance', label: '角度容差', min: 0.5, max: 5, step: 0.1, unit: '°' },
  { key: 'velocityThreshold', label: '角速度阈值', min: 5, max: 180, step: 1, unit: '°/s' },
  { key: 'holdTime', label: '持续确认', min: 20, max: 200, step: 5, unit: 'ms' },
  { key: 'deadline', label: '最迟稳定', min: 150, max: 1200, step: 10, unit: 'ms' },
];

function scaled(model: DiscModel, key: keyof DiscModel, scale: number): number {
  return Math.round((model[key] / scale) * 100) / 100;
}

export function DrivePanel({ drive, disabled, onApply, onNotice }: Props) {
  const [draft, setDraft] = useState<DriveConfig>(() => (drive ? structuredClone(drive) : defaultDriveConfig()));
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);
  const [searching, setSearching] = useState(false);
  const [progress, setProgress] = useState(0);
  useEffect(() => { setDraft(drive ? structuredClone(drive) : defaultDriveConfig()); setOutcome(null); }, [drive]);

  // 实际角度、反弹次数、能耗、稳定时间由同一次仿真一起更新；细化步长复核结论是否收敛
  const sim = useMemo(() => simulateFlip(draft, DT_BASE, true), [draft]);
  const convergence = useMemo(() => checkConvergence(draft, sim), [draft, sim]);
  const draftOk = qualified(sim, draft);
  const confirmed = useMemo(() => {
    if (!drive) return null;
    const result = simulateFlip(drive, DT_BASE, true);
    return { sim: result, ok: qualified(result, drive) };
  }, [drive]);

  function updateModel(key: keyof DiscModel, value: number) { setDraft(d => ({ ...d, model: { ...d.model, [key]: value } })); }
  function updateCriteria(key: keyof SettleCriteria, value: number) { setDraft(d => ({ ...d, criteria: { ...d.criteria, [key]: value } })); }
  function updateSegment(index: number, patch: Partial<PulseSegment>) {
    setDraft(d => ({ ...d, pulse: { segments: d.pulse.segments.map((s, i) => (i === index ? { ...s, ...patch } : s)) } }));
  }
  function addSegment() {
    setDraft(d => d.pulse.segments.length >= 12 ? d : { ...d, pulse: { segments: [...d.pulse.segments, { duration: 20, voltage: 0 }] } });
  }
  function removeSegment(index: number) {
    setDraft(d => d.pulse.segments.length <= 1 ? d : { ...d, pulse: { segments: d.pulse.segments.filter((_, i) => i !== index) } });
  }
  async function runSearch() {
    setSearching(true); setProgress(0); setOutcome(null);
    try {
      const result = await searchPulse(draft, (done, total) => setProgress(total ? done / total : 0));
      setOutcome(result);
      if (!result.short && !result.braked) onNotice(`自动寻找完成（${result.tested} 组）：没有满足约束且收敛的合格脉冲，已保留当前翻转规则。`);
    } finally { setSearching(false); }
  }
  function adopt(pulse: DriveConfig['pulse']) { setDraft(d => ({ ...d, pulse: structuredClone(pulse) })); }
  function apply() {
    onApply(structuredClone(draft));
    if (!draftOk) onNotice('该脉冲未能在最迟时刻前稳定到目标面，编舞继续使用理想平滑翻转。');
    else if (!convergence.converged) onNotice(`已应用，但数值未收敛（${convergence.reasons.join('、')}），结论可能随步长改变。`);
    else onNotice(`驱动脉冲已应用：全屏编舞改用真实翻转轨迹（稳定 ${Math.round(sim.settleTime)}ms · 反弹 ${sim.bounces} 次）。`);
  }

  const busy = disabled || searching;
  const totalMs = draft.pulse.segments.reduce((sum, s) => sum + s.duration, 0);
  return <section className="panel drive-panel">
    <div className="panel-title"><h2>驱动脉冲 · 抑制回弹</h2><span className={`drive-badge ${drive ? (confirmed?.ok ? 'ok' : 'warn') : ''}`}>{drive ? (confirmed?.ok ? '编舞使用驱动轨迹' : '未达标 · 理想翻转') : '理想平滑翻转'}</span></div>
    <div className="drive-grid">
      <div className="drive-col">
        <h3>动力模型</h3>
        <p className="drive-equation mono">J·θ̈ = k_t·V(t) − c·θ̇ − K_m·sin2θ<br/>挡块 θ∈[0°,180°] · 撞击 ω⁺=−e·ω⁻<br/>能耗 E = ∫V²/R dt</p>
        <fieldset disabled={busy}>
          {MODEL_FIELDS.map(f => <label key={f.key}>{f.label}
            <output>{scaled(draft.model, f.key, f.scale)} <small>{f.unit}</small></output>
            <input type="range" min={f.min} max={f.max} step={f.step} value={scaled(draft.model, f.key, f.scale)}
              onChange={e => updateModel(f.key, +e.target.value * f.scale)}/>
          </label>)}
        </fieldset>
      </div>
      <div className="drive-col">
        <h3>分段脉冲 <small className="mono">{totalMs.toFixed(0)}ms · 峰值 {pulsePeak(draft.pulse).toFixed(1)}V</small></h3>
        <fieldset disabled={busy}>
          <div className="segment-list">
            {draft.pulse.segments.map((segment, i) => <div className="segment-row" key={i}>
              <span className="segment-index mono">{i + 1}</span>
              <label>电压<input type="number" min="-60" max="60" step="0.5" value={segment.voltage} onChange={e => { const v = +e.target.value; if (Number.isFinite(v)) updateSegment(i, { voltage: v }); }}/><small>V</small></label>
              <label>时长<input type="number" min="1" max="2000" step="5" value={segment.duration} onChange={e => { const v = +e.target.value; if (Number.isFinite(v)) updateSegment(i, { duration: v }); }}/><small>ms</small></label>
              <button aria-label={`删除第${i + 1}段`} disabled={draft.pulse.segments.length <= 1} onClick={() => removeSegment(i)}>×</button>
            </div>)}
          </div>
          <div className="button-row">
            <button disabled={draft.pulse.segments.length >= 12} onClick={addSegment}>＋ 添加脉冲段</button>
            <button className="primary-outline" disabled={searching} onClick={() => void runSearch()}>{searching ? `寻找中 ${Math.round(progress * 100)}%` : '⚡ 自动寻找低碰撞脉冲'}</button>
          </div>
          {searching && <progress className="search-progress" value={progress} max="1"/>}
          <h3>约束与稳定判据</h3>
          <label>峰值电压上限 <output>{draft.constraints.peakVoltage} <small>V</small></output>
            <input type="range" min="6" max="48" step="1" value={draft.constraints.peakVoltage} onChange={e => setDraft(d => ({ ...d, constraints: { ...d.constraints, peakVoltage: +e.target.value } }))}/></label>
          <label>输入能量上限 <output>{draft.constraints.maxEnergy} <small>mJ</small></output>
            <input type="range" min="50" max="2000" step="10" value={draft.constraints.maxEnergy} onChange={e => setDraft(d => ({ ...d, constraints: { ...d.constraints, maxEnergy: +e.target.value } }))}/></label>
          <div className="criteria-grid">
            {CRITERIA_FIELDS.map(f => <label key={f.key}>{f.label}<span className="criteria-input"><input type="number" min={f.min} max={f.max} step={f.step} value={draft.criteria[f.key]}
              onChange={e => { const v = +e.target.value; if (Number.isFinite(v)) updateCriteria(f.key, v); }}/><small>{f.unit}</small></span></label>)}
          </div>
          <p className="hint">稳定 = 角度进入目标 ±{draft.criteria.angleTolerance}° 且角速度低于 {draft.criteria.velocityThreshold}°/s，持续 {draft.criteria.holdTime}ms；首次碰到挡块不算完成。</p>
        </fieldset>
      </div>
      <div className="drive-col drive-results">
        <h3>仿真结果 <small className={convergence.converged ? 'converged' : 'diverged'}>{convergence.converged ? '步长复核 · 已收敛' : `未收敛 · ${convergence.reasons.join('、')}`}</small></h3>
        <TrajectoryChart sim={sim} config={draft}/>
        <div className="metric-grid">
          <div><span>实际角度</span><b className="mono">{sim.finalAngle.toFixed(2)}°</b></div>
          <div><span>反弹次数</span><b className="mono">{sim.bounces} 次</b></div>
          <div><span>能耗</span><b className="mono">{sim.energy.toFixed(1)} mJ</b></div>
          <div><span>稳定时间</span><b className="mono">{sim.settled ? `${Math.round(sim.settleTime)} ms` : '未稳定'}</b></div>
          <div><span>最大撞击</span><b className="mono">{Math.round(sim.maxImpact * 180 / Math.PI)}°/s</b></div>
          <div><span>判定</span><b className={draftOk ? 'mono pass' : 'mono fail'}>{draftOk ? '达标' : '未达标'}</b></div>
        </div>
        {outcome && <div className="candidates">
          {([['短强脉冲', outcome.short], ['带制动段', outcome.braked]] as const).map(([name, candidate]) => <div className="candidate" key={name}>
            <div className="candidate-head"><b>{name}</b>{candidate && <button disabled={busy} onClick={() => adopt(candidate.pulse)}>采用</button>}</div>
            {candidate ? <>
              <span className="mono candidate-pulse">{describePulse(candidate.pulse)}</span>
              <span className="candidate-metrics">稳定 {Math.round(candidate.sim.settleTime)}ms · 反弹 {candidate.sim.bounces} 次 · 能耗 {candidate.sim.energy.toFixed(0)}mJ · 撞击 {Math.round(candidate.sim.maxImpact * 180 / Math.PI)}°/s</span>
            </> : <span className="candidate-metrics">未找到合格方案</span>}
          </div>)}
        </div>}
        <div className="button-row apply-row">
          <button className="primary-outline" disabled={busy} onClick={apply}>✓ 确认并应用到编舞</button>
          <button disabled={busy || !drive} onClick={() => { onApply(null); onNotice('已恢复理想平滑翻转。'); }}>恢复理想翻转</button>
        </div>
        <p className="hint">{drive
          ? (confirmed?.ok
            ? `当前编舞：真实驱动轨迹（稳定 ${Math.round(confirmed.sim.settleTime)}ms · 反弹 ${confirmed.sim.bounces} 次 · 能耗 ${confirmed.sim.energy.toFixed(0)}mJ），每次真实撞击都会发声，录制同样保留回弹。`
            : '已保存的脉冲未通过稳定判据，编舞仍使用理想平滑翻转。')
          : '确认应用后，驱动轨迹将替换全屏编舞中的理想翻转；脉冲、模型与判据随演出文件保存，重开可复算。'}</p>
      </div>
    </div>
  </section>;
}
