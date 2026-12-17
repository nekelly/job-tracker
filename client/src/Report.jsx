import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { ErrorBanner } from './components.jsx';
import { formatDateTime } from './dates.js';

export default function Report({ jobId, onBack }) {
  const [rep, setRep] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/api/jobs/${jobId}/report`).then(setRep).catch((e) => setError(e.message));
  }, [jobId]);

  if (!rep) return <ErrorBanner error={error} onDismiss={() => setError('')} />;

  return (
    <div>
      <div className="no-print mb-4 flex items-center justify-between">
        <h1 className="text-2xl font-bold">Materials Report</h1>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => window.print()}>Print</button>
          <button className="btn-primary" onClick={onBack}>Back to job</button>
        </div>
      </div>
      <div className="card p-6">
        <div className="mb-4 border-b border-slate-100 pb-4">
          <div className="text-lg font-semibold">{rep.customer_name}</div>
          <div className="text-sm text-slate-500">{rep.address}</div>
          <div className="text-sm text-slate-500">Job #{rep.id} · started {formatDateTime(rep.created_at)}</div>
        </div>
        <table className="w-full">
          <thead>
            <tr><th className="th">Material</th><th className="th text-right">Total quantity</th><th className="th">Unit</th><th className="th text-right">Entries</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rep.lines.map((l) => (
              <tr key={l.material_id}>
                <td className="td font-medium">{l.name}</td>
                <td className="td text-right tabular-nums">{Math.round(l.total * 1e6) / 1e6}</td>
                <td className="td text-slate-500">{l.unit}</td>
                <td className="td text-right text-slate-500">{l.entries}</td>
              </tr>
            ))}
            {rep.lines.length === 0 && <tr><td colSpan={4} className="td text-center text-slate-400">No materials recorded yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
