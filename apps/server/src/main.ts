import 'reflect-metadata';
import { type LogLevel, Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import { AppModule } from './app.module.js';
import { AuthService } from './auth/auth.service.js';
import { assertWritableDir } from './common/data-dir.js';
import { type AppConfig, CONFIG, loadConfig } from './config/config.js';
import { APP_VERSION } from './version.js';

const LEVELS: LogLevel[] = ['error', 'warn', 'log', 'debug', 'verbose'];

async function bootstrap() {
  // Before Nest starts: icons (and SQLite) live in DATA_DIR, so a read-only mount must fail clearly.
  assertWritableDir(loadConfig().dataDir);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { bufferLogs: true });
  const config = app.get<AppConfig>(CONFIG);
  app.useLogger(LEVELS.slice(0, LEVELS.indexOf(config.logLevel) + 1));
  app.set('trust proxy', config.trustProxy);
  app.disable('x-powered-by');
  app.enableShutdownHooks();
  app.useBodyParser('json', { limit: '1mb' });
  app.setGlobalPrefix('api');

  // Order matters: these run before Nest's router and before ServeStaticModule.
  const auth = app.get(AuthService);
  app.use(compression());
  app.use(cookieParser());
  app.use(securityHeaders);
  app.use((req: Request, _res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) return next();
    auth
      .resolve(req)
      .then((ctx) => {
        req.identity = ctx;
        next();
      })
      .catch(next);
  });

  await app.listen(config.port, config.host);
  const logger = new Logger('Homeclip');
  logger.log(`${config.serviceName} ${APP_VERSION} listening on ${config.host}:${config.port}`);
  logger.log(`Public URL: ${config.publicUrl} · database: ${config.database.dialect}`);
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

function securityHeaders(req: Request, res: Response, next: NextFunction) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Content-Security-Policy', CSP);
  if (req.path.startsWith('/api/')) res.setHeader('Cache-Control', 'no-store');
  next();
}

bootstrap().catch((err: unknown) => {
  console.error(err instanceof Error ? `Homeclip could not start:\n${err.message}` : err);
  process.exit(1);
});
