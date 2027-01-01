# How to Setup & Deploy Pravaclin

Complete installation, Firebase provisioning, database seeding, branding, and deployment guide for **Pravaclin — Multi-Tenant Clinic & Diagnostic Management SaaS**.

---

## Prerequisites

- **Node.js** `20.x` or later (`node -v`)
- **npm** `10.x` or later (uses the pinned `package-lock.json`)
- A **Firebase** account (Spark free tier or Blaze plan)
- **Firebase CLI** (`npm install -g firebase-tools` or use `npx firebase`)
- Optional for Target B: **Vercel** account or **Docker** (`24+`) with Docker Compose

---

## 1. Environment Variables Reference (`.env.example`)

Copy `.env.example` to `.env.local` for local development (or configure these variables in your hosting dashboard). **`.env.example` is the single example configuration file for this project.**

| Variable | Scope | Description |
|---|---|---|
| `APP_URL` | Server / Metadata | Public base URL of your deployment (e.g. `http://localhost:3000` or `https://clinic.yourdomain.com`). |
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Client | Firebase Web App API key from **Firebase Console → Project Settings → Your Apps**. |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Client | Firebase Auth domain (`your-project-id.firebaseapp.com`). |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Client | Unique Firebase project ID. |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Client | Firebase Storage bucket (`your-project-id.firebasestorage.app`). |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Client | Firebase Cloud Messaging sender ID. |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Client | Firebase Web App ID (`1:...:web:...`). |
| `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID` | Client (Optional) | Google Analytics measurement ID (leave empty if unused). |
| `NEXT_PUBLIC_FIREBASE_DATABASE_ID` | Client | Firestore database ID — use `(default)` for standard projects. |
| `NEXT_PUBLIC_SUPER_ADMIN_EMAIL` | Client | Verified email address allowed to access the SaaS Super Admin Console. Must match `firestore.rules`. |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | Server / CLI Seed Only | Local filesystem path to a Firebase Admin service-account JSON file used exclusively by `database/seed/seed-demo.mjs` (never exposed to the browser). |

> **Security Note:** Never commit `.env.local` or any Firebase service-account JSON key file to version control.

---

## 2. Firebase Project Setup (From Empty Database)

