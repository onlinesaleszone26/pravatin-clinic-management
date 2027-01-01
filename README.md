# Pravaclin — Multi-Tenant Clinic Management SaaS

**Pravaclin** is a complete, production-ready, multi-tenant Clinic, Hospital, and Diagnostic Center Management SaaS built with **Next.js 15 (App Router)**, **React 19**, **TypeScript**, **Tailwind CSS v4**, **Firebase Authentication**, and **Cloud Firestore**.

> **Live Demo:** Deploy to Vercel or Vibe96 Studio and update `APP_URL` in `.env.local` (plus authorize the domain under Firebase Console → Authentication → Settings → Authorized domains).

---

## Core Modules & Capabilities

- **Multi-Tenant Clinic Architecture:** Onboard unlimited clinics, solo chambers, diagnostic centers, or multi-branch hospitals with strict database-level tenant isolation.
- **Executive Dashboard with Financial Privacy:** Real-time appointment volume, service-wise revenue charts, and a one-click Hide/Show privacy toggle for financial totals at front-desk screens.
- **Patient Registration & EMR:** Full demographic registry, blood group, allergies, medical history, assigned doctor, completed-visit filtering and safe cleanup, search, and longitudinal patient timeline.
- **Doctors & Schedules:** Doctor profiles across medical disciplines (Allopathic, Homeopathic, Dental, Specialist), BMDC/registration details, consultation & follow-up fees, shifts, and slot scheduling.
- **Appointments & Live Queue:** Token-based queue tracking (`pending` → `confirmed` → `checked_in` → `in_consultation` → `completed`), conflict prevention, one-click handoff to Prescription or Billing, and completed visit cleanup.
- **Digital Prescriptions (Printable A4):** Structured vitals, complaints, diagnosis, medicines with frequency/duration/instructions, 3 print templates (General A4, Compact, Homeopathy), and terminal lock once finalized.
- **Laboratory & Diagnostics:** Configurable test catalog, lab orders, result entry with abnormal flags, verification lock, and printable A4 lab reports.
- **Billing, Invoices & Expenses:** Itemized consultation/lab/pharmacy invoices, partial & multi-method payments (Cash, bKash, Nagad, Card, Bank), receipts, refunds, and clinic expense ledger.
- **Complete Pharmacy Management & POS:** Medicine brand/generic catalog, batch/barcode tracking, inventory valuation & profit margins, 90-day expiry & low-stock alerts, CSV export, direct POS medicine dispensing (Registered Patients & Walk-Ins) with atomic stock deduction, digital prescription auto-matching, printable pharmacy sales receipts, and full sales history.
- **Inpatient Beds & Cabins:** Ward/cabin management, patient admission, nursing notes, and discharge workflow.
- **Staff HR, Custom RBAC & Verified Invitations:** 10 built-in roles, custom permission matrices, verified Google-email staff onboarding (`Accept & Join Clinic`), instant access revocation, and team access sync across records.
- **Reports, CSV/JSON Export & Audit Trail:** Date/doctor filters, CSV appointment & pharmacy exports, full clinic JSON backups, and append-only Firestore audit logs.
- **Multi-Currency & Light/Dark Mode:** Global English interface with configurable currency (`USD`, `EUR`, `BDT`) and full Light/Dark theme support across all modules.
- **Patient Self-Service Portal & SaaS Super Admin Console:** Dedicated patient portal for read-only personal records + isolated Super Admin panel for tenant governance and subscription plans.

---

## Tech Stack

- **Framework:** Next.js 15 (App Router) + React 19 + TypeScript
- **Styling:** Tailwind CSS v4 + Lucide React Icons
- **Charts:** Recharts
- **Auth & Database:** Firebase Authentication (Google Sign-In & Email/Password) + Cloud Firestore
- **Security:** Strict tenant-isolated `firestore.rules`, anti-privilege-escalation checks, append-only audit logs, and hardened HTTP security headers in `next.config.ts`

---

## Quick Setup Guide (5 Minutes)

### 1. Install Dependencies

```bash
npm install
```

### 2. Create a Firebase Project

