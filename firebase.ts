import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged, User } from 'firebase/auth';
import {
  initializeFirestore,
  getFirestore,
  doc,
  collection,
  query,
  where,
  limit,
  getDoc,
  getDocs,
  getDocFromServer,
  getDocsFromServer,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  serverTimestamp,
  Unsubscribe
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

// Enable experimentalAutoDetectLongPolling so real-time sync stays reliable on mobile data networks & PWAs
let dbInstance;
try {
  dbInstance = initializeFirestore(
    app,
    { experimentalAutoDetectLongPolling: true },
    firebaseConfig.firestoreDatabaseId
  );
} catch {
  dbInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}
export const db = dbInstance;
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

function buildFirestoreErrorInfo(error: unknown, operationType: OperationType, path: string | null): FirestoreErrorInfo {
  return {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function logFirestoreError(error: unknown, operationType: OperationType, path: string | null): string {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  return errInfo.error;
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
testConnection();

// --- Defensive Payload Sanitizers matching firebase-blueprint.json ---
export function sanitizeDocId(rawId: string, prefix = 'ID'): string {
  const cleaned = String(rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_\-]/g, '_')
    .slice(0, 128);
  return cleaned || `${prefix}_${Date.now()}`;
}

function clampString(val: unknown, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

function safeNonNegNumber(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Number(n.toFixed(2)) : 0;
}

function isNotFoundError(err: unknown): boolean {
  const code = (err as any)?.code || '';
  const msg = err instanceof Error ? err.message : String(err || '');
  return code === 'not-found' || msg.includes('No document to update') || msg.includes('NOT_FOUND');
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutGoogle(): Promise<void> {
  verifiedProfileUids.clear();
  await signOut(auth);
}

export { onAuthStateChanged };
export type { User };

const inFlightProfilePromises = new Map<string, Promise<void>>();
const verifiedProfileUids = new Set<string>();

export async function ensureUserProfile(user: User): Promise<void> {
  const uid = sanitizeDocId(user.uid, 'USR');
  const existingPromise = inFlightProfilePromises.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const run = (async () => {
    const path = `users/${uid}`;
    const ref = doc(db, 'users', uid);
    try {
      const snap = await getDoc(ref);
      const displayName = clampString(user.displayName || user.email?.split('@')[0] || 'Pharmacy Owner', 120);
      if (!snap.exists()) {
        await setDoc(ref, {
          uid,
          displayName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(ref, {
          displayName,
          updatedAt: serverTimestamp(),
        });
      }
      verifiedProfileUids.add(uid);
    } catch (error) {
      // If a concurrent session just created the profile doc, verify it exists before failing
      try {
        const recheck = await getDoc(ref);
        if (recheck.exists()) {
          verifiedProfileUids.add(uid);
          return;
        }
      } catch {
        // Fall through to structured error handler
      }
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  })();

  inFlightProfilePromises.set(uid, run);
  try {
    await run;
  } finally {
    inFlightProfilePromises.delete(uid);
  }
}

async function ensureProfileReadyForWrite(uid: string): Promise<void> {
  if (verifiedProfileUids.has(uid)) return;
  const currentUser = auth.currentUser;
  if (currentUser && currentUser.uid === uid) {
    await ensureUserProfile(currentUser);
  }
}

function mapProductDocs(docs: any[]): any[] {
  const items = docs.map(d => {
    const data = d.data();
    return {
      id: data.id || d.id,
      name: data.name || '',
      price: Number(data.price || 0),
      quantity: Number(data.quantity || 0),
      category: data.category || '',
      expDate: data.expDate || '',
      _createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
    };
  });
  items.sort((a, b) => (a._createdAtMs || 0) - (b._createdAtMs || 0));
  return items;
}

function mapSaleDocs(docs: any[]): any[] {
  const items = docs.map(d => {
    const data = d.data();
    return {
      id: data.id || d.id,
      date: data.date || '',
      customerName: data.customerName || '',
      customerMobile: data.customerMobile || '',
      customerAddress: data.customerAddress || '',
      items: Array.isArray(data.items) ? data.items : [],
      subtotal: Number(data.subtotal || 0),
      discount: Number(data.discount || 0),
      totalAmount: Number(data.totalAmount || 0),
      paidAmount: Number(data.paidAmount || 0),
      dueAmount: Number(data.dueAmount || 0),
      paymentHistory: Array.isArray(data.paymentHistory) ? data.paymentHistory : [],
      _createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
    };
  });
  items.sort((a, b) => (a._createdAtMs || 0) - (b._createdAtMs || 0));
  return items;
}

function mapPurchaseDocs(docs: any[]): any[] {
  const items = docs.map(d => {
    const data = d.data();
    return {
      id: data.id || d.id,
      date: data.date || '',
      invoiceNo: data.invoiceNo || '',
      supplierName: data.supplierName || '',
      supplierMobile: data.supplierMobile || '',
      supplierAddress: data.supplierAddress || '',
      note: data.note || '',
      items: Array.isArray(data.items) ? data.items : [],
      subtotal: Number(data.subtotal || 0),
      discount: Number(data.discount || 0),
      totalAmount: Number(data.totalAmount || 0),
      paidAmount: Number(data.paidAmount || 0),
      dueAmount: Number(data.dueAmount || 0),
      paymentHistory: Array.isArray(data.paymentHistory) ? data.paymentHistory : [],
      _createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
    };
  });
  items.sort((a, b) => (a._createdAtMs || 0) - (b._createdAtMs || 0));
  return items;
}

export function subscribeProducts(
  uid: string,
  onData: (products: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/products`;
  const q = query(collection(db, 'users', uid, 'products'), where('ownerId', '==', uid), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(mapProductDocs(snapshot.docs));
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, path);
      if (onError) onError(error);
    }
  );
}

export function subscribeSales(
  uid: string,
  onData: (sales: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/sales`;
  const q = query(collection(db, 'users', uid, 'sales'), where('ownerId', '==', uid), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(mapSaleDocs(snapshot.docs));
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, path);
      if (onError) onError(error);
    }
  );
}

export async function fetchProductsFromServer(uid: string): Promise<any[]> {
  const path = `users/${uid}/products`;
  const q = query(collection(db, 'users', uid, 'products'), where('ownerId', '==', uid), limit(500));
  try {
    const snap = await getDocsFromServer(q);
    return mapProductDocs(snap.docs);
  } catch (err) {
    try {
      const snap = await getDocs(q);
      return mapProductDocs(snap.docs);
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr || err, OperationType.LIST, path);
    }
  }
}

export async function fetchSalesFromServer(uid: string): Promise<any[]> {
  const path = `users/${uid}/sales`;
  const q = query(collection(db, 'users', uid, 'sales'), where('ownerId', '==', uid), limit(500));
  try {
    const snap = await getDocsFromServer(q);
    return mapSaleDocs(snap.docs);
  } catch (err) {
    try {
      const snap = await getDocs(q);
      return mapSaleDocs(snap.docs);
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr || err, OperationType.LIST, path);
    }
  }
}

export function subscribePurchases(
  uid: string,
  onData: (purchases: any[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/purchases`;
  const q = query(collection(db, 'users', uid, 'purchases'), where('ownerId', '==', uid), limit(500));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(mapPurchaseDocs(snapshot.docs));
    },
    (error) => {
      logFirestoreError(error, OperationType.LIST, path);
      if (onError) onError(error);
    }
  );
}

export async function fetchPurchasesFromServer(uid: string): Promise<any[]> {
  const path = `users/${uid}/purchases`;
  const q = query(collection(db, 'users', uid, 'purchases'), where('ownerId', '==', uid), limit(500));
  try {
    const snap = await getDocsFromServer(q);
    return mapPurchaseDocs(snap.docs);
  } catch (err) {
    try {
      const snap = await getDocs(q);
      return mapPurchaseDocs(snap.docs);
    } catch (fallbackErr) {
      handleFirestoreError(fallbackErr || err, OperationType.LIST, path);
    }
  }
}

export interface ShopProfileSetting {
  shopName: string;
  shopLogo: string;
  shopAddress: string;
  shopPhone: string;
}

export function subscribeShopSetting(
  uid: string,
  onData: (setting: ShopProfileSetting | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const path = `users/${uid}/settings/shop`;
  const ref = doc(db, 'users', uid, 'settings', 'shop');
  return onSnapshot(
    ref,
    (snap) => {
      if (snap.exists()) {
        const data = snap.data();
        onData({
          shopName: data.shopName || 'M/S SONAR PHARMACY',
          shopLogo: data.shopLogo || '',
          shopAddress: data.shopAddress || '',
          shopPhone: data.shopPhone || '',
        });
      } else {
        onData(null);
      }
    },
    (error) => {
      logFirestoreError(error, OperationType.GET, path);
      if (onError) onError(error);
    }
  );
}

export async function createProductDoc(uid: string, product: any): Promise<string> {
  await ensureProfileReadyForWrite(uid);
  const productId = sanitizeDocId(product.id || Date.now().toString(), 'PROD');
  const path = `users/${uid}/products/${productId}`;
  const ref = doc(db, 'users', uid, 'products', productId);
  const name = clampString(product.name || 'Unnamed Product', 200) || 'Unnamed Product';
  try {
    await setDoc(ref, {
      id: productId,
      ownerId: uid,
      name,
      price: safeNonNegNumber(product.price),
      quantity: safeNonNegNumber(product.quantity),
      category: clampString(product.category, 80),
      expDate: clampString(product.expDate, 32),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return productId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateProductDoc(uid: string, product: any): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const productId = sanitizeDocId(product.id, 'PROD');
  const path = `users/${uid}/products/${productId}`;
  const ref = doc(db, 'users', uid, 'products', productId);
  const name = clampString(product.name || 'Unnamed Product', 200) || 'Unnamed Product';
  try {
    await updateDoc(ref, {
      name,
      price: safeNonNegNumber(product.price),
      quantity: safeNonNegNumber(product.quantity),
      category: clampString(product.category, 80),
      expDate: clampString(product.expDate, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      await createProductDoc(uid, { ...product, id: productId });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateProductStockDoc(
  uid: string,
  productIdRaw: string,
  quantity: number,
  fallbackProduct?: any
): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const productId = sanitizeDocId(productIdRaw, 'PROD');
  const path = `users/${uid}/products/${productId}`;
  const ref = doc(db, 'users', uid, 'products', productId);
  try {
    await updateDoc(ref, {
      quantity: safeNonNegNumber(quantity),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error) && fallbackProduct) {
      await createProductDoc(uid, { ...fallbackProduct, id: productId, quantity });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteProductDoc(uid: string, productIdRaw: string): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const productId = sanitizeDocId(productIdRaw, 'PROD');
  const path = `users/${uid}/products/${productId}`;
  const ref = doc(db, 'users', uid, 'products', productId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    if (isNotFoundError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeSaleItems(rawItems: any[]): any[] {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, 200) : [];
  if (list.length === 0) {
    return [{ id: 'item', name: 'Item', price: 0, cartQty: 1 }];
  }
  return list.map((item, idx) => {
    const clean: Record<string, any> = {
      id: sanitizeDocId(item?.id || `item_${idx}`, 'ITEM'),
      name: clampString(item?.name || 'Item', 200) || 'Item',
      price: safeNonNegNumber(item?.price),
      cartQty: Math.max(1, Math.round(safeNonNegNumber(item?.cartQty) || 1)),
      category: clampString(item?.category, 80),
      expDate: clampString(item?.expDate, 32),
    };
    if (item?.dosage) clean.dosage = clampString(item.dosage, 60);
    if (item?.timing) clean.timing = clampString(item.timing, 60);
    if (item?.duration) clean.duration = clampString(item.duration, 60);
    if (item?.instruction) clean.instruction = clampString(item.instruction, 200);
    if (item?.patientAge) clean.patientAge = clampString(item.patientAge, 30);
    if (item?.patientGender) clean.patientGender = clampString(item.patientGender, 30);
    if (item?.rxAdvice) clean.rxAdvice = clampString(item.rxAdvice, 300);
    return clean;
  });
}

function sanitizePaymentHistory(rawHistory: any[]): any[] {
  if (!Array.isArray(rawHistory)) return [];
  return rawHistory.slice(0, 100).map((entry) => ({
    date: clampString(entry?.date || new Date().toLocaleString(), 80),
    amount: safeNonNegNumber(entry?.amount),
    note: clampString(entry?.note || 'Due Payment', 150),
  }));
}

export async function createSaleDoc(uid: string, sale: any): Promise<string> {
  await ensureProfileReadyForWrite(uid);
  const saleId = sanitizeDocId(sale.id || `INV-${Date.now().toString().slice(-6)}`, 'INV');
  const path = `users/${uid}/sales/${saleId}`;
  const ref = doc(db, 'users', uid, 'sales', saleId);
  try {
    await setDoc(ref, {
      id: saleId,
      ownerId: uid,
      date: clampString(sale.date || new Date().toLocaleString(), 80) || new Date().toLocaleString(),
      customerName: clampString(sale.customerName, 150),
      customerMobile: clampString(sale.customerMobile, 40),
      customerAddress: clampString(sale.customerAddress, 300),
      items: sanitizeSaleItems(sale.items),
      subtotal: safeNonNegNumber(sale.subtotal),
      discount: safeNonNegNumber(sale.discount),
      totalAmount: safeNonNegNumber(sale.totalAmount),
      paidAmount: safeNonNegNumber(sale.paidAmount),
      dueAmount: safeNonNegNumber(sale.dueAmount),
      paymentHistory: sanitizePaymentHistory(sale.paymentHistory),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return saleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateSaleDuePaymentDoc(
  uid: string,
  saleIdRaw: string,
  paidAmount: number,
  dueAmount: number,
  paymentHistory: any[],
  fallbackSale?: any
): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const saleId = sanitizeDocId(saleIdRaw, 'INV');
  const path = `users/${uid}/sales/${saleId}`;
  const ref = doc(db, 'users', uid, 'sales', saleId);
  try {
    await updateDoc(ref, {
      paidAmount: safeNonNegNumber(paidAmount),
      dueAmount: safeNonNegNumber(dueAmount),
      paymentHistory: sanitizePaymentHistory(paymentHistory),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error) && fallbackSale) {
      await createSaleDoc(uid, { ...fallbackSale, id: saleId, paidAmount, dueAmount, paymentHistory });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateSaleDetailsDoc(uid: string, sale: any): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const saleId = sanitizeDocId(sale.id, 'INV');
  const path = `users/${uid}/sales/${saleId}`;
  const ref = doc(db, 'users', uid, 'sales', saleId);
  try {
    await updateDoc(ref, {
      customerName: clampString(sale.customerName, 150),
      customerMobile: clampString(sale.customerMobile, 40),
      customerAddress: clampString(sale.customerAddress, 300),
      items: sanitizeSaleItems(sale.items),
      subtotal: safeNonNegNumber(sale.subtotal),
      discount: safeNonNegNumber(sale.discount),
      totalAmount: safeNonNegNumber(sale.totalAmount),
      paidAmount: safeNonNegNumber(sale.paidAmount),
      dueAmount: safeNonNegNumber(sale.dueAmount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      await createSaleDoc(uid, { ...sale, id: saleId });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

function sanitizePurchaseItems(rawItems: any[]): any[] {
  const list = Array.isArray(rawItems) ? rawItems.slice(0, 200) : [];
  if (list.length === 0) {
    return [{ id: 'item', name: 'Item', purchasePrice: 0, sellPrice: 0, purchaseQty: 1, category: '', expDate: '' }];
  }
  return list.map((item, idx) => ({
    id: sanitizeDocId(item?.id || `pitem_${idx}`, 'PITEM'),
    name: clampString(item?.name || 'Item', 200) || 'Item',
    purchasePrice: safeNonNegNumber(item?.purchasePrice ?? item?.price),
    sellPrice: safeNonNegNumber(item?.sellPrice ?? item?.price),
    purchaseQty: Math.max(1, Math.round(safeNonNegNumber(item?.purchaseQty ?? item?.qty ?? 1) || 1)),
    category: clampString(item?.category, 80),
    expDate: clampString(item?.expDate, 32),
  }));
}

export async function createPurchaseDoc(uid: string, purchase: any): Promise<string> {
  await ensureProfileReadyForWrite(uid);
  const purchaseId = sanitizeDocId(purchase.id || `PUR-${Date.now().toString().slice(-6)}`, 'PUR');
  const path = `users/${uid}/purchases/${purchaseId}`;
  const ref = doc(db, 'users', uid, 'purchases', purchaseId);
  try {
    await setDoc(ref, {
      id: purchaseId,
      ownerId: uid,
      date: clampString(purchase.date || new Date().toLocaleString(), 80) || new Date().toLocaleString(),
      invoiceNo: clampString(purchase.invoiceNo, 80),
      supplierName: clampString(purchase.supplierName, 150),
      supplierMobile: clampString(purchase.supplierMobile, 40),
      supplierAddress: clampString(purchase.supplierAddress, 300),
      note: clampString(purchase.note, 300),
      items: sanitizePurchaseItems(purchase.items),
      subtotal: safeNonNegNumber(purchase.subtotal),
      discount: safeNonNegNumber(purchase.discount),
      totalAmount: safeNonNegNumber(purchase.totalAmount),
      paidAmount: safeNonNegNumber(purchase.paidAmount),
      dueAmount: safeNonNegNumber(purchase.dueAmount),
      paymentHistory: sanitizePaymentHistory(purchase.paymentHistory),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return purchaseId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updatePurchaseDuePaymentDoc(
  uid: string,
  purchaseIdRaw: string,
  paidAmount: number,
  dueAmount: number,
  paymentHistory: any[],
  fallbackPurchase?: any
): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const purchaseId = sanitizeDocId(purchaseIdRaw, 'PUR');
  const path = `users/${uid}/purchases/${purchaseId}`;
  const ref = doc(db, 'users', uid, 'purchases', purchaseId);
  try {
    await updateDoc(ref, {
      paidAmount: safeNonNegNumber(paidAmount),
      dueAmount: safeNonNegNumber(dueAmount),
      paymentHistory: sanitizePaymentHistory(paymentHistory),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error) && fallbackPurchase) {
      await createPurchaseDoc(uid, { ...fallbackPurchase, id: purchaseId, paidAmount, dueAmount, paymentHistory });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updatePurchaseDetailsDoc(uid: string, purchase: any): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const purchaseId = sanitizeDocId(purchase.id, 'PUR');
  const path = `users/${uid}/purchases/${purchaseId}`;
  const ref = doc(db, 'users', uid, 'purchases', purchaseId);
  try {
    await updateDoc(ref, {
      invoiceNo: clampString(purchase.invoiceNo, 80),
      supplierName: clampString(purchase.supplierName, 150),
      supplierMobile: clampString(purchase.supplierMobile, 40),
      supplierAddress: clampString(purchase.supplierAddress, 300),
      note: clampString(purchase.note, 300),
      items: sanitizePurchaseItems(purchase.items),
      subtotal: safeNonNegNumber(purchase.subtotal),
      discount: safeNonNegNumber(purchase.discount),
      totalAmount: safeNonNegNumber(purchase.totalAmount),
      paidAmount: safeNonNegNumber(purchase.paidAmount),
      dueAmount: safeNonNegNumber(purchase.dueAmount),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (isNotFoundError(error)) {
      await createPurchaseDoc(uid, { ...purchase, id: purchaseId });
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deletePurchaseDoc(uid: string, purchaseIdRaw: string): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const purchaseId = sanitizeDocId(purchaseIdRaw, 'PUR');
  const path = `users/${uid}/purchases/${purchaseId}`;
  const ref = doc(db, 'users', uid, 'purchases', purchaseId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    if (isNotFoundError(error)) return;
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveShopProfileDoc(
  uid: string,
  profile: Partial<ShopProfileSetting>
): Promise<void> {
  await ensureProfileReadyForWrite(uid);
  const path = `users/${uid}/settings/shop`;
  const ref = doc(db, 'users', uid, 'settings', 'shop');
  try {
    const snap = await getDoc(ref);
    const existing = snap.exists() ? snap.data() : {};
    const shopName = clampString(
      profile.shopName !== undefined ? profile.shopName : (existing.shopName || 'M/S SONAR PHARMACY'),
      120
    ) || 'M/S SONAR PHARMACY';
    const rawLogo = profile.shopLogo !== undefined ? profile.shopLogo : (existing.shopLogo || '');
    const shopLogo = typeof rawLogo === 'string' && rawLogo.length <= 350000 ? rawLogo : '';
    const shopAddress = clampString(
      profile.shopAddress !== undefined ? profile.shopAddress : (existing.shopAddress || ''),
      300
    );
    const shopPhone = clampString(
      profile.shopPhone !== undefined ? profile.shopPhone : (existing.shopPhone || ''),
      60
    );

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        shopName,
        shopLogo,
        shopAddress,
        shopPhone,
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        shopName,
        shopLogo,
        shopAddress,
        shopPhone,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveShopLogoDoc(uid: string, shopLogo: string): Promise<void> {
  return saveShopProfileDoc(uid, { shopLogo });
}

export async function uploadLocalDataToCloud(
  uid: string,
  localProducts: any[],
  localSales: any[],
  existingCloudProductIds: Set<string>,
  existingCloudSaleIds: Set<string>,
  localPurchases: any[] = [],
  existingCloudPurchaseIds: Set<string> = new Set()
): Promise<{ uploadedProducts: number; uploadedSales: number; uploadedPurchases: number; failedCount: number }> {
  await ensureProfileReadyForWrite(uid);
  let uploadedProducts = 0;
  let uploadedSales = 0;
  let uploadedPurchases = 0;
  let failedCount = 0;

  for (let i = 0; i < localProducts.length; i++) {
    const p = localProducts[i];
    if (!p || typeof p !== 'object') continue;
    const safeId = sanitizeDocId(p.id || `PROD_${Date.now()}_${i}`, 'PROD');
    if (!existingCloudProductIds.has(safeId)) {
      try {
        await createProductDoc(uid, { ...p, id: safeId });
        existingCloudProductIds.add(safeId);
        uploadedProducts++;
      } catch (err) {
        failedCount++;
        console.error('Failed to upload product:', safeId, err);
      }
    }
  }

  for (let i = 0; i < localSales.length; i++) {
    const s = localSales[i];
    if (!s || typeof s !== 'object') continue;
    const safeId = sanitizeDocId(s.id || `INV_${Date.now()}_${i}`, 'INV');
    if (!existingCloudSaleIds.has(safeId)) {
      try {
        await createSaleDoc(uid, { ...s, id: safeId });
        existingCloudSaleIds.add(safeId);
        uploadedSales++;
      } catch (err) {
        failedCount++;
        console.error('Failed to upload sale:', safeId, err);
      }
    }
  }

  for (let i = 0; i < localPurchases.length; i++) {
    const pur = localPurchases[i];
    if (!pur || typeof pur !== 'object') continue;
    const safeId = sanitizeDocId(pur.id || `PUR_${Date.now()}_${i}`, 'PUR');
    if (!existingCloudPurchaseIds.has(safeId)) {
      try {
        await createPurchaseDoc(uid, { ...pur, id: safeId });
        existingCloudPurchaseIds.add(safeId);
        uploadedPurchases++;
      } catch (err) {
        failedCount++;
        console.error('Failed to upload purchase:', safeId, err);
      }
    }
  }

  return { uploadedProducts, uploadedSales, uploadedPurchases, failedCount };
}
