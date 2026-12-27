# CLAUDE.md

Guidance for AI agents (and humans) working on **Homeclip**. Read this first, then `docs/SPEC.md` (the product spec, ending with "Differences from the draft") and `DESIGN_SYSTEM.md`.

## What it is

Homeclip is a self-hosted app that puts web apps on family iPhones and iPads as full-screen **web clips**, delivered as a configuration profile (`.mobileconfig`):

- **Admin side:** the admin manages clips, icons, bundles, users, groups and grants.
- **User side:** each user signs in, picks bundles, unticks clips, and taps **Install**. That downloads one profile, which **replaces** the previous one because its identifiers and UUIDs never change.
- **Origin:** it replaced an iOS Shortcut plus a plist template.
- **Users:** the owner and their family. A small private deployment behind Traefik.

## Stack and layout

One Docker container, one Node process: NestJS serves `/api` and the built React SPA. It's a Yarn 4 monorepo (Corepack, `nodeLinker: node-modules`).

```
apps/server/        NestJS (ESM). src/<feature>/{*.service,*.controller}.ts
  src/db/           schema.sqlite.ts + schema.pg.ts (must stay identical), database.ts (dialect switch)
  drizzle/{sqlite,pg}/  migrations for BOTH dialects
  src/profiles/     plist.ts (serializer), mobileconfig.ts (profile builder), profiles.service.ts (catalog/install)
  src/icons/        render.ts (sharp: analyze + render), icons.service.ts (content-addressed files)
  src/test/helpers.ts   wires real services against a temp SQLite (or Postgres via TEST_DATABASE_URL)
apps/web/           React 19 + Vite + React Router + TanStack Query; admin routes lazy-loaded
packages/shared/    zod schemas, API types, constants, and the PURE visibility/selection rules (selection.ts)
e2e/                Playwright against the production build (fresh SQLite per run)
deploy/             compose files: sqlite / postgres / traefik
```

## Commands

```bash
export NODE_AUTH_TOKEN=$(gh auth token)   # needs read:packages, for @bernardoestrada/design-system
yarn install
cp .env.example .env                       # dev: DATA_DIR=./data, SESSION_SECRET, ADMIN_USERNAME/PASSWORD
yarn dev                                   # API :3000 + Vite :5173 (proxies /api)
yarn dev:host                              # same, Vite on the LAN (phones)
yarn lint && yarn typecheck && yarn test   # unit tests: shared + server (SQLite)
TEST_DATABASE_URL=postgres://postgres:test@localhost:55432/homeclip yarn workspace @homeclip/server test
yarn build && yarn test:e2e
yarn workspace @homeclip/server db:generate   # after editing schema.*.ts, generates migrations for both dialects
docker build --secret id=npm_token,env=NODE_AUTH_TOKEN -t homeclip .
```

Quick Postgres for tests:

```bash
docker run -d --name homeclip-pg -e POSTGRES_PASSWORD=test -e POSTGRES_DB=homeclip -p 55432:5432 postgres:17-alpine
```

## Rules that must not break

1. **Stable identifiers.** These are what make re-installs replace the old profile instead of adding a duplicate. Never regenerate them for existing rows.
   - `users.profile_uuid`
   - `clips.payload_uuid`
   - the profile identifier `<settings.identifierPrefix>.<username>`
   - clip identifiers `<profile id>.<clip slug>`
2. **Visibility and selection logic lives only in `packages/shared/src/selection.ts`.** It's a set of pure functions, unit-tested, used by the server for every decision and by the web app for instant feedback. Change the rules there, with tests, and keep `docs/SPEC.md` §5 and §6 in sync. The current rule:
   - **Selected clips** = clips in the ticked bundles, minus opt-outs, minus clips with a suggested app unless the user opted in.
   - **Visible bundles:** a bundle is shown when the user can see at least one clip in it.
   - **Hidden clips:** clips the user can't see are never listed.
   - **Admins** see everything.
3. **Two schemas, two migration folders.** Edit `schema.sqlite.ts` and `schema.pg.ts` identically (`units.test.ts` checks this), then run `db:generate`. Released versions (v0.1.0+) are deployed, so never rewrite existing migrations. Always add new ones.
4. **Every env var lives in the zod schema in `apps/server/src/config/config.ts` and in `.env.example`.** A test compares the keys. Secrets also work as `X__FILE` or `FILE__X`.
5. **Authorization:**
   - **Default:** the global `AuthGuard` requires a session.
   - **Decorators:** `@Public()`, `@AdminOnly()`, `@AllowPendingPassword()`.
   - **CSRF:** every non-GET request needs the `x-homeclip-request: 1` header and a same-origin `Origin`.
   - **Public endpoints:** the only one serving data is `GET /api/profiles/:token/:file`, protected by an HMAC-signed 10-minute token (`Signer`, purpose `profile`).
