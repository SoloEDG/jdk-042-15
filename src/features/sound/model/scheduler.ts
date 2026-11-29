import type { PerformancePlan, SoundSettings } from '../../../shared/types';
import { buildClickBuffer, eventPan } from '../lib/synthesize';

interface Click { time: number; cell: number; omega: number }

export function scheduleSound(context:AudioContext,destination:AudioNode,plan:PerformancePlan,settings:SoundSettings,offset:number,start=context.currentTime):()=>void {
  if(!settings.enabled || settings.volume===0)return ()=>{};
  const compressor=context.createDynamicsCompressor();
  compressor.threshold.value=-4; compressor.knee.value=6; compressor.ratio.value=10;
  compressor.attack.value=0.001; compressor.release.value=0.05; compressor.connect(destination);
  const buffers=new Map<number,AudioBuffer>(),active=new Set<AudioBufferSourceNode>();
  // 有驱动轨迹时，每次真实撞击挡块都在其实际时刻发声；否则沿用翻转结束时刻的单次击声
  const clicks:Click[]=[];
  if(plan.drive)for(const event of plan.events)for(const impact of plan.drive.impacts)clicks.push({time:event.start+impact.t,cell:event.cell,omega:impact.omega});
  else for(const event of plan.events)clicks.push({time:event.end,cell:event.cell,omega:0});
  const queue=clicks.filter(click=>click.time>=offset-0.001).sort((a,b)=>a.time-b.time);
  let cursor=0;
  function fill() {
    const horizon=context.currentTime+0.15;
    while(cursor<queue.length && start+queue[cursor].time-offset<=horizon) {
      const click=queue[cursor++],when=start+click.time-offset;
      if(when<context.currentTime-0.025)continue;
      let buffer=buffers.get(click.cell);
      if(!buffer) { buffer=buildClickBuffer(context,settings.tone,click.cell);buffers.set(click.cell,buffer); }
      const source=context.createBufferSource(),gain=context.createGain(),pan=context.createStereoPanner();
      source.buffer=buffer;
      gain.gain.value=settings.volume*(click.omega>0?Math.min(1,0.2+click.omega/45):1);
      pan.pan.value=eventPan(click.cell,settings.spread);
      source.connect(gain).connect(pan).connect(compressor);active.add(source);
      source.onended=()=>{active.delete(source);source.disconnect();gain.disconnect();pan.disconnect();};
      source.start(Math.max(context.currentTime,when));
    }
  }
  fill(); const timer=window.setInterval(fill,30);
  return ()=>{window.clearInterval(timer);for(const source of active)source.stop();active.clear();compressor.disconnect();};
}
