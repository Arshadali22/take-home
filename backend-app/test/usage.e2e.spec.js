import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../dist/app.module.js';
import { configureApp } from '../dist/configure-app.js';
import { cleanUsage } from '../dist/usage/clean.js';
import { UsageRepository } from '../dist/usage/usage.repository.js';

let app;
beforeAll(async () => {
  const fixture = cleanUsage([
    { date: '2026-10-09', service: 'search', region: 'east', requests: 100, errors: 1, p95_ms: 75, cost_usd: 1 },
    { date: '2026-10-16', service: 'search', region: 'east', requests: 100, errors: 4, p95_ms: 95, cost_usd: 1 },
  ]);
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(UsageRepository).useValue({ data: fixture }).compile();
  app = module.createNestApplication();
  configureApp(app);
  await app.init();
});

afterAll(async () => {
  await app?.close();
});

test('GET /api/summary returns the expected shape and handles invalid filters', async () => {
  const http = request(app.getHttpServer());
  const response = await http.get('/api/summary').expect(200);
  expect(response.body).toMatchObject({
    current: { from: '2026-10-10', to: '2026-10-16', observedServiceDays: 1, expectedServiceDays: 7 },
    previous: { from: '2026-10-03', to: '2026-10-09', observedServiceDays: 1, expectedServiceDays: 7 },
    highestMedianDailyP95: { service: 'search', currentMs: 95, previousMs: 75, changeMs: 20 },
    errorRate: { current: 0.04, previous: 0.01, changePp: 3 },
    services: [{ service: 'search', status: 'partial' }],
    attention: { services: [] },
  });
  const badDate = await http.get('/api/summary?from=2026-02-30').expect(400);
  expect(badDate.body.message).toContain('from must be a valid calendar date');
  const reversed = await http.get('/api/summary?from=2026-10-16&to=2026-10-15').expect(400);
  expect(reversed.body.message).toBe('from must be on or before to');
  const unknown = await http.get('/api/summary?service=unknown').expect(404);
  expect(unknown.body.message).toBe('Unknown service: unknown');
  const dated = await http.get('/api/summary?service=search&from=2026-10-16&to=2026-10-16').expect(200);
  expect(dated.body.current).toMatchObject({ from: '2026-10-16', to: '2026-10-16', expectedServiceDays: 1 });
  expect(dated.body.attention).toEqual(response.body.attention);
});
