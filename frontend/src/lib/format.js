export const formatNumber = (value) =>
  typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString('en-US')
    : '—';

export function initialsOf(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Stable per-player colour so a player is recognisable everywhere. */
const PALETTE = [
  { ring: 'ring-amber-400/70', text: 'text-amber-300', bg: 'bg-amber-400/15', dot: 'bg-amber-400', solid: '#fbbf24' },
  { ring: 'ring-sky-400/70', text: 'text-sky-300', bg: 'bg-sky-400/15', dot: 'bg-sky-400', solid: '#38bdf8' },
  { ring: 'ring-emerald-400/70', text: 'text-emerald-300', bg: 'bg-emerald-400/15', dot: 'bg-emerald-400', solid: '#34d399' },
  { ring: 'ring-violet-400/70', text: 'text-violet-300', bg: 'bg-violet-400/15', dot: 'bg-violet-400', solid: '#a78bfa' },
  { ring: 'ring-rose-400/70', text: 'text-rose-300', bg: 'bg-rose-400/15', dot: 'bg-rose-400', solid: '#fb7185' },
  { ring: 'ring-teal-400/70', text: 'text-teal-300', bg: 'bg-teal-400/15', dot: 'bg-teal-400', solid: '#2dd4bf' },
  { ring: 'ring-orange-400/70', text: 'text-orange-300', bg: 'bg-orange-400/15', dot: 'bg-orange-400', solid: '#fb923c' },
  { ring: 'ring-cyan-400/70', text: 'text-cyan-300', bg: 'bg-cyan-400/15', dot: 'bg-cyan-400', solid: '#22d3ee' },
];

export function playerColor(index = 0) {
  return PALETTE[((index % PALETTE.length) + PALETTE.length) % PALETTE.length];
}

export function pluralize(count, one, many = `${one}s`) {
  return `${count} ${count === 1 ? one : many}`;
}
