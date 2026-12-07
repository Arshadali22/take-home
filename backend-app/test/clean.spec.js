import { cleanUsage } from '../dist/usage/clean.js';

const record = (overrides = {}) => ({
  date: '2026-10-12', service: 'payments-api', region: 'ap-south-1',
  requests: 1000, errors: 2, p95_ms: 120, cost_usd: 14, ...overrides,
});

test('trims and lowercases service labels and counts the change', () => {
  const { rows, catalog, quality } = cleanUsage([record({ service: ' Payments-API ' })]);
  expect(catalog.services).toEqual(['payments-api']);
  expect(rows[0].service).toBe('payments-api');
  expect(quality.normalizedServiceLabels).toBe(1);
});

test('retains one identical copy after service normalization', () => {
  const { rows, quality } = cleanUsage([record(), record({ service: 'Payments-API' })]);
  expect(rows).toHaveLength(1);
  expect(quality).toMatchObject({ identicalDuplicatesRemoved: 1, conflictingGroups: 0, retainedRows: 1 });
});

test('excludes a same-region conflict and records why the day is missing', () => {
  const { rows, quality } = cleanUsage([record(), record({ requests: 1400 })]);
  expect(rows).toEqual([]);
  expect(quality).toMatchObject({ conflictingGroups: 1, conflictingRowsExcluded: 2 });
  expect(quality.missingServiceDays).toEqual([
    { service: 'payments-api', from: '2026-10-12', to: '2026-10-12', days: 1, reason: 'conflictingRows' },
  ]);
});

test('reports consecutive missing days and leaves them absent from the records', () => {
  const { rows, quality } = cleanUsage([record(), record({ date: '2026-10-15' })]);
  expect(rows.map((row) => row.date)).toEqual(['2026-10-12', '2026-10-15']);
  expect(quality.missingServiceDays).toEqual([
    { service: 'payments-api', from: '2026-10-13', to: '2026-10-14', days: 2, reason: 'missingFromSource' },
  ]);
});

test('retains the request and error counts when latency is null', () => {
  const { rows, quality } = cleanUsage([record({ p95_ms: null })]);
  expect(rows[0]).toMatchObject({ requests: 1000, errors: 2, p95Ms: null });
  expect(quality.missingLatencyValues).toBe(1);
});

test('preserves and counts a negative cost', () => {
  const { rows, quality } = cleanUsage([record({ cost_usd: -14 })]);
  expect(rows[0].costUsd).toBe(-14);
  expect(quality.negativeCostValues).toBe(1);
});

test('flags extreme values without discarding the observation', () => {
  const samples = [120, 120, 120, 120, 120, 120, 1000].map((p95, i) =>
    record({ p95_ms: p95, date: `2026-10-${12 + i}` }),
  );
  const { rows, quality } = cleanUsage(samples);
  expect(rows).toHaveLength(7);
  expect(rows.at(-1).p95Ms).toBe(1000);
  expect(quality.outlierCandidatesByField.p95Ms).toBe(1);
});

test.each([{ requests: '1000' }, { requests: -1 }, { errors: 1001 }, { errors: 2.5 }])(
  'excludes a row with invalid traffic counts (%j)', (badCounts) => {
    const { rows, quality } = cleanUsage([record(badCounts)]);
    expect(rows).toEqual([]);
    expect(quality.invalidRowsRemoved).toBe(1);
    expect(quality.missingServiceDays[0].reason).toBe('invalidRow');
  },
);

test('counts invalid optional fields separately and keeps the usable traffic', () => {
  const { rows, quality } = cleanUsage([record({ p95_ms: -1, cost_usd: '14' })]);
  expect(rows[0]).toMatchObject({ requests: 1000, p95Ms: null, costUsd: null });
  expect(quality).toMatchObject({ invalidLatencyValues: 1, invalidCostValues: 1, invalidRowsRemoved: 0 });
});
