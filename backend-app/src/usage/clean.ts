import { dayNumber, formatDay, isCalendarDate } from './dates.js';
import type { DataQualityResponse, MissingRange, ServicesResponse, UsageRow } from './dto/responses.js';

export interface CleanUsage {
  rows: UsageRow[];
  catalog: ServicesResponse;
  quality: DataQualityResponse;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function compareRows(a: UsageRow, b: UsageRow): number {
  return a.date.localeCompare(b.date) || a.service.localeCompare(b.service);
}

function quantile(values: number[], fraction: number): number {
  const position = (values.length - 1) * fraction;
  const lower = Math.floor(position);
  return values[lower] + (values[Math.ceil(position)] - values[lower]) * (position - lower);
}

function outliers(rows: UsageRow[], field: keyof DataQualityResponse['outlierCandidatesByField']): number {
  const values = rows.map((row) => row[field]).filter(finiteNumber).sort((a, b) => a - b);
  if (values.length < 4) return 0;
  const q1 = quantile(values, 0.25);
  const q3 = quantile(values, 0.75);
  const width = 3 * (q3 - q1);
  return values.filter((value) => value < q1 - width || value > q3 + width).length;
}

export function cleanUsage(input: unknown): CleanUsage {
  if (!Array.isArray(input)) throw new Error('Expected an array of service usage records');

  const quality: DataQualityResponse = {
    inputRows: input.length,
    retainedRows: 0,
    normalizedServiceLabels: 0,
    invalidRowsRemoved: 0,
    identicalDuplicatesRemoved: 0,
    conflictingGroups: 0,
    conflictingRowsExcluded: 0,
    missingLatencyValues: 0,
    invalidLatencyValues: 0,
    invalidCostValues: 0,
    negativeCostValues: 0,
    outlierCandidatesByField: { requests: 0, errors: 0, p95Ms: 0, costUsd: 0 },
    missingServiceDays: [],
  };
  const candidates: UsageRow[] = [];
  const serviceDays = new Map<string, Map<string, UsageRow[]>>();
  const dates = new Set<string>();

  for (const value of input as unknown[]) {
    if (!isRecord(value) || !isCalendarDate(value.date) || typeof value.service !== 'string' || !value.service.trim()) {
      quality.invalidRowsRemoved += 1;
      continue;
    }

    const { date, region, requests, errors, p95_ms, cost_usd } = value;
    const service = value.service.trim().toLowerCase();
    if (service !== value.service) quality.normalizedServiceLabels += 1;
    dates.add(date);
    if (!serviceDays.has(service)) serviceDays.set(service, new Map());
    const byDate = serviceDays.get(service)!;
    if (!byDate.has(date)) byDate.set(date, []);

    if (typeof region !== 'string' || !region.trim() || !count(requests) || !count(errors) || errors > requests) {
      quality.invalidRowsRemoved += 1;
      continue;
    }

    const p95Ms = finiteNumber(p95_ms) && p95_ms >= 0 ? p95_ms : null;
    if (p95_ms == null) quality.missingLatencyValues += 1;
    else if (p95Ms === null) quality.invalidLatencyValues += 1;
    const costUsd = finiteNumber(cost_usd) ? cost_usd : null;
    if (costUsd === null) quality.invalidCostValues += 1;
    else if (costUsd < 0) quality.negativeCostValues += 1;

    const row = { date, service, region, requests, errors, p95Ms, costUsd };
    byDate.get(date)!.push(row);
    candidates.push(row);
  }

  const sortedDates = [...dates].sort();
  const catalog = {
    firstDate: sortedDates[0] ?? null,
    asOf: sortedDates.at(-1) ?? null,
    services: [...serviceDays.keys()].sort(),
  };
  const rows: UsageRow[] = [];
  if (catalog.firstDate && catalog.asOf) {
    const first = dayNumber(catalog.firstDate);
    const last = dayNumber(catalog.asOf);
    for (const service of catalog.services) {
      const byDate = serviceDays.get(service)!;
      let nextDay = first;
      const addGap = (from: number, to: number, reason: MissingRange['reason']) => {
        quality.missingServiceDays.push({ service, from: formatDay(from), to: formatDay(to), days: to - from + 1, reason });
      };
      for (const date of [...byDate.keys()].sort()) {
        const day = dayNumber(date);
        if (day > nextDay) addGap(nextDay, day - 1, 'missingFromSource');
        nextDay = day + 1;

        const group = byDate.get(date)!;
        const distinct = new Map(group.map((row) => [JSON.stringify(row), row]));
        quality.identicalDuplicatesRemoved += group.length - distinct.size;
        if (distinct.size > 1) {
          quality.conflictingGroups += 1;
          quality.conflictingRowsExcluded += distinct.size;
          addGap(day, day, 'conflictingRows');
        } else if (distinct.size === 1) {
          rows.push(...distinct.values());
        } else {
          addGap(day, day, 'invalidRow');
        }
      }
      if (nextDay <= last) addGap(nextDay, last, 'missingFromSource');
    }
  }

  quality.retainedRows = rows.length;
  for (const field of ['requests', 'errors', 'p95Ms', 'costUsd'] as const) {
    quality.outlierCandidatesByField[field] = outliers(candidates, field);
  }
  return { rows: rows.sort(compareRows), catalog, quality };
}
