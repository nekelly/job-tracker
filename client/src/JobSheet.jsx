import React, { useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Combobox, ErrorBanner } from './components.jsx';

let keySeq = 0;
const newRow = (r = {}) => ({ key: ++keySeq, material_id: null, quantity: '', ...r });

const UNCATEGORISED = 0;

export default function JobSheet({ jobId, username, isAdmin, materials, categories, onReport, onClose }) {
  const [job, setJob] = useState(null);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState('');
  const [state, setState] = useState('saved'); // saved | dirty | saving
  const timer = useRef(null);
  const latest = useRef([]);   // always the newest rows (state can lag a render behind)
  const version = useRef(0);   // bumped on every edit, to tell whether a save covered the latest edit
  const queue = useRef(Promise.resolve()); // saves run one at a time so line ids are known before the next save

  useEffect(() => {
    api.get(`/api/jobs/${jobId}`).then((j) => {
      setJob(j);
      const r = j.items.map((i) => newRow({ id: i.id, added_by: i.added_by, material_id: i.material_id, quantity: String(i.quantity), saved: { material_id: i.material_id, quantity: i.quantity } }));
      const init = r.length ? r : [newRow({ added_by: username })];
      latest.current = init;
      setRows(init);
    }).catch((e) => setError(e.message));
    return () => clearTimeout(timer.current);
  }, [jobId]);

  const doPersist = async () => {
    const v = version.current;
    // Complete rows are saved as typed. A saved row that is temporarily incomplete (e.g. quantity being
    // retyped) is re-sent with its last saved values, so it is never deleted by accident.
    const items = [];
    for (const r of latest.current) {
      if (r.material_id && r.quantity !== '' && Number(r.quantity) >= 0) {
        items.push({ id: r.id, key: r.key, material_id: r.material_id, quantity: Number(r.quantity) });
      } else if (r.id && r.saved) {
        items.push({ id: r.id, key: r.key, ...r.saved });
      }
    }
    const sentByKey = new Map(items.map((i) => [i.key, { material_id: i.material_id, quantity: i.quantity }]));
    setState('saving');
    try {
      const res = await api.put(`/api/jobs/${jobId}/items`, { items });
      // Remember ids of newly saved lines and the values now stored for each sent line.
      latest.current = latest.current.map((r) =>
        sentByKey.has(r.key) ? { ...r, id: res.ids[r.key] || r.id, saved: sentByKey.get(r.key) } : r);
      setRows(latest.current);
      setError('');
      setState(version.current === v ? 'saved' : 'dirty');
    } catch (e) { setError(e.message); setState('dirty'); }
  };
  const persist = () => (queue.current = queue.current.then(doPersist));

  const update = (next) => {
    latest.current = next;
    version.current += 1;
    setRows(next);
    setState('dirty');
    clearTimeout(timer.current);
    timer.current = setTimeout(persist, 500);
  };

  const setRow = (key, patch) => update(latest.current.map((r) => (r.key === key ? { ...r, ...patch } : r)));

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
  const addRow = () => update([...latest.current, newRow({ added_by: username })]);
  // Only administrators can delete saved lines; anyone can discard a row that was never saved.
  const canDelete = (r) => isAdmin || !r.id;
  const delRow = (key) => update(latest.current.filter((r) => r.key !== key || !canDelete(r)));

  // Save anything pending and wait for in-flight saves before leaving the sheet.
  const flush = async () => {
    clearTimeout(timer.current);
    if (state === 'dirty') await persist();
    await queue.current;
  };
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
              <th className="hidden w-28 sm:table-cell">Added by</th>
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
                <td className="hidden whitespace-nowrap text-slate-500 sm:table-cell">{r.added_by}</td>
                <td className="text-right">
                  {canDelete(r) && <button className="btn-xs-danger" onClick={() => delRow(r.key)} aria-label="Delete row"><span className="sm:hidden">✕</span><span className="hidden sm:inline">Delete</span></button>}
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="py-3 text-center text-slate-400">No rows. Click Add.</td></tr>}
          </tbody>
        </table>
        <div className="border-t border-slate-300 bg-slate-50 px-2 py-1.5">
          <button className="btn-xs" onClick={addRow}>+ Add</button>
        </div>
      </div>
    </div>
  );
}
