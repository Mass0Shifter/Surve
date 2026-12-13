import React, { useMemo, useState } from 'react';
import type { SharedPayload } from '../engine/sharing/sharingApi';
import { compareProjects, DEFAULT_TOLERANCE } from '../engine/compare/projectCompare';
import { CompareReport } from '../components/compare/CompareReport';

/** Comparison links: the same report as Compare Studio, read-only, on a light page. */
const CompareSharedView: React.FC<{ a: SharedPayload; b: SharedPayload; options: Record<string, unknown> }> = ({ a, b, options }) => {
  const tolerance = typeof options.tolerance === 'number' && options.tolerance > 0 ? options.tolerance : DEFAULT_TOLERANCE;
  const pairs = (options.pairs && typeof options.pairs === 'object' ? options.pairs : {}) as Record<string, string>;
  const [exaggeration, setExaggeration] = useState(typeof options.exaggeration === 'number' ? Math.min(50, Math.max(1, options.exaggeration)) : 10);
  const A = useMemo(() => ({ title: a.project.title, points: a.points, parcels: a.parcels, features: a.features }), [a]);
  const B = useMemo(() => ({ title: b.project.title, points: b.points, parcels: b.parcels, features: b.features }), [b]);
  const c = useMemo(() => compareProjects(A, B, { tolerance, pairs }), [A, B, tolerance, pairs]);
  return <CompareReport comparison={c} a={A} b={B} exaggeration={exaggeration} onExaggeration={setExaggeration} />;
};

export default CompareSharedView;
