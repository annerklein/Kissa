'use client';

import { useState } from 'react';

export type RoasterIdentity = { name: string; logoUrl?: string | null };

// The adjacent label already names the roaster. Keep the artwork decorative.
export function RoasterMark({ roaster, small = false }: {
  roaster: RoasterIdentity;
  small?: boolean;
}) {
  const [broken, setBroken] = useState<string>();
  const src = roaster.logoUrl;
  const initials = roaster.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('');
  return (
    <span className={small ? 'roaster-mark mini' : 'roaster-mark'} aria-hidden="true">
      {src && src !== broken
        ? <img src={src} alt="" decoding="async" onError={() => setBroken(src)} />
        : <span>{initials.toUpperCase() || 'K'}</span>}
    </span>
  );
}
