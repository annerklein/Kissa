'use client';

import { Arrow } from './Arrow';

import { computeGrinderDelta } from '@kissa/shared';

interface GrinderCardProps {
  current: number;
  target: number;
  onApply: (newSetting: number) => void;
  isApplying: boolean;
}

export function GrinderCard({ current, target, onApply, isApplying }: GrinderCardProps) {
  const delta = computeGrinderDelta(current, target);
  const needsAdjustment = delta.direction !== 'none';

  return (
    <div className="bar card">
      <div>
        <span className="eyebrow">Grinder · {current} <Arrow /> {target}</span>
        <p>{delta.description}</p>
      </div>
      {needsAdjustment && <button className="btn-secondary" disabled={isApplying}
        onClick={() => onApply(target)}>{isApplying ? 'Saving…' : 'Set to ' + target}</button>}
    </div>
  );
}
