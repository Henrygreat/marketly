# Marketly Android App (`apps/mobile`)

Expo + React Native + TypeScript Android application for **Marketly Nigeria**, sharing the exact Next.js HTTPS API and PostgreSQL database used by the web application.

## Architecture & Environment Mapping

| Environment | EAS Profile | Android Output | Shared Backend URL (`EXPO_PUBLIC_API_URL`) | Database |
| --- | --- | --- | --- | --- |
| Local Dev | `development` | Dev Client APK | `http://10.0.2.2:3000` (Emulator) or LAN URL | Local Sandbox / Dev Postgres |
| Staging | `preview` | Internal APK (`apk`) | `https://staging.marketly.encif.com` | Staging Coolify PostgreSQL |
| Production | `production` | Google Play Bundle (`aab`) | `https://marketly.encif.com` | Live Coolify PostgreSQL |

- **Android Package ID (`applicationId`):** `com.marketly.nigeria`
- **EAS Project:** `@encif-web/marketly` (`66121162-1f41-4f8c-b51e-4a23c0ecf457` in [`app.config.js`](./app.config.js))
- **API Version & Compatibility:** `/api/mobile/v1/bootstrap` returns `apiVersion`, `minSupportedMobileVersion`, `upgradeRequired`, categories, and Nigerian locations so older installed APKs remain compatible with deployed servers.
- **Security:**
  - All `staging` and `production` builds enforce `https://` API base URLs in [`src/config/url.ts`](./src/config/url.ts) and [`src/config/env.ts`](./src/config/env.ts).
  - Signed session tokens are persisted encrypted in Android Keystore via `expo-secure-store` ([`src/lib/secureTokenStore.ts`](./src/lib/secureTokenStore.ts)) and sent as `Authorization: Bearer <token>`.
  - No database URLs, Stripe keys, or session signing secrets are ever included in mobile bundles.

## Implemented Screens & Flows

- **Bottom Tabs:** `Browse`, `Saved`, `Sell`, `Inbox`, `Account`
- **Core Workflows:**
  1. Sign in / Register with Marketly account (`POST /api/auth/session`)
  2. Browse & search listings with category, state, and Naira price sorting (`GET /api/listings`, `GET /api/listings/[id]`)
  3. Capture camera/gallery photos & publish or draft listings (`POST /api/uploads`, `POST /api/listings`)
  4. Screen-focus (`useFocusEffect`) + pull-to-refresh sync so price updates on web appear in the app immediately
  5. Mark listings Sold / Reserved or edit price in-app (`PATCH /api/listings/[id]`), immediately reflected on web
  6. Save/Unsave listings (`GET /api/saved`, `POST /api/listings/[id]/save`)
  7. Private buyer-seller chat and structured offers (`GET/POST /api/conversations`, `/api/conversations/[id]`, `/api/conversations/[id]/offers`, `/api/offers/[id]`)

## Local Development

```bash
cd apps/mobile
cp .env.example .env
npm install
npx expo start
```

Press `a` to launch on an Android emulator or USB-connected Android device (with `adb` USB debugging enabled), or scan the QR code in Expo Go for local testing.

## Typecheck, Bundle & EAS Builds

```bash
# Typecheck
cd apps/mobile
npm run typecheck

# Verify Android JS bundle builds cleanly offline
npx expo export --platform android

# Install/login with EAS CLI (once)
npm install -g eas-cli
eas login

# Build internal staging APK (shares staging Coolify backend)
eas build --profile preview --platform android

# Build signed production Android App Bundle (.aab) for Google Play (shares live Coolify backend)
eas build --profile production --platform android
```
