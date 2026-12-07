import { Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { BehaviorSubject, switchMap } from 'rxjs';
import type { Coverage, ServiceSummary } from '../../backend-app/src/usage/dto/responses';
import { LoadMessage } from './load-message';
import { changeBadge, dateSpan, formatDate, formatLatency, formatNumber, formatPercent } from './presentation';
import { TrendChart } from './trend-chart';
import { type LoadState, UsageApi, type UsageFilters } from './usage-api';

const columns = [
  { key: 'service', label: 'Service' },
  { key: 'errorRate', label: 'Error rate' },
  { key: 'medianDailyP95Ms', label: 'Median daily p95', secondary: true },
  { key: 'observedDays', label: 'Days', secondary: true },
  { key: 'status', label: 'Coverage' },
] as const;
type SortKey = typeof columns[number]['key'];

function readFilters(): UsageFilters {
  const query = new URL(location.href).searchParams;
  return { service: query.get('service')?.trim().toLowerCase() ?? '', from: query.get('from') ?? '', to: query.get('to') ?? '' };
}

function readSearch(): string {
  return new URL(location.href).searchParams.get('q') ?? '';
}

function readyData<T>(state: LoadState<T>): T | null {
  return state.kind === 'ready' ? state.data : null;
}

@Component({
  selector: 'app-dashboard',
  imports: [LoadMessage, TrendChart],
  templateUrl: './dashboard.html',
  host: { '(window:popstate)': 'restoreFilters()' },
})
export class Dashboard {
  private readonly api = inject(UsageApi);
  private readonly filterChanges = new BehaviorSubject(readFilters());
  private readonly sort = signal<{ key: SortKey; direction: 1 | -1 }>({ key: 'errorRate', direction: -1 });

  readonly filters = toSignal(this.filterChanges, { requireSync: true });
  readonly service = computed(() => this.filters().service);
  readonly search = signal(readSearch());
  readonly dateError = signal('');
  readonly catalogState = toSignal(this.api.services(), { requireSync: true });
  readonly qualityState = toSignal(this.api.quality(), { requireSync: true });
  readonly summaryState = toSignal(this.filterChanges.pipe(switchMap((filters) => this.api.summary(filters))), { requireSync: true });
  readonly trendState = toSignal(this.filterChanges.pipe(switchMap((filters) => this.api.usage(filters))), { requireSync: true });

  readonly catalog = computed(() => readyData(this.catalogState()));
  readonly unknownService = computed(() => {
    const catalog = this.catalog();
    const service = this.service();
    return !!catalog && !!service && !catalog.services.includes(service);
  });
  readonly quality = computed(() => readyData(this.qualityState()));
  readonly attention = computed(() => readyData(this.summaryState())?.attention);
  readonly summary = computed(() => {
    const data = readyData(this.summaryState());
    return data?.current?.observedServiceDays ? data : null;
  });
  readonly trend = computed(() => {
    const trend = readyData(this.trendState())?.trend;
    return trend?.some((point) => point.errorRate !== null) ? trend : null;
  });
  readonly partialDates = computed(() => this.trend()?.filter((point) =>
    point.observedServiceDays > 0 && point.observedServiceDays < point.expectedServiceDays,
  ).map((point) => formatDate(point.date)).join(', '));
  readonly errorBadge = computed(() => changeBadge(this.summary()?.errorRate.changePp ?? null, 'pp'));
  readonly latencyBadge = computed(() => changeBadge(this.summary()?.highestMedianDailyP95.changeMs ?? null, 'ms'));
  readonly services = computed(() => {
    const { key, direction } = this.sort();
    const search = this.search().trim().toLowerCase();
    return (this.summary()?.services ?? []).filter((row) => row.service.includes(search)).sort((a, b) => {
      const left = a[key];
      const right = b[key];
      if (left === right) return a.service.localeCompare(b.service);
      if (left === null) return 1;
      if (right === null) return -1;
      if (typeof left === 'string' && typeof right === 'string') return direction * left.localeCompare(right);
      return direction * (Number(left) - Number(right));
    });
  });

  readonly qualityCounts = computed(() => {
    const quality = this.quality();
    if (!quality) return [];
    return [
      { label: 'Service labels normalized', value: quality.normalizedServiceLabels },
      { label: 'Identical copies removed', value: quality.identicalDuplicatesRemoved },
      { label: 'Conflicting rows excluded', value: quality.conflictingRowsExcluded },
      { label: 'Invalid rows removed', value: quality.invalidRowsRemoved },
      { label: 'Missing or invalid latency values', value: quality.missingLatencyValues + quality.invalidLatencyValues },
      { label: 'Negative costs retained', value: quality.negativeCostValues },
      { label: 'Invalid cost values', value: quality.invalidCostValues },
      { label: 'Outlier candidates flagged', value: Object.values(quality.outlierCandidatesByField).reduce((total, count) => total + count, 0) },
      { label: 'Missing service-days', value: quality.missingServiceDays.reduce((total, gap) => total + gap.days, 0) },
    ];
  });

  readonly columns = columns;
  readonly dateSpan = dateSpan;
  readonly formatNumber = formatNumber;
  readonly formatPercent = formatPercent;
  readonly formatLatency = formatLatency;
  readonly statuses: Record<ServiceSummary['status'], { label: string; color: string }> = {
    complete: { label: 'Complete', color: 'text-bg-success' },
    partial: { label: 'Partial', color: 'text-bg-warning' },
    missing: { label: 'Missing', color: 'text-bg-secondary' },
  };
  readonly gapReasons = { conflictingRows: 'conflicting duplicate', missingFromSource: 'absent in source', invalidRow: 'invalid source row' };

  coverage(period: Coverage | null): string {
    return period ? `${period.observedServiceDays}/${period.expectedServiceDays}` : '—';
  }

  changeService(event: Event): void {
    this.applyFilters({ ...this.filters(), service: (event.target as HTMLSelectElement).value });
  }

  serviceLink(service: string): string {
    return this.filterUrl({ ...this.filters(), service }).href;
  }

  followService(event: MouseEvent, service: string): void {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    this.applyFilters({ ...this.filters(), service });
  }

  applyDates(event: Event, from: string, to: string): void {
    event.preventDefault();
    if (from && to && from > to) {
      this.dateError.set('Start date must be on or before end date.');
      return;
    }
    this.dateError.set('');
    this.applyFilters({ ...this.filters(), from, to });
  }

  clearDates(from: HTMLInputElement, to: HTMLInputElement): void {
    from.value = '';
    to.value = '';
    this.dateError.set('');
    this.applyFilters({ ...this.filters(), from: '', to: '' });
  }

  updateSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    history.replaceState(null, '', this.filterUrl(this.filters()));
  }

  restoreFilters(): void {
    this.dateError.set('');
    this.search.set(readSearch());
    const next = readFilters();
    if (this.scopeChanged(next)) this.filterChanges.next(next);
  }

  private filterUrl(filters: UsageFilters): URL {
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({ ...filters, q: this.search() })) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    return url;
  }

  private applyFilters(next: UsageFilters): void {
    if (!this.scopeChanged(next)) return;
    history.pushState(null, '', this.filterUrl(next));
    this.filterChanges.next(next);
  }

  private scopeChanged(next: UsageFilters): boolean {
    const current = this.filters();
    return next.service !== current.service || next.from !== current.from || next.to !== current.to;
  }

  changeSort(key: SortKey): void {
    const current = this.sort();
    this.sort.set({ key, direction: current.key === key && current.direction === 1 ? -1 : 1 });
  }

  sortDirection(key: SortKey): 'ascending' | 'descending' | null {
    const { key: current, direction } = this.sort();
    return key === current ? (direction === 1 ? 'ascending' : 'descending') : null;
  }
}
