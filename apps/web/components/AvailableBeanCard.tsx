'use client';

import { RoasterMark } from './RoasterMark';

import { Arrow } from './Arrow';

import Link from 'next/link';
import { useState } from 'react';
import { TubePositionPicker } from './TubePositionIndicator';
import type { Move, Stock } from './StockSheet';
import { CountryFlag } from './CountryFlag';

export interface Method {
  name: string;
  displayName: string;
  id: string;
}

export interface AvailableBag extends Stock {
  tubePosition?: 'LEFT' | 'MIDDLE' | 'RIGHT' | null;
  pools: { ambientDaysOffRoast: number; frozenDaysOffRoast: number | null };
  isFrozenBag: boolean;
  lastBrew?: { computedScore?: number | null };
  grinderDelta?: { clicks: number; direction: string };
  bean: {
    id: string;
    name: string;
    originCountry?: string;
    originRegion?: string;
    roaster: { name: string; logoUrl?: string | null };
    recipes: { methodId: string }[];
  };
}

export function AvailableBeanCard({ bag, methodId, frozen, methods, onMove, onPosition }: {
  bag: AvailableBag;
  frozen: boolean;
  methodId: string;
  methods: Method[];
  onMove: (move: Move) => void;
  onPosition: (position: AvailableBag['tubePosition']) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const { bean, grinderDelta: delta, pools } = bag;
  const grams = frozen ? bag.frozenGrams : bag.remainingGrams;
  const age = frozen ? pools.frozenDaysOffRoast : pools.ambientDaysOffRoast;
  const recipes = methods.filter((method) => bean.recipes.some((recipe) => recipe.methodId === method.id));
  const enabled = recipes.some((method) => method.id === methodId) && grams !== 0;
  const href = (id: string) => `/brew?bagId=${bag.id}&methodId=${id}${frozen ? '&fromFrozen=1' : ''}`;

  return (
    <article className={frozen ? 'coffee-row cold' : 'coffee-row'}>
      <div className="identity">
        <RoasterMark roaster={bean.roaster} />
        <div>
          <span className="eyebrow">{bean.roaster.name}</span>
          <h3><Link href={'/beans/' + bean.id}>{bean.name}</Link></h3>
        </div>
        <button className="more" type="button" aria-label={'Manage ' + bean.name}
          aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>•••</button>
      </div>
      <div className="facts">
        {bean.originCountry && <CountryFlag country={bean.originCountry} size="sm" showName />}
        {age != null && <span>{age}d off roast</span>}
        <strong>{grams == null ? 'Untracked' : grams + ' g'} {frozen ? 'frozen' : 'in tube'}</strong>
        {!frozen && bag.tubePosition && <span className="capitalize">{bag.tubePosition.toLowerCase()}</span>}
        {!frozen && !!bag.frozenGrams && <button className="ice" onClick={() => onMove({ bag, action: 'Thaw' })}>
          {bag.frozenGrams} g frozen
        </button>}
      </div>
      <div className="bar brew-choice">
        <div>
          {delta && <strong>{delta.clicks ? `${delta.clicks} click${delta.clicks === 1 ? '' : 's'} ${delta.direction}` : 'Grinder ready'}</strong>}
          {bag.lastBrew?.computedScore != null && <small>Last cup {bag.lastBrew.computedScore.toFixed(1)}/10</small>}
        </div>
        {enabled ? (
          <Link className="start-brew" href={href(methodId)}>{frozen ? 'Brew frozen' : 'Brew'} <Arrow /></Link>
        ) : <button onClick={() => setExpanded(true)}>{grams === 0 ? 'Empty' : 'Choose a recipe'}</button>}
      </div>
      {frozen && <button className="thaw-link" onClick={() => onMove({ bag, action: 'Thaw' })}>Thaw</button>}
      {expanded && (
        <div className="row-tools">
          {bean.originRegion && <p>{bean.originRegion}</p>}
          {bag.isFrozenBag && <p>Previously frozen</p>}
          {!frozen && <TubePositionPicker value={bag.tubePosition} onChange={onPosition} />}
          {frozen && recipes.map((method) => <Link key={method.id} href={href(method.id)}>
            Brew frozen · {method.displayName}
          </Link>)}
          {!recipes.length && <p>Add a recipe on the bean page to brew this coffee.</p>}
          {!frozen && <button onClick={() => onMove({ bag, action: 'Freeze' })}>Freeze coffee</button>}
          <Link href={'/beans/' + bean.id}>Recipes &amp; history <Arrow /></Link>
        </div>
      )}
    </article>
  );
}
