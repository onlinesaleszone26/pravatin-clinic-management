# Changelog

All notable changes to **Pravaclin — Multi-Tenant Clinic & Diagnostic Management SaaS** are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and [Semantic Versioning](https://semver.org/).

---

## [1.0.0] — Initial Marketplace Release

### Added
- **Multi-Tenant Clinic Core:** Full clinic onboarding, clinic switcher, multi-branch directory, and strict database-level tenant isolation via `firestore.rules`.
- **Executive Dashboard:** Real-time clinical KPIs, 7-day appointment volume chart, service-wise revenue breakdown, quick-action shortcuts, one-click sample data seeder, and a front-desk **Hide/Show Financial Privacy Toggle**.
- **Patients & EMR:** Full patient registration, allergies/blood group/medical history tracking, longitudinal visit timeline, **Completed Visits** filter, and admin-guarded record deletion.
- **Doctors & Schedules:** Multi-discipline doctor roster (Allopathic, Homeopathic, Dental, Specialist), shifts, fees, and leave dates.
- **Appointments & Live Queue:** Token-based queue flow, conflict checks, one-click Prescription & Billing handoffs, and single/bulk completed-visit cleanup.
- **Digital Prescriptions:** Structured vitals, complaints, diagnosis, medication schedule, 3 printable A4 templates (*General A4*, *Compact*, *Homeopathy*), and terminal clinical locking upon finalization.
- **Laboratory & Diagnostics:** Configurable lab test catalog, order workflow, abnormal flags, verification lock, and printable A4 lab reports.
- **Billing, Invoices & Expenses:** Multi-line consultation/lab/pharmacy invoices, multi-method & partial payments, refunds, clinic expense ledger, P&L overview, and proper negative-currency formatting (`-$1,100`).
- **Complete Pharmacy Management & POS:** Inventory valuation (cost vs retail), profit margin %, 90-day expiry & low-stock alerts, CSV inventory export, direct **POS Dispense** (Registered Patients & Walk-Ins) with atomic stock deduction, digital prescription auto-matching, printable pharmacy sales receipts, and dedicated **Sales History**.
- **Inpatient Beds & Cabins:** Ward/cabin allocation, patient admission, nursing notes, and discharge tracking.
- **Staff HR, Custom RBAC & Verified Invites:** 10 built-in roles, custom permission matrices, verified email invitations (`Accept & Join Clinic`), and instant access revocation.
- **Patient Self-Service Portal & SaaS Super Admin Console:** Read-only patient portal plus isolated Super Admin panel for subscription plans and tenant governance.
- **Global UI, Branding & Operations:** English-first interface, multi-currency (`USD`, `EUR`, `BDT`), Light & Dark modes, custom **Pravaclin** Emerald & Teal identity with rotating splash loader, `HowToSetup.md`, `LICENSE-NOTE.md`, `CLAUDE.md`, `database/firestore.indexes.json`, `database/seed/seed-demo.mjs`, and production `Dockerfile` + `docker-compose.yml`.