1. Open [Firebase Console](https://console.firebase.google.com/) and click **Create a project**.
2. **Enable Authentication:**
   - Go to **Build → Authentication → Get started**.
   - Under **Sign-in method**, enable **Email/Password** and **Google**.
   - Under **Settings → Authorized domains**, add `localhost` (included by default) and your production domain (e.g. `your-app.vercel.app` or custom domain).
3. **Create Cloud Firestore Database:**
   - Go to **Build → Firestore Database → Create database**.
   - Choose your preferred cloud region and start in **Production mode** (the default `(default)` database works out of the box).
4. **Register a Web App:**
   - Go to **Project Settings (⚙️) → General → Your apps → Add app (`</>`)**.
   - Copy the generated `firebaseConfig` values into `.env.local` (or Vercel/Docker environment variables).

---

## 3. Deploy Firestore Security Rules & Composite Indexes

1. Open `database/firestore.rules` and update the bootstrap Super Admin email inside `isBootstrappedSuperAdmin()` (around line 60) to match your `NEXT_PUBLIC_SUPER_ADMIN_EMAIL`:
   ```txt
   function isBootstrappedSuperAdmin() {
     return isVerified() && request.auth.token.email == 'your-admin@yourdomain.com';
   }
   ```
2. Log in to Firebase CLI and select your project:
   ```bash
   npx firebase login
   npx firebase use --add
   ```
3. Deploy both **security rules** (`database/firestore.rules`) and **composite indexes** (`database/firestore.indexes.json`) in one command (wired in `firebase.json`):
   ```bash
   npx firebase deploy --only firestore
   ```
   Wait 1–2 minutes for the composite indexes to finish building in **Firebase Console → Firestore → Indexes**.

---

## 4. Deployment Target A — Local Machine or Linux VPS

### Local Development
```bash
npm ci
cp .env.example .env.local
# Edit .env.local with your Firebase values
npm run dev
```
Open `http://localhost:3000`.

### Production Build on VPS (Ubuntu / Debian + PM2 or systemd)
```bash
npm ci
cp .env.example .env.local
# Fill in production values inside .env.local
npm run build
npm run start
# Or run the standalone Next.js server directly:
npm run start:standalone
```
- The server listens on port `3000` (`PORT=3000` can be overridden via environment variable) and exposes `GET /api/health` for uptime checks.
- Put **Nginx** or **Caddy** in front of `127.0.0.1:3000` with HTTPS enabled, and add your domain to Firebase **Authorized domains**.

---

## 5. Deployment Target B — Vercel or Docker

### Option B1: Deploy to Vercel (Recommended for Fast Launch)
1. Push this repository to GitHub (or import the folder directly into Vercel).
2. In **Vercel Dashboard → Project → Settings → Environment Variables**, add every `NEXT_PUBLIC_FIREBASE_*` variable and `NEXT_PUBLIC_SUPER_ADMIN_EMAIL` from `.env.example` (plus `APP_URL`).
3. Click **Deploy** (or **Deployments → ... → Redeploy** if variables were added after the first build).
4. Add your assigned `*.vercel.app` domain in **Firebase Console → Authentication → Settings → Authorized domains**.

### Option B2: Deploy with Docker & Docker Compose
`next.config.ts` is pre-configured with `output: 'standalone'`, so the container runs `node server.js` directly and probes `/api/health`.

> **Important:** `.env.local` **must exist with real `NEXT_PUBLIC_FIREBASE_*` values before running `docker compose build`**, because Next.js embeds public client environment variables at build time.

```bash
cp .env.example .env.local
# Fill in all NEXT_PUBLIC_FIREBASE_* values in .env.local
docker compose --env-file .env.local up -d --build
```
The containerized app will be live on `http://localhost:3000`.

### Optional Local Firebase Emulator Suite (Docker)
To run local Auth (`9099`), Firestore (`8080`), and Emulator UI (`4000`) with `database/firestore.rules` and `database/firestore.indexes.json`:
```bash
docker compose --env-file .env.local --profile emulator up
```

---

## 6. Seeding Demo Data & First Admin Login

You have **two ways** to populate a clean clinic with sample doctors, patients, appointments, prescriptions, lab orders, pharmacy stock, and invoices:

### Method 1 — In-App One-Click Demo Seeder (Zero CLI Required)
1. Open your deployed app and sign in with Google (or register with Email/Password using your Super Admin email).
2. Complete the **Create Your Clinic** onboarding modal (select currency `USD`, `EUR`, or `BDT`).
3. On the empty **Dashboard**, click **Load Sample Clinic Data** to instantly populate realistic clinical records scoped strictly to your clinic.

### Method 2 — CLI Seed Script (`database/seed/`)
To provision a complete demo tenant, subscription plans, and clinical records directly from the command line (`ALLOW_SEED=true` safety guard is required so production databases are never seeded by accident):
```bash
# Install firebase-admin once if running CLI seeder locally
npm install --no-save firebase-admin

# Point to your Firebase Admin service account JSON (download from Project Settings -> Service Accounts)
export ALLOW_SEED="true"
export FIREBASE_SERVICE_ACCOUNT_PATH="./service-account.json"
export DEMO_OWNER_UID="your-firebase-auth-uid"
export DEMO_OWNER_EMAIL="admin@yourdomain.com"

node database/seed/seed-demo.mjs
```
See `database/seed/README.md` for full CLI flags and cleanup instructions.

### First Super Admin Login
- Sign in with the exact verified email configured in `NEXT_PUBLIC_SUPER_ADMIN_EMAIL` and `database/firestore.rules`.
- You will see the **Super Admin** navigation entry in the sidebar for managing tenant organizations, subscription plans, and global platform settings.

---

## 7. White-Label & Branding Customization

Rebrand Pravaclin for your own SaaS business in under 5 minutes:

1. **Logo & Favicon:** Replace `/public/assets/pravaclin-logo.jpg` with your square brand emblem (recommended `512x512`).
2. **App Name & SEO Metadata:** Update `title`, `description`, `openGraph`, and `twitter` metadata in `app/layout.tsx`.
3. **Brand Colors:** The UI uses an Emerald & Teal palette (`#047857`, `#065f46`, `#0D9488`, and Tailwind `emerald-*` / `teal-*` classes). Update chart colors in `components/ClinicDashboard.tsx` and accent utilities across `components/` to match your brand.
4. **Default Currency & Clinic Info:** Clinic owners can configure clinic name, address, phone, tagline, currency (`USD`, `EUR`, `BDT`), prescription print footer, and optional modules (Pharmacy / Inpatient Beds) directly inside **Clinic Settings** without touching code.
5. **Verify Before Release:**
   ```bash
   npm test
   npm run lint
   npm run build
   ```
