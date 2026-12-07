import { Controller, Get, Query } from '@nestjs/common';
import type { DataQualityResponse, ServicesResponse, SummaryResponse, UsageResponse } from './dto/responses.js';
import { UsageQueryDto } from './dto/usage-query.dto.js';
import { UsageService } from './usage.service.js';

@Controller()
export class UsageController {
  constructor(private readonly service: UsageService) {}

  @Get('services')
  getServices(): ServicesResponse {
    return this.service.getServices();
  }

  @Get('usage')
  getUsage(@Query() query: UsageQueryDto): UsageResponse {
    return this.service.getUsage(query);
  }

  @Get('summary')
  getSummary(@Query() query: UsageQueryDto): SummaryResponse {
    return this.service.getSummary(query);
  }

  @Get('data-quality')
  getDataQuality(): DataQualityResponse {
    return this.service.getDataQuality();
  }
}
