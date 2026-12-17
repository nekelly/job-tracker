import React, { useEffect, useState } from 'react';
import { api, setUnauthorizedHandler } from './api.js';
import { Combobox, ErrorBanner, Field, Modal } from './components.jsx';
import CrudPage from './CrudPage.jsx';
import JobSheet from './JobSheet.jsx';
import JobList from './JobList.jsx';
import Report from './Report.jsx';
import Login from './Login.jsx';
import UsersPage from './UsersPage.jsx';
import ChangePasswordDialog from './ChangePasswordDialog.jsx';

const customerFields = [
  { key: 'name', label: 'Name', required: true },
  { key: 'address', label: 'Address', type: 'textarea' },
];
const categoryFields = [
  { key: 'name', label: 'Category', required: true },
];
const unitFields = [
  { key: 'name', label: 'Unit', required: true, placeholder: 'e.g. roll, box, metre, each' },
];
const SETUP_PAGES = { customers: 'Customers', categories: 'Categories', units: 'Units', materials: 'Materials' };

function NewJobDialog({ customers, onCancel, onCreated }) {
  const [cid, setCid] = useState(null);
  const [error, setError] = useState('');
  const options = customers.map((c) => ({ value: c.id, label: `${c.name}${c.address ? ' — ' + c.address.split('\n')[0] : ''}` }));
  const ok = async () => {
    try { onCreated((await api.post('/api/jobs', { customer_id: cid })).id); }
    catch (e) { setError(e.message); }
  };
  return (
    <Modal title="New Job" onClose={onCancel}>
      <ErrorBanner error={error} onDismiss={() => setError('')} />
      <Field label="Customer">
        <Combobox options={options} value={cid} onChange={setCid} placeholder="Search customers…" autoFocus />
      </Field>
      {customers.length === 0 && <p className="mt-2 text-sm text-amber-700">No customers yet — add one on the Customers page first.</p>}
      <div className="mt-6 flex justify-end gap-2">
        <button className="btn-secondary" onClick={onCancel}>Cancel</button>
        <button className="btn-primary" disabled={!cid} onClick={ok}>OK</button>
      </div>
    </Modal>
  );
}

