'use client';

import { Arrow } from './Arrow';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { freezeWholeBag, freezePortion, thawWholeBag, thawPortion } from '../lib/bag-lifecycle';
import { Sheet } from './Sheet';

export interface Stock {
  id: string;
  remainingGrams?: number | null;
  frozenGrams?: number | null;
}

export interface Move {
  bag: Stock;
  action: 'Freeze' | 'Thaw';
}

export function StockSheet({ move, close }: { move: Move; close: () => void }) {
  const client = useQueryClient();
  const { bag, action } = move;
  const freezing = action === 'Freeze';
  const tube = bag.remainingGrams ?? 0;
  const freezer = bag.frozenGrams ?? 0;
  const available = freezing ? tube : freezer;
  const tracked = bag.remainingGrams != null || bag.frozenGrams != null;
  const [portion, setPortion] = useState(false);
  const [amount, setAmount] = useState(String(Math.max(1, Math.floor(available / 2))));
  const grams = portion ? Number(amount) : available;
  const valid = !tracked || (Number.isInteger(grams) && grams > 0 && grams <= available);
  const change = freezing ? grams : -grams;
  const save = useMutation({
    mutationFn: () => {
      if (freezing) return portion ? freezePortion(bag.id, grams) : freezeWholeBag(bag.id);
      return portion ? thawPortion(bag.id, grams) : thawWholeBag(bag.id);
    },
    onSuccess: async () => {
      await client.invalidateQueries();
      close();
    },
  });

  return (
    <Sheet title={action + ' coffee'} close={close}>
      {tracked ? (
        <>
          <div className="switcher">
            <button aria-pressed={!portion} onClick={() => setPortion(false)}>All {available} g</button>
            <button aria-pressed={portion} onClick={() => setPortion(true)}>A portion</button>
          </div>
          {portion && <label>Grams to {action.toLowerCase()}
            <input className="input-field" type="number" min="1" max={available}
              value={amount} onChange={(event) => setAmount(event.target.value)} />
          </label>}
          {valid ? <div className="stock-preview">
            <p>Tube <strong>{tube} <Arrow /> {tube - change} g</strong></p>
            <p>Freezer <strong>{freezer} <Arrow /> {freezer + change} g</strong></p>
          </div> : <p role="alert">Choose between 1 and {available} g.</p>}
        </>
      ) : <p>Move the whole bag to the {freezing ? 'freezer' : 'rotation'}. Its weight is untracked.</p>}
      {save.error && <p role="alert">{save.error.message}</p>}
      <button className="btn-primary w-full" disabled={!valid || save.isPending} onClick={() => save.mutate()}>
        {save.isPending ? 'Saving…' : action + (tracked && valid ? ' ' + grams + ' g' : ' bag')}
      </button>
    </Sheet>
  );
}
