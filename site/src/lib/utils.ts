import { useEffect } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function pluralize(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

/** Names the browser tab after the page, so tabs and history entries tell pages apart. */
export function usePageTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} · 3Dtrees Explore` : '3Dtrees Explore';
  }, [title]);
}

/**
 * Copies text. navigator.clipboard exists only on secure origins (https, localhost),
 * so on the plain-http deploy this falls back to a hidden textarea, and as a last
 * resort shows the text in a prompt for the user to copy by hand.
 */
export function copyText(text: string): void {
  if (window.isSecureContext && navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => copyFallback(text));
    return;
  }
  copyFallback(text);
}

function copyFallback(text: string): void {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  if (!ok) window.prompt('Copy this link:', text);
}
