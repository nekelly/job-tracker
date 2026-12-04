import React, { useState } from 'react';
import { api } from './api.js';
import { ErrorBanner, Field, Modal } from './components.jsx';

export default function ChangePasswordDialog({ onClose }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (next !== confirm) return setError('New passwords do not match');
    try {
      await api.post('/api/me/password', { current_password: current, new_password: next });
      setDone(true);
    } catch (err) { setError(err.message); }
  };

  return (
    <Modal title="Change password" onClose={onClose}>
      {done ? (
        <div className="space-y-4">
          <p className="text-sm text-slate-600">Your password has been changed. Other devices signed in as you have been signed out.</p>
          <div className="flex justify-end"><button className="btn-primary" onClick={onClose}>Close</button></div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <ErrorBanner error={error} onDismiss={() => setError('')} />
          <Field label="Current password">
            <input className="input" type="password" autoFocus autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} />
          </Field>
          <Field label="New password (min 8 characters)">
            <input className="input" type="password" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} />
          </Field>
          <Field label="Confirm new password">
            <input className="input" type="password" autoComplete="new-password" required minLength={8} value={confirm} onChange={(e) => setConfirm(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
            <button className="btn-primary">Change password</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
