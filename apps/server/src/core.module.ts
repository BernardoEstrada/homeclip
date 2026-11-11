import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import { Signer } from './common/crypto.js';
import { type AppConfig, CONFIG, loadConfig } from './config/config.js';
import { DATABASE, type Database, openDatabase } from './db/database.js';

/** Infrastructure shared by every feature: config, database, token signer. */
@Global()
@Module({
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    {
      provide: DATABASE,
      inject: [CONFIG],
      useFactory: (config: AppConfig) => openDatabase(config.database, config.migrateOnStart),
    },
    { provide: Signer, inject: [CONFIG], useFactory: (config: AppConfig) => new Signer(config.sessionSecret) },
  ],
  exports: [CONFIG, DATABASE, Signer],
})
export class CoreModule implements OnApplicationShutdown {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async onApplicationShutdown() {
    await this.database.close();
  }
}
