#!/usr/bin/env node
/**
 * Pravaclin — Demo Tenant & Clinical Data Seeder
 *
 * Seeds an empty Cloud Firestore database with subscription plans, a demo
 * clinic organization, owner membership, doctors, patients, live appointments,
 * a digital prescription, lab catalog/order, pharmacy inventory, invoices, and
 * clinic expenses matching `firestore.rules` schemas.
 *
 * Required env vars:
 *   - FIREBASE_SERVICE_ACCOUNT_PATH (or GOOGLE_APPLICATION_CREDENTIALS)
 *   - DEMO_OWNER_UID   (Firebase Auth UID of the demo clinic owner)
 *   - DEMO_OWNER_EMAIL (Verified email of the demo clinic owner)
 */

import fs from 'node:fs';
import path from 'node:path';

function todayISO(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

async function main() {
  if (process.env.ALLOW_SEED !== 'true') {
    console.error(
      'Safety guard: Set ALLOW_SEED=true to confirm seeding against a non-production/demo Firebase project.'
    );
    process.exit(1);
  }

  const serviceAccountPath =
    process.env.FIREBASE_SERVICE_ACCOUNT_PATH || process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const ownerUid = (process.env.DEMO_OWNER_UID || '').trim();
  const ownerEmail = (process.env.DEMO_OWNER_EMAIL || '').trim().toLowerCase();
  const ownerName = (process.env.DEMO_OWNER_NAME || 'Dr. Sarah Jenkins').trim();
  const databaseId = (process.env.NEXT_PUBLIC_FIREBASE_DATABASE_ID || '(default)').trim();

  if (!serviceAccountPath) {
    console.error('Error: Set FIREBASE_SERVICE_ACCOUNT_PATH or GOOGLE_APPLICATION_CREDENTIALS.');
    process.exit(1);
  }
  if (!ownerUid || !ownerEmail) {
    console.error('Error: Set DEMO_OWNER_UID and DEMO_OWNER_EMAIL to an existing Firebase Auth user.');
    process.exit(1);
  }

  const resolvedPath = path.resolve(serviceAccountPath);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`Error: Service account file not found at ${resolvedPath}`);
    process.exit(1);
  }

  let adminApp;
  let adminFirestore;
  try {
    adminApp = await import('firebase-admin/app');
    adminFirestore = await import('firebase-admin/firestore');
  } catch {
    console.error('Error: Install firebase-admin first (`npm install --no-save firebase-admin`).');
    process.exit(1);
  }

  const serviceAccount = JSON.parse(fs.readFileSync(resolvedPath, 'utf8'));
  const app = adminApp.initializeApp({
    credential: adminApp.cert(serviceAccount),
  });

  const db =
    databaseId && databaseId !== '(default)'
      ? adminFirestore.getFirestore(app, databaseId)
      : adminFirestore.getFirestore(app);
  const now = adminFirestore.FieldValue.serverTimestamp();

  const orgId = 'org_demo_greenfield';
  const branchId = 'br_demo_main';
  const authorizedUids = [ownerUid];
  const baseScope = {
    organizationId: orgId,
    ownerUid,
    authorizedUids,
    createdByUid: ownerUid,
    createdAt: now,
    updatedAt: now,
  };

  const today = todayISO(0);
  const batch = db.batch();

  // 1. Platform Subscription Plans
  const plans = [
    {
      id: 'starter',
      name: 'Starter Chamber',
      priceMonthly: 29,
      currency: 'USD',
      maxDoctors: 5,
      maxBranches: 1,
      maxPatients: 1000,
      enableLab: true,
      enablePharmacy: true,
      enableInpatient: false,
      active: true,
    },
    {
      id: 'growth',
      name: 'Growth Clinic',
      priceMonthly: 79,
      currency: 'USD',
      maxDoctors: 25,
      maxBranches: 5,
      maxPatients: 15000,
      enableLab: true,
      enablePharmacy: true,
      enableInpatient: true,
      active: true,
    },
    {
      id: 'enterprise',
      name: 'Hospital Network',
      priceMonthly: 199,
      currency: 'USD',
      maxDoctors: 150,
      maxBranches: 25,
      maxPatients: 250000,
      enableLab: true,
      enablePharmacy: true,
      enableInpatient: true,
      active: true,
    },
  ];
  for (const plan of plans) {
    batch.set(db.doc(`subscriptionPlans/${plan.id}`), {
      ...plan,
      createdAt: now,
      updatedAt: now,
    });
  }

  // 2. Owner User Profile
  batch.set(
    db.doc(`users/${ownerUid}`),
    {
      uid: ownerUid,
      email: ownerEmail,
      displayName: ownerName,
      photoURL: '',
      preferredLanguage: 'en',
      preferredTheme: 'light',
      createdAt: now,
      updatedAt: now,
    },
    { merge: true }
  );

  // 3. Demo Organization & Owner Membership & Main Branch
  batch.set(db.doc(`organizations/${orgId}`), {
    name: 'Greenfield Medical Clinic',
    slug: 'greenfield-medical-clinic',
    clinicType: 'multi_specialty',
    ownerUid,
    ownerEmail,
    authorizedUids,
    planId: 'growth',
    subscriptionStatus: 'active',
    currency: 'USD',
    defaultLanguage: 'en',
    phone: '+1 (555) 234-5678',
    email: 'care@greenfieldclinic.example',
    address: '420 Oakridge Medical Plaza, Suite 300, Austin, TX',
    registrationNumber: 'CLIN-2026-4410',
    tagline: 'Compassionate Multi-Specialty Care & Diagnostics',
    prescriptionFooter: 'Please bring this prescription on your follow-up visit.',
    enableLab: true,
    enablePharmacy: true,
    enableInpatient: true,
    createdAt: now,
    updatedAt: now,
  });

  batch.set(db.doc(`organizations/${orgId}/members/${ownerUid}`), {
    ...baseScope,
    uid: ownerUid,
    name: ownerName,
    email: ownerEmail,
    phone: '+1 (555) 234-5678',
    role: 'clinic_owner',
    department: 'Administration',
    branchId,
    status: 'active',
  });

  batch.set(db.doc(`organizations/${orgId}/branches/${branchId}`), {
    ...baseScope,
    name: 'Main Medical Campus',
    code: 'BR-01',
    address: '420 Oakridge Medical Plaza, Suite 300',
    phone: '+1 (555) 234-5678',
    managerName: ownerName,
    status: 'active',
  });

  // 4. Doctors
  batch.set(db.doc(`organizations/${orgId}/doctors/doc_demo_1`), {
    ...baseScope,
    doctorCode: 'DOC-1001',
    name: 'Dr. Sarah Jenkins',
    specialization: 'Internal Medicine',
    discipline: 'Allopathic',
    qualifications: 'MD, FACP',
    registrationLabel: 'Medical License',
    registrationNumber: 'TX-88412',
    phone: '+1 (555) 301-1122',
    email: 's.jenkins@greenfieldclinic.example',
    chamberInfo: 'Suite 201, East Wing',
    consultationFee: 120,
    followUpFee: 70,
    experienceYears: 12,
    slotDurationMinutes: 20,
    availableDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    morningShift: '09:00-13:00',
    eveningShift: '15:00-18:00',
    breakTime: '13:00-14:00',
    leaveDates: [],
    emergencyAvailable: true,
    status: 'active',
  });

  batch.set(db.doc(`organizations/${orgId}/doctors/doc_demo_2`), {
    ...baseScope,
    doctorCode: 'DOC-1002',
    name: 'Dr. David Chen',
    specialization: 'Cardiology',
    discipline: 'Allopathic',
    qualifications: 'MD, FACC',
    registrationLabel: 'Medical License',
    registrationNumber: 'TX-91045',
    phone: '+1 (555) 301-2233',
    email: 'd.chen@greenfieldclinic.example',
    chamberInfo: 'Suite 208, Cardiac Center',
    consultationFee: 160,
    followUpFee: 95,
    experienceYears: 10,
    slotDurationMinutes: 20,
    availableDays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
    morningShift: '10:00-13:00',
    eveningShift: '14:30-17:30',
    breakTime: '13:00-14:00',
    leaveDates: [],
    emergencyAvailable: false,
    status: 'active',
  });

  // 5. Patients
  batch.set(db.doc(`organizations/${orgId}/patients/pat_demo_1`), {
    ...baseScope,
    patientCode: 'PAT-1001',
    name: 'Elena Morales',
    gender: 'female',
    dob: '1992-04-18',
    age: 34,
    bloodGroup: 'O+',
    phone: '+1 (555) 410-9901',
    email: 'elena.morales@example.com',
    address: '712 Cedar Park Ave, Austin, TX',
    emergencyContact: 'Carlos Morales (+1 555-410-9902)',
    guardianName: 'Carlos Morales',
    medicalHistory: 'Seasonal allergic rhinitis',
    allergies: 'None known',
    existingDiseases: 'Allergic Rhinitis',
    assignedDoctorId: 'doc_demo_1',
    assignedDoctorName: 'Dr. Sarah Jenkins',
    patientAuthUid: ownerUid,
    notes: 'Prefers morning slots.',
    status: 'active',
  });

  batch.set(db.doc(`organizations/${orgId}/patients/pat_demo_2`), {
    ...baseScope,
    patientCode: 'PAT-1002',
    name: 'Marcus Reed',
    gender: 'male',
    dob: '1979-09-04',
    age: 47,
    bloodGroup: 'B+',
    phone: '+1 (555) 410-8840',
    email: 'marcus.reed@example.com',
    address: '1908 Maple Ridge Rd, Austin, TX',
    emergencyContact: 'Claire Reed (+1 555-410-8841)',
    guardianName: 'Claire Reed',
    medicalHistory: 'Mild hypertension since 2023',
    allergies: 'Penicillin',
    existingDiseases: 'Hypertension',
    assignedDoctorId: 'doc_demo_2',
    assignedDoctorName: 'Dr. David Chen',
    patientAuthUid: '',
    notes: 'Quarterly lipid & BP follow-up.',
    status: 'active',
  });

  // 6. Appointments
  batch.set(db.doc(`organizations/${orgId}/appointments/apt_demo_1`), {
    ...baseScope,
    patientAuthUid: ownerUid,
    appointmentCode: 'APT-1001',
    tokenNumber: 1,
    patientId: 'pat_demo_1',
    patientName: 'Elena Morales',
    patientCode: 'PAT-1001',
    doctorId: 'doc_demo_1',
    doctorName: 'Dr. Sarah Jenkins',
    branchId,
    date: today,
    timeSlot: '09:30',
    visitType: 'new',
    status: 'completed',
    consultationFee: 120,
    reason: 'Persistent seasonal sinus congestion',
    notes: 'Prescription finalized.',
  });

  batch.set(db.doc(`organizations/${orgId}/appointments/apt_demo_2`), {
    ...baseScope,
    patientAuthUid: '',
    appointmentCode: 'APT-1002',
    tokenNumber: 2,
    patientId: 'pat_demo_2',
    patientName: 'Marcus Reed',
    patientCode: 'PAT-1002',
    doctorId: 'doc_demo_2',
    doctorName: 'Dr. David Chen',
    branchId,
    date: today,
    timeSlot: '10:30',
    visitType: 'follow_up',
    status: 'checked_in',
    consultationFee: 95,
    reason: 'Quarterly blood pressure review',
    notes: 'Vitals recorded at triage.',
  });

  // 7. Finalized Digital Prescription
  batch.set(db.doc(`organizations/${orgId}/prescriptions/rx_demo_1`), {
    ...baseScope,
    patientAuthUid: ownerUid,
    rxNumber: 'RX-1001',
    appointmentId: 'apt_demo_1',
    patientId: 'pat_demo_1',
    patientName: 'Elena Morales',
    patientCode: 'PAT-1001',
    patientAge: 34,
    patientGender: 'female',
    doctorId: 'doc_demo_1',
    doctorName: 'Dr. Sarah Jenkins',
    doctorQualifications: 'MD, FACP',
    doctorRegistration: 'TX-88412',
    doctorSpecialization: 'Internal Medicine',
    templateType: 'general_a4',
    vitals: { weight: '64 kg', bp: '120/80', pulse: '74 bpm', temperature: '98.4 F' },
    chiefComplaints: 'Nasal congestion and mild evening cough for 4 days.',
    clinicalFindings: 'Clear lungs bilaterally; mild nasal turbinate swelling.',
    diagnosis: 'Allergic Rhinitis',
    investigationAdvice: 'CBC with ESR if symptoms persist past 10 days.',
    treatmentPlan: 'Saline nasal rinse twice daily and avoid dust exposure.',
    followUpDate: todayISO(14),
    medicines: [
      {
        name: 'Cetirizine 10mg',
        genericName: 'Cetirizine Hydrochloride',
        dosage: '10mg',
        route: 'Oral',
        frequency: '0+0+1',
        duration: '7 days',
        quantity: '7 tabs',
        instructions: 'At bedtime',
      },
      {
        name: 'Omeprazole 20mg',
        genericName: 'Omeprazole',
        dosage: '20mg',
        route: 'Oral',
        frequency: '1+0+0',
        duration: '14 days',
        quantity: '14 caps',
        instructions: '30 mins before breakfast',
      },
    ],
    digitalSignature: 'Dr. Sarah Jenkins, MD',
    status: 'finalized',
  });

  // 8. Lab Test Catalog & Pharmacy Inventory
  batch.set(db.doc(`organizations/${orgId}/labTests/labt_demo_1`), {
    ...baseScope,
    testCode: 'LAB-101',
    name: 'Complete Blood Count (CBC)',
    category: 'Hematology',
    sampleType: 'Whole Blood (EDTA)',
    price: 35,
    normalRange: 'WBC 4.0-11.0 x10^9/L | Hb 12.0-16.0 g/dL',
    unit: 'g/dL',
    turnaroundHours: 4,
    active: true,
  });

  batch.set(db.doc(`organizations/${orgId}/pharmacyInventory/phm_demo_1`), {
    ...baseScope,
    brandName: 'Cetirizine 10mg',
    genericName: 'Cetirizine Hydrochloride',
    manufacturer: 'Apex Pharma',
    batchNumber: 'BCH-2026-88',
    barcode: '8901122334455',
    supplierName: 'MedCore Distributors',
    purchasePrice: 4,
    sellingPrice: 9.5,
    stockQty: 140,
    reorderLevel: 30,
    expiryDate: todayISO(420),
    status: 'active',
  });

  batch.set(db.doc(`organizations/${orgId}/pharmacyInventory/phm_demo_2`), {
    ...baseScope,
    brandName: 'Omeprazole 20mg',
    genericName: 'Omeprazole',
    manufacturer: 'NovaCare Labs',
    batchNumber: 'BCH-2026-41',
    barcode: '8901122334499',
    supplierName: 'MedCore Distributors',
    purchasePrice: 6,
    sellingPrice: 14,
    stockQty: 18,
    reorderLevel: 25,
    expiryDate: todayISO(45),
    status: 'active',
  });

  // 9. Paid Consultation Invoice & Clinic Expense
  batch.set(db.doc(`organizations/${orgId}/invoices/inv_demo_1`), {
    ...baseScope,
    patientAuthUid: ownerUid,
    invoiceNumber: 'INV-1001',
    patientId: 'pat_demo_1',
    patientName: 'Elena Morales',
    patientCode: 'PAT-1001',
    branchId,
    items: [
      {
        category: 'consultation',
        description: 'Consultation — Dr. Sarah Jenkins',
        qty: 1,
        unitPrice: 120,
        total: 120,
      },
    ],
    subtotal: 120,
    discount: 0,
    taxRate: 0,
    taxAmount: 0,
    totalAmount: 120,
    paidAmount: 120,
    dueAmount: 0,
    status: 'paid',
    payments: [
      {
        id: 'pay_demo_1',
        amount: 120,
        method: 'card',
        reference: 'POS-44102',
        paidAt: new Date().toISOString(),
        recordedBy: ownerName,
      },
    ],
  });

  batch.set(db.doc(`organizations/${orgId}/expenses/exp_demo_1`), {
    ...baseScope,
    title: 'Diagnostic Lab Reagents & Consumables',
    category: 'Medical Supplies',
    amount: 45,
    expenseDate: today,
    paymentMethod: 'bank_transfer',
    vendorName: 'MedCore Distributors',
    notes: 'Monthly stock replenishment.',
  });

  await batch.commit();
  console.log(`Seed complete! Demo clinic "${orgId}" provisioned for ${ownerEmail} (${ownerUid}).`);
}

main().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
