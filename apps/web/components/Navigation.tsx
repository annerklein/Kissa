'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const items = [
  ['/', 'Brew', 'M3 8h15v5a7 7 0 0 1-7 7h-1a7 7 0 0 1-7-7zM18 9h1a3 3 0 0 1 0 6h-1M7 3v2m4-2v2m4-2v2'],
  ['/beans', 'Beans', 'M5 19C-3 11 12-3 19 5S12 27 5 19ZM5 19C16 17 8 8 19 5'],
  ['/roasters', 'Roasters', 'M3 10v11h18V10M2 10l3-7h14l3 7M2 10q3 5 7 0 3 5 6 0 4 5 7 0M9 21v-6h6v6'],
  ['/analytics', 'Explore', 'M4 20V10m8 10V4m8 16v-7'],
];

export function Navigation() {
  const path = usePathname();
  if (['/onboarding', '/brew', '/rate'].includes(path)) return null;
  return (
    <nav className="dock" aria-label="Main">
      {items.map(([url, label, shape]) => (
        <Link key={url} href={url} aria-current={(url === '/' ? path === '/' : path.startsWith(url)) ? 'page' : undefined}>
          <svg viewBox="0 0 24 24" aria-hidden="true" width="23" height="23" fill="none"
            stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d={shape} />
          </svg>
          {label}
        </Link>
      ))}
    </nav>
  );
}
