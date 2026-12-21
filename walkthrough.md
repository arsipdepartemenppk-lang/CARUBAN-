# Security Summary

A full security, database rules, backend, and client audit was completed across the Caruban Core application. All discovered vulnerabilities and runtime bugs were fixed and verified without altering existing encrypted Firestore record compatibility.

## Key Fixes Applied

1. **Strict Origin Access Control (CORS) & Trusted Proxy IP Resolution**
   - Replaced the fallback that reflected arbitrary `Origin` headers with `isCorsOriginAllowed` in `server.ts` and `src/server/securityPolicy.ts`, restricting credentialed cross-origin responses to the configured app URL, matching request host, `localhost`, `.run.app`, and `aistudio.google.com`.
   - Enabled `app.set('trust proxy', 1)` in `server.ts` and updated `src/server/waf.ts` to rely on Express-resolved `req.ip` rather than raw client-supplied `X-Forwarded-For` headers so rate limits and temporary bans cannot be spoofed.

2. **Safe File Uploads & Sandboxed Media Serving**
   - Removed SVG (`image/svg+xml`) and scriptable document extensions (`.svg`, `.svgz`, `.html`, `.xhtml`, `.xml`, `.js`) from upload acceptance in `server.ts` via `isDisallowedUploadMimeOrExtension`.
   - Applied `Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff` on `/api/media/:id`, `/uploads`, and `/api/marketplace/image-proxy` (`src/server/marketplacePreviewRoutes.ts`), and forced `Content-Disposition: attachment` for legacy SVG/HTML/XML files.
   - Cleaned up temporary uploaded files on disk whenever database insertion fails in `POST /api/media/upload`.

3. **Biometric (WebAuthn & Face Recognition) Verification Hardening**
   - Enforced `clientData.origin` validation (`isValidWebAuthnOrigin`) during both `register-verify` and `login-verify` in `src/server/biometricAuthRoutes.ts`, plus SHA-256 `rpIdHash` verification inside `authenticatorData`.
   - Disabled the legacy unverified local token fallback in `src/utils/biometricUtils.ts` so authentication fails closed without real platform verification.
   - Replaced the outdated biometric toggle in `src/pages/ProfilPengguna.tsx` with accurate live enrollment status linked directly to `BiometricSecurityCard` in `/pengaturan`.

4. **Linktree Redirect Safety, Markup Sanitization, & PDF Guard**
   - Switched `/api/linktree/fetch` in `server.ts` to manual redirect handling (`max 3 hops`), validating every intermediate redirect URL against `https://linktr.ee` before following it.
   - Added an explicit allowlist HTML sanitizer (`sanitizeTajweedHtml` in `src/utils/safeRender.ts`) wrapping Quran Tajwid markup in `src/pages/AlQuran.tsx` to strip scripts, event handlers, and non-Tajwid tags.
   - Guarded `member?.namaLengkap` and sanitized the exported filename in `generateMemberCard` (`src/utils/pdfUtils.ts`) so missing names cannot crash KTA PDF downloads.

5. **Firestore Security Rules Hardening**
   - Updated `templates` and `letterTemplates` workspace creation rules in `firestore.rules` so workspace officers must satisfy template string length limits and cannot create SK-only templates outside authorized PC roles.
   - Deployed and linted `firestore.rules`.

---

## PoC Verification

- **Automated Test Suite (`npx vitest run`)**:
  - **39 test files passed (196 tests total)**, including 5 new security regression tests in `src/utils/__tests__/securityPolicyAudit.test.ts` verifying CORS allowlist rejection (`https://evil-attacker.com`), SVG/HTML upload blocking, WebAuthn origin/domain matching, Linktree HTTPS redirect filtering, and Tajwid HTML sanitization.
- **Firestore Rules Linting & Deployment**:
  - `npx eslint firestore.rules` exited cleanly with zero errors/warnings.
  - Updated rules were deployed via `DeployRules`.
- **Build & Type Check**:
  - `tsc --noEmit` (`lint_applet`) passed cleanly with zero errors.
  - Production build (`compile_applet`) succeeded cleanly.
- **Live Server Endpoint Checks (after `restart_dev_server`)**:
  - `GET /` returned `HTTP 200`.
  - Requests with untrusted `Origin: https://evil-attacker.com` received no `Access-Control-Allow-Origin` header, while requests from the app host received `Access-Control-Allow-Origin` + `Access-Control-Allow-Credentials: true`.
  - Unauthenticated calls to `/api/security/waf-stats`, `/api/auth/biometric/me`, `/api/media/upload`, and `/api/linktree/fetch` all returned `401 Unauthorized`.
