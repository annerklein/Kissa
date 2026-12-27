'use client';

import { RoasterMark } from '../../components/RoasterMark';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { formatBagAgeOf } from '@kissa/shared';
import { Logo } from '../../components/Logo';
import { CountryFlag } from '../../components/CountryFlag';
import Link from 'next/link';

const API_URL = process.env.NEXT_PUBLIC_API_URL || (typeof window !== 'undefined' ? `http://${window.location.hostname}:3001` : 'http://localhost:3001');

async function fetchBeans() {
  const res = await fetch(`${API_URL}/api/beans`);
  if (!res.ok) throw new Error('Failed to fetch beans');
  return res.json();
}

export default function BeansPage() {
  const router = useRouter();
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');

  const { data: beans, isLoading, error } = useQuery({
    queryKey: ['beans'],
    queryFn: fetchBeans,
  });

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <Logo size="lg" animate />
          <p className="text-coffee-500 animate-pulse">Loading beans...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="card text-center">
          <p className="text-red-600">Error loading beans</p>
        </div>
      </div>
    );
  }

  const shown = beans.filter((bean: any) => {
    if (![bean.name, bean.roaster.name, bean.originCountry].join(' ').toLowerCase().includes(search.toLowerCase())) return false;
    const bags = bean.bags || [];
    if (filter === 'In rotation') return bags.some((bag: any) => bag.status === 'OPEN' && bag.isAvailable);
    if (filter === 'Freezer') return bags.some((bag: any) => bag.status === 'FROZEN' || (bag.status === 'OPEN' && bag.frozenGrams > 0));
    if (filter === 'Finished') return bags.length > 0 && bags.every((bag: any) => bag.status === 'FINISHED');
    return true;
  });

  return (
    <main className="worktop">
      <header className="bar library-heading">
        <h1>Beans</h1>
        <Link href="/beans/new" className="btn-primary">+ Add bean</Link>
      </header>
      <input className="input-field" aria-label="Search beans" placeholder="Bean, roaster or origin"
        value={search} onChange={(event) => setSearch(event.target.value)} />
      <div className="switcher">
        {['All', 'In rotation', 'Freezer', 'Finished'].map((name) => (
          <button key={name} aria-pressed={name === filter} onClick={() => setFilter(name)}>{name}</button>
        ))}
      </div>
      <p className="subtle mb-4">{shown.length} of {beans.length} coffees</p>
      {shown.length === 0 && beans.length > 0 && (
        <div className="card text-center">
          <p>No coffees match these filters.</p>
          <button className="btn-ghost" onClick={() => { setSearch(''); setFilter('All'); }}>Clear filters</button>
        </div>
      )}
      {beans?.length === 0 ? (
        <div className="card text-center py-12 animate-slide-up">
          <div className="w-20 h-20 mx-auto mb-4 rounded-full bg-gradient-to-br from-coffee-100 to-coffee-200 flex items-center justify-center">
            <span className="text-4xl">🫘</span>
          </div>
          <p className="text-coffee-600 mb-2 font-medium">No beans yet</p>
          <p className="text-coffee-400 text-sm mb-6">Start tracking your coffee journey</p>
          <Link href="/beans/new" className="btn-primary inline-block">
            Add your first bean
          </Link>
        </div>
      ) : (
        <div className="coffee-grid">
          {shown.map((bean: any, index: number) => (
            <button
              key={bean.id}
              onClick={() => router.push(`/beans/${bean.id}`)}
              className="card w-full text-left transition-all duration-300 animate-slide-up"
            >
              <div className="identity library-bean">
                <RoasterMark roaster={bean.roaster} />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-coffee-500 font-medium truncate">
                    {bean.roaster?.name}
                  </p>
                  <h3 className="font-display font-bold text-xl text-coffee-900 break-words">
                    {bean.name}
                  </h3>
                  <div className="flex flex-wrap items-center gap-2 mt-2">
                    {bean.originCountry && (
                      <span className="badge-primary">
                        <CountryFlag country={bean.originCountry} size="sm" showName={true} />
                      </span>
                    )}
                    {bean.process && (
                      <span className="badge bg-purple-100 text-purple-700">
                        {bean.process}
                      </span>
                    )}
                  </div>
                </div>
                <div className="text-right flex-shrink-0">
                  <p className="text-sm text-coffee-500">
                    {bean.bags?.length || 0} bag{bean.bags?.length !== 1 ? 's' : ''}
                  </p>
                  {bean.bags?.[0] && bean.bags[0].status !== 'FINISHED' && (
                    <p className="text-xs text-coffee-400 mt-1">
                      {formatBagAgeOf(bean.bags[0])}
                    </p>
                  )}
                </div>
              </div>
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
