import { Injectable, type OnModuleInit } from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { cleanUsage, type CleanUsage } from './clean.js';

@Injectable()
export class UsageRepository implements OnModuleInit {
  private snapshot!: CleanUsage;

  async onModuleInit(): Promise<void> {
    const file = fileURLToPath(new URL('../../../data/service-usage.json', import.meta.url));
    try {
      const text = await readFile(file, 'utf8');
      const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
      this.snapshot = cleanUsage(data);
    } catch (error) {
      throw new Error(`Could not load usage data from ${file}`, { cause: error });
    }
  }

  get data(): CleanUsage {
    return this.snapshot;
  }
}
