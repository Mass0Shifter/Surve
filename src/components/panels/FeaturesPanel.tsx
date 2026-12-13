import React, { useMemo, useState } from 'react';
import type { CoordinatePoint, Parcel, SiteFeature, FeatureKind } from '../../engine/types';
import { FEATURE_KINDS, featureKindInfo, analyseFeature, pointsOnlyUsedBy } from '../../engine/features/siteFeatures';
import { Building2, Eye, EyeOff, Trash2, Pencil, ChevronDown, ChevronRight, AlertTriangle, Wand2, PenTool, Check, X } from 'lucide-react';

interface FeaturesPanelProps {
  features: SiteFeature[];
  points: CoordinatePoint[];
  parcels: Parcel[];
  selectedFeatureId: string | null;
  onSelectFeature: (id: string | null) => void;
  onUpdateFeature: (f: SiteFeature) => void;
  onDeleteFeature: (id: string, alsoDeletePoints: boolean) => void;
  onGroupByCode: (code: string, kind: FeatureKind) => void;
  onConvertParcel: (parcelId: string, kind: FeatureKind) => void;
  onOrderVertices: (id: string) => void;
  onStartDraw: (kind: FeatureKind, name: string) => void;
  onCreateFromIds: (kind: FeatureKind, name: string, ids: string[]) => void;
  /** Selected point in the coordinate table, offered as a starting vertex list. */
  selectedPointId?: string | null;
  readOnly?: boolean;
}

const m2 = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(2)} m²`);
const m = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(2)} m`);

