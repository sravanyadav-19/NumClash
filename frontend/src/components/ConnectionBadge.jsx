const MAP = {
  connected: { label: 'Online', dot: 'bg-mint', text: 'text-mint', ring: 'ring-mint/30', bg: 'bg-mint/10' },
  connecting: { label: 'Connecting', dot: 'bg-accent', text: 'text-accent', ring: 'ring-accent/30', bg: 'bg-accent/10' },
  disconnected: { label: 'Offline', dot: 'bg-rose', text: 'text-rose', ring: 'ring-rose/30', bg: 'bg-rose/10' },
};

/** Live socket status pill. Only rendered in online mode. */
export default function ConnectionBadge({ status = 'connecting', className = '' }) {
  const style = MAP[status] ?? MAP.connecting;
  const pulse = status !== 'disconnected';

  return (
    <span
      role="status"
      aria-live="polite"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ${style.bg} ${style.text} ${style.ring} ${className}`}
    >
      <span className="relative flex h-1.5 w-1.5">
        {pulse && (
          <span className={`absolute inline-flex h-full w-full animate-ping rounded-full ${style.dot} opacity-70`} />
        )}
        <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${style.dot}`} />
      </span>
      {style.label}
    </span>
  );
}
