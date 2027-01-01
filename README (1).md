# Pravaclin — Database Demo Seed Scripts

This folder contains a reproducible, idempotent seed script for initializing a fresh Cloud Firestore database with:

- Default **SaaS Subscription Plans** (`starter`, `growth`, `enterprise`)
- One demo **Clinic Organization** (`org_demo_greenfield` — *Greenfield Medical Clinic*)
- An owner **User Profile**, **Organization Member** (`clinic_owner`), and main **Branch**
- Sample **Doctors**, **Patients**, **Today's Appointment Queue**, **Finalized Digital Prescription**, **Lab Catalog & Order**, **Pharmacy Inventory** (including low-stock & expiry-alert items), **Invoices**, and **Expenses**

---

## Prerequisites

1. A Firebase project with **Cloud Firestore** enabled and `firestore.rules` + `database/firestore.indexes.json` deployed.
2. A **Firebase Admin Service Account** JSON file downloaded from **Firebase Console → Project Settings → Service Accounts → Generate new private key** (keep this file outside the repo and never commit it).
3. An existing Firebase Authentication user UID & email to act as the clinic owner (sign in once via your app or copy the UID from **Firebase Console → Authentication → Users**).

---

## Usage

```bash
# 1. Install firebase-admin temporarily (kept out of web bundle)
npm install --no-save firebase-admin

# 2. Configure environment variables (`ALLOW_SEED=true` guards against accidental production runs)
export ALLOW_SEED="true"
export FIREBASE_SERVICE_ACCOUNT_PATH="./service-account.json"
export DEMO_OWNER_UID="replace-with-your-firebase-auth-uid"
export DEMO_OWNER_EMAIL="admin@example.com"
export DEMO_OWNER_NAME="Dr. Sarah Jenkins"
# Optional: if using a named Firestore database instead of "(default)"
# export NEXT_PUBLIC_FIREBASE_DATABASE_ID="(default)"

# 3. Run the seeder (safe to re-run; uses deterministic document IDs)
node database/seed/seed-demo.mjs
```

> **Alternative (Zero CLI):** You can also sign into the deployed app, create a clinic through the UI, and click **Load Sample Clinic Data** on the Dashboard to seed clinical records directly from the browser.
