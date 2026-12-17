// The database stores UTC timestamps as "YYYY-MM-DD HH:MM:SS". Dates are shown as dd/mm/yyyy in the
// viewer's local time, whatever the browser's own locale is set to.
const parse = (s) => new Date(String(s).replace(' ', 'T') + 'Z');

export function formatDate(s) {
  if (!s) return '';
  const d = parse(s);
  return Number.isNaN(d.getTime()) ? String(s).slice(0, 10) : d.toLocaleDateString('en-GB');
}

export function formatDateTime(s) {
  if (!s) return '';
  const d = parse(s);
  return Number.isNaN(d.getTime())
    ? String(s)
    : `${d.toLocaleDateString('en-GB')} ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}
