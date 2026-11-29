export const COLS = 32;
export const ROWS = 12;
export const CELL_COUNT = COLS * ROWS;
export type Order = 'rows' | 'columns' | 'radial' | 'scatter';
export interface Scene { id: string; name: string; cells: number[]; hold: number }
export interface PulseSegment { duration: number; voltage: number }
export interface DrivePulse { segments: PulseSegment[] }
export interface DiscModel {
  inertia: number; friction: number; magnet: number;
  restitution: number; torqueConstant: number; resistance: number;
}
export interface SettleCriteria { angleTolerance: number; velocityThreshold: number; holdTime: number; deadline: number }
export interface DriveConstraints { peakVoltage: number; maxEnergy: number }
export interface DriveConfig { pulse: DrivePulse; model: DiscModel; criteria: SettleCriteria; constraints: DriveConstraints }
export interface FlipRules { order: Order; capacity: number; duration: number; stagger: number; drive?: DriveConfig }
export interface SoundSettings { enabled: boolean; volume: number; tone: number; spread: number }
export interface ShowDocument {
  version: 1;
  title: string;
  scenes: Scene[];
  rules: FlipRules;
  sound: SoundSettings;
}
export interface FlipEvent { cell: number; from: number; to: number; start: number; end: number; sceneId: string }
export interface CueSpan { sceneId: string; start: number; settled: number; end: number; flips: number }
export interface DriveImpact { t: number; omega: number }
export interface DriveTrajectory {
  dt: number; angles: number[]; impacts: DriveImpact[];
  settleTime: number; energy: number; bounces: number; maxImpact: number;
}
export interface PerformancePlan { events: FlipEvent[]; cues: CueSpan[]; duration: number; peak: number; drive?: DriveTrajectory }
export interface DiscState { face: number; angle: number; moving: boolean }