export const FeaturesPanel: React.FC<FeaturesPanelProps> = ({
  features, points, parcels, selectedFeatureId, onSelectFeature, onUpdateFeature, onDeleteFeature,
  onGroupByCode, onConvertParcel, onOrderVertices, onStartDraw, onCreateFromIds, readOnly
}) => {
  const [toolsOpen, setToolsOpen] = useState(features.length === 0);
  const [code, setCode] = useState('BLDG');
  const [groupKind, setGroupKind] = useState<FeatureKind>('building');
  const [newKind, setNewKind] = useState<FeatureKind>('building');
  const [newName, setNewName] = useState('');
  const [newIds, setNewIds] = useState('');
  const [convertId, setConvertId] = useState('');
  const [convertKind, setConvertKind] = useState<FeatureKind>('building');
  const [editing, setEditing] = useState<SiteFeature | null>(null);

  const analyses = useMemo(() => {
    const out = new Map<string, ReturnType<typeof analyseFeature>>();
    for (const f of features) out.set(f.id, analyseFeature(f, points, parcels));
    return out;
  }, [features, points, parcels]);

  const groups = useMemo(() => {
    const g = new Map<FeatureKind, SiteFeature[]>();
    for (const f of features) {
      if (!g.has(f.kind)) g.set(f.kind, []);
      g.get(f.kind)!.push(f);
    }
    return FEATURE_KINDS.filter(k => g.has(k.kind)).map(k => ({ info: k, items: g.get(k.kind)! }));
  }, [features]);

  const codeMatches = useMemo(() => {
    const c = code.trim().toLowerCase();
    const names = new Set(points.filter(p => (p.code || '').trim().toLowerCase() === c && (p.description || '').trim()).map(p => p.description!.trim().toLowerCase()));
    return names.size;
  }, [code, points]);

  const selected = features.find(f => f.id === selectedFeatureId) || null;
  const selA = selected ? analyses.get(selected.id) : null;

  const handleDelete = (f: SiteFeature) => {
    const orphans = pointsOnlyUsedBy([f.id], features, parcels);
    if (!confirm(`Delete feature "${f.name}"?`)) return;
    const also = orphans.length > 0 && confirm(`Also delete its ${orphans.length} detail point(s) (${orphans.slice(0, 6).join(', ')}${orphans.length > 6 ? '…' : ''})?\n\nOK = delete them too, Cancel = keep the points.`);
    onDeleteFeature(f.id, also);
  };

  return (
    <div className="coord-panel features-panel">
      <div className="panel-header">
        <div className="panel-title">
          <Building2 size={16} className="text-emerald" />
          <span>Site Features ({features.length})</span>
        </div>
        {!readOnly && (
          <div className="panel-actions">
            <button className={`btn-primary-sm ${toolsOpen ? 'active' : ''}`} onClick={() => setToolsOpen(o => !o)} aria-expanded={toolsOpen}>
              <Wand2 size={14} />
              <span>Add</span>
            </button>
          </div>
        )}
      </div>

      {toolsOpen && !readOnly && (
        <div className="features-tools">
          <div className="features-tool">
            <div className="features-tool-title">Draw on the map</div>
            <div className="form-row-2">
              <select value={newKind} onChange={e => setNewKind(e.target.value as FeatureKind)} aria-label="Feature kind">
                {FEATURE_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              </select>
              <input placeholder="Name, e.g. Mama's bungalow" value={newName} onChange={e => setNewName(e.target.value)} aria-label="Feature name" />
            </div>
            <div className="features-tool-row">
              <button className="btn-primary-sm" onClick={() => onStartDraw(newKind, newName.trim() || featureKindInfo(newKind).label)}>
                <PenTool size={13} /> <span>Draw</span>
              </button>
              <span className="features-hint">Tap existing points or empty spots (new detail points).</span>
            </div>
            <div className="features-tool-title" style={{ marginTop: 8 }}>…or from point IDs</div>
            <div className="features-tool-row">
              <input placeholder="e.g. 0030, 0031, 0028, 0027" value={newIds} onChange={e => setNewIds(e.target.value)} aria-label="Point IDs in order" style={{ flex: 1 }} />
              <button
                className="btn-primary-sm"
                disabled={!newIds.trim()}
                onClick={() => {
                  const ids = newIds.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
                  onCreateFromIds(newKind, newName.trim() || featureKindInfo(newKind).label, ids);
                  setNewIds('');
                }}
              >Create</button>
            </div>
          </div>

          <div className="features-tool">
            <div className="features-tool-title">Group points by code + description</div>
            <div className="features-tool-row">
              <input value={code} onChange={e => setCode(e.target.value)} aria-label="Point code" style={{ width: 80 }} />
              <select value={groupKind} onChange={e => setGroupKind(e.target.value as FeatureKind)} aria-label="Kind for grouped features">
                {FEATURE_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
              </select>
              <button className="btn-primary-sm" disabled={!codeMatches} onClick={() => { onGroupByCode(code.trim(), groupKind); setToolsOpen(false); }}>
                Group ({codeMatches})
              </button>
            </div>
            <span className="features-hint">Points with code {code || '…'} and the same description become one feature, in table order.</span>
          </div>

          {parcels.length > 0 && (
            <div className="features-tool">
              <div className="features-tool-title">Convert a plot that is really a feature</div>
              <div className="features-tool-row">
                <select value={convertId} onChange={e => setConvertId(e.target.value)} aria-label="Plot to convert" style={{ flex: 1 }}>
                  <option value="">Choose plot…</option>
                  {parcels.map(p => <option key={p.id} value={p.id}>Plot {p.plotNumber}{p.ownerName ? ` (${p.ownerName})` : ''}</option>)}
                </select>
                <select value={convertKind} onChange={e => setConvertKind(e.target.value as FeatureKind)} aria-label="Kind">
                  {FEATURE_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                </select>
                <button
                  className="btn-primary-sm"
                  disabled={!convertId}
                  onClick={() => {
                    const p = parcels.find(x => x.id === convertId);
                    if (p && confirm(`Convert plot ${p.plotNumber} into a ${featureKindInfo(convertKind).label.toLowerCase()}? Beacons used only by this plot become detail points.`)) {
                      onConvertParcel(convertId, convertKind);
                      setConvertId('');
                      setToolsOpen(false);
                    }
                  }}
                >Convert</button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="features-list">
        {features.length === 0 && (
          <div className="features-empty">No site features yet. Buildings, rocks, trees and wells live here, not as plots.</div>
        )}
        {groups.map(({ info, items }) => (
          <div key={info.kind} className="features-group">
            <div className="features-group-title">
              <span className="layer-color-dot" style={{ backgroundColor: info.color }} />
              {info.label}s ({items.length})
            </div>
            {items.map(f => {
              const a = analyses.get(f.id)!;
              const isSel = f.id === selectedFeatureId;
              return (
                <div
                  key={f.id}
                  className={`features-row ${isSel ? 'selected' : ''}`}
                  onClick={() => onSelectFeature(isSel ? null : f.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => { if (e.key === 'Enter') onSelectFeature(isSel ? null : f.id); }}
                >
                  {isSel ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  <span className="features-name">{f.name}</span>
                  {(a.selfIntersects || a.encroaches) && <AlertTriangle size={12} className="text-amber" aria-label="Has a warning" />}
                  <span className="features-meta">{a.vertexCount} pts · {a.area != null ? m2(a.area) : m(a.length)}</span>
                  {!readOnly && (
                    <button className="icon-btn-xs" title={f.hidden ? 'Show' : 'Hide'} aria-label={f.hidden ? 'Show feature' : 'Hide feature'} onClick={e => { e.stopPropagation(); onUpdateFeature({ ...f, hidden: !f.hidden }); }}>
                      {f.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>

      {selected && selA && (
        <div className="features-inspector">
          {editing && editing.id === selected.id ? (
            <div className="features-edit">
              <div className="form-row-2">
                <input value={editing.name} onChange={e => setEditing({ ...editing, name: e.target.value })} aria-label="Name" />
                <select value={editing.kind} onChange={e => setEditing({ ...editing, kind: e.target.value as FeatureKind })} aria-label="Kind">
                  {FEATURE_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                </select>
              </div>
              <div className="form-row-2">
                <select value={editing.geometry} onChange={e => setEditing({ ...editing, geometry: e.target.value as SiteFeature['geometry'] })} aria-label="Geometry">
                  <option value="polygon">Closed outline</option>
                  <option value="polyline">Open line</option>
                  <option value="point">Single point</option>
                </select>
                <input type="number" min={0} placeholder="Storeys" value={editing.attributes?.storeys ?? ''} aria-label="Storeys"
                  onChange={e => setEditing({ ...editing, attributes: { ...editing.attributes, storeys: e.target.value === '' ? undefined : Number(e.target.value) } })} />
              </div>
              <div className="form-row-2">
                <input placeholder="Material" value={editing.attributes?.material ?? ''} aria-label="Material"
                  onChange={e => setEditing({ ...editing, attributes: { ...editing.attributes, material: e.target.value || undefined } })} />
                <input placeholder="Roof" value={editing.attributes?.roof ?? ''} aria-label="Roof"
                  onChange={e => setEditing({ ...editing, attributes: { ...editing.attributes, roof: e.target.value || undefined } })} />
              </div>
              <input placeholder="Vertices (point IDs in order)" value={editing.pointIds.join(', ')} aria-label="Vertices"
                onChange={e => setEditing({ ...editing, pointIds: e.target.value.split(/[\s,;]+/).filter(Boolean) })} />
              <textarea placeholder="Notes" rows={2} value={editing.attributes?.notes ?? ''} aria-label="Notes"
                onChange={e => setEditing({ ...editing, attributes: { ...editing.attributes, notes: e.target.value || undefined } })} />
              <div className="features-tool-row">
                <button className="btn-primary-sm" onClick={() => { onUpdateFeature({ ...editing, name: editing.name.trim() || selected.name }); setEditing(null); }}><Check size={13} /> Save</button>
                <button className="icon-btn" onClick={() => setEditing(null)} aria-label="Cancel"><X size={14} /></button>
              </div>
            </div>
          ) : (
            <>
              <div className="features-inspector-head">
                <strong>{selected.name}</strong>
                <span className="features-meta">{featureKindInfo(selected.kind).label}</span>
                {!readOnly && (
                  <>
                    <button className="icon-btn-xs" title="Edit" aria-label="Edit feature" onClick={() => setEditing(selected)}><Pencil size={12} /></button>
                    <button className="icon-btn-xs" title="Delete" aria-label="Delete feature" onClick={() => handleDelete(selected)}><Trash2 size={12} /></button>
                  </>
                )}
              </div>
              <dl className="features-facts">
                {selA.area != null && <><dt>Footprint</dt><dd>{m2(selA.area)}</dd></>}
                <dt>{selA.area != null ? 'Perimeter' : 'Length'}</dt><dd>{m(selA.length)}</dd>
                <dt>Vertices</dt><dd>{selected.pointIds.join(' → ')}</dd>
                {selA.hostPlotNumber && <><dt>In plot</dt><dd>{selA.hostPlotNumber}</dd></>}
                {selA.setback != null && <><dt>Setback</dt><dd>{m(selA.setback)} to plot boundary</dd></>}
                {selected.attributes?.storeys != null && <><dt>Storeys</dt><dd>{selected.attributes.storeys}</dd></>}
                {selected.attributes?.material && <><dt>Material</dt><dd>{selected.attributes.material}</dd></>}
                {selected.attributes?.roof && <><dt>Roof</dt><dd>{selected.attributes.roof}</dd></>}
                {selected.attributes?.notes && <><dt>Notes</dt><dd>{selected.attributes.notes}</dd></>}
              </dl>
              {selA.selfIntersects && (
                <div className="form-warning-banner">
                  <AlertTriangle size={13} />
                  <span>The outline crosses itself as entered, so its area is wrong.{' '}
                    {!readOnly && <button className="link-btn" onClick={() => onOrderVertices(selected.id)}>Order vertices around centroid</button>}
                  </span>
                </div>
              )}
              {selA.encroaches && (
                <div className="form-warning-banner">
                  <AlertTriangle size={13} />
                  <span>
                    Crosses the boundary of plot {selA.hostPlotNumber}
                    {selA.areaOutsideHost != null ? `: ${m2(selA.areaOutsideHost)} lies outside it` : ''}.
                    {selA.encroachments.filter(e => e.parcelId !== selA.hostParcelId).map(e => ` ${m2(e.overlapArea)} in plot ${e.plotNumber}.`).join('')}
                  </span>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
};
