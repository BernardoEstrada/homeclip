import { ForbiddenException, Inject, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import * as client from 'openid-client';
import { Signer } from '../common/crypto.js';
import type { UserRow } from '../common/http.js';
import { type AppConfig, CONFIG } from '../config/config.js';
import { type OidcIdentity, UsersService } from '../users/users.service.js';

export const OIDC_COOKIE = 'homeclip_oidc';
const FLOW_TTL_MS = 10 * 60_000;

interface FlowState extends Record<string, unknown> {
  verifier: string;
  state: string;
  nonce: string;
  next: string;
}

/** OIDC sign-in. Everyone the provider lets through gets an account (SPEC §2.2). */
@Injectable()
export class OidcService {
  private readonly logger = new Logger(OidcService.name);
  private configPromise: Promise<client.Configuration> | null = null;

  constructor(
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly signer: Signer,
    private readonly users: UsersService,
  ) {}

  get enabled(): boolean {
    return !!this.config.oidc;
  }

  private get redirectUri(): string {
    return `${this.config.publicUrl}/api/auth/oidc/callback`;
  }

  private discover(): Promise<client.Configuration> {
    const oidc = this.config.oidc;
    if (!oidc) throw new ServiceUnavailableException('OIDC is not configured.');
    if (!this.configPromise) {
      const issuer = new URL(oidc.issuer);
      const options = issuer.protocol === 'http:' ? { execute: [client.allowInsecureRequests] } : undefined;
      this.configPromise = client
        .discovery(issuer, oidc.clientId, oidc.clientSecret ?? undefined, oidc.clientSecret ? undefined : client.None(), options)
        .catch((err: Error) => {
          this.configPromise = null;
          this.logger.error(`OIDC discovery failed: ${err.message}`);
          throw new ServiceUnavailableException('The sign-in provider is unreachable.');
        });
    }
    return this.configPromise;
  }

  async start(next: string): Promise<{ url: string; cookie: string }> {
    const cfg = await this.discover();
    const flow: FlowState = {
      verifier: client.randomPKCECodeVerifier(),
      state: client.randomState(),
      nonce: client.randomNonce(),
      next: safeNext(next),
    };
    const url = client.buildAuthorizationUrl(cfg, {
      redirect_uri: this.redirectUri,
      scope: this.config.oidc!.scopes,
      code_challenge: await client.calculatePKCECodeChallenge(flow.verifier),
      code_challenge_method: 'S256',
      state: flow.state,
      nonce: flow.nonce,
    });
    return { url: url.href, cookie: this.signer.sign('oidc-flow', flow, FLOW_TTL_MS) };
  }

  async finish(callbackPathAndQuery: string, cookie: string | undefined): Promise<{ user: UserRow; next: string }> {
    const flow = this.signer.verify<FlowState>('oidc-flow', cookie);
    if (!flow) throw new ForbiddenException('Sign-in expired. Please try again.');
    const cfg = await this.discover();
    const currentUrl = new URL(callbackPathAndQuery, this.config.publicUrl);
    const tokens = await client.authorizationCodeGrant(cfg, currentUrl, {
      pkceCodeVerifier: flow.verifier,
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      idTokenExpected: true,
    });
    const idClaims = tokens.claims();
    if (!idClaims) throw new ForbiddenException('The provider did not return an ID token.');
    let claims: Record<string, unknown> = { ...idClaims };
    if (cfg.serverMetadata().userinfo_endpoint) {
      try {
        const info = await client.fetchUserInfo(cfg, tokens.access_token, idClaims.sub);
        claims = { ...info, ...claims };
      } catch (err) {
        // Many providers only send email and groups here. Going on without them could create a
        // duplicate account for someone who already has one.
        this.logger.error(`OIDC userinfo failed: ${(err as Error).message}`);
        throw new ServiceUnavailableException("Couldn't read your details from the sign-in provider. Please try again.");
      }
    }
    const user = await this.users.signInWithOidc(toIdentity(this.config.oidc!.issuer, idClaims.sub, claims));
    return { user, next: flow.next };
  }
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

export function toIdentity(issuer: string, subject: string, claims: Record<string, unknown>): OidcIdentity {
  const { groups } = claims;
  return {
    issuer,
    subject,
    email: text(claims.email)?.toLowerCase() ?? null,
    emailVerified: claims.email_verified === true || claims.email_verified === 'true',
    username: text(claims.preferred_username),
    displayName: text(claims.name),
    groups: Array.isArray(groups) ? groups.filter((g): g is string => typeof g === 'string') : typeof groups === 'string' ? [groups] : null,
  };
}

/** Only same-site relative paths are allowed as post-login destinations. */
export function safeNext(next: string | undefined): string {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return '/';
  return next;
}
