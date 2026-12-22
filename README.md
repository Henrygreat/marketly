# Marketly Nigeria

A mobile-first Nigerian classifieds marketplace inspired by the buying and selling workflow of Jiji — built with **Next.js (App Router, TypeScript)**, **Tailwind CSS**, and **PostgreSQL**.

## Core Capabilities

- **Nigeria-First Localization**: Prices in Nigerian Naira (`₦`), all 36 states + FCT Abuja with major cities/LGAs, and `+234` phone number normalization and OTP verification.
- **Guest Browsing & Discovery (`/`)**: Search by keyword, Nigerian state/city, category, price range, condition, date posted, and category-specific attributes (e.g., vehicle mileage, year, transmission; phone brand and storage; property type and bedrooms).
- **Shareable Listings (`/listings/[id]`)**: Open Graph metadata + WhatsApp sharing preview (photo, title, price, location), related listings, save, message, structured offer, and report actions.
- **Mobile-First Selling (`/sell`)**: 4-step listing creation with category-adaptive fields, client-side WebP photo optimization & reordering, grounded AI-assisted title/description helper (requires explicit seller confirmation), draft saving, live preview, and publishing.
- **Seller Dashboard (`/account`)**: Edit, renew, mark as `reserved` or `sold`, delete drafts, and view views/saves/enquiries counts.
- **Private Chat & Structured Offers (`/inbox`, `/inbox/[id]`)**: Listing-linked private conversations with structured offers (send, counter, accept, decline, withdraw), full offer history, explicit non-payment agreement notices, private collection details sharing, `+234` phone privacy by default, and block/report controls.
- **Trust & Moderation (`/admin`)**: Earned verification badges (`+234 Phone`, `Email`, `ID / Business`), server-side ownership & conversation access control, server-side rate limiting, sponsored placement gating, and a moderator dashboard with an audit trail.
- **Extended Features**:
  - **Buyer Requests (`/requests`)**: "I'm looking for…" posts with `₦` budgets, search/state/category filters, fulfilled/closed lifecycle controls, and seller listing attachments with direct chat follow-up.
  - **Saved Search & Price-Drop Alerts (`/saved`)**: Automatic in-app notifications when matching listings publish (including category attributes) or saved items drop in price.
  - **Business Storefronts (`/store/[slug]`)**: Branded merchant profiles with opening hours, inventory category/status filters, and enquiry stats.
  - **Promoted Listings**: Clearly labelled `Sponsored` placements controlled by moderators/billing (no checkout/escrow in release 1).

## Local Setup

1. Install dependencies:
   ```bash
   npm install
   ```

2. Copy environment variables:
   ```bash
   cp .env.example .env.local
   ```

