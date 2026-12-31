# License & Third-Party Assets Notice — Pravaclin

## 1. Source Code License
This package (**Pravaclin — Multi-Tenant Clinic & Diagnostic Management SaaS**) is distributed under the commercial marketplace license granted at the time of purchase (for example, via **Vibe96 Marketplace**).

Subject to the marketplace license tier purchased:
- **Permitted Uses:** You may install, customize, white-label, deploy, and operate this application for your own clinic, hospital, diagnostic center, or commercial SaaS business.
- **Restrictions:** You may not resell, redistribute, publish, or sub-license the unmodified or slightly modified source code itself as a competing template, boilerplate, or marketplace listing without explicit written authorization from the copyright holder.

---

## 2. Bundled Original Assets
The following brand asset included in this repository is original artwork created for Pravaclin and is licensed for use with this application under the same license terms:
- `public/assets/pravaclin-logo.jpg` — Pravaclin application mark & favicon (buyers may keep or replace it with their own brand logo).

No third-party stock photos, copyrighted medical illustrations, or proprietary font files are bundled in the repository. Web fonts (`Plus Jakarta Sans`, `Public Sans`, `JetBrains Mono`) are loaded via `next/font/google` under the **SIL Open Font License (OFL)**.

---

## 3. Third-Party Open-Source Dependencies
This project uses standard open-source npm packages (see `package.json` and `package-lock.json` for exact pinned versions), each governed by its respective permissive license:

| Package | License |
|---|---|
| `next`, `react`, `react-dom` | MIT |
| `tailwindcss`, `@tailwindcss/postcss`, `@tailwindcss/typography`, `postcss`, `autoprefixer` | MIT |
| `typescript`, `eslint`, `eslint-config-next` | Apache-2.0 / MIT |
| `lucide-react` | ISC |
| `recharts` | MIT |
| `motion` | MIT |
| `clsx`, `tailwind-merge`, `class-variance-authority`, `@hookform/resolvers` | MIT / Apache-2.0 |
| `firebase` | Apache-2.0 |

---

## 4. Healthcare & Regulatory Compliance Disclaimer
Pravaclin ships with production-hardened multi-tenant Cloud Firestore security rules, role-based access control (RBAC), clinical record locking, and append-only audit trails. However, healthcare compliance requirements (such as HIPAA, GDPR, or local medical data privacy regulations) depend on your hosting region, Firebase Business Associate Agreement (BAA), backup policies, and organizational procedures. Buyers are responsible for reviewing `firestore.rules` and configuring compliance controls appropriate for their jurisdiction before processing live patient health data.
