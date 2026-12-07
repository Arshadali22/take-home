import { dailyTrend, errorRate, findAttention, previousRange, summarize } from '../dist/usage/metrics.js';

const row = (date, service, requests, errors, p95Ms = null) => ({ date, service, requests, errors, p95Ms });
const current = { from: '2026-10-03', to: '2026-10-04' };

test('weights the error rate by traffic and treats zero denominators as unknown', () => {
  expect(errorRate([row('2026-10-03', 'a', 10, 5), row('2026-10-03', 'b', 90, 0)])).toBe(0.05);
  expect(errorRate([row('2026-10-03', 'a', 0, 0)])).toBeNull();
  expect(errorRate([])).toBeNull();
});

test('compares equal inclusive periods and compares the latency leader against itself', () => {
  const summary = summarize([
    row('2026-10-01', 'a', 100, 1, 20), row('2026-10-02', 'a', 100, 1, null),
    row('2026-10-01', 'b', 100, 2, 100),
    row('2026-10-03', 'a', 100, 4, 30), row('2026-10-04', 'a', 100, 6, 50),
    row('2026-10-04', 'b', 100, 2, 15),
  ], ['a', 'b'], current);
  expect(summary.previous).toEqual({ from: '2026-10-01', to: '2026-10-02', observedServiceDays: 3, expectedServiceDays: 4 });
  expect(summary.errorRate.current).toBe(12 / 300);
  expect(summary.errorRate.previous).toBe(4 / 300);
  expect(summary.errorRate.changePp).toBeCloseTo(8 / 3);
  expect(summary.highestMedianDailyP95).toEqual({ service: 'a', currentMs: 40, previousMs: 20, changeMs: 20, currentSamples: 2, previousSamples: 1 });
  expect(summary.services[1]).toMatchObject({ observedDays: 1, expectedDays: 2, status: 'partial' });
});

test('leaves empty periods and their deltas unknown', () => {
  const summary = summarize([], ['a'], current);
  expect(summary.errorRate).toEqual({ current: null, previous: null, changePp: null });
  expect(summary.highestMedianDailyP95.changeMs).toBeNull();
  expect(summary.services[0]).toMatchObject({ status: 'missing', observedDays: 0 });
  expect(previousRange({ from: '2024-03-01', to: '2024-03-01' })).toEqual({ from: '2024-02-29', to: '2024-02-29' });
});

test('creates a null trend point to break a line on an unobserved day', () => {
  const points = dailyTrend([
    row('2026-10-03', 'a', 100, 3), row('2026-10-05', 'a', 100, 0),
  ], { from: '2026-10-03', to: '2026-10-05' }, 2);
  expect(points).toEqual([
    { date: '2026-10-03', errorRate: 0.03, observedServiceDays: 1, expectedServiceDays: 2 },
    { date: '2026-10-04', errorRate: null, observedServiceDays: 0, expectedServiceDays: 2 },
    { date: '2026-10-05', errorRate: 0, observedServiceDays: 1, expectedServiceDays: 2 },
  ]);
});

const latestWeek = { from: '2026-10-08', to: '2026-10-14' };
const week = (firstDay, days, requests, errors) => Array.from({ length: days }, (_, i) =>
  row(`2026-10-${String(firstDay + i).padStart(2, '0')}`, 'a', requests, errors),
);

test('flags a service exactly at both thresholds and both coverage floors', () => {
  const report = findAttention([...week(1, 5, 2000, 20), ...week(8, 5, 2000, 30)], ['a'], latestWeek);
  expect(report.services).toEqual([{ service: 'a', previousRate: 0.01, currentRate: 0.015, previousDays: 5, currentDays: 5 }]);
});

test.each([
  ['absolute rise', week(1, 5, 2000, 2), week(8, 5, 2000, 8)],
  ['relative rise', week(1, 5, 2000, 40), week(8, 5, 2000, 55)],
  ['request volume', week(1, 5, 1999, 20), week(8, 5, 2000, 100)],
  ['observed days', week(1, 5, 2500, 25), week(8, 4, 2500, 100)],
])('suppresses an alert below the %s floor', (_name, prior, recent) => {
  expect(findAttention([...prior, ...recent], ['a'], latestWeek).services).toEqual([]);
});
