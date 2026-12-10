/**
 * Land area units used in Nigeria. Areas are stored in square metres everywhere;
 * these helpers only convert for display and input.
 *
 * A "plot" has no single legal size. The default is 60 × 120 ft (668.9 m²);
 * firms can change it in Settings (e.g. 50 × 100 ft = 464.5 m² is common in Lagos).
 */

export type AreaUnit = 'sqm' | 'ha' | 'acre' | 'sqft' | 'plot';
export type LengthUnit = 'm' | 'ft';

export const SQFT_PER_SQM = 10.763910416709722;
export const SQM_PER_ACRE = 4046.8564224;
export const SQM_PER_HA = 10000;
export const M_PER_FT = 0.3048;
export const DEFAULT_PLOT_SQM = 60 * 120 * M_PER_FT * M_PER_FT; // 668.901 m²

export const AREA_UNIT_LABEL: Record<AreaUnit, string> = {
  sqm: 'm²',
  ha: 'ha',
  acre: 'acres',
  sqft: 'ft²',
  plot: 'plots'
};

const PLOT_KEY = 'nsurvey_plot_size_sqm';

export function getPlotSizeSqm(): number {
  try {
    const v = parseFloat(localStorage.getItem(PLOT_KEY) || '');
    if (isFinite(v) && v > 0) return v;
  } catch { /* storage unavailable */ }
  return DEFAULT_PLOT_SQM;
}

export function setPlotSizeSqm(sqm: number): void {
  try {
    if (isFinite(sqm) && sqm > 0) localStorage.setItem(PLOT_KEY, String(sqm));
    else localStorage.removeItem(PLOT_KEY);
  } catch { /* storage unavailable */ }
}

export function sqmTo(sqm: number, unit: AreaUnit, plotSqm: number = getPlotSizeSqm()): number {
  switch (unit) {
    case 'sqm': return sqm;
    case 'ha': return sqm / SQM_PER_HA;
    case 'acre': return sqm / SQM_PER_ACRE;
    case 'sqft': return sqm * SQFT_PER_SQM;
    case 'plot': return sqm / plotSqm;
  }
}

export function toSqm(value: number, unit: AreaUnit, plotSqm: number = getPlotSizeSqm()): number {
  switch (unit) {
    case 'sqm': return value;
    case 'ha': return value * SQM_PER_HA;
    case 'acre': return value * SQM_PER_ACRE;
    case 'sqft': return value / SQFT_PER_SQM;
    case 'plot': return value * plotSqm;
  }
}

export function lengthToMetres(value: number, unit: LengthUnit): number {
  return unit === 'ft' ? value * M_PER_FT : value;
}

const DECIMALS: Record<AreaUnit, number> = { sqm: 2, ha: 4, acre: 4, sqft: 1, plot: 2 };

export function formatAreaIn(sqm: number, unit: AreaUnit, plotSqm?: number): string {
  const v = sqmTo(sqm, unit, plotSqm);
  return `${v.toLocaleString('en-US', { minimumFractionDigits: DECIMALS[unit], maximumFractionDigits: DECIMALS[unit] })} ${AREA_UNIT_LABEL[unit]}`;
}

/** The usual one-line summary shown beside an area: m², ha, acres and plots. */
export function formatAreaSummary(sqm: number, plotSqm?: number): string {
  return (['sqm', 'ha', 'acre', 'plot'] as AreaUnit[]).map(u => formatAreaIn(sqm, u, plotSqm)).join(' · ');
}
