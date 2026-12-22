# Prowider — Lead Generation & Automatic Distribution System

A full-stack implementation of the **Prowider** assignment built with **Next.js (App Router) + TypeScript**, **PostgreSQL (Supabase / Neon compatible)**, **Prisma**, **Zod**, and **Tailwind CSS**.

## Features & Pages

- **`/request-service`** — Public customer enquiry form with mobile normalization, Zod validation, database-level duplicate prevention (`UNIQUE (mobile, serviceId)`), and immediate automatic allocation feedback.
- **`/dashboard`** — Unified live dashboard displaying all 8 providers, monthly quota (`10`), leads received, remaining quota, full lead lists, search, service filter, pagination, and **3-second polling** (pauses automatically when the tab is hidden).
- **`/test-tools`** — Server-protected (`httpOnly` HMAC-signed session cookie) testing console for:
  - Generate 1, 10, or 20 concurrent leads (`Promise.allSettled`)
  - Simulate successful and failed payment webhooks
  - Trigger duplicate webhook events (`409 Conflict`)
  - Test invalid webhook signatures (`401 Unauthorized`)
  - View provider quotas & rotation cursors
  - Activate / deactivate individual providers
  - Toggle persistent `force_email_failure` setting
  - View & retry pending lead allocations
  - View & retry failed notifications (never creates duplicate assignments)
  - View payment event history
  - Reset demo data to clean seeded state

---

## Setup Instructions

