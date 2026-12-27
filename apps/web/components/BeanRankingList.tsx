'use client';

import { RoasterMark } from './RoasterMark';

interface BeanRankingItem {
  bean: {
    id: string;
    name: string;
    roaster: { name: string };
    process?: string;
  };
  brewCount: number;
  avgScore: number | null;
  bestScore: number;
}

interface BeanRankingListProps {
  beans: BeanRankingItem[];
  onBeanClick: (id: string) => void;
}



export function BeanRankingList({ beans, onBeanClick }: BeanRankingListProps) {
  if (beans.length === 0) {
    return (
      <div className="text-coffee-500 text-sm p-4 text-center">
        No beans from this region
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {beans.map((item, index) => (
        <button
          key={item.bean.id}
          onClick={() => onBeanClick(item.bean.id)}
          className="card w-full flex items-center gap-2 sm:gap-4 hover:scale-[1.02] active:scale-[0.98] transition-all duration-300"
        >
          <span className="eyebrow">{index + 1}</span>
          <RoasterMark small roaster={item.bean.roaster} />
          {/* Bean info */}
          <div className="flex-1 text-left min-w-0">
            <p className="font-semibold text-coffee-800 break-words">{item.bean.name}</p>
            <p className="text-sm text-coffee-500 break-words">
              {item.bean.roaster.name}
              {item.bean.process && (
                <span className="ml-2 text-coffee-400">• {item.bean.process}</span>
              )}
            </p>
          </div>

          {/* Stats */}
          <div className="text-right flex-shrink-0">
            <p className="text-xl font-bold text-coffee-800">
              {item.bestScore > 0 ? item.bestScore.toFixed(1) : '—'}
            </p>
            <p className="text-xs text-coffee-400">
              {item.brewCount} brew{item.brewCount !== 1 ? 's' : ''}
            </p>
          </div>
        </button>
      ))}
    </div>
  );
}
