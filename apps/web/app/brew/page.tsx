'use client';

import { RoasterMark } from '../../components/RoasterMark';

import { Arrow } from '../../components/Arrow';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import React from 'react';
import { GrinderCard } from '../../components/GrinderCard';
import { RecipeCard } from '../../components/RecipeCard';
import { addToQueue } from '../../lib/offline-queue';
import { Logo } from '../../components/Logo';
// Tube position is displayed inline in the hero header

const API_URL = process.env.NEXT_PUBLIC_API_URL || (typeof window !== 'undefined' ? `http://${window.location.hostname}:3001` : 'http://localhost:3001');

async function fetchBrewScreen(bagId: string, methodId: string, fromFrozen: boolean) {
  const res = await fetch(
    `${API_URL}/api/brews/screen?bagId=${bagId}&methodId=${methodId}` +
      (fromFrozen ? '&fromFrozen=1' : '')
  );
  if (!res.ok) throw new Error('Failed to fetch brew data');
  return res.json();
}

async function createBrew(data: {
  bagId: string;
  methodId: string;
  parameters?: any;
  fromFrozen?: boolean;
  clientBrewId?: string;
}) {
  if (!navigator.onLine) {
    // randomUUID requires HTTPS, while the Pi is commonly used over local HTTP.
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    const clientBrewId = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16),
      hex.slice(16, 20), hex.slice(20)].join('-');
    addToQueue({ type: 'CREATE_BREW', data: { ...data, clientBrewId } });
    return { queued: true };
  }
  const res = await fetch(`${API_URL}/api/brews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!res.ok) {
    // The API refuses a frozen brew that would overdraw the freezer, and
    // explains why. Show that instead of a generic failure.
    const detail = await res.json().catch(() => null);
    throw new Error(detail?.message || `Failed to create brew (${res.status})`);
  }
  return res.json();
}

async function applyGrinder(newSetting: number) {
  const res = await fetch(`${API_URL}/api/grinder/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newSetting }),
  });
  if (!res.ok) throw new Error('Failed to apply grinder setting');
  return res.json();
}

export default function BrewPage() {
  return (
    <React.Suspense fallback={
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo size="lg" animate />
          <p className="text-coffee-500 animate-pulse">Preparing your brew...</p>
        </div>
      </div>
    }>
      <BrewPageContent />
    </React.Suspense>
  );
}

function BrewPageContent() {
  const searchParams = useSearchParams();
  return <BrewSession key={searchParams.toString()} searchParams={searchParams} />;
}

