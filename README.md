# Homeclip

Put your self-hosted web apps on your family's iPhones and iPads as full-screen **web clips**, and keep them up to date.

You (the admin) manage clips, icons, bundles, users and groups. Each person signs in, picks bundles (for example *Media* or *Storage*), unticks anything they don't want, and taps **Install**. Homeclip downloads one configuration profile (`.mobileconfig`) that syncs their device to that selection:

- **Updates:** installing again replaces the previous Homeclip profile, so updated icons and URLs are applied.
- **Removals:** clips the person unticked are removed.
- **Notice:** when you change something, people see "Updates available" on their page.

It replaces an iOS Shortcut that filled a plist template and opened it as a `data:` URL.

One container, one process: NestJS serves the API (`/api`) and the React app. Data lives in SQLite (default) or Postgres.

## How it works

| Concept | What it is |
|---|---|
| **Clip** | Name, URL, icon, full-screen and removable flags. Becomes one `com.apple.webClip.managed` payload. |
| **Icon** | You upload a PNG and pick a background colour and padding, previewed in launcher shapes with the maskable safe zone (like [Progressier's maskable icon editor](https://progressier.com/maskable-icons-editor)). The server renders a 512×512 PNG. |
| **Bundle** | A named set of clips. *All* is built in and means every clip the person can see. |
| **Group** | A set of users, e.g. *family* or *kids*. |
| **Suggested app** | Optional App Store app on a clip (e.g. Streamyfin for Jellyfin). That clip then starts unticked and people get an App Store link. They can still tick it to add the web clip as well. |
| **Grant** | Makes a clip or bundle visible to a user or group. A person sees the union of their own grants and their groups' grants. Admins see everything. |

Visibility rules are in [docs/SPEC.md](docs/SPEC.md#5-permissions-visibility). In short:

- A bundle shows up for someone when they can see at least one clip in it.
- Clips they can't see are hidden entirely, even inside bundles they can see.

**Stable identifiers.** Each user's profile has a fixed identifier (`<prefix>.<username>`) and UUID, and each clip has a fixed payload UUID. Those are what let a re-install replace the previous profile instead of adding a second copy. The prefix is set in **Admin → Settings**. Changing it, or a clip's slug, makes the next install a new profile or a new clip, so people would need to remove the old one.

## Install on a device

1. Open Homeclip in **Safari** on the iPhone or iPad and sign in.
2. Pick bundles and untick clips, then tap **Install**.
3. If Safari asks, tap **Allow**. Then open **Settings → Profile Downloaded → Install**.

iOS only lets you install a profile served over **HTTPS** (put Homeclip behind your reverse proxy). Profiles aren't signed, so iOS shows them as "Not Signed". That's expected.

## Run it

```bash
mkdir -p homeclip/{data,secrets} && cd homeclip
sudo chown 1000:1000 data
openssl rand -base64 48 > secrets/session_secret
openssl rand -base64 18 > secrets/admin_password
curl -O https://raw.githubusercontent.com/bernardoestrada/homeclip/main/deploy/traefik/compose.yml
docker compose up -d
```

Ready-made compose files:

- [`deploy/sqlite`](deploy/sqlite/compose.yml): exposed on a port
- [`deploy/traefik`](deploy/traefik/compose.yml): behind Traefik with HTTPS
- [`deploy/postgres`](deploy/postgres/compose.yml): with a bundled Postgres

The image is `ghcr.io/bernardoestrada/homeclip` and it's private, so run `docker login ghcr.io` on the server first.

Sign in as `admin` with the password from `secrets/admin_password`, then:

1. Create clips.
2. Group them into bundles.
3. Create users and groups.
4. Grant bundles or clips to them.

### Configuration

Every variable is listed with its default in [`.env.example`](.env.example). Any variable can also be read from a file with `X__FILE=/run/secrets/x` (or `FILE__X`). Setting both `X` and `X__FILE` is an error. The important ones:

| Variable | Purpose |
|---|---|
| `PUBLIC_URL` | How people reach the app. Drives cookie security and the OIDC redirect. |
| `SESSION_SECRET` | Required, 32+ characters. |
| `DATABASE_URL` | Set to a `postgres://` URL to use Postgres instead of SQLite. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | First admin, created when there are no users. |
| `TRUST_PROXY` | `true` behind Traefik or Caddy, so login rate limits see real client IPs. |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | Single sign-on, e.g. VoidAuth. Redirect URI: `$PUBLIC_URL/api/auth/oidc/callback`. Everyone the provider lets in gets an account (see below). |
| `OIDC_SCOPES` | Default `openid profile email groups`. Drop `groups` if your provider rejects it. |

### Single sign-on

- **Accounts:** the first SSO sign-in creates an account without a password. To limit who gets in, restrict the app in your provider. New accounts see nothing until a clip or bundle is shared with them, and are never admins.
- **Existing users:** set the same email on the user in Homeclip and make sure it's **verified in the provider**. Otherwise they get a second, separate account.
- **Temporary passwords** don't get in the way: SSO sign-ins skip the "choose your password" step.
- **Groups:** OIDC groups are matched to Homeclip groups by slug, so `media-users` joins "Media Users". Memberships are updated at each sign-in: leaving the OIDC group removes them, and members an admin added by hand stay. Groups are not created automatically.

### Data folder permissions

The app runs as uid **1000**. If Docker creates `./data` for you, it's owned by root, and Homeclip refuses to start with `DATA_DIR "/data" is not writable by uid:gid 1000:1000` (older versions only showed SQLite's `ConnectionFailed(... 14)`). Fix it with `sudo chown 1000:1000 data`, or use a named volume.

### Behind a reverse proxy

- Set `PUBLIC_URL` to the https URL and `TRUST_PROXY=true` (or the proxy's CIDR).
- Cookies become `Secure` automatically when `PUBLIC_URL` is https.
- Only `/api/profiles/<signed-token>/…` is reachable without signing in. Its link expires after 10 minutes.

## Develop

Requires Node 24 and Corepack (`corepack enable`; uninstall any global Yarn 1). `@bernardoestrada/design-system` comes from GitHub Packages:

```bash
gh auth refresh -h github.com -s read:packages
export NODE_AUTH_TOKEN=$(gh auth token)
yarn install
cp .env.example .env      # set SESSION_SECRET, ADMIN_*; DATA_DIR=./data
yarn dev                  # API on :3000, web on http://localhost:5173 (proxies /api)
```

| Command | What |
|---|---|
| `yarn lint` · `yarn typecheck` | ESLint, TypeScript (all workspaces) |
| `yarn test` | Unit tests (shared rules + server against SQLite) |
| `TEST_DATABASE_URL=postgres://… yarn workspace @homeclip/server test` | Server tests against Postgres |
| `yarn build && yarn test:e2e` | Playwright against the production build |
| `yarn workspace @homeclip/server db:generate` | New migrations for both dialects after editing `schema.*.ts` |
| `docker build --secret id=npm_token,env=NODE_AUTH_TOKEN -t homeclip .` | Build the image (the token is never stored in a layer) |

Layout:

- `apps/server`: NestJS, Drizzle, migrations in `drizzle/{sqlite,pg}`
- `apps/web`: React, Vite, TanStack Query
- `packages/shared`: zod schemas, types, and the visibility and selection rules
- `e2e`: Playwright tests

## Releases

CI (`.github/workflows/ci.yml`) runs lint, typecheck, unit tests (SQLite and Postgres), the build and e2e. On pull requests it also does a Docker build without pushing.

Images are built from version tags:

```bash
git tag v0.1.0 && git push --tags
```

That publishes `ghcr.io/<owner>/homeclip` for amd64 and arm64, tagged `0.1.0`, `0.1`, `latest` and `sha-<short>`.

CI needs read access to `@bernardoestrada/design-system`. Either allow this repository under the package's *Manage Actions access*, or add a `PACKAGES_TOKEN` secret with `read:packages`.
