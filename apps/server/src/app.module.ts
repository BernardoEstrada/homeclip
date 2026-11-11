import { join } from 'node:path';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ServeStaticModule } from '@nestjs/serve-static';
import { SPA_ROUTE_PREFIXES } from '@homeclip/shared';
import { GrantsService } from './access/grants.service.js';
import {
  AdminBundlesController,
  AdminClipsController,
  AdminGroupsController,
  AdminSettingsController,
  AdminUsersController,
} from './admin/admin.controllers.js';
import { AuthController } from './auth/auth.controller.js';
import { AuthGuard } from './auth/auth.guard.js';
import { AuthService } from './auth/auth.service.js';
import { OidcService } from './auth/oidc.service.js';
import { BundlesService } from './bundles/bundles.service.js';
import { ClipsService } from './clips/clips.service.js';
import { loadConfig } from './config/config.js';
import { CoreModule } from './core.module.js';
import { GroupsService } from './groups/groups.service.js';
import { IconsController } from './icons/icons.controller.js';
import { IconsService } from './icons/icons.service.js';
import { MaintenanceService } from './maintenance.service.js';
import { MetaController } from './meta/meta.controller.js';
import { ProfilesController } from './profiles/profiles.controller.js';
import { ProfilesService } from './profiles/profiles.service.js';
import { SettingsService } from './settings/settings.service.js';
import { UsersService } from './users/users.service.js';

// Read once at module-definition time: ServeStaticModule needs the client path synchronously.
const clientDir = (() => {
  try {
    return loadConfig().clientDir;
  } catch {
    return join(process.cwd(), 'client');
  }
})();

/** `/` plus every SPA route prefix renders index.html. */
const spaRoutes = new RegExp(`^/(?:(?:${SPA_ROUTE_PREFIXES.join('|')})(?:/.*)?)?$`);

@Module({
  imports: [
    CoreModule,
    ServeStaticModule.forRoot({
      rootPath: clientDir,
      renderPath: spaRoutes,
      exclude: ['/api/{*path}'],
      serveStaticOptions: {
        index: false,
        fallthrough: true,
        setHeaders: (res: { setHeader(name: string, value: string): void }, path: string) => {
          if (path.includes('/_app/')) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          else if (path.endsWith('index.html')) res.setHeader('Cache-Control', 'no-cache');
        },
      },
    }),
  ],
  controllers: [
    AuthController,
    MetaController,
    IconsController,
    ProfilesController,
    AdminClipsController,
    AdminBundlesController,
    AdminUsersController,
    AdminGroupsController,
    AdminSettingsController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    AuthService,
    OidcService,
    UsersService,
    GroupsService,
    GrantsService,
    IconsService,
    ClipsService,
    BundlesService,
    SettingsService,
    ProfilesService,
    MaintenanceService,
  ],
})
export class AppModule {}