6. **Emails and SSO.** (SPEC §2.2)
   - **Matching:** an OIDC sign-in only takes over an existing account when the email is verified by the provider and trusted here (`email_verified = true`: set by an admin or verified by the provider). Self-entered emails are unverified.
   - **Accounts:** anyone else gets a new account, never an admin.
   - **Groups:** OIDC groups join groups with the same slug. Only `group_members.via_oidc` rows may be removed by the sync, so write memberships as diffs, never delete-all and re-insert.
7. **The icon editor matches Progressier's maskable icon editor.**
   - **Preview:** a solid background, with the original fit ("contain") inside `padding` on every side, rendered to 512×512 RGBA.
   - **Same geometry on both sides:** the server (`icons/render.ts`) and the client preview (design-system `MaskableIcon`) must stay identical.
   - **Defaults:** opaque images get padding 0 and a background sampled from the edges. Transparent logos get 10% padding on white.
8. **Profile XML.** Build it with `toPlist`, never with string templates (escaping). The payload type is `com.apple.webClip.managed`. Payload keys are in `mobileconfig.ts` and match the owner's original template.

## Design system

The UI uses `@bernardoestrada/design-system` (GitHub Packages, repo `~/Repos/design-system`, `BernardoEstrada/design-system`).

- **Missing reusable components go into the design-system repo, not this app.** That's how `ChipGroup`, `FileDrop`, `MaskableIcon` / `MaskablePreview` and `ThemePicker` got there.
- **Release flow:**
  1. Bump `package.json`, `create-webapp/package.json` and `create-webapp/package-lock.json`, plus `templates/react-app` for minor bumps.
  2. Commit, then push an **annotated** tag (`git tag -a vX.Y.Z -m vX.Y.Z`). Plain tags fail because tag signing or annotation is required.
  3. The publish workflow runs. Then bump the exact version in `apps/web/package.json` and `yarn install`.
- **Import order:** import the design-system CSS before Tailwind (see `apps/web/src/index.css`).
- **Glass leak:** app themes override `bg-base-100` with `--glass-bg`. Elements previewing other themes must paint `var(--color-base-100)` themselves. See `DESIGN_SYSTEM.md`.

## Pitfalls already hit

- **Controlled inputs backed by async mutations flicker.** Keep local state for instant UI (see `HomePage` `local` selection). The Playwright test caught this.
- **Profile download** must be a navigation (`window.location.assign`), not `fetch`, so Safari hands the file to iOS Settings.
- **Dev mode lazy chunks** take a few seconds the first time. A blank spinner on `/admin/*` right after `yarn dev` isn't a bug.
- **Data folder permissions.** The container runs as uid 1000. A bind mount Docker created is owned by root, Since v0.1.1 `main.ts` checks this before Nest starts (`common/data-dir.ts`) and prints the fix. Fix it with `chown 1000:1000` or `user:`. It's documented in the README.
- **The iOS web-clip payload takes exactly one `Icon`.** Dark or tinted variants are impossible. iOS darkens some icons automatically, by its own rules (it works for Appa and Portainer, not Seerr). Don't promise per-appearance icons.
- **App Store apps** can only be linked ("suggested app"). Installing them needs MDM. The owner is removing FleetDM, so don't propose MDM.
- **iOS installs profiles only over HTTPS.** Profiles are unsigned ("Not Signed" on iOS).
- **Playwright with `-g`** gets a fresh database. The e2e tests are serial and build on each other, so run the whole file.

## Workflow expectations

- **Verify before saying done:** `yarn lint`, `yarn typecheck`, `yarn test` (plus Postgres when the db changes), `yarn build`, `yarn test:e2e`, and for UI changes a browser check at phone width (~390px) and desktop with a clean console. For Docker or deploy changes, a `docker build` plus a run with a bind-mounted data folder.
- **Keep documents current:** update `docs/SPEC.md` (append to "Differences from the draft" for anything that diverges or is added), `.env.example`, `README.md` and `DESIGN_SYSTEM.md` in the same change.
- **Commits** end with the co-author line the harness provides. Commit or push only when asked.
- **Releases:** CI runs on every push. Images are built only from tags: `git tag -a vX.Y.Z -m vX.Y.Z && git push origin vX.Y.Z`, then `gh release create vX.Y.Z --verify-tag --notes-file …`. The arm64 build takes about 10 minutes. The GHCR package `ghcr.io/bernardoestrada/homeclip` is private.

## Backlog (not built yet)

- **Clip order inside a bundle:** drag to reorder in the bundle editor. Order is stored in `bundle_clips.position` but there's no reorder UI.
- **Pending updates in the admin Users list:** show who has "Updates available" (the fingerprint is already computed per user).
- **Optional icon warning:** warn in the editor that iOS may not auto-darken some icons.
- **Declined so far (ask before building):**
  - importing existing `.mobileconfig` files
  - install history
  - profile signing
  - MCP, API tokens and the Claude plugin
  - the n8n workflow
  - reading icons from `/mnt/drive/Icons/maskable`
