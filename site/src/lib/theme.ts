import { useEffect, useState } from 'react';

export const isDark = () => document.documentElement.classList.contains('dark');

/** Whether the site is in dark mode; follows the header's light/dark switch. */
export function useDark(): boolean {
  const [dark, setDark] = useState(isDark);
  useEffect(() => {
    const mo = new MutationObserver(() => setDark(isDark()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return dark;
}