3. Run the development server:
   ```bash
   npm run dev
   ```
   Open [http://localhost:3000](http://localhost:3000).

### Backends Supported

1. **PostgreSQL (`DATABASE_URL` set — Recommended for Coolify)**:
   - Uses `pg` ([src/lib/server/postgres-store.ts](src/lib/server/postgres-store.ts)) and versioned SQL migrations in [migrations/postgres](migrations/postgres).
   - With `AUTO_MIGRATE=true` (default), tables initialize automatically on first boot; you can also run `npm run db:migrate` and `npm run db:seed` manually.
2. **Local Sandbox (`DATABASE_URL` unset)**:
   - Runs zero-config using `.local-data/marketly-db.json` and signed HTTP-only cookies.

## Deploying to Coolify with PostgreSQL

### Option A: Dockerfile + Coolify PostgreSQL Service (Recommended)
1. In Coolify, create a **PostgreSQL** database resource and copy its internal connection string (`postgresql://user:pass@postgres-host:5432/marketly`).
2. Create an Application from this Git repository using the **Dockerfile** build pack (`Dockerfile` uses Next.js `output: "standalone"` and healthcheck `/api/health`).
3. Add a **Persistent Volume** mounted at `/data/uploads` so uploaded listing photos survive redeployments.
4. Configure Environment Variables in Coolify:
   - `DATABASE_URL` = your Coolify PostgreSQL URL (`DATABASE_SSL=false` on Coolify internal Docker network; `true` for external managed Postgres)
   - `MARKETLY_SESSION_SECRET` = a strong 32+ character random string
   - `NEXT_PUBLIC_APP_URL` = your public domain (e.g. `https://marketly.ng`)
   - `UPLOAD_DIR=/data/uploads`
   - `AUTO_MIGRATE=true`
   - `SEED_DEMO_DATA=false` (never enable demo data in production; keep `MARKETLY_ENABLE_DEMO_ACCOUNTS=false`)
   - Optional: `TERMII_API_KEY`, `RESEND_API_KEY`, `OPENAI_API_KEY`
5. Deploy — Coolify will build the image, auto-migrate PostgreSQL on startup, and monitor `GET /api/health` (which verifies `SELECT 1` against Postgres).

### One-Time Production Admin Bootstrap

Sign-in for all accounts (including moderators/admins) happens at `/account` (or `/account?next=/admin`), and the Trust & Moderation Dashboard lives at `/admin`.

Because demo seed data is disabled in production (`SEED_DEMO_DATA=false`), run the one-time bootstrap CLI once inside your Coolify container (or against `DATABASE_URL`) using ephemeral `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables (password must be at least 12 characters):

```bash
# From source checkout:
ADMIN_EMAIL="admin@yourdomain.com" ADMIN_PASSWORD="<strong-password>" npm run admin:bootstrap

# Inside Coolify standalone Docker container:
ADMIN_EMAIL="admin@yourdomain.com" ADMIN_PASSWORD="<strong-password>" node dist-scripts/bootstrap-admin.cjs
```

After the first `ADMIN` account is created, Marketly writes a persistent bootstrap lock (`public.system_settings`) and rejects any further bootstrap runs. Unset `ADMIN_PASSWORD` immediately afterward.

### Production Admin Password Reset & Compromised Account Containment

To recover a seeded/compromised administrator (`admin@marketly.ng`) by replacing its email, rotating to a strong unique password, wiping demo profile fields, invalidating all active sessions, and writing a `security_admin_recovery` audit log inside a single PostgreSQL transaction:

```bash
# Inside Coolify container terminal (or from repo checkout):
DATABASE_URL="<postgres-url>" \
CURRENT_ADMIN_EMAIL="admin@marketly.ng" \
NEW_ADMIN_EMAIL="your-genuine-admin@yourdomain.com" \
NEW_ADMIN_PASSWORD="<strong-unique-12+-char-password>" \
NEW_ADMIN_NAME="Your Name" \
node scripts/reset-admin-password.cjs
```

Then unset `NEW_ADMIN_PASSWORD`, rotate `MARKETLY_SESSION_SECRET` (and `MARKETLY_VERIFICATION_WEBHOOK_SECRET` if exposed) in Coolify environment variables, and redeploy.

### Option B: Docker Compose Stack
Use the included `docker-compose.yml` (`postgres:16-alpine` + `web` + `marketly_pg_data` + `marketly_uploads` volumes).

## Android Mobile App (`apps/mobile`)

The Expo / React Native / TypeScript Android app lives in [`apps/mobile`](apps/mobile) and connects exclusively over HTTPS APIs (`Authorization: Bearer` tokens stored via `expo-secure-store`) to the shared Next.js + PostgreSQL backend:

- **Android Package ID:** `com.marketly.nigeria`
- **EAS Profiles (`apps/mobile/eas.json`):**
  - `preview` (Staging APK): points `EXPO_PUBLIC_API_URL` to your staging Coolify backend (`https://staging.marketly.encif.com`)
  - `production` (Play Store `.aab`): points `EXPO_PUBLIC_API_URL` to your live Coolify backend (`https://marketly.encif.com`)
- See [`apps/mobile/README.md`](apps/mobile/README.md) for local testing, bundling, and EAS build instructions.

## Verification Commands

```bash
npm run typecheck
npm run lint
npm test
npm run security:secret-scan
npm run build
```
