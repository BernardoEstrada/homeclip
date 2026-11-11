import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { CSRF_HEADER } from '@homeclip/shared';
import type { Request } from 'express';
import { ADMIN_ONLY, ALLOW_PENDING_PASSWORD, IS_PUBLIC } from '../common/http.js';
import { type AppConfig, CONFIG } from '../config/config.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Global guard for /api routes:
 * - signed-in unless @Public()
 * - admins only for @AdminOnly()
 * - CSRF: writes need the x-homeclip-request header and a same-origin Origin
 * - users with a temporary password can only change it
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  canActivate(ctx: ExecutionContext): boolean {
    const targets = [ctx.getHandler(), ctx.getClass()];
    const meta = <T>(key: string) => this.reflector.getAllAndOverride<T>(key, targets);
    const req = ctx.switchToHttp().getRequest<Request>();
    const auth = req.identity;

    if (!SAFE_METHODS.has(req.method)) this.checkCsrf(req);

    if (!auth) {
      if (meta<boolean>(IS_PUBLIC)) return true;
      throw new UnauthorizedException('Sign in required.');
    }
    if (meta<boolean>(ADMIN_ONLY) && !auth.user.isAdmin) throw new ForbiddenException('Admins only.');
    if (auth.user.mustChangePassword && !meta<boolean>(ALLOW_PENDING_PASSWORD)) {
      throw new ForbiddenException('password_change_required');
    }
    return true;
  }

  private checkCsrf(req: Request) {
    if (req.get(CSRF_HEADER) !== '1') throw new ForbiddenException('Missing request header.');
    const origin = req.get('origin');
    if (!origin) return;
    const host = req.get('host');
    // The custom header already forces a CORS preflight (never approved); the Origin check is a
    // second layer. Both schemes are accepted for the request's own host so a TLS-terminating
    // proxy without TRUST_PROXY doesn't break the UI.
    const allowed = new Set([this.config.publicOrigin, `http://${host}`, `https://${host}`]);
    if (!allowed.has(origin)) throw new ForbiddenException('Cross-origin request blocked.');
  }
}
