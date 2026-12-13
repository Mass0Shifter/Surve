import React, { useMemo } from 'react';
import type { SharedPayload } from '../engine/sharing/sharingApi';
import { SharedPlanSvg } from './SharedPlanSvg';

/** Comparison links: A solid, B dashed. (Compare Studio fills in the tables.) */
const CompareSharedView: React.FC<{ a: SharedPayload; b: SharedPayload; options: Record<string, unknown> }> = ({ a, b }) => {
  const layers = useMemo(() => [
    { points: a.points, parcels: a.parcels, features: a.features, color: '#0f766e', label: a.project.title },
    { points: b.points, parcels: b.parcels, features: b.features, color: '#b91c1c', dashed: true, label: b.project.title, showLabels: false }
  ], [a, b]);
  return (
    <>
      <div className="vw-legend"><span className="sw a" /> {a.project.title} <span className="sw b" /> {b.project.title}</div>
      <SharedPlanSvg layers={layers} height="min(60vh, 520px)" />
    </>
  );
};

export default CompareSharedView;
