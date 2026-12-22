# SAMS Academic Complaints & AI Dispatch Portal — Backend API

> **Backend Service:** `sams-complaints-system-backend-nest`  
> **Companion Frontend:** [sams-complaints-system-frontend-next](https://github.com/HossamElnagar/sams-complaints-system-frontend-next)  
> **Technology Stack:** NestJS 12, TypeScript, MongoDB (Mongoose 9), JWT (Bearer Tokens), Vitest 4, Oxlint

## Overview

Enterprise backend service for the **Sadat Academy for Management Sciences (SAMS)** Academic Complaints & AI Dispatch Portal. It manages the full complaint lifecycle from student intake to executive business intelligence, combining strict multi-tenant RBAC isolation, a central triage gate, two-step resolution verification with reopen accountability, and decoupled advisory AI orchestration via the Transactional Outbox pattern.

## System Architecture

```mermaid
flowchart LR
  Student["Student Portal (Next.js)"] --> API["NestJS REST API\nValidationPipe • JWT • RBAC • TenancyScoper"]
  Staff["Admin & Executive Portals"] --> API
  API --> DB[("MongoDB\nTickets • Outbox • Admins • Branches")]
  DB --> Consumer["AiConsumerService\n(Outbox Worker)"]
  DB --> Reconciler["OutboxReconciliationService"]
  DB --> AutoClose["TicketAutoCloseService\n(Two-Step Closure Expiry)"]
  Consumer --> AI["FastAPI AI Microservices\nSummarize & Classify/Route\n(Advisory Only)"]
  AI --> DB
```

## Architecture & Key Modules

```text
src/
├── admins/         # Staff accounts, roles, CRUD, and production-guarded seed scripts
├── ai/             # AI bridge client and outbox consumer worker with advisory invariance
├── analytics/      # Executive BI aggregations, Branch Scorecard drill-down, Reopen Rate KPI, UTF-8 BOM CSV export
├── auth/           # Stateless Bearer JWT authentication, bcrypt (cost 12), and TTL token revocation
├── branches/       # Dynamic branch entities and administrative management
├── departments/    # Dynamic department entities scoped to branches
├── common/         # Multi-tenant query scoping utilities (TenancyScoper)
├── outbox/         # Transactional Outbox claiming, retries, standalone fallback, and reconciliation worker
├── tickets/        # Intake, central triage, cursor pagination, two-step closure, reopen cap, and auto-close worker
├── app.controller.ts # Root controller with / and /health endpoints
├── app.module.ts   # Root dependency injection and configuration wiring
└── main.ts         # Bootstrap entrypoint with strict ValidationPipe and CORS configuration
```

## Security, Governance & Architectural Highlights

- **Central Triage Gate (No Priority Inflation):** Public complaint intake defaults to medium priority; official priority assignment happens centrally during dispatch by `CENTRAL_COMPLAINTS_HEAD`.
- **Two-Step Resolution Closure & Reopen Cap:** Resolved tickets enter a student confirmation window verified against registered contact details. Students can confirm & rate (1–5 stars) or reopen with a mandatory justification (max 2 reopens: Reopen #1 alerts the `BRANCH_DEAN` with the previous `resolvedBy` staff member; Reopen #2 auto-escalates to `CENTRAL_COMPLAINTS_HEAD`). Unanswered tickets auto-close via `TicketAutoCloseService`.
- **Per-Staff & Per-Branch Reopen Rate KPI:** Tracks reopened closures per employee and branch to deter superficial resolutions alongside full Branch Scorecard & department drill-down analytics.
- **Advisory AI Only (Transactional Outbox):** AI outputs are strictly advisory recommendations for human dispatchers and never mutate ticket status or routing authority. Outbox workers support both MongoDB replica-set transactions and standalone fallback with reconciliation recovery.
- **Multi-Tenant RBAC & IDOR Defense:** Enforces role- and scope-aware filtering at the service query layer via `TenancyScoper` across `SUPER_ADMIN`, `PRESIDENT`, `CENTRAL_COMPLAINTS_HEAD`, `BRANCH_DEAN`, and `BRANCH_DEPT_STAFF`.
- **Cursor-Based Pagination & DB-Wide Metrics:** High-efficiency ticket pagination paired with database-wide KPI aggregations independent of loaded page slices.
- **Cryptographic Ticket Identifiers:** High-entropy random hexadecimal ticket numbers (`TCK-...`) to prevent sequential enumeration.
- **Production-Safe Seeding:** Demo seed script (`seed-portal-data.ts`) explicitly aborts when `NODE_ENV=production` and is excluded from `tsconfig.build.json`.

## Environment Setup

1. Copy the sample environment file:
   ```bash
   cp .env.example .env
   ```
2. Configure the environment variables in `.env`:

| Variable | Description | Example / Default |
| :--- | :--- | :--- |
| `PORT` | HTTP server port | `5000` |
| `MONGODB_URI` | MongoDB connection string (Replica Set recommended for transactions) | `mongodb://127.0.0.1:27017/sadat-ticketing-service?replicaSet=rs0` |
| `JWT_SECRET` | Secret key for signing Bearer JWTs (min 32 characters) | `your_jwt_secret_key_minimum_32_characters_here` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:3000` |
| `SUPER_ADMIN_*` | Credentials used by `npm run seed:admin` to bootstrap initial Super Admin | See `.env.example` |
| `SEED_DEFAULT_PASSWORD` | Password used locally by `npm run seed:portal` (min 12 chars, non-production only) | Optional (falls back to `SUPER_ADMIN_PASSWORD`) |
| `AI_SUMMARIZE_URL` | FastAPI summarization endpoint | `http://127.0.0.1:8000/summarize` |
| `AI_CLASSIFY_ROUTE_URL` | FastAPI classification & routing endpoint | `http://127.0.0.1:8000/classify-route` |
| `AI_CONSUMER_ENABLED` | Toggle background outbox consumer | `true` |
| `AI_POLL_INTERVAL_MS` | Outbox polling interval (ms) | `5000` |
| `AI_SERVICE_MOCK` | Use local mock AI responses when microservices are offline | `false` |
| `AI_TIMEOUT_MS` | HTTP timeout for AI bridge requests (ms) | `10000` |

## Local Development, Seeding & Quality Verification

```bash
# Install dependencies
npm install

# Bootstrap initial Super Admin account
npm run seed:admin

# Seed local demo branches, staff roles, and ticket lifecycle scenarios (blocked in production)
npm run seed:portal

# Start in development watch mode
npm run start:dev

# Run unit & multi-tenant workflow test suite (190 tests across 23 suites, ~90% coverage)
npm run test

# Run tests with V8 coverage report
npm run test:cov

# Run e2e HTTP integration tests
npm run test:e2e

# Run Oxlint static analysis (0 warnings / 0 errors)
npm run lint

# Build for production
npm run build

# Start production build
npm run start:prod
```

> **Quality Gate:** Verified against SonarQube with **Quality Gate PASSED** (`0 Bugs`, `0 Vulnerabilities`, `0 Code Smells`, `< 3%` new code duplication, and **190/190 passing tests**).

## Production Docker Deployment

```bash
# Build production Docker image
docker build -t sams-backend .

# Run container with health check on port 5000
docker run -d -p 5000:5000 --name sams-backend sams-backend
```