1. Go to [Firebase Console](https://console.firebase.google.com/) and create a new project.
2. Enable **Authentication** → **Sign-in method** → enable **Google** and **Email/Password**.
3. Create a **Cloud Firestore** database in production mode.
4. Register a **Web App** in **Project Settings → General → Your Apps** and copy your Firebase web config keys.

### 3. Configure Environment Variables

Copy `.env.example` to `.env.local` and paste your Firebase keys:

```bash
cp .env.example .env.local
```

Update `.env.local`:

```env
APP_URL="http://localhost:3000"
NEXT_PUBLIC_FIREBASE_API_KEY="your-api-key"
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN="your-project.firebaseapp.com"
NEXT_PUBLIC_FIREBASE_PROJECT_ID="your-project-id"
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET="your-project.firebasestorage.app"
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID="your-sender-id"
NEXT_PUBLIC_FIREBASE_APP_ID="your-app-id"
NEXT_PUBLIC_FIREBASE_DATABASE_ID="(default)"
NEXT_PUBLIC_SUPER_ADMIN_EMAIL="your-admin@example.com"
```

### 4. Update Super Admin Email & Deploy Firestore Rules + Indexes

1. Open `database/firestore.rules` and update the bootstrap Super Admin email inside `isBootstrappedSuperAdmin()` to match your `NEXT_PUBLIC_SUPER_ADMIN_EMAIL`.
2. Deploy security rules (`database/firestore.rules`) and composite indexes (`database/firestore.indexes.json`) to your Firebase project:

```bash
npx firebase login
npx firebase use --add
npx firebase deploy --only firestore
```

### 5. Authorize Your Deployment Domain

In **Firebase Console → Authentication → Settings → Authorized domains**, add your production domain (for example, `your-app.vibe96.com` or `your-clinic.vercel.app`) so Google Sign-In works smoothly.

### 6. Verify, Build & Run

```bash
# Run unit tests & lint
npm test
npm run lint

# Development
npm run dev

# Production build & start (standard Node or standalone server)
npm run build
npm run start
# Or standalone output (used by Dockerfile):
npm run start:standalone
```

---

## Firestore NoSQL Data Model & Collections

Pravaclin uses **Cloud Firestore (NoSQL document database)** — there is **no relational `schema.sql`**. Collections are created automatically on first write or via `database/seed/seed-demo.mjs`, and every document shape and write permission is strictly enforced in `database/firestore.rules` with composite indexes in `database/firestore.indexes.json`.

| Collection Path | Key Fields | Access Scope |
|---|---|---|
| `users/{uid}` | `uid`, `email`, `displayName`, `preferredTheme`, `createdAt`, `updatedAt` | Owner UID only |
| `subscriptionPlans/{planId}` | `name`, `priceMonthly`, `currency`, `maxDoctors`, `maxBranches`, `maxPatients`, `active` | Authenticated read; Super Admin write |
| `staffInvites/{inviteId}` | `organizationId`, `organizationName`, `invitedEmail`, `role`, `inviteCode`, `status`, `authorizedUids` | Invited verified email or org admins |
| `organizations/{orgId}` | `name`, `slug`, `clinicType`, `ownerUid`, `authorizedUids`, `currency`, `planId`, `subscriptionStatus`, `enableLab`, `enablePharmacy`, `enableInpatient` | `authorizedUids` members |
| `organizations/{orgId}/members/{uid}` | `uid`, `name`, `email`, `role`, `department`, `branchId`, `status`, `authorizedUids` | Org members read; owner/admin/HR write (anti-escalation guarded) |
| `organizations/{orgId}/roles/{roleId}` | `name`, `permissions`, `authorizedUids` | Org members read; owner/admin write |
| `organizations/{orgId}/branches/{branchId}` | `name`, `code`, `address`, `phone`, `status`, `authorizedUids` | Org members |
| `organizations/{orgId}/patients/{patientId}` | `patientCode`, `name`, `gender`, `dob`, `age`, `bloodGroup`, `phone`, `allergies`, `medicalHistory`, `patientAuthUid`, `status`, `authorizedUids` | Org members + linked patient read |
| `organizations/{orgId}/doctors/{doctorId}` | `doctorCode`, `name`, `specialization`, `discipline`, `qualifications`, `registrationNumber`, `consultationFee`, `followUpFee`, `availableDays`, `status` | Org members |
| `organizations/{orgId}/appointments/{aptId}` | `appointmentCode`, `queueToken`, `patientId`, `doctorId`, `date`, `timeSlot`, `type`, `status`, `consultationFee`, `paymentStatus`, `authorizedUids` | Org members + linked patient read |
| `organizations/{orgId}/prescriptions/{rxId}` | `rxNumber`, `patientId`, `doctorId`, `templateType`, `vitals`, `diagnosis`, `medicines`, `digitalSignature`, `status` (`draft`/`finalized`) | Finalized records locked against clinical edits |
| `organizations/{orgId}/labTests/{testId}` | `testCode`, `name`, `category`, `sampleType`, `price`, `normalRange`, `unit`, `active` | Org members |
| `organizations/{orgId}/labOrders/{orderId}` | `orderNumber`, `patientId`, `doctorId`, `tests`, `status` (`ordered`→`verified`→`delivered`), `verifiedBy` | Verified/delivered results locked |
| `organizations/{orgId}/invoices/{invoiceId}` | `invoiceNumber`, `patientId`, `items`, `subtotal`, `discount`, `taxRate`, `taxAmount`, `totalAmount`, `paidAmount`, `dueAmount`, `status`, `payments` | Org members + linked patient read |
| `organizations/{orgId}/expenses/{expenseId}` | `title`, `category`, `amount`, `expenseDate`, `paymentMethod`, `vendorName` | Org finance/admin |
| `organizations/{orgId}/pharmacyInventory/{itemId}` | `brandName`, `genericName`, `manufacturer`, `batchNumber`, `barcode`, `purchasePrice`, `sellingPrice`, `stockQty`, `reorderLevel`, `expiryDate` | Org staff + atomic batch POS deduction |
| `organizations/{orgId}/beds/{bedId}` | `wardName`, `bedNumber`, `bedType`, `dailyRate`, `status`, `patientId`, `nursingNotes` | Org clinical staff |
| `organizations/{orgId}/auditLogs/{logId}` | `actorUid`, `actorName`, `actorRole`, `action`, `module`, `summary`, `targetId`, `createdAt` | Strictly append-only (`update`/`delete` denied) |

---

## Security Architecture

- **Tenant Isolation:** Every organization record is scoped to `organizations/{orgId}/...` with `authorizedUids` verification and zero `get()` inside `allow list` in `database/firestore.rules`.
- **Zero-Trust Staff Invites:** Staff join clinics via email-verified invitations matched against `request.auth.token.email` using atomic Firestore batches.
- **Clinical Immutability:** Finalized prescriptions and verified lab results are locked against unauthorized clinical tampering, and audit logs are strictly append-only.
- **HTTP Headers & Middleware:** Both `middleware.ts` and `next.config.ts` enforce `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and `Strict-Transport-Security`, plus `/api/health` for container health probes.

> **Note:** Review `database/firestore.rules` and configure your regional privacy/healthcare compliance controls before operating with live patient data at scale.
