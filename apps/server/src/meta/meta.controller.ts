import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import type { MetaInfo } from '@homeclip/shared';
import { Public } from '../common/http.js';
import { type AppConfig, CONFIG } from '../config/config.js';
import { DATABASE, type Database } from '../db/database.js';
import { APP_VERSION } from '../version.js';

@Controller()
export class MetaController {
  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    @Inject(DATABASE) private readonly database: Database,
  ) {}

  /** Public instance info the web app needs before sign-in. */
  @Get('meta')
  @Public()
  meta(): MetaInfo {
    return {
      serviceName: this.config.serviceName,
      version: APP_VERSION,
      passwordLogin: this.config.passwordLogin,
      oidc: { enabled: !!this.config.oidc, label: this.config.oidc?.buttonLabel ?? 'SSO' },
    };
  }

  @Get('health')
  @Public()
  async health() {
    try {
      await this.database.ping();
    } catch {
      throw new ServiceUnavailableException({ status: 'error', database: 'unreachable' });
    }
    return { status: 'ok', version: APP_VERSION };
  }
}
