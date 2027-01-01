# CLAUDE.md — Pravaclin Architecture & Engineering Guide

This guide documents the architecture, multi-tenant invariants, coding conventions, and verification workflow for AI coding assistants (Claude Code, Cursor, Codex) and human engineers working on **Pravaclin**.

---

## 1. Tech Stack & Runtime

- **Framework:** Next.js 15 (App Router) + React 19 + TypeScript (strict)
- **Styling:** Tailwind CSS v4 (`@import "tailwindcss";` in `app/globals.css`, `@custom-variant dark (&:where(.dark, .dark *));`)
- **Icons & Charts:** `lucide-react` (never hand-roll custom SVG icons) + `recharts`
- **Auth & Persistence:** Firebase Authentication (Google + Email/Password) + Cloud Firestore (`lib/firebase.ts`)
- **Build Target:** `output: 'standalone'` in `next.config.ts` (supports Vercel, Node VPS, and Docker)

### Common Commands
```bash
npm ci                 # Install exact pinned dependencies from package-lock.json
npm run dev            # Start local development server on http://localhost:3000
npm test               # Run Node unit test suite (tests/clinic-utils.test.mjs)
npm run lint           # Run ESLint + @firebase/eslint-plugin-security-rules
npm run build          # Type-check and compile production Next.js bundle
npm run start          # Run compiled production server (or npm run start:standalone)
```

---

## 2. Directory Map

| Path | Responsibility |
|---|---|
| `app/` | Next.js App Router entry (`layout.tsx`, `page.tsx`, `loading.tsx`, `globals.css`, `api/health/route.ts`) |
| `middleware.ts` | Edge security headers & API `Cache-Control: no-store` policy |
| `components/MediCareApp.tsx` | Main application shell, Auth/Org Firestore subscriptions, RBAC navigation, global search, and missing-env setup screen |
| `components/AuthOnboarding.tsx` | Login/Register/Reset password UI and new clinic onboarding modal |
| `components/ClinicDashboard.tsx` | Executive KPIs, 7-day volume & revenue charts, financial privacy toggle (`Hide/Show`), and in-app demo seeder |
| `components/PatientsModule.tsx` | Patient EMR registry, search, completed-visit filter, and guarded patient deletion |
| `components/DoctorsModule.tsx` | Multi-discipline doctor roster, shifts, fees, and leave schedules |
| `components/AppointmentsModule.tsx` | Live token queue, status transitions, Rx/Billing handoffs, and completed-visit cleanup |
| `components/PrescriptionsModule.tsx` | Structured Rx editor, 3 printable A4 templates, and finalized-record lock |
| `components/LabModule.tsx` | Lab catalog, order tracking, result entry with abnormal flags, verification lock, printable A4 reports |
| `components/BillingModule.tsx` | Itemized invoices, multi-method payments, refunds, clinic expenses, and P&L summary |
| `components/PharmacyModule.tsx` | Inventory valuation, 90-day expiry alerts, profit margins, CSV export, POS dispensing with prescription auto-matching, atomic stock deduction, printable receipts, and sales history |
| `components/OperationsModule.tsx` | Inpatient beds/cabins, staff HR & custom RBAC, verified email invites, branches, notifications |
| `components/ReportsAndSettings.tsx` | Analytics reports, CSV/JSON clinic backup, Clinic Settings, Patient Portal, Super Admin Console |
| `components/PravaclinLoader.tsx` | Rotating branded splash screen loader |
| `lib/firebase.ts` | Environment-only Firebase SDK initialization (`NEXT_PUBLIC_FIREBASE_*`) + `getMissingFirebaseEnvVars()` startup guard |
| `lib/firestore-service.ts` | All typed Firestore CRUD operations, atomic `writeBatch` workflows, and append-only audit logging |
| `lib/types.ts` | Canonical TypeScript interfaces for all entities, roles, and RBAC module permissions |
| `lib/clinic-utils.ts` | Formatting (`formatMoney`), shared `nextQueueToken`, `calculateInvoiceTotals`, CSV export, safe URL/string clamping |
| `database/firestore.rules` | Production multi-tenant Cloud Firestore security rules (also mirrored at root `firestore.rules`) |
| `database/firestore.indexes.json` | Composite Firestore indexes deployed via `firebase.json` |
| `database/seed/` | CLI demo tenant & clinical record seeder (`seed-demo.mjs`, gated by `ALLOW_SEED=true`) |
| `tests/` | Unit tests for billing math, queue tokens, currency formatting, RBAC boundaries, and rule invariants |

---

## 3. Non-Negotiable Security & Data Invariants

Whenever modifying `lib/firestore-service.ts` or `firestore.rules`, preserve every invariant below:

1. **Tenant Scoping on Every Document:** Every document inside `organizations/{orgId}/*` MUST include `organizationId`, immutable `ownerUid`, `authorizedUids` (bounded array containing `ownerUid`, max 50 UIDs), `createdByUid`, `createdAt: serverTimestamp()`, and `updatedAt: serverTimestamp()`.
2. **Zero `get()` Inside `allow list`:** All list queries filter directly on `where('authorizedUids', 'array-contains', uid)` (or `invitedEmail == emailNorm` for staff invites). Never introduce `get()` calls inside `allow list` rules.
3. **Atomic Multi-Document Writes:** Operations touching multiple documents (e.g., `acceptStaffInvite`, `dispensePharmacySale`) MUST execute inside a single Firestore `writeBatch`.
4. **Immutable Clinical & Audit Records:**
   - Finalized prescriptions (`status == 'finalized'`) and verified/delivered lab orders cannot have clinical fields overwritten.
   - `auditLogs` are strictly append-only (`allow update, delete: if false`).
5. **Role-Gated Destructive Actions:** Deleting patients, completed appointments, or pharmacy products is restricted to `clinic_owner` and `clinic_admin` in both UI and `firestore.rules`. Never use `window.alert` or `window.confirm` — use inline confirmation modals.
6. **Valid Document & Reference IDs:** `firestore.rules` validates IDs with `^[a-zA-Z0-9_-]{1,128}$`. Walk-in POS sales use `'walkin_customer'`.

---

## 4. UI & Branding Conventions

- **Brand Identity:** Pravaclin uses an **Emerald & Teal** palette (`#047857`, `#065f46`, `#0D9488`, Tailwind `emerald-*` / `teal-*`) on Slate-50 light mode and Slate-950 dark mode.
- **Responsive Modals:** All modal forms must support vertical scrolling (`max-h-[90vh] overflow-y-auto`) on mobile viewports.
- **Currency & Locale:** Global English UI; currency formatting goes through `formatMoney(amount, org.currency)` supporting `USD` (default), `EUR`, and `BDT` with sign-before-symbol formatting (`-$1,100`).
- **Credentials Discipline:** `.env.example` is the single configuration template; supply real Firebase credentials strictly through `.env.local` or deployment environment variables (never commit credentials or JSON config files).
