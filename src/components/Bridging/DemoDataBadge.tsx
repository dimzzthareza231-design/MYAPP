import React from 'react';

export function DemoDataBadge({ label = 'Mode Demo / Simulasi' }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-700/50">
      <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
      <span>{label}</span>
    </span>
  );
}

export default DemoDataBadge;