function BrewSession({ searchParams }: { searchParams: ReturnType<typeof useSearchParams> }) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const bagId = searchParams.get('bagId');
  const methodId = searchParams.get('methodId');
  // Brewing straight from the freezer: the dose comes out of the frozen pool
  // and the recipe is dialled against the frozen coffee's paused age.
  const fromFrozen = searchParams.get('fromFrozen') === '1';

  const [doseInput, setDoseInput] = useState<string>();
  const { data, isLoading, error } = useQuery({
    queryKey: ['brew-screen', bagId, methodId, fromFrozen],
    queryFn: () => fetchBrewScreen(bagId!, methodId!, fromFrozen),
    enabled: !!bagId && !!methodId,
  });

  const grinderMutation = useMutation({
    mutationFn: applyGrinder,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['brew-screen'] });
    },
  });

  const brewMutation = useMutation({
    mutationFn: createBrew,
    onSuccess: () => queryClient.invalidateQueries({ refetchType: 'none' }),
  });
  if (!bagId || !methodId) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="card text-center">
          <p className="text-coffee-600">Missing bag or method selection</p>
          <button onClick={() => router.push('/')} className="btn-secondary mt-4">
            Go back
          </button>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo size="lg" animate />
          <p className="text-coffee-500 animate-pulse">Preparing your brew...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="card text-center">
          <p className="text-red-600 mb-4">Error loading brew data</p>
          <button onClick={() => router.push('/')} className="btn-secondary">
            Go back
          </button>
        </div>
      </div>
    );
  }

  const { bag, method, currentGrinderSetting, scaledRecipe } = data;
  const targetSetting = scaledRecipe.grindSize ?? 20;

  // Use the original recipe dose from the existing brew-screen response.
  const recipeDose = scaledRecipe.gramsPerServing;
  const enteredDose = Number(doseInput ?? recipeDose);
  const invalidDose = !Number.isFinite(enteredDose) || enteredDose < 0.1;
  const dose = invalidDose ? recipeDose : enteredDose;
  const water = scaledRecipe.ratio ? dose * scaledRecipe.ratio : 0;
  const scaleFactor = scaledRecipe.dose ? dose / scaledRecipe.dose : 1;

  // How much coffee the chosen pool actually holds, so a frozen brew can be
  // stopped here rather than refused by the API after the coffee is ground.
  const availableGrams: number | null | undefined = data?.availableGrams;
  const sourceDaysOffRoast: number | null | undefined = data?.sourceDaysOffRoast;
  const overdrawn =
    availableGrams !== null &&
    availableGrams !== undefined &&
    dose > availableGrams;

  const brewData = {
    bagId: bag.id,
    methodId: method.id,
    parameters: {
      dose,
      water: water || undefined,
      ratio: scaledRecipe.ratio,
      waterTemp: scaledRecipe.waterTemp,
      grindSize: targetSetting,
    },
    ...(fromFrozen ? { fromFrozen: true } : {}),
  };

  const saved = brewMutation.data;
  return (
    <main className="worktop brew-view">
      <header>
        <button onClick={() => router.push('/')} className="back"><Arrow back /> Rotation</button>
        <div className="identity profile">
          <RoasterMark roaster={bag.bean.roaster} />
          <div><p className="eyebrow">{bag.bean.roaster.name} · {method.displayName}</p>
        <h1>{bag.bean.name}</h1></div>
        </div>
        <p className={fromFrozen ? 'ice' : 'subtle'}>
          {fromFrozen ? 'From freezer' : bag.tubePosition ? bag.tubePosition.toLowerCase() + ' tube' : 'In rotation'}
          {sourceDaysOffRoast != null && ' · ' + sourceDaysOffRoast + ' days off roast'}
          {availableGrams != null && !saved && ' · ' + availableGrams + ' g available'}
        </p>
      </header>

      {!saved && (
        <>
          <GrinderCard current={currentGrinderSetting} target={targetSetting}
            onApply={(setting) => grinderMutation.mutate(setting)} isApplying={grinderMutation.isPending} />
          {grinderMutation.error && <p role="alert">{grinderMutation.error.message}</p>}
          <div className="card">
            <label className="bar section-title mb-0">
              Coffee dose (g)
              <input
                className="input-field max-w-28 text-right tabular-nums"
                type="number"
                inputMode="decimal"
                min="0.1"
                step="any"
                value={doseInput ?? recipeDose}
                onChange={(event) => setDoseInput(event.target.value)}
                aria-invalid={invalidDose}
              />
            </label>
          </div>
        </>
      )}
      {saved && <p className="saved" role="status">{saved.queued
        ? 'Queued on this device. Rate from bean history after syncing.'
        : 'Brew logged'}</p>}
      <RecipeCard method={method.name} dose={dose} water={water}
        temperature={scaledRecipe.waterTemp} grind={targetSetting} steps={scaledRecipe.steps}
        scale={scaleFactor} steepTime={scaledRecipe.steepTime} extractionTime={scaledRecipe.extractionTime} />
      <div className="action-tray">
        {saved ? (
          <div className="bar">
            <button className="btn-secondary" onClick={() => router.push('/')}>Done</button>
            {saved.id && <button className="btn-primary" onClick={() => router.push('/rate?brewId=' + saved.id)}>
              Rate this cup
            </button>}
          </div>
        ) : (
          <>
            {invalidDose && <p role="alert">Enter a coffee dose of at least 0.1 g.</p>}
            {!invalidDose && overdrawn && <p role="alert">Only {availableGrams} g left in the {fromFrozen ? 'freezer' : 'tube'}. Reduce the dose.</p>}
            {brewMutation.error && <p role="alert">{brewMutation.error.message}</p>}
            <button className="btn-primary w-full" disabled={brewMutation.isPending || invalidDose || overdrawn}
              onClick={() => brewMutation.mutate(brewData)}>
              {brewMutation.isPending ? 'Saving…' : 'Log brew'}
            </button>
          </>
        )}
      </div>
    </main>
  );
}
