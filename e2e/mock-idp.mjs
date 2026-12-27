// A minimal OIDC provider for the e2e tests. PUT /user sets who "signs in" next; /authorize approves at once.
import { createServer } from 'node:http';
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto';

const port = Number(process.env.IDP_PORT);
const issuer = `http://localhost:${port}`;
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' };
const b64 = (v) => Buffer.from(JSON.stringify(v)).toString('base64url');
const jwt = (claims) => {
  const body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
  return `${body}.${sign('sha256', Buffer.from(body), privateKey).toString('base64url')}`;
};

let user = null;
const codes = new Map();
const tokens = new Map();

createServer(async (req, res) => {
  const url = new URL(req.url, issuer);
  const json = (value, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value));
  const body = Buffer.concat(await req.toArray()).toString();

  switch (url.pathname) {
    case '/.well-known/openid-configuration':
      return json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${issuer}/token`,
        userinfo_endpoint: `${issuer}/userinfo`,
        jwks_uri: `${issuer}/jwks`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
      });
    case '/jwks':
      return json({ keys: [jwk] });
    case '/user':
      user = JSON.parse(body);
      return json({ ok: true });
    case '/authorize': {
      const q = url.searchParams;
      const code = randomUUID();
      codes.set(code, { user, nonce: q.get('nonce'), challenge: q.get('code_challenge'), aud: q.get('client_id'), scope: q.get('scope').split(' ') });
      const back = new URL(q.get('redirect_uri'));
      back.searchParams.set('code', code);
      back.searchParams.set('state', q.get('state'));
      return res.writeHead(302, { location: back.href }).end();
    }
    case '/token': {
      const form = new URLSearchParams(body);
      const grant = codes.get(form.get('code'));
      codes.delete(form.get('code'));
      const challenge = createHash('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
      if (!grant || challenge !== grant.challenge) return json({ error: 'invalid_grant' }, 400);
      const access = randomUUID();
      tokens.set(access, grant);
      const now = Math.floor(Date.now() / 1000);
      const id_token = jwt({ iss: issuer, sub: grant.user.sub, aud: grant.aud, nonce: grant.nonce, iat: now, exp: now + 300 });
      return json({ access_token: access, token_type: 'Bearer', expires_in: 300, id_token });
    }
    case '/userinfo': {
      // Like VoidAuth: details only here, and groups only when the scope was requested.
      const grant = tokens.get(req.headers.authorization?.split(' ')[1]);
      if (!grant) return json({ error: 'invalid_token' }, 401);
      const { groups, ...claims } = grant.user;
      return json(grant.scope.includes('groups') ? { ...claims, groups } : claims);
    }
    default:
      return json({ error: 'not_found' }, 404);
  }
}).listen(port);
