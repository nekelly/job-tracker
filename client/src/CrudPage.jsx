import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { ActionMenu, ErrorBanner, Field, Modal } from './components.jsx';

// Generic list + add/edit/delete page.
// fields: [{ key, label, type?, required?, render? }]
// groupFilter (optional): { key, allLabel, options: [{value,label}] } adds a dropdown that limits rows to one value of `key`.
// readOnly: hides add/edit/delete (the server enforces this too).
export default function CrudPage({ title, endpoint, fields, noun, onChanged, groupFilter, defaultSortKey, readOnly = false }) {
  const [group, setGroup] = useState('');
  const [rows, setRows] = useState([]);
  const [editing, setEditing] = useState(null); // null | {} (new) | row
  const [form, setForm] = useState({});
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');

  const load = () => api.get(endpoint).then(setRows).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [endpoint]);

  const open = (row) => { setEditing(row); setForm(row); setError(''); };

  const save = async (e) => {
    e.preventDefault();
    try {
      if (editing.id) await api.put(`${endpoint}/${editing.id}`, form);
      else await api.post(endpoint, form);
      setEditing(null);
      await load();
      onChanged?.();
    } catch (err) { setError(err.message); }
  };

  const remove = async (row) => {
    if (!confirm(`Delete this ${noun}?`)) return;
    try { await api.del(`${endpoint}/${row.id}`); await load(); onChanged?.(); }
    catch (err) { setError(err.message); }
  };

  const f = filter.toLowerCase();
  const columns = fields.filter((fl) => !fl.hideInList);
  const cell = (r, fl) => r[fl.displayKey || fl.key];
  const inGroup = (r) => {
    if (!groupFilter || group === '') return true;
    return group === 'none' ? r[groupFilter.key] == null : String(r[groupFilter.key]) === group;
  };
  const [sort, setSort] = useState({ key: null, dir: 'asc' }); // key null = first column
  const sortKey = sort.key ?? defaultSortKey ?? columns[0]?.key;
  const sortField = columns.find((fl) => fl.key === sortKey) || columns[0];
  const clickSort = (key) => setSort({ key, dir: key === sortKey && sort.dir === 'asc' ? 'desc' : 'asc' });
  const compare = (a, b) => {
    const x = cell(a, sortField), y = cell(b, sortField);
    if (x == null || x === '') return y == null || y === '' ? 0 : 1; // blanks last
    if (y == null || y === '') return -1;
    const c = String(x).localeCompare(String(y), undefined, { sensitivity: 'base', numeric: true });
    return sort.dir === 'asc' ? c : -c;
  };
  const shown = rows
    .filter((r) => inGroup(r) && (!f || fields.some((fl) => String(cell(r, fl) ?? '').toLowerCase().includes(f))))
    .sort(compare);

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{title}</h1>
        <div className="flex flex-wrap gap-2">
          {groupFilter && (
            <select className="input w-auto" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Filter by category">
              <option value="">{groupFilter.allLabel}</option>
              {groupFilter.options.map((o) => <option key={o.value} value={String(o.value)}>{o.label}</option>)}
            </select>
          )}
          <input className="input w-40 sm:w-56" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          {!readOnly && <button className="btn-primary" onClick={() => open({})}>+ Add {noun}</button>}
        </div>
      </div>
      <ErrorBanner error={!editing && error} onDismiss={() => setError('')} />
      <div className="card overflow-x-auto">
        <table className="sheet">
          <thead>
            <tr>
              {columns.map((fl) => (
                <th key={fl.key} className="cursor-pointer select-none whitespace-nowrap" onClick={() => clickSort(fl.key)} aria-sort={fl.key === sortKey ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                  {fl.label}
                  <span className="ml-1 text-slate-400">{fl.key === sortKey ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                </th>
              ))}
              {!readOnly && <th className="w-28" />}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id}>
                {columns.map((fl) => {
                  const v = cell(r, fl);
                  const text = v == null ? '' : String(v).replace(/\s*\n\s*/g, ', ');
                  return <td key={fl.key} className="max-w-[16rem] truncate" title={text}>{text}</td>;
                })}
                {!readOnly && (
                  <td className="whitespace-nowrap text-right">
                    <ActionMenu items={[
                      { label: 'Edit', onClick: () => open(r) },
                      { label: `Delete ${noun}`, danger: true, onClick: () => remove(r) },
                    ]} />
                  </td>
                )}
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td className="py-3 text-center text-slate-400" colSpan={columns.length + (readOnly ? 0 : 1)}>No {noun}s yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal title={editing.id ? `Edit ${noun}` : `New ${noun}`} onClose={() => setEditing(null)}>
          <form onSubmit={save} className="space-y-3">
            <ErrorBanner error={error} onDismiss={() => setError('')} />
            {fields.map((fl, i) => (
              <Field key={fl.key} label={fl.label}>
                {fl.type === 'select' ? (
                  <select
                    className="input"
                    required={fl.required}
                    value={form[fl.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [fl.key]: e.target.value === '' ? null : Number(e.target.value) })}
                  >
                    <option value="">{fl.required ? 'Select…' : '— None —'}</option>
                    {(fl.options || []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                ) : fl.type === 'textarea' ? (
                  <textarea className="input" rows={3} value={form[fl.key] ?? ''} onChange={(e) => setForm({ ...form, [fl.key]: e.target.value })} />
                ) : (
                  <input
                    className="input"
                    type={fl.type || 'text'}
                    required={fl.required}
                    autoFocus={fl === fields.find((x) => x.type !== 'select')}
                    placeholder={fl.placeholder}
                    value={form[fl.key] ?? ''}
                    onChange={(e) => setForm({ ...form, [fl.key]: e.target.value })}
                  />
                )}
              </Field>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
              <button className="btn-primary">Save</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
