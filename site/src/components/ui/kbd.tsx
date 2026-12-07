import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A keyboard key hint on the dark viewer chrome. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd className={cn('rounded border border-white/30 px-1 font-mono text-[10px] leading-4 text-white/75', className)}>
      {children}
    </kbd>
  );
}
