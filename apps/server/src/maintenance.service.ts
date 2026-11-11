import { Injectable, Logger, type OnApplicationBootstrap, type OnApplicationShutdown } from '@nestjs/common';
import { AuthService } from './auth/auth.service.js';
import { IconsService } from './icons/icons.service.js';

const HOUR = 3_600_000;

/** Hourly housekeeping: expired sessions and unused icons. */
@Injectable()
export class MaintenanceService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(MaintenanceService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly auth: AuthService,
    private readonly icons: IconsService,
  ) {}

  onApplicationBootstrap() {
    this.timer = setInterval(() => void this.run(), HOUR);
    this.timer.unref();
  }

  onApplicationShutdown() {
    clearInterval(this.timer);
  }

  async run() {
    try {
      await this.auth.purgeExpired();
      await this.icons.collectGarbage();
    } catch (err) {
      this.logger.error(`Housekeeping failed: ${(err as Error).message}`);
    }
  }
}
