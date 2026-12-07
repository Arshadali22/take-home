import { Module } from '@nestjs/common';
import { ServeStaticModule } from '@nestjs/serve-static';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageModule } from './usage/usage.module.js';

const require = createRequire(import.meta.url);
const bootstrapCss = require.resolve('bootstrap/dist/css/bootstrap.min.css');

@Module({
  imports: [
    UsageModule,
    ServeStaticModule.forRoot(
      {
        rootPath: fileURLToPath(new URL('../../web-app/dist/browser', import.meta.url)),
        renderPath: '/',
        useGlobalPrefix: false,
      },
      {
        rootPath: dirname(dirname(bootstrapCss)),
        serveRoot: '/vendor/bootstrap',
        renderPath: '/',
        useGlobalPrefix: false,
        serveStaticOptions: { index: false },
      },
    ),
  ],
})
export class AppModule {}
