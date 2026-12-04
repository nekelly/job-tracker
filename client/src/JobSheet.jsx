import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Combobox, ErrorBanner } from './components.jsx';

let keySeq = 0;
const newRow = (r = {}) => ({ key: ++keySeq, material_id: null, quantity: '', ...r });

const UNCATEGORISED = 0;

export default function JobSheet({ jobId, materials, categories, onReport, onClose }) {
  const [job, setJob] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [state, setState] = useState('saved'); // saved | dirty | saving
  const timer = useRef(null);
  const latest = useRef([]);
  const loaded = useRef(false);

  useEffect(() => {
    loaded.current = false;
    api.get(`/api/jobs/${jobId}`).then((j) => {
      setJob(j);
      const r = j.items.map((i) => newRow({ material_id: i.material_id, quantity: String(i.quantity) }));
      const init = r.length ? r : [newRow()];
      latest.current = init;
      setRows(init);
      loaded.current = true;
    }).catch((e) => setError(e.message));
    return () => clearTimeout(timer.current);
  }, [jobId]);

  const persist = async () => {
    const items = latest.current
      .filter((r) => r.material_id && r.quantity !== '' && Number(r.quantity) >= 0)
      .map((r) => ({ material_id: r.material_id, quantity: Number(r.quantity) }));
    setState('saving');
    try { await api.put(`/api/jobs/${jobId}/items`, { items }); setState('saved'); setError(''); }
    catch (e) { setError(e.message); setState('dirty'); }
  };

  const update = (next) => {
    latest.current = next;
    setRows(next);
    setState('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(persist, 500);
  };

  const setRow = (key, patch) => update(rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const matById = (id) => materials.find((m) => m.id === id);
  const matCat = (m) => (m?.category_id ?? UNCATEGORISED);
  // A row's category is whatever the user picked, else the category of its chosen material.
  const rowCat = (r) => (r.cat !== undefined ? r.cat : r.material_id ? matCat(matById(r.material_id)) : null);
  const pickCategory = (r, cat) => {
    const keep = r.material_id && matCat(matById(r.material_id)) === cat;
    setRow(r.key, { cat, material_id: keep ? r.material_id : null });
  };
  const materialOptions = (r) => {
    const cat = rowCat(r);
    return materials
      .filter((m) => cat === null || matCat(m) === cat)
      .map((m) => ({ value: m.id, label: m.name }));
  };
  const catOptions = [
    ...categories.map((c) => ({ value: c.id, label: c.name })),
    ...(materials.some((m) => matCat(m) === UNCATEGORISED) ? [{ value: UNCATEGORISED, label: 'Uncategorised' }] : []),
  ];
  const addRow = () => update([...rows, newRow()]);
  const delRow = (key) => update(rows.filter((r) => r.key !== key));

  const flush = async () => { clearTimeout(timer.current); if (state === 'dirty') await persist(); };
  const report = async () => { await flush(); onReport(jobId); };
  const close = async () => { await flush(); onClose(); };

  const unitOf = (id) => materials.find((m) => m.id === id)?.unit || '';

  if (!job) return <ErrorBanner error={error} onDismiss={() => setError('')} />;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{job.customer_name}</h1>
          <p className="text-sm text-slate-500">Job #{job.id} · {job.address || 'No address'}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-slate-500">{state === 'saved' ? '✓ Saved' : state === 'saving' ? 'Saving…' : 'Unsaved changes'}</span>
          <button className="btn-secondary" onClick={close}>Close</button>
          <button className="btn-primary" onClick={report}>Report</button>
        </div>
      </div>
      <ErrorBanner error={error} onDismiss={() => setError('')} />
      {materials.length === 0 && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800">
          No materials defined yet. Add some on the Materials page first.
        </div>
      )}
      <div className="card overflow-visible">
        <table className="sheet">
          <thead>
            <tr>
              <th className="hidden w-10 sm:table-cell">#</th>
              <th className="w-24 sm:w-44">Category</th>
              <th className="w-full">Material</th>
              <th className="min-w-[5rem] sm:min-w-[8rem]">Qty</th>
              <th className="w-12 sm:w-28">Unit</th>
              <th className="w-10 sm:w-20" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.key}>
                <td className="hidden text-slate-400 sm:table-cell">{i + 1}</td>
                <td className="cell"><Combobox compact options={catOptions} value={rowCat(r)} onChange={(v) => pickCategory(r, v)} placeholder="Category…" /></td>
                <td className="cell"><Combobox compact options={materialOptions(r)} value={r.material_id} onChange={(v) => setRow(r.key, { material_id: v, cat: undefined })} placeholder="Material…" /></td>
                <td className="cell">
                  <input className="input-cell text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" type="number" min="0" step="any" value={r.quantity} onChange={(e) => setRow(r.key, { quantity: e.target.value })} />
                </td>
                <td className="text-slate-500">{unitOf(r.material_id)}</td>
                <td className="text-right"><button className="btn-xs-danger" onClick={() => delRow(r.key)} aria-label="Delete row"><span className="sm:hidden">✕</span><span className="hidden sm:inline">Delete</span></button></td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={6} className="py-3 text-center text-slate-400">No rows. Click Add.</td></tr>}
          </tbody>
        </table>
        <div className="border-t border-slate-300 bg-slate-50 px-2 py-1.5">
          <button className="btn-xs" onClick={addRow}>+ Add</button>
        </div>
      </div>
    </div>
  );
}
