import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  formatRoastDate,
  daysSinceRoast,
  getFreshnessIndicator,
  formatLastBrewed,
} from '../utils/date.js';

// ===========================================================================
// Helpers
// ===========================================================================
function daysAgo(n: number): Date {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return d;
}

function minutesAgo(n: number): Date {
  return new Date(Date.now() - n * 60 * 1000);
}

function hoursAgo(n: number): Date {
  return new Date(Date.now() - n * 60 * 60 * 1000);
}

// ===========================================================================
// formatRoastDate
// ===========================================================================
describe('formatRoastDate', () => {
  it('returns "Roasted today" for today\'s date', () => {
    expect(formatRoastDate(new Date())).toBe('Roasted today');
  });

  it('returns "1 day off roast" for yesterday', () => {
    expect(formatRoastDate(daysAgo(1))).toBe('1 day off roast');
  });

  it('returns exact "N days off roast" rather than rounding to weeks', () => {
    expect(formatRoastDate(daysAgo(3))).toBe('3 days off roast');
    expect(formatRoastDate(daysAgo(6))).toBe('6 days off roast');
    expect(formatRoastDate(daysAgo(7))).toBe('7 days off roast');
    expect(formatRoastDate(daysAgo(14))).toBe('14 days off roast');
    expect(formatRoastDate(daysAgo(21))).toBe('21 days off roast');
    expect(formatRoastDate(daysAgo(60))).toBe('60 days off roast');
  });

  it('subtracts frozen days when a frozen-day offset is supplied', () => {
    // A bag roasted 65 days ago that spent 60 of those days frozen is
    // effectively 5 days off roast.
    expect(formatRoastDate(daysAgo(65), 60)).toBe('5 days off roast');
    expect(formatRoastDate(daysAgo(65), 64)).toBe('1 day off roast');
    expect(formatRoastDate(daysAgo(65), 65)).toBe('Roasted today');
  });

  it('never reports a negative age if the offset exceeds elapsed time', () => {
    expect(formatRoastDate(daysAgo(10), 999)).toBe('Roasted today');
  });

  it('ignores a zero or negative frozen-day offset', () => {
    expect(formatRoastDate(daysAgo(10), 0)).toBe('10 days off roast');
    expect(formatRoastDate(daysAgo(10), -5)).toBe('10 days off roast');
  });
});

// ===========================================================================
// daysSinceRoast
// ===========================================================================
describe('daysSinceRoast', () => {
  it('returns 0 for today', () => {
    expect(daysSinceRoast(new Date())).toBe(0);
  });

  it('returns correct number of days', () => {
    expect(daysSinceRoast(daysAgo(5))).toBe(5);
    expect(daysSinceRoast(daysAgo(14))).toBe(14);
  });
});

// ===========================================================================
// getFreshnessIndicator
// ===========================================================================
describe('getFreshnessIndicator', () => {
  it('returns "resting" for 0-2 days', () => {
    expect(getFreshnessIndicator(new Date())).toBe('resting');
    expect(getFreshnessIndicator(daysAgo(2))).toBe('resting');
  });

  it('returns "peak" for 3-20 days', () => {
    expect(getFreshnessIndicator(daysAgo(3))).toBe('peak');
    expect(getFreshnessIndicator(daysAgo(10))).toBe('peak');
    expect(getFreshnessIndicator(daysAgo(20))).toBe('peak');
  });

  it('returns "fading" for 21-34 days', () => {
    expect(getFreshnessIndicator(daysAgo(21))).toBe('fading');
    expect(getFreshnessIndicator(daysAgo(30))).toBe('fading');
  });

  it('returns "stale" for 35+ days', () => {
    expect(getFreshnessIndicator(daysAgo(35))).toBe('stale');
    expect(getFreshnessIndicator(daysAgo(60))).toBe('stale');
  });
});

// ===========================================================================
// formatLastBrewed
// ===========================================================================
describe('formatLastBrewed', () => {
  it('returns "Just now" for < 1 minute ago', () => {
    expect(formatLastBrewed(new Date())).toBe('Just now');
  });

  it('returns "Nm ago" for minutes', () => {
    expect(formatLastBrewed(minutesAgo(5))).toBe('5m ago');
    expect(formatLastBrewed(minutesAgo(30))).toBe('30m ago');
  });

  it('returns "Nh ago" for hours', () => {
    expect(formatLastBrewed(hoursAgo(2))).toBe('2h ago');
    expect(formatLastBrewed(hoursAgo(12))).toBe('12h ago');
  });

  it('returns "Yesterday" for 1 day ago', () => {
    expect(formatLastBrewed(daysAgo(1))).toBe('Yesterday');
  });

  it('returns "N days ago" for 2-6 days', () => {
    expect(formatLastBrewed(daysAgo(3))).toBe('3 days ago');
    expect(formatLastBrewed(daysAgo(6))).toBe('6 days ago');
  });

  it('returns formatted date for 7+ days ago', () => {
    const result = formatLastBrewed(daysAgo(14));
    // Should be a locale-formatted short date
    expect(result).toMatch(/\w{3}\s+\d{1,2}/);
  });
});
