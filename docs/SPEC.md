# Homeclip — Product & Technical Spec

Self-hosted app for managing iOS/iPadOS **web clips** (full-screen web pages on the home screen) for a family.
The admin manages clips, icons, bundles, users and groups. Each user signs in, picks bundles, unticks clips they
don't want, and taps **Install** to download one `.mobileconfig` that syncs their device to that selection.

Replaces: an iOS Shortcut that templated a plist and opened it as a `data:` URL.

## 1. Glossary

| Term | Meaning |
|---|---|
| Clip | A web clip: name, URL, icon, flags. Becomes one `com.apple.webClip.managed` payload. |
| Bundle | Named set of clips ("media", "storage"). "All" is virtual = every clip the user can see. |
| Group | Named set of users ("family", "kids"). |
| Grant | Makes a clip or bundle visible to a group or a single user. |
| Selection | A user's saved choice: ticked bundles + opted-out clips. |
| Profile | The generated `.mobileconfig` (one per user, stable identifier). |

## 2. Users & authentication

### 2.1 Accounts
- Fields: `username` (unique), `displayName`, `email` (optional, unique), `passwordHash` (optional), `isAdmin`, `mustChangePassword`, `profileUuid` (generated once), timestamps.
- Created by an admin, or by the first OIDC sign-in (§2.2). Admin sets a temporary password → user must change it on first password sign-in.
- Multiple admins allowed (`isAdmin` flag). The last admin cannot be demoted or deleted.
- Admin can reset any user's password (sets a new temporary password).
- Bootstrap: on first start, if no users exist, create admin from `ADMIN_USERNAME` / `ADMIN_PASSWORD` (or `ADMIN_PASSWORD__FILE`).

### 2.2 OIDC (optional, env-configured)
- Enabled when `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` are set (e.g. VoidAuth).
- The account is found by linked OIDC subject, then by email (verified by the provider **and** trusted in Homeclip). Otherwise a new one is created: no password, not an admin, username from `preferred_username` (or the email), made unique with `-2`, `-3`….
- An email that already belongs to another account but isn't verified on both sides is left off the new account, and a warning is logged.
- A pending temporary password doesn't block a session started by OIDC (`sessions.via_oidc`). It still applies to password sign-ins.
- **Groups:** at each sign-in, the `groups` claim is matched to groups by slug (`groupSlug`, "Media Users" = `media-users`). Matching groups are joined, and memberships that came from OIDC (`group_members.via_oidc`) are removed when they no longer match. Admin-made memberships are never touched. No `groups` claim → no change. Groups are never created, and OIDC never grants admin rights.

### 2.3 Sessions
- Cookie sessions (httpOnly, SameSite=Lax, Secure when HTTPS), stored hashed in DB, sliding expiry.
- CSRF: mutating requests require `X-Requested-With` header + Origin check.
- No API tokens, no MCP endpoint, no OAuth server, no Claude plugin.

## 3. Clips

### 3.1 Fields
`id`, `name` (= Label), `slug` (unique, derived from name, editable), `url` (http/https), `description` (optional),
`fullScreen` (default true), `isRemovable` (default true), `iconId`, `payloadUuid` (generated on create, never changes),
`suggestedAppName`, `suggestedAppUrl`, `suggestedAppNote` (optional; see §3.4), `createdAt`, `updatedAt`.

### 3.2 Icons
- Upload through the web UI only. PNG only, max 5 MB.
- Modelled on Progressier's maskable icon editor: the original upload is kept, and the admin edits
  - **background** — solid colour (default: sampled from the image edges when opaque, white when the edges are transparent),
  - **padding** — inset on each side, 0–40 % (default 0 for opaque images, 10 % for transparent ones — the logo fills the 80 % safe zone, as in Progressier),
  - with a live preview in launcher shapes (iOS, circle, squircle, rounded, teardrop, square) and an optional safe-zone overlay (centre circle, 80 % diameter).
