export interface UsageRow {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95Ms: number | null;
  costUsd: number | null;
}

export interface ServicesResponse {
  asOf: string | null;
  firstDate: string | null;
  services: string[];
}

export interface DateRange {
  from: string;
  to: string;
}

export interface Coverage {
  observedServiceDays: number;
  expectedServiceDays: number;
}

export interface TrendPoint extends Coverage {
  date: string;
  errorRate: number | null;
}

export interface UsageResponse {
  rows: UsageRow[];
  trend: TrendPoint[];
}

export interface ServiceSummary {
  service: string;
  errorRate: number | null;
  medianDailyP95Ms: number | null;
  observedDays: number;
  expectedDays: number;
  status: 'complete' | 'partial' | 'missing';
}

export interface AttentionReport {
  current: DateRange;
  previous: DateRange;
  services: {
    service: string;
    currentRate: number;
    previousRate: number;
    currentDays: number;
    previousDays: number;
  }[];
}

export interface UsageSummary {
  current: (DateRange & Coverage) | null;
  previous: (DateRange & Coverage) | null;
  errorRate: {
    current: number | null;
    previous: number | null;
    changePp: number | null;
  };
  highestMedianDailyP95: {
    service: string | null;
    currentMs: number | null;
    previousMs: number | null;
    changeMs: number | null;
    currentSamples: number;
    previousSamples: number;
  };
  services: ServiceSummary[];
}

export interface SummaryResponse extends UsageSummary {
  attention: AttentionReport | null;
}

export interface MissingRange extends DateRange {
  service: string;
  days: number;
  reason: 'conflictingRows' | 'missingFromSource' | 'invalidRow';
}

export interface DataQualityResponse {
  inputRows: number;
  retainedRows: number;
  normalizedServiceLabels: number;
  invalidRowsRemoved: number;
  identicalDuplicatesRemoved: number;
  conflictingGroups: number;
  conflictingRowsExcluded: number;
  missingLatencyValues: number;
  invalidLatencyValues: number;
  invalidCostValues: number;
  negativeCostValues: number;
  outlierCandidatesByField: Record<'requests' | 'errors' | 'p95Ms' | 'costUsd', number>;
  missingServiceDays: MissingRange[];
}
