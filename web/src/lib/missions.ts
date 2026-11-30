/**
 * VEX missions: small challenges across the site that VEX reacts to. Progress lives only in this browser
 * (localStorage, no account, no personal data). Pure state logic here, tested in missions.test.ts.
 */
export type ProgressEvent =
  | { type: 'takeoff' }
  | { type: 'scan'; body: 'moon' | 'mars'; verdict: 'go' | 'conditional' | 'nogo' }
  | { type: 'land'; verdict: string }
  | { type: 'tower'; bldPct: number }
  | { type: 'site'; id: string }
  | { type: 'answer' }
  | { type: 'challenge'; won: boolean }
  | { type: 'flood' }
  | { type: 'game'; score: number }
  | { type: 'moonjump' };

export interface Mission {
  id: string;
  icon: string;
  to: string; // where to start it
  goal: number; // how many times
  /** How much this event moves the mission on (0 = not at all). `seen` lets a mission count distinct things. */
  step: (e: ProgressEvent, seen: string[]) => { add: number; key?: string };
}

export const MISSIONS: Mission[] = [
  { id: 'takeoff', icon: '🚁', to: '/scout', goal: 1, step: (e) => ({ add: e.type === 'takeoff' ? 1 : 0 }) },
  { id: 'moonGo', icon: '🌕', to: '/scout', goal: 1, step: (e) => ({ add: e.type === 'scan' && e.body === 'moon' && e.verdict === 'go' ? 1 : 0 }) },
  { id: 'marsScan', icon: '🔴', to: '/scout', goal: 1, step: (e) => ({ add: e.type === 'scan' && e.body === 'mars' && e.verdict !== 'nogo' ? 1 : 0 }) },
  { id: 'goodPlot', icon: '🏡', to: '/scout?tab=land', goal: 1, step: (e) => ({ add: e.type === 'land' && (e.verdict === 'great' || e.verdict === 'good') ? 1 : 0 }) },
  { id: 'wadiPlot', icon: '🌊', to: '/scout?tab=land', goal: 1, step: (e) => ({ add: e.type === 'land' && (e.verdict === 'wadi' || e.verdict === 'flood') ? 1 : 0 }) },
  { id: 'tower', icon: '📡', to: '/scout?tab=tower', goal: 1, step: (e) => ({ add: e.type === 'tower' && e.bldPct >= 50 ? 1 : 0 }) },
  {
    id: 'sites', icon: '🗺️', to: '/explorer', goal: 3,
    step: (e, seen) => (e.type === 'site' && !seen.includes(`site:${e.id}`) ? { add: 1, key: `site:${e.id}` } : { add: 0 }),
  },
  { id: 'ask', icon: '💬', to: '/', goal: 1, step: (e) => ({ add: e.type === 'answer' ? 1 : 0 }) },
  { id: 'beatVex', icon: '🏆', to: '/scout?tab=tower', goal: 1, step: (e) => ({ add: e.type === 'challenge' && e.won ? 1 : 0 }) },
  { id: 'analogEye', icon: '👁️', to: '/play', goal: 1, step: (e) => ({ add: e.type === 'game' && e.score >= 8 ? 1 : 0 }) },
  { id: 'moonJump', icon: '🧑‍🚀', to: '/scout', goal: 1, step: (e) => ({ add: e.type === 'moonjump' ? 1 : 0 }) },
  { id: 'floodSim', icon: '🌧️', to: '/scout?tab=land', goal: 1, step: (e) => ({ add: e.type === 'flood' ? 1 : 0 }) },
];

export interface MissionState { progress: Record<string, number>; seen: string[]; done: Record<string, number> }
export const emptyState = (): MissionState => ({ progress: {}, seen: [], done: {} });

/** Apply one event; returns the new state and the ids of missions it just completed. */
export function applyEvent(state: MissionState, e: ProgressEvent, now = Date.now()): { state: MissionState; completed: string[] } {
  const next: MissionState = { progress: { ...state.progress }, seen: [...state.seen], done: { ...state.done } };
  const completed: string[] = [];
  for (const m of MISSIONS) {
    if (next.done[m.id]) continue;
    const { add, key } = m.step(e, next.seen);
    if (!add) continue;
    if (key) next.seen.push(key);
    next.progress[m.id] = Math.min(m.goal, (next.progress[m.id] ?? 0) + add);
    if (next.progress[m.id] >= m.goal) { next.done[m.id] = now; completed.push(m.id); }
  }
  return { state: next, completed };
}

export const doneCount = (s: MissionState) => MISSIONS.filter((m) => s.done[m.id]).length;

const KEY = 'vex-missions';
export function loadMissions(): MissionState {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || 'null');
    return v && typeof v === 'object' && v.progress && v.done && Array.isArray(v.seen) ? v : emptyState();
  } catch {
    return emptyState();
  }
}
export function saveMissions(s: MissionState) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable: progress lasts for this visit */ }
}