### 1. Install Dependencies
```bash
npm install
# or
pnpm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your PostgreSQL credentials (Supabase or Neon):

```env
DATABASE_URL="postgresql://...pooler.supabase.com:6543/postgres?pgbouncer=true&sslmode=require&pool_timeout=60&schema=prowider"
DIRECT_URL="postgresql://...pooler.supabase.com:5432/postgres?sslmode=require&schema=prowider"
WEBHOOK_SECRET="strong-random-shared-secret"
TEST_TOOLS_PASSWORD="your-admin-password"
SESSION_SECRET="strong-random-session-secret"
```

> **Note:** `WEBHOOK_SECRET`, `TEST_TOOLS_PASSWORD`, and `SESSION_SECRET` are strictly server-side and never exposed to the browser. Using `?schema=prowider` isolates tables cleanly on shared Supabase databases (omit it to use `public` on a fresh Neon/Supabase database; raw SQL queries auto-resolve via `src/lib/db-schema.ts`). `src/lib/prisma.ts` also automatically defaults `pool_timeout=60` and `connect_timeout=20` so bursts of 20+ simultaneous requests queue cleanly without `P2024` timeouts.

### 3. Apply Database Migration & Seed
```bash
npx prisma migrate deploy
npx prisma db seed
```

The initial migration includes PostgreSQL `CHECK` constraints enforcing `used >= 0 AND used <= quota`.

### 4. Run Locally
```bash
npm run dev
```

Visit:
- http://localhost:3000/request-service
- http://localhost:3000/dashboard
- http://localhost:3000/test-tools

### 5. Run Integration Tests (Real PostgreSQL)
```bash
npm test
```

Tests cover:
- Mobile normalization & duplicate prevention (`Lead(mobile, serviceId)`)
- Cross-service enquiries with the same mobile number
- Mandatory providers & fair round-robin distribution for Services 1, 2, and 3
- 20 concurrent lead submissions & 10 simultaneous duplicate race tests
- Monthly quota limit enforcement + Postgres `CHECK` constraint verification
- Pending lead allocation when mandatory provider is inactive & idempotent retry
- Lazy monthly quota reset on period rollover
- Subscription pending record creation
- HMAC-SHA256 invalid signature rejection (`401`) without touching the DB
- Valid payment webhook success, duplicate `eventId` rejection (`409`), non-PENDING payment guard (`409`), and failed payment handling
- Notification forced failure and safe retry without duplicate assignments

---

## API Documentation

### `GET /api/services`
Returns the 3 services and their database-stored mandatory/pool provider rules.

### `POST /api/leads`
Validates, normalizes mobile number, creates the lead, and allocates it atomically inside one transaction.
- **Request body**: `{ customerName, mobile, city, serviceId, description }`
- **Responses**:
  - `201 Created`: lead + `status` (`ASSIGNED` or `PENDING`) + `assignedProviders` (3 or 0) + notification results
  - `400 Bad Request`: Zod validation errors
  - `409 Conflict`: duplicate `(mobile, serviceId)`

### `GET /api/dashboard`
Query params: `search`, `serviceId`, `page`, `pageSize`. Returns live quota counts, summary counters, and filtered/paginated lead lists for all 8 providers.

### `POST /api/subscribe`
Creates a `PENDING` payment record only. Never activates a subscription or resets quota.
- **Request body**: `{ providerId, planName?, amount?, currency? }`
- **Response**: `201 Created` with `paymentId` and `status: "PENDING"`.

### `POST /api/webhook/payment-success`
Payment gateway webhook handler.
- **Header**: `x-webhook-signature: <hex HMAC-SHA256 of raw request body>` (also accepts `sha256=<hex>`).
- **Body**: `{ eventId, paymentId, status: "success" | "failed", eventType?, failureReason? }`
- **Responses**:
  - `401 Unauthorized`: missing or invalid HMAC signature (rejected before touching the database)
  - `409 Conflict`: duplicate `eventId` or payment is no longer `PENDING`
  - `200 OK`: applied `success` (activates subscription, resets `used = 0, quota = 10`) or `failed` (no activation, no reset)

### Protected `/api/test-tools/*` Routes
All require a valid `httpOnly` cookie issued by `POST /api/test-tools/auth`:
- `GET / POST / DELETE /api/test-tools/auth`
- `GET /api/test-tools/state`
- `POST /api/test-tools/generate-leads` (`{ count: 1 | 10 | 20, serviceCode }`)
- `PATCH /api/test-tools/providers/[id]` (`{ isActive }`)
- `PATCH /api/test-tools/settings` (`{ forceEmailFailure }`)
- `POST /api/test-tools/webhook-simulate` (`{ mode: "success" | "failed" | "duplicate" | "invalid_signature", providerId?, eventId?, paymentId? }`)
- `POST /api/test-tools/retry-pending` (`{ leadId? }`)
- `POST /api/test-tools/retry-notifications` (`{ notificationId? }`)
- `POST /api/test-tools/reset`

---

## Database Design

| Table | Purpose | Key Constraints |
|---|---|---|
| `Service` | 3 canonical services (`Service 1`–`Service 3`) | `UNIQUE (code)`, `UNIQUE (name)` |
| `Provider` | 8 providers with `isActive`, `quota = 10`, `used`, `quotaPeriod`, `subscriptionActive` | `CHECK (quota >= 0)`, `CHECK (used >= 0 AND used <= quota)` |
| `ProviderService` | Persisted allocation rules (`isMandatory`, `poolOrder`) | `UNIQUE (providerId, serviceId)` |
| `Lead` | Customer enquiries (`status`: `ASSIGNED` / `PENDING`, `pendingReason`) | `UNIQUE (mobile, serviceId)` |
| `LeadAssignment` | Join table linking a lead to its 3 providers | `UNIQUE (leadId, providerId)` |
| `RotationState` | Persistent round-robin cursor (`lastProviderId`) per service | `UNIQUE (serviceId)` |
| `Payment` | Provider subscription payments (`PENDING` / `SUCCESS` / `FAILED`) | Indexed by `(providerId, status)` |
| `PaymentEvent` | Immutable webhook audit log | `UNIQUE (eventId)` |
| `Notification` | Per-assignment email delivery log with retry attempts | `UNIQUE (leadAssignmentId)` |
| `SystemSetting` | Persisted toggles (e.g., `force_email_failure`) | `PRIMARY KEY (key)` |

---

## Concurrency & Lead Distribution Strategy

1. **Single global transaction-scoped advisory lock** — `SELECT pg_advisory_xact_lock(742091)` serializes allocations (and webhook quota resets) across all services. Because Providers 1 and 4 are shared between Services 1, 2, and 3, a single global lock prevents deadlocks and guarantees shared quotas can never exceed `10`. Transaction-scoped advisory locks automatically release on `COMMIT`/`ROLLBACK` and are safe with PgBouncer transaction pooling (Supabase port `6543` / Neon pooler).
2. **Raised transaction & pool limits** — Prisma interactive transactions use `maxWait: 60000, timeout: 90000`, and `src/lib/prisma.ts` ensures `pool_timeout=60` and `connect_timeout=20` so 20 simultaneous requests queue cleanly and succeed without timeouts (even over remote pooled connections). Each allocation runs in ~6–7 batched round trips.
3. **All-or-nothing allocation** — Every lead receives **exactly 3 unique providers** or is saved as `PENDING` with an explicit `pendingReason`, consuming zero quota and leaving `RotationState` unchanged.
4. **Defense in depth** — Guarded SQL updates (`WHERE id = $1 AND isActive = true AND used < quota`), unique database indexes (`Lead(mobile, serviceId)`, `LeadAssignment(leadId, providerId)`), and PostgreSQL `CHECK` constraints guarantee data integrity even under extreme concurrency.
5. **Post-commit notifications** — `Notification` records are created inside the allocation transaction (`status: 'PENDING'`) and dispatched **after** commit. Delivery failures never roll back or lose leads, and retries only touch `Notification` records.

---

## Webhook Security & Idempotency

1. **Raw-body HMAC-SHA256 verification** — `POST /api/webhook/payment-success` reads the exact raw request body (`await req.text()`) and verifies `x-webhook-signature` against `process.env.WEBHOOK_SECRET` using `crypto.timingSafeEqual`. Invalid/missing signatures return `401` immediately **before touching the database**, preventing attackers from poisoning legitimate `eventId`s.
2. **Duplicate event rejection** — `PaymentEvent.eventId` is unique. Replaying an event fails atomically with `P2002` and returns `409 Conflict` with zero side effects.
3. **Single-transition payment guard** — Inside the transaction, `Payment` is row-locked (`SELECT ... FOR UPDATE`) and conditionally updated `WHERE id = $1 AND status = 'PENDING'`. Even a webhook with a brand-new `eventId` targeting an already `SUCCESS` or `FAILED` payment returns `409` and never resets quota again.
4. **Zero client exposure of secrets** — `/test-tools` never receives `WEBHOOK_SECRET`. All test webhook calls are signed server-side inside `/api/test-tools/webhook-simulate`.

---

## Deployment (Vercel + Supabase)

1. Push the project to GitHub.
2. Import the repository into Vercel.
3. Set environment variables in Vercel Project Settings:
   - `DATABASE_URL` (Supabase Transaction Pooler, port `6543`, `?pgbouncer=true&sslmode=require`)
   - `DIRECT_URL` (Supabase Direct/Session Pooler, port `5432`, `?sslmode=require`)
   - `WEBHOOK_SECRET`
   - `TEST_TOOLS_PASSWORD`
   - `SESSION_SECRET`
4. Ensure the database schema is migrated and seeded:
   ```bash
   npx prisma migrate deploy
   npx prisma db seed
   ```
5. Deploy! The build script runs `prisma generate && next build`.

---

## Assumptions

- **UTC monthly quota cycle**: `quotaPeriod` uses UTC `YYYY-MM`. On the first allocation of a new month, providers whose stored `quotaPeriod` differs from the current UTC month automatically reset to `used = 0`.
- **Mobile normalization**: Formatting characters are stripped; 12-digit numbers starting with `91` and 11-digit numbers starting with `0` are trimmed to 10 digits before validation and storage.
- **Email delivery**: Notifications are persisted in PostgreSQL and logged as structured JSON on simulated send. Setting the `force_email_failure` toggle in `/test-tools` simulates SMTP failures deterministically across serverless restarts.
- **Initial provider state**: All 8 providers seed as `isActive: true`, `subscriptionActive: true`, `quota: 10`, `used: 0` so every service rule can be tested immediately.