- The server renders the final icon with sharp: 512×512 canvas filled with the background, original scaled to fit ("contain") inside the padded box, PNG. Same geometry as the client preview.
- Stored under `DATA_DIR/icons/` as `<sha256>.png` (original) + rendered PNG; unreferenced files are garbage-collected. Editing background/padding re-renders without re-uploading.
- Replacing or re-rendering a clip's icon bumps `updatedAt` → users see "changes since last install".

### 3.3 Delete
Hard delete with confirmation. The clip is removed from bundles/grants and disappears from everyone's next install.

### 3.4 Suggested app
A clip can name a native App Store app that does the job better (e.g. Streamyfin for Jellyfin): name, App Store link (`https://` or `itms-apps://`) and an optional note. Profiles can't install App Store apps (that needs MDM), so Homeclip only links to them:
- The clip stays a normal clip (bundles, grants, visibility unchanged) but starts **unticked**, labelled "<App> is a better option". The user can tick it to also get the web clip (recorded as an opt-in).
- "Get these apps" lists the App Store links for covered clips that aren't installed as web clips — on the home page and in the post-install dialog.
- Adding a suggested app to a clip someone installed changes their install set, so they see "Updates available".

## 4. Bundles & groups
- Bundle: `name`, `slug`, `description`, ordered list of clips. A clip can be in many bundles.
- "All" is virtual, always shown, not editable.
- Group: `name`, members (many-to-many with users). A user can be in several groups. Managed by admins, plus members joined from OIDC groups (§2.2).
- Deleting a bundle/group removes its memberships and grants; clips and users are untouched.

## 5. Permissions (visibility)

1. A grant targets a **clip or bundle** and a **group or user**.
2. Granting a bundle makes every clip currently in that bundle visible (and future additions).
3. A user's visible clips = union of clips from grants to the user + grants to any of their groups. No deny rules.
4. Admins see everything regardless of grants.
5. A clip with no grants is visible to admins only.
6. A bundle is shown to a user if they can see **at least one** clip in it; clips in it they can't see are hidden entirely (not listed, not installed, no hint they exist).
7. Only admins can create/edit/delete clips, icons, bundles, groups, users, grants and settings.
8. Users can read only their own selection and generate only their own profile.

Implemented as a pure `visibleClipIds(user, grants, bundles, memberships)` function with unit tests.

## 6. Selection & install

