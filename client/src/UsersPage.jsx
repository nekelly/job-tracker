import React, { useEffect, useState } from 'react';
import { api } from './api.js';
import { ActionMenu, ErrorBanner, Field, Modal } from './components.jsx';

const dateOf = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return Number.isNaN(d.getTime()) ? String(s).slice(0, 10) : d.toLocaleDateString();
};

export default function UsersPage({ currentUserId }) {
  const [users, setUsers] = useState([]);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState(null); // { type: 'add' } | { type: 'reset', user }
  const [form, setForm] = useState({});
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');

  const load = () => api.get('/api/users').then(setUsers).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const open = (d) => { setDialog(d); setForm({ username: '', password: '', is_admin: false }); setFormError(''); };

  const submit = async (e) => {
    e.preventDefault();
    try {
      if (dialog.type === 'add') {
        await api.post('/api/users', form);
        setNotice(`User "${form.username.trim()}" created.`);
      } else {
        await api.put(`/api/users/${dialog.user.id}/password`, { password: form.password });
        setNotice(`Password changed for "${dialog.user.username}". They have been signed out everywhere.`);
      }
      setDialog(null);
      load();
    } catch (err) { setFormError(err.message); }
  };

  const setRole = async (u, makeAdmin) => {
    const msg = makeAdmin
      ? `Make "${u.username}" an administrator? They will be able to manage users, jobs and all reference data.`
      : `Remove administrator rights from "${u.username}"?`;
    if (!confirm(msg)) return;
    try {
      await api.patch(`/api/users/${u.id}`, { is_admin: makeAdmin });
      setNotice(`"${u.username}" is now ${makeAdmin ? 'an administrator' : 'a regular user'}.`);
      load();
    } catch (err) { setError(err.message); }
  };

  const remove = async (u) => {
    if (!confirm(`Delete user "${u.username}"? They will be signed out and unable to log in.`)) return;
    try { await api.del(`/api/users/${u.id}`); setNotice(`User "${u.username}" deleted.`); load(); }
    catch (err) { setError(err.message); }
  };

  // The default "admin" account always stays an administrator and can't be deleted; you can't change or delete yourself.
  const actionsFor = (u) => {
    const isDefaultAdmin = u.username.toLowerCase() === 'admin';
    const items = [{ label: 'Change password', onClick: () => open({ type: 'reset', user: u }) }];
    if (u.id !== currentUserId) {
      if (!(u.is_admin && isDefaultAdmin)) items.push({ label: u.is_admin ? 'Remove admin' : 'Make admin', onClick: () => setRole(u, !u.is_admin) });
      if (!isDefaultAdmin) items.push({ label: 'Delete user', danger: true, onClick: () => remove(u) });
    }
    return items;
  };

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Users</h1>
        <button className="btn-primary" onClick={() => open({ type: 'add' })}>+ Add user</button>
      </div>
      <ErrorBanner error={error} onDismiss={() => setError('')} />
      {notice && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">
          <span>{notice}</span>
          <button className="ml-4 font-bold" onClick={() => setNotice('')}>×</button>
        </div>
      )}
      <div className="card overflow-x-auto">
        <table className="sheet">
          <thead>
            <tr><th>Username</th><th>Role</th><th className="hidden sm:table-cell">Created</th><th className="w-28" /></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td className="font-medium">{u.username}{u.id === currentUserId && <span className="ml-2 text-xs font-normal text-slate-400">(you)</span>}</td>
                <td>{u.is_admin ? 'Administrator' : 'User'}</td>
                <td className="hidden sm:table-cell">{dateOf(u.created_at)}</td>
                <td className="whitespace-nowrap text-right">
                  <ActionMenu items={actionsFor(u)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {dialog && (
        <Modal title={dialog.type === 'add' ? 'Add user' : `Change password: ${dialog.user.username}`} onClose={() => setDialog(null)}>
          <form onSubmit={submit} className="space-y-3">
            <ErrorBanner error={formError} onDismiss={() => setFormError('')} />
            {dialog.type === 'add' && (
              <Field label="Username">
                <input className="input" autoFocus required autoComplete="off" autoCapitalize="none" maxLength={50}
                  value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
              </Field>
            )}
            <Field label={dialog.type === 'add' ? 'Password (min 8 characters)' : 'New password (min 8 characters)'}>
              <input className="input" type="password" required minLength={8} autoComplete="new-password" autoFocus={dialog.type === 'reset'}
                value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            {dialog.type === 'add' && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.is_admin} onChange={(e) => setForm({ ...form, is_admin: e.target.checked })} />
                Administrator (can manage users)
              </label>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" className="btn-secondary" onClick={() => setDialog(null)}>Cancel</button>
              <button className="btn-primary">{dialog.type === 'add' ? 'Add user' : 'Change password'}</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
