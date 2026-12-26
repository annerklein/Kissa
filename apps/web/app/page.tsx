'use client';

import { Arrow } from '../components/Arrow';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { MethodPicker } from '../components/MethodPicker';
import { AvailableBeanCard, type AvailableBag, type Method } from '../components/AvailableBeanCard';
import { StockSheet, type Move } from '../components/StockSheet';
import { Sheet } from '../components/Sheet';
import { useEffect, useState } from 'react';
import Link from 'next/link';

const API_URL = process.env.NEXT_PUBLIC_API_URL || (typeof window !== 'undefined' ? `http://${window.location.hostname}:3001` : 'http://localhost:3001');

async function updateBagTubePosition(bagId: string, tubePosition: string | null) {
  const res = await fetch(`${API_URL}/api/bags/${bagId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ tubePosition }),
  });
  if (!res.ok) throw new Error('Failed to update tube position');
  return res.json();
}

async function updateGrinderSetting(newSetting: number) {
  const res = await fetch(`${API_URL}/api/grinder/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newSetting }),
  });
  if (!res.ok) throw new Error('Failed to update grinder');
  return res.json();
}


async function fetchAvailableBeans(methodId?: string) {
  const url = methodId
    ? `${API_URL}/api/available-beans?methodId=${methodId}`
    : `${API_URL}/api/available-beans`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to fetch available beans');
  return res.json();
}

async function fetchMethods() {
  const res = await fetch(`${API_URL}/api/methods`);
  if (!res.ok) throw new Error('Failed to fetch methods');
  return res.json();
}

export default function HomePage() {
  const client = useQueryClient();
  const [choice, setChoice] = useState('');
  const [move, setMove] = useState<Move | null>(null);
  const [grind, setGrind] = useState<number | null>(null);
  const [frozen, setFrozen] = useState(false);
  const methods = useQuery<Method[]>({ queryKey: ['methods'], queryFn: fetchMethods });
  useEffect(() => setChoice(localStorage.getItem('kissa-method') ?? ''), []);
  const active = methods.data?.find((method) => method.id === choice) ?? methods.data?.[0];
  const rotation = useQuery<{ bags: AvailableBag[]; frozenBags: AvailableBag[]; currentGrinderSetting: number }>({
    queryKey: ['available-beans', active?.id],
    queryFn: () => fetchAvailableBeans(active?.id),
    enabled: !!active,
  });
  const grinder = useMutation({
    mutationFn: updateGrinderSetting,
    onSuccess: () => {
      setGrind(null);
      client.invalidateQueries();
    },
  });
  const tube = useMutation({
    mutationFn: ({ id, position }: { id: string; position: AvailableBag['tubePosition'] }) =>
      updateBagTubePosition(id, position ?? null),
    onSuccess: () => client.invalidateQueries(),
  });
  const { data } = rotation;
  const bags = frozen ? data?.frozenBags : data?.bags;

  return (
    <main className="worktop">
      <header className="bar mast">
        <h1><span className="bean-mark" aria-hidden="true" />Kissa</h1>
        {data && <button className="grinder-pill" onClick={() => setGrind(data.currentGrinderSetting)}>
          Grinder <b>{data.currentGrinderSetting}</b> clicks
        </button>}
      </header>
      {methods.data && <MethodPicker methods={methods.data} selectedId={active?.id} onSelect={(id) => {
        setChoice(id);
        localStorage.setItem('kissa-method', id);
      }} />}
      <div className="bar inventory-bar">
        <div className="pool-tabs">
          <button aria-pressed={!frozen} onClick={() => setFrozen(false)}>In rotation <small>{data?.bags.length}</small></button>
          <button aria-pressed={frozen} onClick={() => setFrozen(true)}>Freezer <small>{data?.frozenBags.length}</small></button>
        </div>
        <Link href="/beans/new" className="add-link">+ Add</Link>
      </div>
      {(methods.error || rotation.error) && <button onClick={() => location.reload()}>Couldn’t load coffee. Retry</button>}
      {tube.error && <p role="alert">{tube.error.message}</p>}
      {(methods.isLoading || rotation.isLoading) && <p role="status">Loading coffee…</p>}
      {bags?.length === 0 && <div className="card text-center">
        <p>{frozen ? 'The freezer is empty.' : 'No bags in rotation for ' + active?.displayName + '.'}</p>
        <Link href="/beans" className="btn-ghost">Manage beans and recipes <Arrow /></Link>
      </div>}
      <div className="coffee-grid">
        {bags?.map((bag) => <AvailableBeanCard key={bag.id + String(frozen)} bag={bag}
          methods={methods.data ?? []} methodId={active!.id} frozen={frozen} onMove={setMove}
          onPosition={(position) => tube.mutate({ id: bag.id, position })} />)}
      </div>
      {move && <StockSheet move={move} close={() => setMove(null)} />}
      {grind !== null && <Sheet title="Grinder setting" close={() => setGrind(null)}>
        <div className="stepper">
          <button aria-label="Finer" onClick={() => setGrind(Math.max(0, grind - 1))}>−</button>
          <strong>{grind} clicks</strong>
          <button aria-label="Coarser" onClick={() => setGrind(Math.min(99, grind + 1))}>+</button>
        </div>
        {grinder.error && <p role="alert">{grinder.error.message}</p>}
        <button className="btn-primary w-full" disabled={grinder.isPending} onClick={() => grinder.mutate(grind)}>Save</button>
      </Sheet>}
    </main>
  );
}