### 6.1 Selection
- Stored per user: `bundleSlugs[]` (may include `all`) + `optOutClipIds[]` + `optInClipIds[]`.
- Effective clips = (union of visible clips in ticked bundles) − opt-outs − (clips with a suggested app that aren't opted in). Unknown/invisible IDs are dropped silently.
- One selection per user (shared across their devices).

### 6.2 Install flow
1. User changes chips/checkboxes → selection auto-saved (`PUT /api/me/selection`).
2. Tap **Install** → `POST /api/me/install` computes the clip set, records `lastInstall { at, fingerprint }`, returns a one-time download URL (token, 5 min TTL).
3. Browser navigates to `GET /api/profiles/:token.mobileconfig` → `Content-Type: application/x-apple-aspen-config`, `Content-Disposition: attachment; filename="<profile-name>.mobileconfig"`. iOS shows "Profile downloaded" → Settings → Install.
4. Because the profile identifier is stable per user, installing **replaces** the previous profile: clips no longer selected are removed from the device.
- `fingerprint` = hash of (clip ids, `updatedAt`s, icon hashes, profile settings). The page shows "Changes since your last install" when the current fingerprint differs.
- Empty selection → Install disabled.

### 6.3 Profile generation
- Built with a plist builder (proper XML escaping), not string templates. Based on the user's template:
  - Top level: `ConsentText.default`, `PayloadDisplayName` = settings `profileName` (default "Homeclip — <displayName>"), `PayloadIdentifier` = `<settings.identifierPrefix>.<username>`, `PayloadOrganization` = settings `organization` (default "Berni"), `PayloadUUID` = user's `profileUuid`, `PayloadRemovalDisallowed` false, `PayloadType` Configuration, `PayloadVersion` 1.
  - Per clip: `FullScreen`, `Icon` (base64 of the 512 PNG), `IgnoreManifestScope` true, `IsRemovable`, `Label`, `PayloadDescription`, `PayloadDisplayName` "Web Clip (<name>)", `PayloadIdentifier` = `<profile identifier>.<clip slug>`, `PayloadOrganization`, `PayloadType` `com.apple.webClip.managed`, `PayloadUUID` = clip `payloadUuid`, `PayloadVersion` 1, `Precomposed` false, `URL`.
- Unsigned (signing out of scope).
- **Preview / raw:** users preview their own profile from the home page (`GET /api/me/profile`, `?download=1` for the file); admins preview anyone's from the Users list or editor (`GET /api/admin/users/:id/profile`).

## 7. Settings (admin, stored in DB)
`organization` ("Berni"), `consentText` ("Choose 'Install' and enter passcode if prompted."), `profileName` template, `profileDescription` ("Turn any website into an app on your home screen"), `identifierPrefix` (default `dev.berest.homeclip`).

## 8. Views (React, mobile-first)

| Route | Who | Content |
|---|---|---|
| `/login` | all | Username/password, "Sign in with SSO" when OIDC enabled |
| `/change-password` | all | Forced on first sign-in |
| `/` | user | Bundle chips (incl. All), clip list with icons + checkboxes, "changes since last install" banner, Install button |
| `/settings` | all | Own display name and email, change password, theme picker (family + light/dark/system, per browser) |
| `/admin/clips` | admin | List; create/edit dialog with icon upload + crop preview |
| `/admin/bundles` | admin | List; edit name and clip membership (ordered) |
| `/admin/users` | admin | List, create, reset password, admin flag, groups, direct grants, **preview profile** |
| `/admin/groups` | admin | List, members, grants |
| `/admin/settings` | admin | Profile settings (§7) |

Uses `@bernardoestrada/design-system` (DaisyUI v5). Missing reusable components (likely: image upload/drop zone with preview, chip/toggle-chip group, data table/list) are added to `~/Repos/design-system` and released, not built locally.

## 9. Data model (Drizzle; SQLite + Postgres)
`users`, `sessions`, `groups`, `group_members`, `icons (id, sha256, bytes, createdAt)`, `clips`, `bundles`, `bundle_clips (bundleId, clipId, position)`, `grants (id, subjectType user|group, subjectId, targetType clip|bundle, targetId)`, `selections (userId, bundleSlugs json, optOutClipIds json, optInClipIds json, lastInstallAt, lastInstallFingerprint)`, `download_tokens (tokenHash, userId, clipIds json, expiresAt, usedAt)`, `settings (key, value)`.

## 10. API (`/api`)
- `GET /health`
- Auth: `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`, `POST /auth/password`, `GET /auth/oidc/start`, `GET /auth/oidc/callback`
- Me: `GET /me/catalog` (visible bundles + clips + selection + changed flag), `PUT /me/selection`, `POST /me/install`
- Download: `GET /profiles/:token.mobileconfig`
- Icons: `GET /icons/:id.png` (signed-in), `POST /admin/icons` (multipart)
- Admin CRUD: `/admin/clips`, `/admin/bundles`, `/admin/users`, `/admin/groups`, `/admin/grants`, `/admin/settings`, `GET /admin/users/:id/profile` (preview)

## 11. Configuration (env, zod; `X__FILE` secrets)
`PORT` (3000), `APP_URL`, `DATA_DIR` (/data), `DATABASE_URL` (unset → SQLite `DATA_DIR/homeclip.db`), `SESSION_SECRET`, `SESSION_TTL_DAYS` (30), `TRUST_PROXY`, `ADMIN_USERNAME`, `ADMIN_PASSWORD`, `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_LABEL` ("SSO"), `LOG_LEVEL`.

## 12. Deliverables
Yarn 4 monorepo (`apps/server`, `apps/web`, `packages/shared`, `e2e`), unit tests (permissions, selection, plist), Playwright e2e,
3-stage Dockerfile, CI + GHCR release (`ghcr.io/bernardoestrada/homeclip`, private, amd64+arm64),
`docker-compose.yml` + `deploy/{sqlite,postgres,traefik}`, README, `.env.example`.
Out of scope: MCP, API tokens, plugin, profile signing, Fleet/MDM push (incl. installing App Store apps), install history, import of existing profiles.

## 13. Differences from the draft
1. **Icon processing** (§3.2): the first draft centre-cropped icons and used them as-is. Changed during the build, at the user's request, to match Progressier's maskable icon editor: background colour, padding, shape previews and a safe zone. The original upload is kept so icons can be re-edited, and the server renders non-square images with "contain" (no crop).
2. **Design system 0.7.0 / 0.7.1** adds `ChipGroup`, `FileDrop`, and `MaskableIcon` / `MaskablePreview` for this app (see DESIGN_SYSTEM.md).
3. **Download tokens** (§6.2, §9): no `download_tokens` table. The link carries an HMAC-signed `{userId}` token that is valid for 10 minutes and can be reused within that window, and the profile is rebuilt from the saved selection at download time. This is simpler, and a leaked link only ever yields that user's own profile.
4. **Who sees a clip, edited from the clip and bundle editors too:** besides per-user and per-group grants (§5), the admin can edit "Visible to" on a clip or bundle (`GET/PUT /admin/{clips,bundles}/:id/access`). Bundle membership can also be edited from the clip editor.
5. **Extra admin tools:** "What they see" (`GET /admin/users/:id/catalog`) shows a user's catalog. Profile preview is `GET /admin/users/:id/profile` (`?download=1` for the file), and folds icon data in the UI.
6. **Home page listing:** only clips covered by the ticked bundles are listed, each with a checkbox (unticking adds it to the opt-outs). Other visible clips are counted ("N more clips in other bundles"), since the selection model (bundles minus opt-outs) has no per-clip opt-in.
7. **Default selection** for someone who never saved one: `["all"]`.
8. **Profile description per clip:** a clip's `PayloadDescription` is its description when it has one, otherwise the profile description from settings.
9. **API paths:** icons are `POST /api/icons` and `PATCH /api/icons/:id` (admin), with files at `GET /api/icons/file/<sha>.png` (any signed-in user). The download is `GET /api/profiles/<token>/<name>.mobileconfig`.
10. **Suggested app** (§3.4) was added after the first build at the user's request: three optional clip columns, an `optIn` list on selections, and "Get these apps" in the UI. It doesn't change the profile format.
11. **Self-service profile** (added later): users edit their display name and email in `/settings` (`PATCH /api/auth/profile`). A self-entered email is stored as unverified (`users.email_verified = false`) and SSO never matches it, so nobody can claim another person's SSO identity. Admin-set emails are verified.
12. **Theme picker** (added later): `/settings` uses the design system's new `ThemePicker` (0.8.x) instead of only a light/dark toggle.
13. **Profile preview for users** (added later): the home page's install bar has a preview button. The admin Users list has a preview button on each row.
14. **Startup check** (v0.1.1): before Nest starts, the server checks that `DATA_DIR` can be created and written (a probe file). If not, it exits with a message naming the uid:gid and the `chown` fix, instead of SQLite's `ConnectionFailed(... 14)`.
15. **SSO accounts and groups** (added later, at the user's request): OIDC used to match existing users only. Now it creates accounts, ignores pending temporary passwords, and syncs matching groups (§2.2). `OIDC_SCOPES` now defaults to include `groups`. If the provider's userinfo call fails, sign-in fails too, since continuing without an email could create a duplicate account.
