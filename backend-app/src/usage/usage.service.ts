import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { dayNumber, formatDay } from './dates.js';
import type { DateRange, SummaryResponse, UsageResponse } from './dto/responses.js';
import type { UsageQueryDto } from './dto/usage-query.dto.js';
import { dailyTrend, findAttention, rowsInRange, summarize } from './metrics.js';
import { UsageRepository } from './usage.repository.js';

@Injectable()
export class UsageService {
  constructor(private readonly repository: UsageRepository) {}

  getServices() {
    return this.repository.data.catalog;
  }

  getDataQuality() {
    return this.repository.data.quality;
  }

  getUsage(query: UsageQueryDto): UsageResponse {
    const { rows, services } = this.scope(query);
    const range = this.range(query, false);
    const selected = range ? rowsInRange(rows, range) : [];
    return {
      rows: selected,
      trend: range && selected.length ? dailyTrend(selected, range, services.length) : [],
    };
  }

  getSummary(query: UsageQueryDto): SummaryResponse {
    const { rows, services } = this.scope(query);
    const snapshot = this.repository.data;
    return {
      ...summarize(rows, services, this.range(query, true)),
      attention: findAttention(snapshot.rows, snapshot.catalog.services, this.range({}, true)),
    };
  }

  private scope(query: UsageQueryDto) {
    const { rows, catalog } = this.repository.data;
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from must be on or before to');
    }
    if (!query.service) return { rows, services: catalog.services };
    if (!catalog.services.includes(query.service)) throw new NotFoundException(`Unknown service: ${query.service}`);
    const service = query.service;
    return { rows: rows.filter((row) => row.service === service), services: [service] };
  }

  private range(query: UsageQueryDto, summary: boolean): DateRange | null {
    const { firstDate, asOf } = this.repository.data.catalog;
    const to = query.to ?? (query.from && (!asOf || query.from > asOf) ? query.from : asOf);
    if (!to) return null;
    const defaultFrom = summary && !query.to
      ? formatDay(Math.max(dayNumber('0000-01-01'), dayNumber(to) - 6))
      : firstDate;
    const from = query.from ?? defaultFrom;
    if (!from || from > to) return null;
    return { from, to };
  }
}
