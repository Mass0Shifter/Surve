/** Field Calculator history: the last 100 saved results, kept on this device. */
export interface CalcRecord {
  id: string;
  at: string; // ISO time
  kind: 'Traverse' | 'Back-calc' | 'Inverse' | 'Area' | 'Units' | 'Angles';
  projectCode: string;
  title: string;
  summary: string;
}

const KEY = 'nsurvey_fieldcalc_history_v1';
const MAX = 100;

export function loadCalcHistory(): CalcRecord[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveCalc(rec: Omit<CalcRecord, 'id' | 'at'>): void {
  const item: CalcRecord = { ...rec, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify([item, ...loadCalcHistory()].slice(0, MAX)));
  } catch { /* storage full or unavailable */ }
}

export function clearCalcHistory(): void {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
