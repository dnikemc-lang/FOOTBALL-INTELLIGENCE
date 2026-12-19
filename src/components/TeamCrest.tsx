import { useState } from 'react';
import { Shield } from 'lucide-react';

interface TeamCrestProps {
  src?: string;
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

export function TeamCrest({ src, name, size = 'md' }: TeamCrestProps) {
  const [failed, setFailed] = useState(false);

  const dims =
    size === 'sm'
      ? 'w-7 h-7 text-[10px]'
      : size === 'lg'
        ? 'w-14 h-14 text-sm'
        : 'w-9 h-9 text-xs';

  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? '')
    .join('');

  if (!src || failed) {
    return (
      <div
        className={`${dims} rounded-lg bg-[#111C33] border border-slate-700/70 flex items-center justify-center shrink-0 text-sky-300 font-mono font-semibold select-none`}
        title={name}
        aria-label={`Écusson ${name}`}
      >
        {initials || <Shield className="w-4 h-4 text-sky-400" />}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={`Logo ${name}`}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${dims} object-contain shrink-0 rounded-md bg-slate-100/95 p-0.5`}
      loading="lazy"
    />
  );
}