function Main({ user, onLogout }) {
  const [view, setView] = useState({ name: 'jobs' }); // jobs | job | report | customers | categories | materials | users
  const [customers, setCustomers] = useState([]);
  const [materials, setMaterials] = useState([]);
  const [categories, setCategories] = useState([]);
  const [units, setUnits] = useState([]);
  const [newJob, setNewJob] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [changePw, setChangePw] = useState(false);

  const pages = user.is_admin ? { ...SETUP_PAGES, users: 'Users' } : SETUP_PAGES;

  const loadCustomers = () => api.get('/api/customers').then(setCustomers);
  const loadMaterials = () => api.get('/api/materials').then(setMaterials);
  const loadCategories = () => api.get('/api/categories').then(setCategories);
  const loadUnits = () => api.get('/api/units').then(setUnits);
  useEffect(() => { loadCustomers(); loadMaterials(); loadCategories(); loadUnits(); }, []);

  const materialFields = [
    { key: 'category_id', label: 'Category', type: 'select', displayKey: 'category_name', options: categories.map((c) => ({ value: c.id, label: c.name })) },
    { key: 'name', label: 'Material', required: true },
    { key: 'unit_id', label: 'Unit', type: 'select', required: true, displayKey: 'unit', options: units.map((u) => ({ value: u.id, label: u.name })) },
  ];

  const go = (name) => { setView({ name }); setMenuOpen(false); setAccountOpen(false); };
  const openChangePw = () => { setMenuOpen(false); setAccountOpen(false); setChangePw(true); };
  const navClass = (active) => `rounded-lg px-3 py-1.5 text-sm font-medium ${active ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`;
  const jobsActive = view.name === 'jobs' || view.name === 'job' || view.name === 'report';

  return (
    <div className="min-h-screen">
      <header className="bg-slate-900 text-white">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-2 gap-y-2 px-4 py-3">
          <span className="w-full text-lg font-bold text-amber-400 sm:mr-4 sm:w-auto">⚡ Job Materials Tracker</span>
          <button className={navClass(jobsActive)} onClick={() => go('jobs')}>Jobs</button>
          {/* Setup pages: inline on larger screens */}
          {Object.entries(pages).map(([name, label]) => (
            <button key={name} className={`hidden sm:block ${navClass(view.name === name)}`} onClick={() => go(name)}>{label}</button>
          ))}
          {/* Account menu: larger screens */}
          <div className="relative ml-auto hidden sm:block">
            <button className={navClass(accountOpen)} aria-expanded={accountOpen} onClick={() => setAccountOpen((o) => !o)}>
              👤 {user.username} ▾
            </button>
            {accountOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setAccountOpen(false)} />
                <div className="absolute right-0 z-40 mt-2 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-slate-800 shadow-lg">
                  <button onClick={openChangePw} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-100">Change password</button>
                  <button onClick={onLogout} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-100">Sign out</button>
                </div>
              </>
            )}
          </div>
          {/* Burger menu: setup pages and account on mobile */}
          <div className="relative ml-auto sm:hidden">
            <button
              aria-label="Menu"
              aria-expanded={menuOpen}
              className={`rounded-lg px-2.5 py-1.5 text-xl leading-none ${menuOpen || view.name in pages ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`}
              onClick={() => setMenuOpen((o) => !o)}
            >☰</button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
                <div className="absolute right-0 z-40 mt-2 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-slate-800 shadow-lg">
                  {Object.entries(pages).map(([name, label]) => (
                    <button key={name} onClick={() => go(name)}
                      className={`block w-full px-4 py-2.5 text-left text-sm ${view.name === name ? 'bg-amber-100 font-semibold' : 'hover:bg-slate-100'}`}>
                      {label}
                    </button>
                  ))}
                  <div className="my-1 border-t border-slate-200" />
                  <div className="px-4 py-1 text-xs text-slate-500">Signed in as {user.username}</div>
                  <button onClick={openChangePw} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-100">Change password</button>
                  <button onClick={onLogout} className="block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-100">Sign out</button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-6">
        {view.name === 'jobs' && <JobList isAdmin={user.is_admin} onNew={user.is_admin ? () => { loadCustomers(); setNewJob(true); } : undefined} onOpen={(id) => setView({ name: 'job', id })} onReport={(id) => setView({ name: 'report', id, from: 'jobs' })} />}
        {view.name === 'job' && (
          <JobSheet key={view.id} jobId={view.id} username={user.username} isAdmin={user.is_admin} materials={materials} categories={categories}
            onReport={(id) => setView({ name: 'report', id, from: 'job' })}
            onClose={() => setView({ name: 'jobs' })} />
        )}
        {view.name === 'report' && <Report jobId={view.id} onBack={() => setView(view.from === 'job' ? { name: 'job', id: view.id } : { name: 'jobs' })} />}
        {view.name === 'customers' && <CrudPage title="Customers" noun="customer" endpoint="/api/customers" fields={customerFields} readOnly={!user.is_admin} onChanged={loadCustomers} />}
        {view.name === 'users' && user.is_admin && <UsersPage currentUserId={user.id} />}
        {view.name === 'categories' &&<CrudPage title="Categories" noun="category" endpoint="/api/categories" fields={categoryFields} readOnly={!user.is_admin} onChanged={() => { loadCategories(); loadMaterials(); }} />}
        {view.name === 'units' && <CrudPage title="Units" noun="unit" endpoint="/api/units" fields={unitFields} readOnly={!user.is_admin} onChanged={() => { loadUnits(); loadMaterials(); }} />}
        {view.name === 'materials' &&<CrudPage title="Materials" noun="material" endpoint="/api/materials" fields={materialFields} defaultSortKey="name" readOnly={!user.is_admin} onChanged={loadMaterials}
          groupFilter={{ key: 'category_id', allLabel: 'All categories', options: materialFields.find((f) => f.key === 'category_id').options }} />}
      </main>
      {newJob && <NewJobDialog customers={customers} onCancel={() => setNewJob(false)} onCreated={(id) => { setNewJob(false); setView({ name: 'job', id }); }} />}
      {changePw && <ChangePasswordDialog onClose={() => setChangePw(false)} />}
    </div>
  );
}

export default function App() {
  const [user, setUser] = useState(undefined); // undefined = checking, null = signed out

  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null)); // session expired or revoked
    api.get('/api/me').then(setUser).catch(() => setUser(null));
  }, []);

  const logout = async () => {
    try { await api.post('/api/logout'); } catch { /* signed out either way */ }
    setUser(null);
  };

  if (user === undefined) return null;
  if (user === null) return <Login onLogin={setUser} />;
  // key forces a fresh state (and data reload) whenever a different user signs in
  return <Main key={user.id} user={user} onLogout={logout} />;
}
