export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <svg viewBox="0 0 32 32" className="size-7" aria-hidden>
        <defs>
          <linearGradient id="opus-g" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#608cfa" />
            <stop offset="1" stopColor="#1d38d7" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="8" fill="url(#opus-g)" />
        <circle cx="16" cy="16" r="7.5" fill="none" stroke="white" strokeWidth="3" />
        <path d="M16 8.5v7.5l5 3" fill="none" stroke="white" strokeWidth="2.4" strokeLinecap="round" opacity=".55" />
      </svg>
      <span className="text-lg">OPUS</span>
    </span>
  );
}
