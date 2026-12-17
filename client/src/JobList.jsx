import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { ActionMenu, ErrorBanner } from './components.jsx';

// The DB stores UTC "YYYY-MM-DD HH:MM:SS"; show just the date in the viewer's local time.
function startedDate(s) {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? String(s).slice(0, 10) : d.toLocaleDateString();
}

export default function JobList({ isAdmin, onNew, onOpen, onReport }) {
  const [jobs, setJobs] = useState([]);
  const [showClosed, setShowClosed] = useState(false);
  const [error, setError] = useState('');

  const load = () => api.get('/api/jobs').then(setJobs).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const act = async (fn) => { try { await fn(); await load(); } catch (e) { setError(e.message); } };
  const shown = jobs.filter((j) => showClosed || j.status === 'open');

  // Complete/Reopen and Delete are admin-only (the server enforces this too).
  const actionsFor = (j) => {
    const items = [{ label: 'Report', onClick: () => onReport(j.id) }];
    if (isAdmin) {
      items.push({
        label: j.status === 'open' ? 'Complete' : 'Reopen',
        onClick: () => act(() => api.patch(`/api/jobs/${j.id}`, { status: j.status === 'open' ? 'closed' : 'open' })),
      });
      items.push({
        label: 'Delete job',
        danger: true,
        onClick: () => confirm('Delete this job and all its materials?') && act(() => api.del(`/api/jobs/${j.id}`)),
      });
    }
    return items;
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Jobs</h1>
        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Show completed
          </label>
          {onNew && <button className="btn-primary" onClick={onNew}>+ Add job</button>}
        </div>
      </div>
      <ErrorBanner error={error} onDismiss={() => setError('')} />
      <div className="card overflow-x-auto">
        <table className="sheet">
          <thead>
            <tr><th className="w-14">Job</th><th>Customer</th><th className="hidden w-40 sm:table-cell">Started</th><th className="hidden sm:table-cell">Added by</th><th className="w-24">Status</th><th className="w-36" /></tr>
          </thead>
          <tbody>
            {shown.map((j) => (
              <tr key={j.id}>
                <td>#{j.id}</td>
                <td className="whitespace-nowrap font-medium">{j.customer_name}</td>
                <td className="hidden whitespace-nowrap sm:table-cell">{startedDate(j.created_at)}</td>
                <td className="hidden whitespace-nowrap sm:table-cell">{j.created_by}</td>
                <td className={j.status === 'open' ? 'text-green-700' : 'text-slate-500'}>
                  {j.status === 'open' ? 'In progress' : 'Completed'}
                </td>
                <td className="whitespace-nowrap text-right">
                  <button className="btn-xs-primary mr-1" onClick={() => onOpen(j.id)}>Open</button>
                  <ActionMenu items={actionsFor(j)} />
                </td>
              </tr>
            ))}
            {shown.length === 0 && <tr><td colSpan={6} className="py-3 text-center text-slate-400">No jobs in progress.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
