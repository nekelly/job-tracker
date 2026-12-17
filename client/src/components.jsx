import React, { useEffect, useRef, useState } from 'react';

export function Combobox({ options, value, onChange, placeholder = 'Search…', autoFocus = false, compact = false }) {
  const selected = options.find((o) => o.value === value);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const ref = useRef(null);

  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const q = query.trim().toLowerCase();
  const filtered = q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options;

  const pick = (o) => { onChange(o.value); setOpen(false); setQuery(''); };

  const onKey = (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter' && open && filtered[hi]) { e.preventDefault(); pick(filtered[hi]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <input
        className={compact ? 'input-cell' : 'input'}
        autoFocus={autoFocus}
        placeholder={selected ? selected.label : placeholder}
        value={open ? query : selected ? selected.label : ''}
        onFocus={() => { setOpen(true); setQuery(''); setHi(0); }}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setHi(0); }}
        onKeyDown={onKey}
      />
      {open && (
        <ul className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
          {filtered.length === 0 && <li className="px-3 py-2 text-sm text-slate-400">No matches</li>}
          {filtered.map((o, i) => (
            <li
              key={o.value}
              onMouseDown={(e) => { e.preventDefault(); pick(o); }}
              onMouseEnter={() => setHi(i)}
              className={`cursor-pointer px-3 py-2 text-sm ${i === hi ? 'bg-amber-100' : ''} ${o.value === value ? 'font-semibold' : ''}`}
            >
              {o.label}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// Small "Actions ▾" dropdown for table rows. items: [{ label, onClick, danger? }]
// The menu is position:fixed so it isn't clipped by scrolling table containers.
export function ActionMenu({ items, label = 'Actions' }) {
  const [pos, setPos] = useState(null); // null = closed
  const btn = useRef(null);

  useEffect(() => {
    if (!pos) return undefined;
    const close = () => setPos(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [pos]);

  const toggle = () => {
    if (pos) return setPos(null);
    const r = btn.current.getBoundingClientRect();
    const height = items.length * 40 + 8;
    const flip = r.bottom + height + 8 > window.innerHeight && r.top > height;
    setPos({ right: Math.max(8, window.innerWidth - r.right), ...(flip ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  };

  return (
    <>
      <button ref={btn} className="btn-xs" aria-haspopup="menu" aria-expanded={!!pos} onClick={toggle}>{label} ▾</button>
      {pos && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setPos(null)} />
          <div role="menu" style={pos} className="fixed z-40 min-w-44 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 text-left shadow-lg">
            {items.map((it) => (
              <button
                key={it.label}
                role="menuitem"
                onClick={() => { setPos(null); it.onClick(); }}
                className={`block w-full px-4 py-2.5 text-left text-sm hover:bg-slate-100 ${it.danger ? 'text-red-600' : 'text-slate-800'}`}
              >
                {it.label}
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export function Modal({ title, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-20 flex items-start justify-center bg-slate-900/50 p-4 pt-24" onMouseDown={onClose}>
      <div className="card w-full max-w-md p-6" onMouseDown={(e) => e.stopPropagation()}>
        <h2 className="mb-4 text-lg font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium text-slate-600">{label}</span>
      {children}
    </label>
  );
}

export function ErrorBanner({ error, onDismiss }) {
  if (!error) return null;
  return (
    <div className="mb-4 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">
      <span>{error}</span>
      <button className="ml-4 font-bold" onClick={onDismiss}>×</button>
    </div>
  );
}
