import { dayNumber, formatDay } from './dates.js';
import type { AttentionReport, DateRange, ServiceSummary, TrendPoint, UsageRow, UsageSummary } from './dto/responses.js';

export function rowsInRange(rows: readonly UsageRow[], range: DateRange): UsageRow[] {
  return rows.filter((row) => row.date >= range.from && row.date <= range.to);
}

function requestTotals(rows: readonly UsageRow[]): { requests: number; errors: number } {
  let requests = 0;
  let errors = 0;
  for (const row of rows) {
    requests += row.requests;
    errors += row.errors;
  }
  return { requests, errors };
}

export function errorRate(rows: readonly UsageRow[]): number | null {
  const { requests, errors } = requestTotals(rows);
  return requests > 0 ? errors / requests : null;
}

function dailyLatency(rows: readonly UsageRow[]): { median: number | null; samples: number } {
  const values = rows.map((row) => row.p95Ms).filter((value) => value !== null).sort((a, b) => a - b);
  const samples = values.length;
  if (samples === 0) return { median: null, samples };
  const middle = Math.floor(samples / 2);
  const median = samples % 2 ? values[middle] : values[middle - 1] / 2 + values[middle] / 2;
  return { median, samples };
}

export function previousRange(current: DateRange): DateRange | null {
  const from = dayNumber(current.from);
  const length = dayNumber(current.to) - from + 1;
  if (from - length < dayNumber('0000-01-01')) return null;
  return { from: formatDay(from - length), to: formatDay(from - 1) };
}

function rangeDays(range: DateRange | null): number {
  return range ? dayNumber(range.to) - dayNumber(range.from) + 1 : 0;
}

export function summarize(rows: readonly UsageRow[], services: readonly string[], current: DateRange | null): UsageSummary {
  const previous = current ? previousRange(current) : null;
  const recent = current ? rowsInRange(rows, current) : [];
  const earlier = previous ? rowsInRange(rows, previous) : [];
  const currentRate = errorRate(recent);
  const previousRate = errorRate(earlier);
  const expectedDays = rangeDays(current);
  const summaries: ServiceSummary[] = [];
  let highestService: string | null = null;
  let highestLatency = dailyLatency([]);

  for (const service of services) {
    const observations = recent.filter((row) => row.service === service);
    const latency = dailyLatency(observations);
    const observedDays = observations.length;
    summaries.push({
      service,
      errorRate: errorRate(observations),
      medianDailyP95Ms: latency.median,
      observedDays,
      expectedDays,
      status: observedDays === 0 ? 'missing' : observedDays === expectedDays ? 'complete' : 'partial',
    });
    if (latency.median !== null && (highestLatency.median === null || latency.median > highestLatency.median)) {
      highestService = service;
      highestLatency = latency;
    }
  }

  const priorLatency = dailyLatency(earlier.filter((row) => row.service === highestService));
  return {
    current: current && { ...current, observedServiceDays: recent.length, expectedServiceDays: expectedDays * services.length },
    previous: previous && { ...previous, observedServiceDays: earlier.length, expectedServiceDays: rangeDays(previous) * services.length },
    errorRate: {
      current: currentRate,
      previous: previousRate,
      changePp: currentRate === null || previousRate === null ? null : (currentRate - previousRate) * 100,
    },
    highestMedianDailyP95: {
      service: highestService,
      currentMs: highestLatency.median,
      previousMs: priorLatency.median,
      changeMs: highestLatency.median === null || priorLatency.median === null ? null : highestLatency.median - priorLatency.median,
      currentSamples: highestLatency.samples,
      previousSamples: priorLatency.samples,
    },
    services: summaries,
  };
}

export function findAttention(rows: readonly UsageRow[], services: readonly string[], latestWeek: DateRange | null): AttentionReport | null {
  if (!latestWeek || rangeDays(latestWeek) !== 7) return null;
  const previous = previousRange(latestWeek);
  if (!previous) return null;

  const recent = rowsInRange(rows, latestWeek);
  const earlier = rowsInRange(rows, previous);
  const flagged: AttentionReport['services'] = [];
  for (const service of services) {
    const currentRows = recent.filter((row) => row.service === service);
    const previousRows = earlier.filter((row) => row.service === service);
    if (currentRows.length < 5 || previousRows.length < 5) continue;
    const current = requestTotals(currentRows);
    const prior = requestTotals(previousRows);
    if (current.requests < 10_000 || prior.requests < 10_000) continue;

    const currentRate = current.errors / current.requests;
    const previousRate = prior.errors / prior.requests;
    // Allow floating-point rounding at the inclusive thresholds.
    if (currentRate - previousRate + Number.EPSILON < 0.005 || currentRate + Number.EPSILON < 1.5 * previousRate) continue;
    flagged.push({ service, currentRate, previousRate, currentDays: currentRows.length, previousDays: previousRows.length });
  }
  flagged.sort((a, b) => (b.currentRate - b.previousRate) - (a.currentRate - a.previousRate) || a.service.localeCompare(b.service));
  return { current: latestWeek, previous, services: flagged };
}

export function dailyTrend(rows: readonly UsageRow[], range: DateRange, serviceCount: number): TrendPoint[] {
  const byDay = new Map<number, UsageRow[]>();
  for (const row of rows) {
    const day = dayNumber(row.date);
    if (!byDay.has(day)) byDay.set(day, []);
    byDay.get(day)!.push(row);
  }
  const points: TrendPoint[] = [];
  const addPoint = (day: number, observations: readonly UsageRow[]) => {
    points.push({
      date: formatDay(day),
      errorRate: errorRate(observations),
      observedServiceDays: observations.length,
      expectedServiceDays: serviceCount,
    });
  };
  let nextDay = dayNumber(range.from);
  for (const day of [...byDay.keys()].sort((a, b) => a - b)) {
    // One null point breaks the line for the entire gap, even for a long date range.
    if (day > nextDay) addPoint(nextDay, []);
    addPoint(day, byDay.get(day)!);
    nextDay = day + 1;
  }
  const lastDay = dayNumber(range.to);
  if (nextDay <= lastDay) {
    addPoint(nextDay, []);
    if (lastDay > nextDay) addPoint(lastDay, []);
  }
  return points;
}
