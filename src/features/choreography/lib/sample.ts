import { CELL_COUNT, type DiscState, type PerformancePlan } from '../../../shared/types';

export function samplePlan(plan: PerformancePlan,time: number): DiscState[] {
  const discs: DiscState[] = Array.from({ length:CELL_COUNT },() => ({ face:0,angle:0,moving:false }));
  const drive = plan.drive;
  for (const event of plan.events) {
    if (time < event.start) continue;
    if (drive) {
      // 真实驱动轨迹：含回弹，反向翻转取镜像
      const t = time-event.start, last = drive.angles.length-1;
      const position = Math.min(last,Math.max(0,t/drive.dt));
      const index = Math.floor(position), fraction = position-index;
      const raw = drive.angles[index]+(drive.angles[Math.min(last,index+1)]-drive.angles[index])*fraction;
      const angle = event.to === 1 ? raw : 1-raw;
      discs[event.cell] = { face: angle < 0.5 ? event.from : event.to, angle, moving:t < drive.settleTime };
    } else {
      const progress = Math.min(1,(time-event.start)/(event.end-event.start));
      const angle = progress * progress * (3-2*progress);
      discs[event.cell] = { face: angle < 0.5 ? event.from : event.to, angle, moving:progress < 1 };
    }
  }
  return discs;
}
export function formatTime(seconds: number): string {
  return `${Math.floor(seconds/60).toString().padStart(2,'0')}:${(seconds%60).toFixed(2).padStart(5,'0')}`;
}
