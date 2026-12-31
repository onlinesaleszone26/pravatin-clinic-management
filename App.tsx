declare const google: any;
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { ArrowLeft, ShoppingCart, PlusCircle, Printer, Save, Search, Trash2, CheckCircle2, User, Lock, LogOut, Download, LayoutDashboard, History, Package, AlertTriangle, Edit2, Menu, X, Users, Plus, Minus, Clock, Cloud, CloudOff, UploadCloud, RefreshCw, FileText, Calculator, Truck } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  auth,
  signInWithGoogle,
  signOutGoogle,
  onAuthStateChanged,
  ensureUserProfile,
  subscribeProducts,
  subscribeSales,
  subscribePurchases,
  subscribeShopSetting,
  fetchProductsFromServer,
  fetchSalesFromServer,
  fetchPurchasesFromServer,
  createProductDoc,
  updateProductDoc,
  updateProductStockDoc,
  deleteProductDoc,
  createSaleDoc,
  updateSaleDuePaymentDoc,
  updateSaleDetailsDoc,
  createPurchaseDoc,
  updatePurchaseDuePaymentDoc,
  updatePurchaseDetailsDoc,
  deletePurchaseDoc,
  saveShopLogoDoc,
  saveShopProfileDoc,
  uploadLocalDataToCloud,
  sanitizeDocId,
  type User as FirebaseUser,
} from './firebase';
import { PWAInstallButton, OfflineIndicator } from './components/PWAControls';
import { PrescriptionView } from './components/PrescriptionView';
import { CalculatorModal } from './components/CalculatorModal';
import { PurchaseView, type PurchaseRecord } from './components/PurchaseView';



// --- Google Apps Script Server Communication ---
// This safely checks if it's running inside Google Apps Script or locally
const server = {
  getProducts: () => new Promise(resolve => {
    if (typeof google !== 'undefined' && google.script) {
      google.script.run.withSuccessHandler((res) => resolve(JSON.parse(res))).getProducts();
    } else {
      resolve(JSON.parse(localStorage.getItem('pharmacy_products') || '[]'));
    }
  }),
  saveProducts: (products) => new Promise(resolve => {
    if (typeof google !== 'undefined' && google.script) {
      google.script.run.withSuccessHandler(resolve).saveProducts(JSON.stringify(products));
    } else {
      localStorage.setItem('pharmacy_products', JSON.stringify(products));
      resolve(true);
    }
  }),
  getSales: () => new Promise(resolve => {
    if (typeof google !== 'undefined' && google.script) {
      google.script.run.withSuccessHandler((res) => resolve(JSON.parse(res))).getSales();
    } else {
      resolve(JSON.parse(localStorage.getItem('pharmacy_sales') || '[]'));
    }
  }),
  saveSales: (sales) => new Promise(resolve => {
    if (typeof google !== 'undefined' && google.script) {
      google.script.run.withSuccessHandler(resolve).saveSales(JSON.stringify(sales));
    } else {
      localStorage.setItem('pharmacy_sales', JSON.stringify(sales));
      resolve(true);
    }
  }),
  getPurchases: () => new Promise(resolve => {
    resolve(JSON.parse(localStorage.getItem('pharmacy_purchases') || '[]'));
  }),
  savePurchases: (purchases: any[]) => new Promise(resolve => {
    localStorage.setItem('pharmacy_purchases', JSON.stringify(purchases));
    resolve(true);
  })
};

export default function App() {
  const [activeTab, setActiveTab] = useState<'sell' | 'purchase' | 'add' | 'prescription' | 'admin' | 'history' | 'inventory' | 'customers'>('sell');
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminPassword, setAdminPassword] = useState(() => localStorage.getItem('adminPassword') || 'admin123');
  const [shopLogo, setShopLogo] = useState<string | null>(() => localStorage.getItem('shopLogo') || null);
  const [shopName, setShopName] = useState<string>(() => localStorage.getItem('shopName') || 'M/S SONAR PHARMACY');
  const [shopAddress, setShopAddress] = useState<string>(() => localStorage.getItem('shopAddress') || 'KAZIPAR KATHALTOLI BAZAR ATRAI, NAOGAON');
  const [shopPhone, setShopPhone] = useState<string>(() => localStorage.getItem('shopPhone') || '01740954846');

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);
  const [products, setProducts] = useState<any[]>([]);
  const [sales, setSales] = useState<any[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  const [preselectedCustomer, setPreselectedCustomer] = useState<{ name: string; mobile: string; address: string } | null>(null);
  const [editingRxSale, setEditingRxSale] = useState<any | null>(null);

  // Firebase Cloud Sync state
  const [authUser, setAuthUser] = useState<FirebaseUser | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState(false);
  const [isLiveConnected, setIsLiveConnected] = useState(false);
  const [cloudSyncError, setCloudSyncError] = useState('');
  const [isUploadingLocal, setIsUploadingLocal] = useState(false);
  const [pendingLocalCount, setPendingLocalCount] = useState(0);
  const [syncRevision, setSyncRevision] = useState(0);

  const preLoginLocalRef = useRef<{ products: any[]; sales: any[]; purchases: any[]; shopLogo: string | null }>({
    products: [],
    sales: [],
    purchases: [],
    shopLogo: null,
  });
  const cloudProductsRef = useRef<any[] | null>(null);
  const cloudSalesRef = useRef<any[] | null>(null);
  const cloudPurchasesRef = useRef<any[] | null>(null);
  const autoMigratedUidRef = useRef<string | null>(null);
  const isLiveConnectedRef = useRef(false);
  const isFlushingPendingRef = useRef(false);

  const readPendingQueue = (): { products: Record<string, any>; sales: Record<string, any>; purchases: Record<string, any> } => {
    try {
      const raw = localStorage.getItem('pharmacy_pending_sync_v1');
      if (!raw) return { products: {}, sales: {}, purchases: {} };
      const parsed = JSON.parse(raw);
      return {
        products: parsed?.products && typeof parsed.products === 'object' ? parsed.products : {},
        sales: parsed?.sales && typeof parsed.sales === 'object' ? parsed.sales : {},
        purchases: parsed?.purchases && typeof parsed.purchases === 'object' ? parsed.purchases : {},
      };
    } catch {
      return { products: {}, sales: {}, purchases: {} };
    }
  };

  const countPendingQueue = (q: { products: Record<string, any>; sales: Record<string, any>; purchases: Record<string, any> }) =>
    Object.keys(q.products).length + Object.keys(q.sales).length + Object.keys(q.purchases).length;

  const writePendingQueue = (q: { products: Record<string, any>; sales: Record<string, any>; purchases: Record<string, any> }) => {
    try {
      const count = countPendingQueue(q);
      if (count === 0) {
        localStorage.removeItem('pharmacy_pending_sync_v1');
      } else {
        localStorage.setItem('pharmacy_pending_sync_v1', JSON.stringify(q));
      }
      setPendingLocalCount(prev => Math.max(count, count === 0 ? 0 : prev));
    } catch {
      // Ignore storage quota errors
    }
  };

  const queuePendingProduct = (product: any) => {
    const safeId = sanitizeDocId(product?.id || Date.now().toString(), 'PROD');
    const q = readPendingQueue();
    q.products[safeId] = { ...product, id: safeId };
    writePendingQueue(q);
    setPendingLocalCount(countPendingQueue(q));
  };

  const queuePendingSale = (sale: any) => {
    const safeId = sanitizeDocId(sale?.id || `INV-${Date.now().toString().slice(-6)}`, 'INV');
    const q = readPendingQueue();
    q.sales[safeId] = { ...sale, id: safeId };
    writePendingQueue(q);
    setPendingLocalCount(countPendingQueue(q));
  };

  const queuePendingPurchase = (purchase: any) => {
    const safeId = sanitizeDocId(purchase?.id || `PUR-${Date.now().toString().slice(-6)}`, 'PUR');
    const q = readPendingQueue();
    q.purchases[safeId] = { ...purchase, id: safeId };
    writePendingQueue(q);
    setPendingLocalCount(countPendingQueue(q));
  };

  const clearPendingProduct = (productId: string) => {
    const safeId = sanitizeDocId(productId, 'PROD');
    const q = readPendingQueue();
    if (q.products[safeId]) {
      delete q.products[safeId];
      writePendingQueue(q);
      setPendingLocalCount(countPendingQueue(q));
    }
  };

  const clearPendingSale = (saleId: string) => {
    const safeId = sanitizeDocId(saleId, 'INV');
    const q = readPendingQueue();
    if (q.sales[safeId]) {
      delete q.sales[safeId];
      writePendingQueue(q);
      setPendingLocalCount(countPendingQueue(q));
    }
  };

  const clearPendingPurchase = (purchaseId: string) => {
    const safeId = sanitizeDocId(purchaseId, 'PUR');
    const q = readPendingQueue();
    if (q.purchases[safeId]) {
      delete q.purchases[safeId];
      writePendingQueue(q);
      setPendingLocalCount(countPendingQueue(q));
    }
  };

  const mergeWithPendingProducts = (cloudList: any[]) => {
    const q = readPendingQueue();
    const pendingEntries = Object.values(q.products);
    if (pendingEntries.length === 0) return cloudList;
    const map = new Map<string, any>();
    cloudList.forEach(p => map.set(sanitizeDocId(p.id, 'PROD'), p));
    pendingEntries.forEach(p => map.set(sanitizeDocId(p.id, 'PROD'), p));
    return Array.from(map.values());
  };

  const mergeWithPendingSales = (cloudList: any[]) => {
    const q = readPendingQueue();
    const pendingEntries = Object.values(q.sales);
    if (pendingEntries.length === 0) return cloudList;
    const map = new Map<string, any>();
    cloudList.forEach(s => map.set(sanitizeDocId(s.id, 'INV'), s));
    pendingEntries.forEach(s => map.set(sanitizeDocId(s.id, 'INV'), s));
    return Array.from(map.values());
  };

  const mergeWithPendingPurchases = (cloudList: PurchaseRecord[]): PurchaseRecord[] => {
    const q = readPendingQueue();
    const pendingEntries = Object.values(q.purchases);
    if (pendingEntries.length === 0) return cloudList;
    const map = new Map<string, PurchaseRecord>();
    cloudList.forEach(p => map.set(sanitizeDocId(p.id, 'PUR'), p));
    pendingEntries.forEach(p => map.set(sanitizeDocId(p.id, 'PUR'), p));
    return Array.from(map.values());
  };

  const flushPendingQueueToCloud = async (uid: string): Promise<{ syncedProducts: number; syncedSales: number; syncedPurchases: number; remaining: number }> => {
    if (isFlushingPendingRef.current) {
      const qNow = readPendingQueue();
      return { syncedProducts: 0, syncedSales: 0, syncedPurchases: 0, remaining: countPendingQueue(qNow) };
    }
    const q = readPendingQueue();
    const prodEntries = Object.entries(q.products);
    const saleEntries = Object.entries(q.sales);
    const purchaseEntries = Object.entries(q.purchases);
    if (prodEntries.length === 0 && saleEntries.length === 0 && purchaseEntries.length === 0) {
      return { syncedProducts: 0, syncedSales: 0, syncedPurchases: 0, remaining: 0 };
    }

    isFlushingPendingRef.current = true;
    let syncedProducts = 0;
    let syncedSales = 0;
    let syncedPurchases = 0;
    try {
      for (const [id, prod] of prodEntries) {
        try {
          await updateProductDoc(uid, { ...prod, id });
          delete q.products[id];
          syncedProducts++;
        } catch (err) {
          console.error('Pending product sync failed:', id, err);
        }
      }
      for (const [id, sale] of saleEntries) {
        try {
          await updateSaleDetailsDoc(uid, { ...sale, id });
          if (Array.isArray(sale.paymentHistory) && sale.paymentHistory.length > 0) {
            await updateSaleDuePaymentDoc(uid, id, sale.paidAmount || 0, sale.dueAmount || 0, sale.paymentHistory, sale);
          }
          delete q.sales[id];
          syncedSales++;
        } catch (err) {
          console.error('Pending sale sync failed:', id, err);
        }
      }
      for (const [id, pur] of purchaseEntries) {
        try {
          await updatePurchaseDetailsDoc(uid, { ...pur, id });
          if (Array.isArray(pur.paymentHistory) && pur.paymentHistory.length > 0) {
            await updatePurchaseDuePaymentDoc(uid, id, pur.paidAmount || 0, pur.dueAmount || 0, pur.paymentHistory, { ...pur, id });
          }
          delete q.purchases[id];
          syncedPurchases++;
        } catch (err) {
          console.error('Pending purchase sync failed:', id, err);
        }
      }
      writePendingQueue(q);
      const remaining = countPendingQueue(q);
      setPendingLocalCount(remaining);
      return { syncedProducts, syncedSales, syncedPurchases, remaining };
    } finally {
      isFlushingPendingRef.current = false;
    }
  };

  // Load local / Apps Script data on startup
  useEffect(() => {
    Promise.all([server.getProducts(), server.getSales(), server.getPurchases()]).then(([loadedProducts, loadedSales, loadedPurchases]: any) => {
      const safeProducts = Array.isArray(loadedProducts) ? loadedProducts : [];
      const safeSales = Array.isArray(loadedSales) ? loadedSales : [];
      const safePurchases = Array.isArray(loadedPurchases) ? loadedPurchases : [];
      setProducts(safeProducts);
      setSales(safeSales);
      setPurchases(safePurchases);
      setIsLoadingData(false);
    });
  }, []);

  // Mirror state to localStorage / Apps Script whenever data changes (keeps offline cache warm)
  useEffect(() => {
    if (!isLoadingData) {
      server.saveProducts(products);
    }
  }, [products, isLoadingData]);

  useEffect(() => {
    if (!isLoadingData) {
      server.saveSales(sales);
    }
  }, [sales, isLoadingData]);

  useEffect(() => {
    if (!isLoadingData) {
      server.savePurchases(purchases);
    }
  }, [purchases, isLoadingData]);

  const [notification, setNotification] = useState('');

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(''), 3500);
  };

  // Recompute unsynced local items count and auto-migrate if cloud is completely empty on first sign-in
  const evaluateLocalMigration = async (uid: string) => {
    if (cloudProductsRef.current === null || cloudSalesRef.current === null) return;
    const cloudProdIds = new Set<string>(cloudProductsRef.current.map(p => sanitizeDocId(p.id, 'PROD')));
    const cloudSaleIds = new Set<string>(cloudSalesRef.current.map(s => sanitizeDocId(s.id, 'INV')));
    const cloudPurchaseIds = new Set<string>((cloudPurchasesRef.current || []).map(p => sanitizeDocId(p.id, 'PUR')));

    const localProds = preLoginLocalRef.current.products || [];
    const localSales = preLoginLocalRef.current.sales || [];
    const localPurchases = preLoginLocalRef.current.purchases || [];

    const missingProds = localProds.filter(p => !cloudProdIds.has(sanitizeDocId(p?.id, 'PROD')));
    const missingSales = localSales.filter(s => !cloudSaleIds.has(sanitizeDocId(s?.id, 'INV')));
    const missingPurchases = localPurchases.filter(p => !cloudPurchaseIds.has(sanitizeDocId(p?.id, 'PUR')));
    const pendingQ = readPendingQueue();
    const pendingQueueCount = countPendingQueue(pendingQ);
    const missingTotal = missingProds.length + missingSales.length + missingPurchases.length;
    setPendingLocalCount(missingTotal + pendingQueueCount);

    try {
      if (missingTotal > 0) {
        localStorage.setItem(
          'pharmacy_local_backup_v1',
          JSON.stringify({
            products: missingProds,
            sales: missingSales,
            purchases: missingPurchases,
            shopLogo: preLoginLocalRef.current.shopLogo,
          })
        );
      } else {
        localStorage.removeItem('pharmacy_local_backup_v1');
      }
    } catch {
      // Ignore storage quota errors
    }

    const cloudIsCompletelyEmpty =
      cloudProductsRef.current.length === 0 &&
      cloudSalesRef.current.length === 0 &&
      (cloudPurchasesRef.current || []).length === 0;

    if (cloudIsCompletelyEmpty && missingTotal > 0 && autoMigratedUidRef.current !== uid) {
      autoMigratedUidRef.current = uid;
      setIsUploadingLocal(true);
      try {
        const res = await uploadLocalDataToCloud(
          uid,
          localProds,
          localSales,
          cloudProdIds,
          cloudSaleIds,
          localPurchases,
          cloudPurchaseIds
        );
        if (preLoginLocalRef.current.shopLogo) {
          await saveShopLogoDoc(uid, preLoginLocalRef.current.shopLogo);
        }
        localStorage.removeItem('pharmacy_local_backup_v1');
        setPendingLocalCount(0);
        showNotification(`Synced ${res.uploadedProducts} products, ${res.uploadedSales} sales & ${res.uploadedPurchases} purchases to Cloud!`);
      } catch (err: any) {
        setCloudSyncError('Could not auto-upload local data. Try clicking Sync Local Data.');
        console.error(err);
      } finally {
        setIsUploadingLocal(false);
      }
    }
  };

  // Listen to Firebase Auth & attach real-time Firestore listeners (auto-recovers on reconnect)
  useEffect(() => {
    let unsubProducts: (() => void) | null = null;
    let unsubSales: (() => void) | null = null;
    let unsubPurchases: (() => void) | null = null;
    let unsubSettings: (() => void) | null = null;
    let cancelled = false;

    const cleanupListeners = () => {
      if (unsubProducts) { unsubProducts(); unsubProducts = null; }
      if (unsubSales) { unsubSales(); unsubSales = null; }
      if (unsubPurchases) { unsubPurchases(); unsubPurchases = null; }
      if (unsubSettings) { unsubSettings(); unsubSettings = null; }
    };

    const unsubAuth = onAuthStateChanged(auth, async (user) => {
      cleanupListeners();
      cloudProductsRef.current = null;
      cloudSalesRef.current = null;
      cloudPurchasesRef.current = null;
      isLiveConnectedRef.current = false;
      setIsLiveConnected(false);
      setCloudSyncError('');

      if (!user) {
        setAuthUser(null);
        setIsCloudSyncing(false);
        setPendingLocalCount(0);
        return;
      }

      // Snapshot existing localStorage + any previous unsynced backup BEFORE cloud listeners overwrite localStorage
      try {
        const savedProds = JSON.parse(localStorage.getItem('pharmacy_products') || '[]');
        const savedSales = JSON.parse(localStorage.getItem('pharmacy_sales') || '[]');
        const savedPurchases = JSON.parse(localStorage.getItem('pharmacy_purchases') || '[]');
        const backupRaw = localStorage.getItem('pharmacy_local_backup_v1');
        const backup = backupRaw ? JSON.parse(backupRaw) : { products: [], sales: [], purchases: [], shopLogo: null };

        const mergedProdMap = new Map<string, any>();
        [...(Array.isArray(backup.products) ? backup.products : []), ...(Array.isArray(savedProds) ? savedProds : [])].forEach(p => {
          if (p && p.id) mergedProdMap.set(sanitizeDocId(p.id, 'PROD'), p);
        });
        const mergedSaleMap = new Map<string, any>();
        [...(Array.isArray(backup.sales) ? backup.sales : []), ...(Array.isArray(savedSales) ? savedSales : [])].forEach(s => {
          if (s && s.id) mergedSaleMap.set(sanitizeDocId(s.id, 'INV'), s);
        });
        const mergedPurchaseMap = new Map<string, any>();
        [...(Array.isArray(backup.purchases) ? backup.purchases : []), ...(Array.isArray(savedPurchases) ? savedPurchases : [])].forEach(p => {
          if (p && p.id) mergedPurchaseMap.set(sanitizeDocId(p.id, 'PUR'), p);
        });

        preLoginLocalRef.current = {
          products: Array.from(mergedProdMap.values()),
          sales: Array.from(mergedSaleMap.values()),
          purchases: Array.from(mergedPurchaseMap.values()),
          shopLogo: localStorage.getItem('shopLogo') || backup.shopLogo || null,
        };
      } catch {
        preLoginLocalRef.current = { products: [], sales: [], purchases: [], shopLogo: null };
      }

      setAuthUser(user);
      setIsCloudSyncing(true);

      // Ensure user profile exists, but do NOT block attaching real-time listeners if network briefly hiccups
      try {
        await ensureUserProfile(user);
      } catch (err) {
        console.error('ensureUserProfile transient error:', err);
      }
      if (cancelled) return;

      unsubProducts = subscribeProducts(
        user.uid,
        (cloudProducts) => {
          cloudProductsRef.current = cloudProducts;
          isLiveConnectedRef.current = true;
          setIsLiveConnected(true);
          setCloudSyncError('');
          setProducts(mergeWithPendingProducts(cloudProducts));
          setIsLoadingData(false);
          setIsCloudSyncing(false);
          evaluateLocalMigration(user.uid);
          flushPendingQueueToCloud(user.uid).catch(() => {});
        },
        (err: any) => {
          isLiveConnectedRef.current = false;
          setIsLiveConnected(false);
          const msg = err?.code === 'permission-denied'
            ? 'Cloud permission denied. Please Sign Out and Sign In again.'
            : 'Cloud product sync interrupted. Tap "Sync Now" to reconnect.';
          setCloudSyncError(msg);
          setIsCloudSyncing(false);
        }
      );

      unsubSales = subscribeSales(
        user.uid,
        (cloudSales) => {
          cloudSalesRef.current = cloudSales;
          isLiveConnectedRef.current = true;
          setIsLiveConnected(true);
          setCloudSyncError('');
          setSales(mergeWithPendingSales(cloudSales));
          setIsLoadingData(false);
          setIsCloudSyncing(false);
          evaluateLocalMigration(user.uid);
          flushPendingQueueToCloud(user.uid).catch(() => {});
        },
        (err: any) => {
          isLiveConnectedRef.current = false;
          setIsLiveConnected(false);
          const msg = err?.code === 'permission-denied'
            ? 'Cloud permission denied. Please Sign Out and Sign In again.'
            : 'Cloud sales sync interrupted. Tap "Sync Now" to reconnect.';
          setCloudSyncError(msg);
          setIsCloudSyncing(false);
        }
      );

      unsubPurchases = subscribePurchases(
        user.uid,
        (cloudPurchases) => {
          cloudPurchasesRef.current = cloudPurchases;
          isLiveConnectedRef.current = true;
          setIsLiveConnected(true);
          setPurchases(mergeWithPendingPurchases(cloudPurchases));
          evaluateLocalMigration(user.uid);
          flushPendingQueueToCloud(user.uid).catch(() => {});
        },
        (err: any) => {
          console.error('Purchase sync error:', err);
        }
      );

      unsubSettings = subscribeShopSetting(
        user.uid,
        (setting) => {
          if (setting?.shopLogo) {
            setShopLogo(setting.shopLogo);
            localStorage.setItem('shopLogo', setting.shopLogo);
          }
          if (setting?.shopName) {
            setShopName(setting.shopName);
            localStorage.setItem('shopName', setting.shopName);
          }
          if (setting?.shopAddress) {
            setShopAddress(setting.shopAddress);
            localStorage.setItem('shopAddress', setting.shopAddress);
          }
          if (setting?.shopPhone) {
            setShopPhone(setting.shopPhone);
            localStorage.setItem('shopPhone', setting.shopPhone);
          }
        },
        () => {
          // Non-fatal setting sync error
        }
      );
    });

    return () => {
      cancelled = true;
      cleanupListeners();
      unsubAuth();
    };
  }, [syncRevision]);

  // Auto-sync & pull latest server data whenever mobile/laptop comes back online or returns from background
  useEffect(() => {
    const uid = authUser?.uid;
    if (!uid) return;

    const refreshFromCloud = async () => {
      if (!navigator.onLine) return;
      try {
        await flushPendingQueueToCloud(uid);
        const [freshProducts, freshSales, freshPurchases] = await Promise.all([
          fetchProductsFromServer(uid),
          fetchSalesFromServer(uid),
          fetchPurchasesFromServer(uid),
        ]);
        cloudProductsRef.current = freshProducts;
        cloudSalesRef.current = freshSales;
        cloudPurchasesRef.current = freshPurchases;
        setProducts(mergeWithPendingProducts(freshProducts));
        setSales(mergeWithPendingSales(freshSales));
        setPurchases(mergeWithPendingPurchases(freshPurchases));
        setCloudSyncError('');
        if (!isLiveConnectedRef.current) {
          setSyncRevision(r => r + 1);
        }
      } catch (err) {
        console.error('Background cloud refresh failed:', err);
      }
    };

    const handleOnline = () => {
      refreshFromCloud();
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshFromCloud();
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authUser?.uid]);

  const handleGoogleSignIn = async () => {
    setCloudSyncError('');
    try {
      await signInWithGoogle();
      showNotification('Google Cloud Sync connected!');
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/popup-closed-by-user') return;
      if (code === 'auth/unauthorized-domain') {
        setCloudSyncError('Domain not authorized in Firebase Auth settings.');
      } else {
        setCloudSyncError('Google sign-in failed. Please allow popups and try again.');
      }
      console.error(err);
    }
  };

  const handleGoogleSignOut = async () => {
    try {
      await signOutGoogle();
      showNotification('Signed out of Cloud Sync (local mode active).');
    } catch (err) {
      console.error(err);
    }
  };

  const handleManualLocalUpload = async () => {
    if (!authUser) return;
    setIsUploadingLocal(true);
    setCloudSyncError('');
    try {
      await ensureUserProfile(authUser);

      // 1. Flush any failed/offline pending writes first
      const pendingRes = await flushPendingQueueToCloud(authUser.uid);

      // 2. Pull latest cloud state from server so we know exact cloud IDs
      const [serverProdsBefore, serverSalesBefore, serverPurchasesBefore] = await Promise.all([
        fetchProductsFromServer(authUser.uid),
        fetchSalesFromServer(authUser.uid),
        fetchPurchasesFromServer(authUser.uid),
      ]);
      const cloudProdIds = new Set<string>(serverProdsBefore.map(p => sanitizeDocId(p.id, 'PROD')));
      const cloudSaleIds = new Set<string>(serverSalesBefore.map(s => sanitizeDocId(s.id, 'INV')));
      const cloudPurchaseIds = new Set<string>(serverPurchasesBefore.map(p => sanitizeDocId(p.id, 'PUR')));

      // 3. Upload any local products/sales/purchases not yet in cloud
      const prodCandidates = new Map<string, any>();
      [...(preLoginLocalRef.current.products || []), ...products].forEach(p => {
        if (p && typeof p === 'object') {
          prodCandidates.set(sanitizeDocId(p.id || `PROD_${Date.now()}`, 'PROD'), p);
        }
      });
      const saleCandidates = new Map<string, any>();
      [...(preLoginLocalRef.current.sales || []), ...sales].forEach(s => {
        if (s && typeof s === 'object') {
          saleCandidates.set(sanitizeDocId(s.id || `INV_${Date.now()}`, 'INV'), s);
        }
      });
      const purchaseCandidates = new Map<string, any>();
      [...(preLoginLocalRef.current.purchases || []), ...purchases].forEach(p => {
        if (p && typeof p === 'object') {
          purchaseCandidates.set(sanitizeDocId(p.id || `PUR_${Date.now()}`, 'PUR'), p);
        }
      });

      const res = await uploadLocalDataToCloud(
        authUser.uid,
        Array.from(prodCandidates.values()),
        Array.from(saleCandidates.values()),
        cloudProdIds,
        cloudSaleIds,
        Array.from(purchaseCandidates.values()),
        cloudPurchaseIds
      );
      const logoToSync = shopLogo || preLoginLocalRef.current.shopLogo;
      if (logoToSync) {
        await saveShopLogoDoc(authUser.uid, logoToSync);
      }

      // 4. Fetch final authoritative cloud data from server & update UI immediately
      const [freshProducts, freshSales, freshPurchases] = await Promise.all([
        fetchProductsFromServer(authUser.uid),
        fetchSalesFromServer(authUser.uid),
        fetchPurchasesFromServer(authUser.uid),
      ]);
      cloudProductsRef.current = freshProducts;
      cloudSalesRef.current = freshSales;
      cloudPurchasesRef.current = freshPurchases;
      setProducts(mergeWithPendingProducts(freshProducts));
      setSales(mergeWithPendingSales(freshSales));
      setPurchases(mergeWithPendingPurchases(freshPurchases));
      const wasDisconnected = !isLiveConnectedRef.current;
      isLiveConnectedRef.current = true;
      setIsLiveConnected(true);

      if (res.failedCount === 0 && pendingRes.remaining === 0) {
        localStorage.removeItem('pharmacy_local_backup_v1');
        setPendingLocalCount(0);
      }

      // Re-attach live listeners if they had dropped
      if (wasDisconnected) {
        setSyncRevision(r => r + 1);
      }

      const totalUpProds = res.uploadedProducts + pendingRes.syncedProducts;
      const totalUpSales = res.uploadedSales + pendingRes.syncedSales;
      const totalUpPurchases = res.uploadedPurchases + pendingRes.syncedPurchases;
      if (res.failedCount > 0 || pendingRes.remaining > 0) {
        setCloudSyncError(`Some items could not sync (${res.failedCount + pendingRes.remaining} pending). Check internet and tap Sync Now.`);
        showNotification('Sync partially failed — check internet and retry.');
      } else if (totalUpProds > 0 || totalUpSales > 0 || totalUpPurchases > 0) {
        showNotification(`Synced ${totalUpProds} products, ${totalUpSales} sales & ${totalUpPurchases} purchases with Cloud!`);
      } else {
        showNotification(`Cloud refreshed! ${freshProducts.length} products, ${freshSales.length} sales & ${freshPurchases.length} purchases up to date.`);
      }
    } catch (err: any) {
      const detail = err?.message || '';
      setCloudSyncError(
        detail.includes('permission') || detail.includes('PERMISSION_DENIED')
          ? 'Cloud sync permission error. Please Sign Out and Sign In again.'
          : 'Cloud sync failed. Check your internet connection and tap Sync Now.'
      );
      showNotification('Cloud sync failed. Check internet and retry.');
      console.error(err);
    } finally {
      setIsUploadingLocal(false);
    }
  };

  const handleExportBackup = () => {
    const payload = {
      app: 'SONAR PHARMACY',
      exportedAt: new Date().toISOString(),
      products,
      sales,
      purchases,
      shopLogo,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sonar-pharmacy-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showNotification(`Backup downloaded (${products.length} products, ${sales.length} sales, ${purchases.length} purchases)!`);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const importedProducts = Array.isArray(parsed?.products) ? parsed.products : [];
      const importedSales = Array.isArray(parsed?.sales) ? parsed.sales : [];
      const importedPurchases = Array.isArray(parsed?.purchases) ? parsed.purchases : [];
      const importedLogo = typeof parsed?.shopLogo === 'string' && parsed.shopLogo ? parsed.shopLogo : null;

      if (importedProducts.length === 0 && importedSales.length === 0 && importedPurchases.length === 0) {
        setCloudSyncError('Backup file has no products, sales, or purchases to import.');
        return;
      }

      const mergedProdMap = new Map<string, any>();
      [...products, ...importedProducts].forEach(p => {
        if (p && typeof p === 'object') {
          const safeId = sanitizeDocId(p.id || `PROD_${Date.now()}`, 'PROD');
          mergedProdMap.set(safeId, { ...p, id: safeId });
        }
      });
      const mergedSaleMap = new Map<string, any>();
      [...sales, ...importedSales].forEach(s => {
        if (s && typeof s === 'object') {
          const safeId = sanitizeDocId(s.id || `INV_${Date.now()}`, 'INV');
          mergedSaleMap.set(safeId, { ...s, id: safeId });
        }
      });
      const mergedPurchaseMap = new Map<string, PurchaseRecord>();
      [...purchases, ...importedPurchases].forEach(p => {
        if (p && typeof p === 'object') {
          const safeId = sanitizeDocId(p.id || `PUR_${Date.now()}`, 'PUR');
          mergedPurchaseMap.set(safeId, { ...p, id: safeId });
        }
      });

      const nextProducts = Array.from(mergedProdMap.values());
      const nextSales = Array.from(mergedSaleMap.values());
      const nextPurchases = Array.from(mergedPurchaseMap.values());
      setProducts(nextProducts);
      setSales(nextSales);
      setPurchases(nextPurchases);
      if (importedLogo) {
        setShopLogo(importedLogo);
        localStorage.setItem('shopLogo', importedLogo);
      }

      if (authUser) {
        setIsUploadingLocal(true);
        const cloudProdIds = new Set<string>((cloudProductsRef.current || []).map(p => sanitizeDocId(p.id, 'PROD')));
        const cloudSaleIds = new Set<string>((cloudSalesRef.current || []).map(s => sanitizeDocId(s.id, 'INV')));
        const cloudPurchaseIds = new Set<string>((cloudPurchasesRef.current || []).map(p => sanitizeDocId(p.id, 'PUR')));
        const res = await uploadLocalDataToCloud(
          authUser.uid,
          importedProducts,
          importedSales,
          cloudProdIds,
          cloudSaleIds,
          importedPurchases,
          cloudPurchaseIds
        );
        if (importedLogo) {
          await saveShopLogoDoc(authUser.uid, importedLogo);
        }
        setIsUploadingLocal(false);
        showNotification(`Restored & synced ${res.uploadedProducts} products, ${res.uploadedSales} sales, ${res.uploadedPurchases} purchases!`);
      } else {
        showNotification(`Restored ${importedProducts.length} products, ${importedSales.length} sales & ${importedPurchases.length} purchases locally!`);
      }
    } catch (err) {
      setIsUploadingLocal(false);
      setCloudSyncError('Invalid backup JSON file.');
      console.error(err);
    }
  };

  const lowStockThreshold = 10;
  const lowStockCount = products.filter(p => p.quantity <= lowStockThreshold).length;

  const expiringCount = products.filter(p => {
    if (!p.expDate) return false;
    const expDate = new Date(p.expDate);
    if (isNaN(expDate.getTime())) return false;
    const today = new Date();
    const diffTime = expDate.getTime() - today.getTime();
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays <= 30; // 30 days or less
  }).length;

  const todayStr = new Date().toLocaleDateString();
  const todaysSales = sales.filter(s => (s.date || '').split(',')[0].trim() === todayStr);
  const todaysRevenue = todaysSales.reduce((sum, s) => sum + Number(s.totalAmount || 0), 0);
  const todaysSalesCount = todaysSales.length;

  // Dual-Mode (Cloud + Local) CRUD Handlers with automatic pending-sync queue on failure
  const handleAddProduct = async (p: any) => {
    const safeProduct = { ...p, id: sanitizeDocId(p.id || Date.now().toString(), 'PROD') };
    setProducts(prev => [...prev, safeProduct]);
    showNotification('Product added successfully!');
    setActiveTab('sell');
    if (authUser) {
      queuePendingProduct(safeProduct);
      try {
        await createProductDoc(authUser.uid, safeProduct);
        clearPendingProduct(safeProduct.id);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('New product saved locally — tap "Sync Now" when online to sync to other devices.');
        showNotification('Saved locally, but Cloud sync failed.');
      }
    }
  };

  const handleEditProduct = async (normalized: any) => {
    setProducts(prev => prev.map(p => p.id === normalized.id ? normalized : p));
    showNotification('Product updated successfully!');
    if (authUser) {
      queuePendingProduct(normalized);
      try {
        await updateProductDoc(authUser.uid, normalized);
        clearPendingProduct(normalized.id);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Product edit saved locally — tap "Sync Now" to sync to other devices.');
        showNotification('Updated locally, but Cloud sync failed.');
      }
    }
  };

  const handleDeleteProduct = async (productId: string, deletedName: string) => {
    setProducts(prev => prev.filter(p => p.id !== productId));
    clearPendingProduct(productId);
    showNotification(`Product "${deletedName}" deleted successfully!`);
    if (authUser) {
      try {
        await deleteProductDoc(authUser.uid, productId);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Delete sync failed — check internet connection.');
        showNotification('Deleted locally, but Cloud sync failed.');
      }
    }
  };

  const handleSaveNewSale = async (saleRecord: any, updatedProducts: any[]) => {
    const safeSale = { ...saleRecord, id: sanitizeDocId(saleRecord.id || `INV-${Date.now().toString().slice(-6)}`, 'INV') };
    setSales(prev => [...prev, safeSale]);
    setProducts(updatedProducts);
    showNotification('Sale saved successfully!');
    if (authUser) {
      queuePendingSale(safeSale);
      const soldIds = new Set((safeSale.items || []).map((i: any) => i.id));
      const affectedProducts = updatedProducts.filter(p => soldIds.has(p.id));
      affectedProducts.forEach(p => queuePendingProduct(p));
      try {
        await createSaleDoc(authUser.uid, safeSale);
        clearPendingSale(safeSale.id);
        const stockUpdates = affectedProducts.map(async p => {
          await updateProductStockDoc(authUser.uid, p.id, p.quantity, p);
          clearPendingProduct(p.id);
        });
        await Promise.all(stockUpdates);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Sale saved locally — tap "Sync Now" to sync to other devices.');
        showNotification('Sale saved locally, Cloud sync failed.');
      }
    }
  };

  const handleSavePrescription = async (rxSale: any) => {
    const safeSale = {
      ...rxSale,
      id: sanitizeDocId(rxSale.id || `RX-${Date.now().toString().slice(-6)}`, 'RX'),
    };
    setSales(prev => [...prev, safeSale]);
    showNotification(`Prescription ${safeSale.id} saved under ${safeSale.customerName}!`);
    if (authUser) {
      queuePendingSale(safeSale);
      try {
        await createSaleDoc(authUser.uid, safeSale);
        clearPendingSale(safeSale.id);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Prescription saved locally — tap "Sync Now" to sync to other devices.');
        showNotification('Prescription saved locally, Cloud sync failed.');
      }
    }
  };

  const handleUpdateSale = async (updatedSale: any) => {
    const isPrescriptionRecord = String(updatedSale.id || '').startsWith('RX-');
    const oldSale = sales.find(s => s.id === updatedSale.id);
    const changedStockProducts: any[] = [];
    if (oldSale && !isPrescriptionRecord) {
      const oldQtyMap = new Map<string, number>();
      (oldSale.items || []).forEach((item: any) => {
        oldQtyMap.set(item.id, (oldQtyMap.get(item.id) || 0) + Number(item.cartQty || 0));
      });
      const newQtyMap = new Map<string, number>();
      (updatedSale.items || []).forEach((item: any) => {
        newQtyMap.set(item.id, (newQtyMap.get(item.id) || 0) + Number(item.cartQty || 0));
      });

      const updatedProducts = products.map(p => {
        const diff = (oldQtyMap.get(p.id) || 0) - (newQtyMap.get(p.id) || 0);
        if (diff !== 0) {
          const newQty = Math.max(0, Number(p.quantity || 0) + diff);
          const nextProd = { ...p, quantity: newQty };
          changedStockProducts.push(nextProd);
          return nextProd;
        }
        return p;
      });
      setProducts(updatedProducts);
    }

    setSales(prev => prev.map(s => s.id === updatedSale.id ? updatedSale : s));
    showNotification(`Transaction ${updatedSale.id} updated successfully!`);

    if (authUser) {
      queuePendingSale(updatedSale);
      changedStockProducts.forEach(p => queuePendingProduct(p));
      try {
        await updateSaleDetailsDoc(authUser.uid, updatedSale);
        clearPendingSale(updatedSale.id);
        if (changedStockProducts.length > 0) {
          await Promise.all(
            changedStockProducts.map(async p => {
              await updateProductStockDoc(authUser.uid, p.id, p.quantity, p);
              clearPendingProduct(p.id);
            })
          );
        }
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Update saved locally — tap "Sync Now" to sync to other devices.');
        showNotification('Updated locally, Cloud sync failed.');
      }
    }
  };

  const handlePayInvoiceDue = async (saleId: string, newPaid: number, newDue: number, paymentHistory: any[]) => {
    const existingSale = sales.find(s => s.id === saleId);
    const nextSale = existingSale ? { ...existingSale, paidAmount: newPaid, dueAmount: newDue, paymentHistory } : null;
    setSales(prev =>
      prev.map(s =>
        s.id === saleId
          ? { ...s, paidAmount: newPaid, dueAmount: newDue, paymentHistory }
          : s
      )
    );
    if (authUser) {
      if (nextSale) queuePendingSale(nextSale);
      try {
        await updateSaleDuePaymentDoc(authUser.uid, saleId, newPaid, newDue, paymentHistory, nextSale || undefined);
        clearPendingSale(saleId);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Due payment saved locally — tap "Sync Now" to sync.');
        showNotification('Due payment saved locally, Cloud sync failed.');
      }
    }
  };

  const handlePayCustomerDue = async (updatedSales: any[], changedSales: any[]) => {
    setSales(updatedSales);
    if (authUser) {
      changedSales.forEach(s => queuePendingSale(s));
      try {
        await Promise.all(
          changedSales.map(async s => {
            await updateSaleDuePaymentDoc(authUser.uid, s.id, s.paidAmount, s.dueAmount, s.paymentHistory || [], s);
            clearPendingSale(s.id);
          })
        );
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Due payment saved locally — tap "Sync Now" to sync.');
        showNotification('Due payment saved locally, Cloud sync failed.');
      }
    }
  };

  const handleSavePurchase = async (
    purchaseRecord: PurchaseRecord,
    updatedProducts: any[],
    changedProductIds: string[],
    newProducts: any[]
  ) => {
    const safePurchase: PurchaseRecord = {
      ...purchaseRecord,
      id: sanitizeDocId(purchaseRecord.id || `PUR-${Date.now().toString().slice(-6)}`, 'PUR'),
    };
    setPurchases(prev => [...prev, safePurchase]);
    setProducts(updatedProducts);
    showNotification('Purchase saved & stock updated!');

    if (authUser) {
      queuePendingPurchase(safePurchase);
      const changedSet = new Set(changedProductIds);
      const existingUpdated = updatedProducts.filter(p => changedSet.has(p.id));
      existingUpdated.forEach(p => queuePendingProduct(p));
      newProducts.forEach(p => queuePendingProduct(p));
      try {
        await createPurchaseDoc(authUser.uid, safePurchase);
        clearPendingPurchase(safePurchase.id);
        await Promise.all([
          ...existingUpdated.map(async p => {
            await updateProductDoc(authUser.uid, p);
            clearPendingProduct(p.id);
          }),
          ...newProducts.map(async p => {
            await createProductDoc(authUser.uid, p);
            clearPendingProduct(p.id);
          }),
        ]);
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Purchase saved locally — tap "Sync Now" to sync to other devices.');
        showNotification('Purchase saved locally, Cloud sync failed.');
      }
    }
  };

  const handlePayPurchaseDue = async (updatedPurchases: PurchaseRecord[], changedPurchases: PurchaseRecord[]) => {
    setPurchases(updatedPurchases);
    if (authUser) {
      changedPurchases.forEach(p => queuePendingPurchase(p));
      try {
        await Promise.all(
          changedPurchases.map(async p => {
            await updatePurchaseDuePaymentDoc(authUser.uid, p.id, p.paidAmount, p.dueAmount, p.paymentHistory || [], p);
            clearPendingPurchase(p.id);
          })
        );
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Supplier payment saved locally — tap "Sync Now" to sync.');
        showNotification('Supplier payment saved locally, Cloud sync failed.');
      }
    }
  };

  const handleUpdatePurchase = async (updatedPurchase: PurchaseRecord) => {
    const oldPurchase = purchases.find(p => p.id === updatedPurchase.id);
    const changedProducts: any[] = [];

    if (oldPurchase) {
      const oldQtyMap = new Map<string, number>();
      (oldPurchase.items || []).forEach(item => {
        if (item.id && item.id !== 'OPENING-DUE') {
          oldQtyMap.set(item.id, (oldQtyMap.get(item.id) || 0) + Number(item.purchaseQty || 0));
        }
      });

      const newItemMap = new Map<string, { qty: number; sellPrice: number; expDate: string }>();
      (updatedPurchase.items || []).forEach(item => {
        if (item.id && item.id !== 'OPENING-DUE') {
          const prev = newItemMap.get(item.id);
          newItemMap.set(item.id, {
            qty: (prev?.qty || 0) + Number(item.purchaseQty || 0),
            sellPrice: Number(item.sellPrice || 0),
            expDate: item.expDate || '',
          });
        }
      });

      const nextProducts = products.map(p => {
        const oldQty = oldQtyMap.get(p.id) || 0;
        const newInfo = newItemMap.get(p.id);
        const newQty = newInfo ? newInfo.qty : 0;
        const delta = newQty - oldQty;
        const nextPrice = newInfo && newInfo.sellPrice > 0 ? newInfo.sellPrice : Number(p.price || 0);
        const nextExp = newInfo && newInfo.expDate ? newInfo.expDate : (p.expDate || '');

        if (delta !== 0 || nextPrice !== Number(p.price || 0) || nextExp !== (p.expDate || '')) {
          const updatedProd = {
            ...p,
            quantity: Math.max(0, Number(p.quantity || 0) + delta),
            price: nextPrice,
            expDate: nextExp,
          };
          changedProducts.push(updatedProd);
          return updatedProd;
        }
        return p;
      });

      if (changedProducts.length > 0) {
        setProducts(nextProducts);
      }
    }

    setPurchases(prev => prev.map(p => (p.id === updatedPurchase.id ? updatedPurchase : p)));
    showNotification(`Purchase ${updatedPurchase.id} updated!`);

    if (authUser) {
      queuePendingPurchase(updatedPurchase);
      changedProducts.forEach(p => queuePendingProduct(p));
      try {
        await updatePurchaseDetailsDoc(authUser.uid, updatedPurchase);
        clearPendingPurchase(updatedPurchase.id);
        await Promise.all(
          changedProducts.map(async p => {
            await updateProductDoc(authUser.uid, p);
            clearPendingProduct(p.id);
          })
        );
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Purchase edit saved locally — tap "Sync Now" to sync.');
        showNotification('Purchase edit saved locally, Cloud sync failed.');
      }
    }
  };

  const handleDeletePurchase = async (purchase: PurchaseRecord, revertStock: boolean) => {
    setPurchases(prev => prev.filter(p => p.id !== purchase.id));
    clearPendingPurchase(purchase.id);

    const affectedProducts: any[] = [];
    if (revertStock && Array.isArray(purchase.items) && purchase.items.length > 0) {
      const qtyMap = new Map<string, number>();
      purchase.items.forEach(item => {
        if (item.id && item.id !== 'OPENING-DUE') {
          qtyMap.set(item.id, (qtyMap.get(item.id) || 0) + Number(item.purchaseQty || 0));
        }
      });
      if (qtyMap.size > 0) {
        const nextProducts = products.map(p => {
          const sub = qtyMap.get(p.id) || 0;
          if (sub <= 0) return p;
          const updated = { ...p, quantity: Math.max(0, Number(p.quantity || 0) - sub) };
          affectedProducts.push(updated);
          return updated;
        });
        setProducts(nextProducts);
      }
    }

    showNotification(`Purchase ${purchase.id} deleted${revertStock ? ' & stock adjusted' : ''}!`);

    if (authUser) {
      affectedProducts.forEach(p => queuePendingProduct(p));
      try {
        await deletePurchaseDoc(authUser.uid, purchase.id);
        await Promise.all(
          affectedProducts.map(async p => {
            await updateProductStockDoc(authUser.uid, p.id, p.quantity, p);
            clearPendingProduct(p.id);
          })
        );
        setCloudSyncError('');
      } catch (err) {
        console.error(err);
        setCloudSyncError('Purchase delete sync failed — tap "Sync Now" to retry.');
        showNotification('Deleted locally, Cloud sync failed.');
      }
    }
  };

  const handleUpdateShopLogo = async (base64String: string) => {
    setShopLogo(base64String);
    localStorage.setItem('shopLogo', base64String);
    showNotification('Shop logo updated!');
    if (authUser) {
      try {
        await saveShopLogoDoc(authUser.uid, base64String);
      } catch (err) {
        console.error(err);
      }
    }
  };

  const handleUpdateShopProfile = async (info: { name: string; address: string; phone: string }) => {
    setShopName(info.name);
    setShopAddress(info.address);
    setShopPhone(info.phone);
    localStorage.setItem('shopName', info.name);
    localStorage.setItem('shopAddress', info.address);
    localStorage.setItem('shopPhone', info.phone);
    showNotification('Pharmacy details saved!');
    if (authUser) {
      try {
        await saveShopProfileDoc(authUser.uid, {
          shopName: info.name,
          shopAddress: info.address,
          shopPhone: info.phone,
        });
      } catch (err) {
        console.error(err);
      }
    }
  };

  if (isLoadingData) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-500 font-bold text-xl">
        <div className="flex items-center gap-3">
           <svg className="animate-spin h-6 w-6 text-blue-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
           Loading System Data...
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-[100dvh] md:h-screen bg-gradient-to-br from-slate-50 via-blue-50/40 to-indigo-50/30 text-slate-900 font-sans md:overflow-hidden">
      
      {/* Mobile Header */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between px-3 z-30 shadow-sm print:hidden">
        <div className="flex items-center gap-2 min-w-0">
          {shopLogo ? (
            <img src={shopLogo} alt="Shop Logo" className="w-9 h-9 rounded-full object-cover border border-indigo-100 shrink-0" />
          ) : null}
          <span className="font-black text-blue-700 text-base sm:text-lg tracking-tight truncate">SONAR PHARMACY</span>
          {authUser && (
            <span title={`Cloud Synced: ${authUser.email}`} className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-emerald-50 text-emerald-600 border border-emerald-200 shrink-0">
              <Cloud className="w-3.5 h-3.5" />
            </span>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setIsCalculatorOpen(true)}
            aria-label="Open Calculator"
            title="Calculator"
            className="p-2.5 text-blue-700 bg-blue-50 hover:bg-blue-100 active:bg-blue-200 rounded-xl border border-blue-200 transition"
          >
            <Calculator className="w-5 h-5" />
          </button>
          <PWAInstallButton compact />
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
            aria-label="Toggle Menu"
            className="p-2.5 text-slate-700 hover:bg-slate-100 active:bg-slate-200 rounded-xl border border-slate-200"
          >
            {isMobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Mobile Overlay */}
      {isMobileMenuOpen && (
        <div 
          className="md:hidden fixed inset-0 bg-gray-900/50 z-40 print:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      {/* Sidebar Dashboard Menu */}
      <aside className={`fixed md:static inset-y-0 left-0 w-[82vw] max-w-[300px] md:w-72 min-h-0 shrink-0 bg-white border-r border-slate-200 flex flex-col shadow-xl md:shadow-sm z-50 md:z-auto print:hidden transform transition-transform duration-300 ease-in-out ${isMobileMenuOpen ? 'translate-x-0 pointer-events-auto visible' : '-translate-x-full pointer-events-none invisible md:visible md:pointer-events-auto'} md:translate-x-0`}>
        <div className="p-4 md:p-6 border-b border-slate-100 flex justify-between md:justify-center items-center h-16 md:h-auto shrink-0">
          <img 
            src="https://placehold.co/400x120/ffffff/049F54?text=SONAR+PHARMACY&font=Montserrat" 
            alt="Sonar Pharmacy Logo" 
            className="h-10 md:h-16 object-contain max-w-[180px] md:max-w-full"
          />
          <button type="button" onClick={() => setIsMobileMenuOpen(false)} className="md:hidden p-2 text-slate-600 hover:bg-slate-100 rounded-lg">
            <X className="w-6 h-6" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto min-h-0">
        <div className="px-6 py-4">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">Main Menu</p>
          <nav className="space-y-2">
            <button 
              onClick={() => {
                setActiveTab('sell');
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'sell' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <ShoppingCart className="w-5 h-5" /> Product Sale
            </button>
            <button 
              onClick={() => {
                setActiveTab('prescription');
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'prescription' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <FileText className="w-5 h-5" /> Prescription (Rx)
            </button>
            <button 
              onClick={() => {
                setActiveTab('purchase');
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'purchase' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <Truck className="w-5 h-5" /> Purchase (পার্চেস)
            </button>
            <button 
              onClick={() => {
                setActiveTab('add');
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'add' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <PlusCircle className="w-5 h-5" /> Add Product
            </button>
            <button 
              onClick={() => {
                if (!isAdminLoggedIn) {
                  setActiveTab('admin');
                } else {
                  setActiveTab('inventory');
                }
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'inventory' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <Package className="w-5 h-5" /> Manage & Delete Products
            </button>
            <button 
              onClick={() => {
                if (!isAdminLoggedIn) {
                  setActiveTab('admin');
                } else {
                  setActiveTab('customers');
                }
                setIsMobileMenuOpen(false);
              }} 
              className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'customers' ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-blue-600'}`}
            >
              <Users className="w-5 h-5" /> Customer Dues
            </button>
          </nav>
        </div>

        {isAdminLoggedIn && (
          <div className="px-6 py-4 border-t border-slate-100">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">Admin Dashboard</p>
            <nav className="space-y-2">
              <button 
                onClick={() => {
                setActiveTab('history');
                setIsMobileMenuOpen(false);
              }} 
                className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'history' ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-indigo-600'}`}
              >
                <History className="w-5 h-5" /> Sales History
              </button>
              <button 
                onClick={() => {
                setActiveTab('inventory');
                setIsMobileMenuOpen(false);
              }} 
                className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'inventory' ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-indigo-600'}`}
              >
                <Package className="w-5 h-5" /> Inventory & Price
              </button>
              <button 
                onClick={() => {
                setActiveTab('customers');
                setIsMobileMenuOpen(false);
              }} 
                className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3.5 rounded-xl font-bold transition-all ${activeTab === 'customers' ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-lg shadow-indigo-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-indigo-600'}`}
              >
                <Users className="w-5 h-5" /> Customers
              </button>
            </nav>
          </div>
        )}

        </div>
        <div className="px-5 py-4 mt-auto border-t border-slate-100 shrink-0 space-y-2.5">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider">Cloud Sync &amp; App</p>

          {authUser ? (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-black text-emerald-800 leading-tight">
                      {isCloudSyncing ? 'Syncing Cloud...' : 'Cloud Synced'}
                    </p>
                    <p className="text-[11px] text-emerald-700 truncate">{authUser.email}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleGoogleSignOut}
                  title="Sign out of Cloud Sync"
                  className="p-1.5 text-emerald-700 hover:bg-emerald-100 rounded-lg shrink-0"
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
              {pendingLocalCount > 0 && (
                <button
                  type="button"
                  disabled={isUploadingLocal}
                  onClick={handleManualLocalUpload}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-2 px-2.5 text-xs font-bold transition"
                >
                  {isUploadingLocal ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                  <span>{isUploadingLocal ? 'Uploading...' : `Sync Laptop Data (${pendingLocalCount})`}</span>
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={handleGoogleSignIn}
              className="w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-sm transition"
            >
              <Cloud className="w-4 h-4 shrink-0" />
              <span>Google Sign-In (Cloud Sync)</span>
            </button>
          )}

          {cloudSyncError && (
            <p className="text-[11px] font-semibold text-red-600 bg-red-50 border border-red-100 rounded-lg px-2.5 py-1.5">
              {cloudSyncError}
            </p>
          )}

          <PWAInstallButton />

          <button 
            onClick={() => {
                setActiveTab('admin');
                setIsMobileMenuOpen(false);
              }} 
            className={`w-full flex items-center gap-3 px-4 py-2.5 md:py-3 rounded-xl font-bold transition-all ${activeTab === 'admin' ? 'bg-slate-800 text-white shadow-lg shadow-slate-500/30' : 'text-slate-600 hover:bg-slate-100 hover:text-gray-900'}`}
          >
            <User className="w-5 h-5" /> {isAdminLoggedIn ? 'Admin Account' : 'Admin Login'}
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 md:overflow-y-auto relative bg-transparent">
        <div className="p-3 sm:p-5 md:p-8 pt-20 md:pt-6 pb-32 md:pb-16">
          {/* Top Cloud Sync Quick Bar (immediately visible on Laptop & Mobile) */}
          <div className="mb-5 print:hidden">
            {authUser ? (
              <div className="bg-emerald-50/90 border border-emerald-200 px-4 py-2.5 rounded-xl shadow-sm flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Cloud className="w-5 h-5 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-bold text-emerald-900 truncate flex items-center gap-1.5">
                      <span
                        className={`inline-block w-2 h-2 rounded-full shrink-0 ${
                          cloudSyncError
                            ? 'bg-red-500'
                            : isLiveConnected
                            ? 'bg-emerald-600'
                            : 'bg-amber-500 animate-pulse'
                        }`}
                      />
                      <span>
                        {isCloudSyncing
                          ? 'Connecting Cloud...'
                          : isLiveConnected
                          ? `Live Sync (${authUser.email})`
                          : `Cloud Sync (${authUser.email})`}
                      </span>
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-700">
                      {products.length} Products • {sales.length} Sales • {purchases.length} Purchases
                      {pendingLocalCount > 0 ? ` • ${pendingLocalCount} Pending` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsCalculatorOpen(true)}
                    aria-label="Open Calculator"
                    title="Calculator"
                    className="hidden md:inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 text-xs font-bold transition shadow-sm"
                  >
                    <Calculator className="w-4 h-4" />
                    <span>Calculator</span>
                  </button>
                  <button
                    type="button"
                    disabled={isUploadingLocal}
                    onClick={handleManualLocalUpload}
                    className={`flex items-center gap-1.5 rounded-lg disabled:opacity-60 text-white px-3 py-1.5 text-xs font-bold transition shadow-sm ${
                      pendingLocalCount > 0 || cloudSyncError
                        ? 'bg-amber-600 hover:bg-amber-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {isUploadingLocal ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                    <span>
                      {isUploadingLocal
                        ? 'Syncing...'
                        : pendingLocalCount > 0
                        ? `Sync Pending (${pendingLocalCount})`
                        : 'Sync Now'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleSignOut}
                    className="flex items-center gap-1 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-800 px-2.5 py-1.5 text-xs font-bold transition"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-emerald-200/80 px-4 py-3 rounded-xl shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-slate-700">
                  <Cloud className="w-5 h-5 text-emerald-600 shrink-0" />
                  <p className="text-xs sm:text-sm font-semibold">
                    <span className="font-black text-slate-900">Cloud Sync:</span> Sign in with Google to sync your Laptop &amp; Mobile data automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setIsCalculatorOpen(true)}
                    aria-label="Open Calculator"
                    title="Calculator"
                    className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs sm:text-sm shadow-sm transition whitespace-nowrap"
                  >
                    <Calculator className="w-4 h-4 shrink-0" />
                    <span>Calculator</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleGoogleSignIn}
                    className="flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs sm:text-sm shadow-sm transition whitespace-nowrap shrink-0"
                  >
                    <Cloud className="w-4 h-4 shrink-0" />
                    <span>Google Sign-In (Cloud Sync)</span>
                  </button>
                </div>
              </div>
            )}
            {cloudSyncError && (
              <p className="mt-2 text-xs font-bold text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                {cloudSyncError}
              </p>
            )}
          </div>

                              {expiringCount > 0 && (
            <div className="bg-orange-50 border border-orange-200 p-4 rounded-xl shadow-sm mb-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3 text-orange-800">
                <Clock className="w-6 h-6 text-orange-600 shrink-0" />
                <div>
                  <p className="font-bold text-lg">Expiry Alert!</p>
                  <p className="text-sm">You have <span className="font-black">{expiringCount}</span> product(s) expiring within 30 days or already expired.</p>
                </div>
              </div>
              <button 
                onClick={() => { setActiveTab('inventory'); setIsMobileMenuOpen(false); }} 
                className="px-4 md:px-5 py-2 md:py-2.5 text-sm md:text-base bg-orange-600 text-white rounded-lg font-bold hover:bg-orange-700 transition-colors whitespace-nowrap"
              >
                Check Inventory
              </button>
            </div>
          )}

          {activeTab !== 'sell' && (
            <button 
              onClick={() => {
                setActiveTab('sell');
                setIsMobileMenuOpen(false);
              }} 
              className="mb-6 flex items-center gap-2 text-slate-600 hover:text-indigo-600 bg-white px-5 py-2.5 rounded-xl shadow-sm border border-slate-200 hover:border-indigo-200 font-bold transition-all duration-300 w-fit hover:shadow-md"
            >
              <ArrowLeft className="w-5 h-5" /> Back to Sale
            </button>
          )}
          {isAdminLoggedIn && ['history', 'inventory', 'customers', 'admin'].includes(activeTab) && (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6 mb-8">
              <div className="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300 hover:shadow-2xl hover:shadow-slate-200/50 flex items-center gap-4">
                <div className="w-14 h-14 bg-blue-50 text-blue-600 rounded-xl flex items-center justify-center shrink-0">
                  <LayoutDashboard className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-500 uppercase">Today's Revenue</p>
                  <p className="text-2xl font-black text-gray-900">৳{todaysRevenue.toFixed(2)}</p>
                </div>
              </div>
              
              <div className="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300 hover:shadow-2xl hover:shadow-slate-200/50 flex items-center gap-4">
                <div className="w-14 h-14 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center shrink-0">
                  <ShoppingCart className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-500 uppercase">Today's Sales</p>
                  <p className="text-2xl font-black text-gray-900">{todaysSalesCount} {todaysSalesCount === 1 ? 'Sale' : 'Sales'}</p>
                </div>
              </div>
              
              <div className="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300 hover:shadow-2xl hover:shadow-slate-200/50 flex items-center gap-4">
                <div className="w-14 h-14 bg-red-50 text-red-600 rounded-xl flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-500 uppercase">Low Stock Items</p>
                  <p className="text-2xl font-black text-red-600">{lowStockCount} {lowStockCount === 1 ? 'Item' : 'Items'}</p>
                </div>
                            </div>
              
              <div 
                className="bg-white p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300 hover:shadow-2xl hover:shadow-slate-200/50 flex items-center gap-4 cursor-pointer hover:border-orange-300 transition-colors"
                onClick={() => setActiveTab('inventory')}
              >
                <div className="w-14 h-14 bg-orange-50 text-orange-600 rounded-xl flex items-center justify-center shrink-0">
                  <Clock className="w-7 h-7" />
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-500 uppercase">Expiring Soon</p>
                  <p className="text-2xl font-black text-orange-600">{expiringCount} {expiringCount === 1 ? 'Item' : 'Items'}</p>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'sell' && (
            <SellView 
              products={products} 
              sales={sales}
              preselectedCustomer={preselectedCustomer}
              onClearPreselectedCustomer={() => setPreselectedCustomer(null)}
              showNotification={showNotification}
              onSaveSale={handleSaveNewSale} 
            />
          )}
          {activeTab === 'prescription' && (
            <PrescriptionView
              products={products}
              sales={sales}
              shopInfo={{
                name: shopName,
                address: shopAddress,
                phone: shopPhone,
                logo: shopLogo,
              }}
              onUpdateShopInfo={handleUpdateShopProfile}
              preselectedCustomer={preselectedCustomer}
              onClearPreselectedCustomer={() => setPreselectedCustomer(null)}
              onSavePrescription={handleSavePrescription}
              onEditSavedPrescription={(sale) => setEditingRxSale(sale)}
              showNotification={showNotification}
            />
          )}
          {activeTab === 'purchase' && (
            <PurchaseView
              products={products}
              purchases={purchases}
              shopInfo={{
                name: shopName,
                address: shopAddress,
                phone: shopPhone,
                logo: shopLogo,
              }}
              onSavePurchase={handleSavePurchase}
              onPayPurchaseDue={handlePayPurchaseDue}
              onUpdatePurchase={handleUpdatePurchase}
              onDeletePurchase={handleDeletePurchase}
              showNotification={showNotification}
            />
          )}
          {activeTab === 'add' && (
            <AddProductView 
              onAddProduct={handleAddProduct} 
              onCancel={() => { setActiveTab('sell');
                setIsMobileMenuOpen(false);
              }} 
            />
          )}
          {activeTab === 'admin' && (
            <AdminLoginView 
              isAdminLoggedIn={isAdminLoggedIn}
              setIsAdminLoggedIn={setIsAdminLoggedIn}
              setActiveTab={setActiveTab}
              adminPassword={adminPassword}
              setAdminPassword={setAdminPassword}
              shopLogo={shopLogo}
              onUpdateShopLogo={handleUpdateShopLogo}
              authUser={authUser}
              isCloudSyncing={isCloudSyncing}
              cloudSyncError={cloudSyncError}
              pendingLocalCount={pendingLocalCount}
              isUploadingLocal={isUploadingLocal}
              onGoogleSignIn={handleGoogleSignIn}
              onGoogleSignOut={handleGoogleSignOut}
              onUploadLocalData={handleManualLocalUpload}
              onExportBackup={handleExportBackup}
              onImportBackup={handleImportBackup}
              productsCount={products.length}
              salesCount={sales.length}
              showNotification={showNotification}
            />
          )}
          {activeTab === 'history' && isAdminLoggedIn && (
            <SalesHistoryView sales={sales} products={products} onPayInvoiceDue={handlePayInvoiceDue} onUpdateSale={handleUpdateSale} showNotification={showNotification} />
          )}
          {activeTab === 'inventory' && isAdminLoggedIn && (
            <InventoryView products={products} sales={sales} onEditProduct={handleEditProduct} onDeleteProduct={handleDeleteProduct} showNotification={showNotification} />
          )}
          {activeTab === 'customers' && isAdminLoggedIn && (
            <CustomersView 
              sales={sales} 
              products={products} 
              shopInfo={{ name: shopName, address: shopAddress, phone: shopPhone }}
              onPayCustomerDue={handlePayCustomerDue}
              onUpdateSale={handleUpdateSale} 
              onStartNewSale={(cust) => {
                setPreselectedCustomer(cust);
                setActiveTab('sell');
              }}
              onStartNewPrescription={(cust) => {
                setPreselectedCustomer(cust);
                setActiveTab('prescription');
              }}
              showNotification={showNotification} 
            />
          )}
        </div>
      </main>

      {/* Edit Saved Prescription Price Modal (from Prescription tab) */}
      {editingRxSale && (
        <EditSaleModal
          sale={editingRxSale}
          products={products}
          onSave={(updated) => {
            handleUpdateSale(updated);
            setEditingRxSale(null);
          }}
          onClose={() => setEditingRxSale(null)}
        />
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t border-slate-200 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] print:hidden">
        <div className="grid grid-cols-6 h-16">
          <button
            type="button"
            onClick={() => { setActiveTab('sell'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'sell' ? 'text-blue-600 bg-blue-50/70' : 'text-slate-500'}`}
          >
            <ShoppingCart className="w-5 h-5" />
            <span>Sale</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('prescription'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'prescription' ? 'text-blue-600 bg-blue-50/70' : 'text-slate-500'}`}
          >
            <FileText className="w-5 h-5" />
            <span>Rx</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab('purchase'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'purchase' ? 'text-blue-600 bg-blue-50/70' : 'text-slate-500'}`}
          >
            <Truck className="w-5 h-5" />
            <span>Purchase</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab(isAdminLoggedIn ? 'inventory' : 'admin'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'inventory' ? 'text-indigo-600 bg-indigo-50/70' : 'text-slate-500'}`}
          >
            <Package className="w-5 h-5" />
            <span>Stock</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab(isAdminLoggedIn ? 'customers' : 'admin'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'customers' ? 'text-indigo-600 bg-indigo-50/70' : 'text-slate-500'}`}
          >
            <Users className="w-5 h-5" />
            <span>Dues</span>
          </button>
          <button
            type="button"
            onClick={() => { setActiveTab(isAdminLoggedIn ? 'history' : 'admin'); setIsMobileMenuOpen(false); }}
            className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-bold transition ${activeTab === 'history' || activeTab === 'admin' ? 'text-indigo-600 bg-indigo-50/70' : 'text-slate-500'}`}
          >
            {isAdminLoggedIn ? <History className="w-5 h-5" /> : <User className="w-5 h-5" />}
            <span>{isAdminLoggedIn ? 'History' : 'Admin'}</span>
          </button>
        </div>
      </nav>

      {/* Quick Calculator Modal */}
      <CalculatorModal
        isOpen={isCalculatorOpen}
        onClose={() => setIsCalculatorOpen(false)}
      />

      {/* Offline Indicator */}
      <OfflineIndicator />

      {/* Notification Toast */}
      {notification && (
        <div
          className={`fixed top-20 md:top-4 left-3 right-3 md:left-auto md:right-4 z-[80] text-white px-4 md:px-6 py-3 rounded-xl shadow-xl flex items-center gap-3 print:hidden font-bold text-sm md:text-base border ${
            /fail|error|denied/i.test(notification)
              ? 'bg-red-600 border-red-500'
              : 'bg-emerald-600 border-emerald-500'
          }`}
        >
          {/fail|error|denied/i.test(notification) ? (
            <AlertTriangle className="w-5 h-5 shrink-0" />
          ) : (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          )}
          <span className="truncate">{notification}</span>
        </div>
      )}
    </div>
  );
}

function AdminLoginView({
  isAdminLoggedIn,
  setIsAdminLoggedIn,
  setActiveTab,
  adminPassword,
  setAdminPassword,
  shopLogo,
  onUpdateShopLogo,
  authUser,
  isCloudSyncing,
  cloudSyncError,
  pendingLocalCount,
  isUploadingLocal,
  onGoogleSignIn,
  onGoogleSignOut,
  onUploadLocalData,
  onExportBackup,
  onImportBackup,
  productsCount,
  salesCount,
  showNotification,
}: {
  isAdminLoggedIn: boolean;
  setIsAdminLoggedIn: (val: boolean) => void;
  setActiveTab: (tab: any) => void;
  adminPassword: string;
  setAdminPassword: (val: string) => void;
  shopLogo: string | null;
  onUpdateShopLogo: (val: string) => void;
  authUser: FirebaseUser | null;
  isCloudSyncing: boolean;
  cloudSyncError: string;
  pendingLocalCount: number;
  isUploadingLocal: boolean;
  onGoogleSignIn: () => void;
  onGoogleSignOut: () => void;
  onUploadLocalData: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  productsCount: number;
  salesCount: number;
  showNotification?: (msg: string) => void;
}) {
  const [newPassword, setNewPassword] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [showPasswordChange, setShowPasswordChange] = useState(false);
  
  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        onUpdateShopLogo(base64String);
      };
      reader.readAsDataURL(file);
    }
  };
  
  const handlePasswordChange = (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.trim().length < 4) {
      setPasswordError('Password must be at least 4 characters long.');
      return;
    }
    setAdminPassword(newPassword.trim());
    localStorage.setItem('adminPassword', newPassword.trim());
    setNewPassword('');
    setPasswordError('');
    setShowPasswordChange(false);
    if (showNotification) showNotification('Admin password updated successfully!');
  };

  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (password === adminPassword) {
      setIsAdminLoggedIn(true);
      setError('');
      setPassword('');
      setActiveTab('history');
    } else {
      setError('Incorrect password!');
    }
  };

  const cloudSyncCard = (
    <div className="mt-6 pt-5 border-t border-slate-100 text-left space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-black uppercase tracking-wider text-slate-400">
          Laptop &amp; Mobile Cloud Sync
        </span>
        {authUser ? (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
            <Cloud className="w-3.5 h-3.5" /> {isCloudSyncing ? 'Syncing...' : 'Connected'}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded-full">
            <CloudOff className="w-3.5 h-3.5" /> Local Only
          </span>
        )}
      </div>
      {authUser ? (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3.5 space-y-2.5">
          <p className="text-xs text-emerald-900 font-semibold break-all">
            Signed in as: <span className="font-black">{authUser.email}</span>
          </p>
          <p className="text-xs font-bold text-emerald-800">
            Active Data: {productsCount} Products • {salesCount} Sales
          </p>
          <p className="text-xs text-emerald-700">
            Use the exact same Gmail account on both laptop and phone so all products, sales &amp; customer dues stay synced automatically.
          </p>
          <button
            type="button"
            disabled={isUploadingLocal}
            onClick={onUploadLocalData}
            className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white py-2.5 rounded-xl text-xs font-bold transition"
          >
            {isUploadingLocal ? <RefreshCw className="w-4 h-4 animate-spin" /> : <UploadCloud className="w-4 h-4" />}
            <span>
              {isUploadingLocal
                ? 'Uploading Data...'
                : pendingLocalCount > 0
                ? `Upload Laptop Data to Cloud (${pendingLocalCount} items)`
                : 'Force Sync Current Data to Cloud'}
            </span>
          </button>
          <button
            type="button"
            onClick={onGoogleSignOut}
            className="w-full py-2 rounded-lg text-xs font-bold text-emerald-800 bg-white border border-emerald-200 hover:bg-emerald-100 transition"
          >
            Disconnect Google Cloud Sync
          </button>
        </div>
      ) : (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-500">
            Sign in with Google on your laptop first to upload saved data to the cloud, then sign in on your phone with the same Gmail.
          </p>
          <button
            type="button"
            onClick={onGoogleSignIn}
            className="w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white py-3 rounded-xl font-bold text-sm transition shadow-sm"
          >
            <Cloud className="w-4 h-4" /> Connect Google Cloud Sync
          </button>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button
          type="button"
          onClick={onExportBackup}
          className="flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 py-2.5 px-3 text-xs font-bold transition"
        >
          <Download className="w-4 h-4 shrink-0" /> Export Backup
        </button>
        <label className="flex items-center justify-center gap-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 py-2.5 px-3 text-xs font-bold transition cursor-pointer">
          <UploadCloud className="w-4 h-4 shrink-0" /> Import Backup
          <input
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onImportBackup(f);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {cloudSyncError && (
        <p className="text-xs font-bold text-red-600 bg-red-50 border border-red-100 rounded-lg p-2.5">
          {cloudSyncError}
        </p>
      )}
      <PWAInstallButton />
    </div>
  );

  if (isAdminLoggedIn) {
    return (
      <div className="max-w-md mx-auto mt-4 md:mt-10 bg-white p-6 md:p-8 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 text-center relative">
        <label className="w-24 h-24 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto mb-6 cursor-pointer border-2 border-dashed border-indigo-200 hover:bg-indigo-100 transition relative overflow-hidden group">
          {shopLogo ? (
            <img src={shopLogo} alt="Shop Logo" className="w-full h-full object-cover" />
          ) : (
            <User className="w-10 h-10" />
          )}
          <div className="absolute inset-0 bg-black/40 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
            <span className="text-white text-xs font-bold">Change Logo</span>
          </div>
          <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
        </label>
        
        <h2 className="text-2xl font-bold text-slate-800 mb-2">Welcome, Admin!</h2>
        <p className="text-slate-500 font-medium mb-6 text-sm md:text-base">Tap the circle above to upload your shop logo.</p>
        
        {showPasswordChange ? (
          <form onSubmit={handlePasswordChange} className="text-left mb-6 p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            <h3 className="font-bold text-slate-700 text-sm">Change Admin Password</h3>
            <div className="flex flex-col sm:flex-row gap-2">
              <input 
                type="text" 
                value={newPassword}
                onChange={(e) => { setNewPassword(e.target.value); setPasswordError(''); }}
                placeholder="New Password (min 4 chars)"
                className="flex-1 px-3 py-2.5 border border-gray-300 rounded-lg outline-none focus:border-indigo-500 text-base bg-white"
              />
              <button type="submit" className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg text-sm transition">Save</button>
            </div>
            {passwordError && <p className="text-red-500 text-xs font-bold">{passwordError}</p>}
            <button type="button" onClick={() => { setShowPasswordChange(false); setPasswordError(''); }} className="text-xs font-bold text-slate-500 hover:text-slate-700">Cancel</button>
          </form>
        ) : (
          <button 
            type="button"
            onClick={() => setShowPasswordChange(true)}
            className="w-full bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 mb-3 text-sm md:text-base shadow-sm"
          >
            Change Admin Password
          </button>
        )}

        <button 
          type="button"
          onClick={() => setIsAdminLoggedIn(false)}
          className="w-full bg-red-50 text-red-600 hover:bg-red-100 transition-colors py-3.5 rounded-xl font-bold flex items-center justify-center gap-2 text-sm md:text-base shadow-sm"
        >
          <LogOut className="w-5 h-5" /> Logout
        </button>

        {cloudSyncCard}
      </div>
    );
  }

  return (
    <div className="max-w-md mx-auto mt-4 md:mt-20 bg-white p-6 md:p-8 rounded-2xl shadow-sm border border-slate-200">
      <div className="text-center mb-6 md:mb-8">
        <div className="w-20 h-20 bg-indigo-50 text-indigo-600 rounded-full flex items-center justify-center mx-auto mb-4 overflow-hidden border border-indigo-100 shadow-sm">
          {shopLogo ? (
            <img src={shopLogo} alt="Shop Logo" className="w-full h-full object-cover" />
          ) : (
            <Lock className="w-8 h-8" />
          )}
        </div>
        <h2 className="text-2xl font-bold text-gray-900">Admin Access</h2>
        <p className="text-slate-500 font-medium mt-1 text-sm md:text-base">Please enter your password to continue</p>
      </div>
      
      <form onSubmit={handleLogin} className="space-y-5">
        <div>
          <label className="block text-sm font-bold text-slate-700 mb-2">Admin Password</label>
          <input 
            type="password" 
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full px-5 py-3.5 bg-gray-50 text-base md:text-lg border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-medium text-center tracking-widest"
            placeholder="••••••••"
          />
          {error && <p className="text-red-500 text-sm font-bold mt-2 text-center">{error}</p>}
        </div>
        <button type="submit" className="w-full bg-gray-900 hover:bg-black text-white py-3.5 md:py-4 rounded-xl font-bold text-base md:text-lg transition shadow-md">
          Login to Dashboard
        </button>
      </form>

      {cloudSyncCard}
    </div>
  );
}

function AddProductView({ onAddProduct, onCancel }: { onAddProduct: (p: any) => void, onCancel: () => void }) {
  const [product, setProduct] = useState({ name: '', price: '', quantity: '', category: '', expDate: '' });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!product.name || !product.price || !product.quantity) return;
    
    onAddProduct({
      id: Date.now().toString(),
      name: product.name,
      price: Number(product.price),
      quantity: Number(product.quantity),
      category: product.category,
      expDate: product.expDate
    });
  };

  return (
    <div className="max-w-2xl mx-auto bg-white p-5 sm:p-8 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60">
      <h2 className="text-xl sm:text-2xl font-black mb-5 sm:mb-6 text-slate-800 border-b border-slate-100 pb-4 flex items-center gap-3 tracking-tight">
        <PlusCircle className="w-6 h-6 text-blue-600 shrink-0" /> Add New Product
      </h2>
      <form onSubmit={handleSubmit} className="space-y-4 sm:space-y-5">
        <div>
          <label className="block text-sm font-bold text-slate-700 mb-1">Product Name *</label>
          <input 
            type="text" 
            required 
            value={product.name} 
            onChange={e => setProduct({...product, name: e.target.value})}
            className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none" 
            placeholder="e.g. Paracetamol 500mg"
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">Selling Price (৳) *</label>
            <input 
              type="number" 
              inputMode="decimal"
              required min="0" step="0.01"
              value={product.price} 
              onChange={e => setProduct({...product, price: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none" 
              placeholder="0.00"
            />
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">Quantity/Stock *</label>
            <input 
              type="number" 
              inputMode="numeric"
              required min="1"
              value={product.quantity} 
              onChange={e => setProduct({...product, quantity: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none" 
              placeholder="100"
            />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 sm:gap-5">
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">Category (Optional)</label>
            <select
              value={product.category}
              onChange={e => setProduct({...product, category: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white"
            >
              <option value="">Select Category...</option>
              <option value="Tablet">Tablet</option>
              <option value="Capsule">Capsule</option>
              <option value="Syrup">Syrup</option>
              <option value="Suspension">Suspension</option>
              <option value="Powder">Powder</option>
              <option value="Cream">Cream</option>
              <option value="Ointment">Ointment</option>
              <option value="Gel">Gel</option>
              <option value="Paste">Paste</option>
              <option value="Drop">Drop</option>
              <option value="Sachet">Sachet</option>
              <option value="Pot">Pot</option>
              <option value="Injection">Injection</option>
              <option value="Nebu-Susp">Nebu-Susp</option>
              <option value="Nebu-Solution">Nebu-Solution</option>
              <option value="Mouth Wash">Mouth Wash</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-bold text-slate-700 mb-1">Expiry Date (Optional)</label>
            <input 
              type="date" 
              value={product.expDate} 
              onChange={e => setProduct({...product, expDate: e.target.value})}
              className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white" 
            />
          </div>
        </div>
        <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-5 border-t border-slate-100">
          <button type="button" onClick={onCancel} className="w-full sm:w-auto px-6 py-3 border border-gray-300 text-base text-slate-700 rounded-xl font-bold hover:bg-gray-50 transition">
            Cancel
          </button>
          <button type="submit" className="w-full sm:w-auto px-6 py-3 bg-blue-600 text-base text-white rounded-xl font-bold hover:bg-blue-700 transition flex items-center justify-center gap-2 shadow-md">
            <Save className="w-5 h-5" /> Save Product
          </button>
        </div>
      </form>
    </div>
  );
}

function SellView({ products, sales, preselectedCustomer, onClearPreselectedCustomer, onSaveSale, showNotification }: { products: any[], sales: any[], preselectedCustomer?: { name: string; mobile: string; address: string } | null, onClearPreselectedCustomer?: () => void, onSaveSale: (s: any, updatedProducts: any[]) => void, showNotification?: (msg: string) => void }) {
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<any[]>([]);
  const [printInvoice, setPrintInvoice] = useState<any>(null);
  const [discount, setDiscount] = useState<number | ''>('');
  const [paidAmount, setPaidAmount] = useState<number | ''>('');
  const [openingDue, setOpeningDue] = useState<number | ''>('');
  
  const [customer, setCustomer] = useState({ name: '', mobile: '', address: '' });
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent | TouchEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(event.target as Node)) {
        setShowCustomerDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside, { passive: true });
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  useEffect(() => {
    if (preselectedCustomer) {
      setCustomer({
        name: preselectedCustomer.name || '',
        mobile: preselectedCustomer.mobile || '',
        address: preselectedCustomer.address || ''
      });
      setOpeningDue('');
      if (onClearPreselectedCustomer) onClearPreselectedCustomer();
    }
  }, [preselectedCustomer, onClearPreselectedCustomer]);

  const savedCustomers = useMemo(() => {
    const map = new Map<string, { key: string; name: string; mobile: string; address: string; totalDue: number }>();
    sales.forEach(sale => {
      const mobile = (sale.customerMobile || '').trim();
      const name = (sale.customerName || '').trim();
      const address = (sale.customerAddress || '').trim();
      if (!name && !mobile) return;
      const key = mobile || name;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          key,
          name: name || 'Unknown',
          mobile,
          address,
          totalDue: Number(sale.dueAmount || 0)
        });
      } else {
        if (name) existing.name = name;
        if (mobile) existing.mobile = mobile;
        if (address) existing.address = address;
        existing.totalDue += Number(sale.dueAmount || 0);
      }
    });
    return Array.from(map.values()).reverse();
  }, [sales]);

  const matchingSavedCustomers = useMemo(() => {
    const q = (customerSearch || customer.name || customer.mobile).trim().toLowerCase();
    if (!q) return savedCustomers.slice(0, 8);
    return savedCustomers.filter(c =>
      c.name.toLowerCase().includes(q) ||
      c.mobile.toLowerCase().includes(q) ||
      c.address.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [savedCustomers, customerSearch, customer.name, customer.mobile]);

  const selectedSavedCustomerDue = useMemo(() => {
    const key = customer.mobile.trim() || customer.name.trim();
    if (!key) return 0;
    const match = savedCustomers.find(c => c.key === key);
    return match ? match.totalDue : 0;
  }, [savedCustomers, customer.mobile, customer.name]);

  const isExistingSavedCustomer = useMemo(() => {
    const key = customer.mobile.trim() || customer.name.trim();
    if (!key) return false;
    return savedCustomers.some(c => c.key === key);
  }, [savedCustomers, customer.mobile, customer.name]);

  const selectSavedCustomer = (c: { name: string; mobile: string; address: string }) => {
    setCustomer({
      name: c.name === 'Unknown' ? '' : c.name,
      mobile: c.mobile === 'N/A' ? '' : c.mobile,
      address: c.address === 'N/A' ? '' : c.address
    });
    setOpeningDue('');
    setCustomerSearch('');
    setShowCustomerDropdown(false);
  };

  const filteredProducts = products.filter(p => p.name.toLowerCase().includes(search.toLowerCase()));

  const addToCart = (product: any) => {
    if (Number(product.quantity) <= 0) {
      if (showNotification) showNotification(`"${product.name}" is out of stock!`);
      return;
    }
    const existing = cart.find(item => item.id === product.id);
    if (existing) {
      const currentQty = Number(existing.cartQty) || 0;
      if (currentQty < product.quantity) {
        setCart(cart.map(item => item.id === product.id ? { ...item, cartQty: currentQty + 1 } : item));
      } else if (showNotification) {
        showNotification(`Maximum available stock (${product.quantity}) reached for "${product.name}".`);
      }
    } else {
      setCart([...cart, { ...product, cartQty: 1 }]);
    }
  };

  const handleCartQtyInput = (id: string, rawValue: string, max: number) => {
    if (rawValue === '') {
      setCart(cart.map(item => item.id === id ? { ...item, cartQty: '' } : item));
      return;
    }
    const parsed = parseInt(rawValue, 10);
    if (isNaN(parsed)) return;
    const clamped = Math.min(Math.max(0, parsed), max);
    setCart(cart.map(item => item.id === id ? { ...item, cartQty: clamped } : item));
  };

  const normalizeCartQty = (id: string, max: number) => {
    setCart(cart.map(item => {
      if (item.id !== id) return item;
      const num = Number(item.cartQty);
      const valid = !num || num < 1 ? 1 : Math.min(num, max);
      return { ...item, cartQty: valid };
    }));
  };

  const stepCartQty = (id: string, delta: number, max: number) => {
    setCart(cart.map(item => {
      if (item.id !== id) return item;
      const current = Number(item.cartQty) || 1;
      const next = Math.min(Math.max(1, current + delta), max);
      return { ...item, cartQty: next };
    }));
  };

  const removeFromCart = (id: string) => {
    setCart(cart.filter(item => item.id !== id));
  };

  const itemsSubtotal = cart.reduce((sum, item) => sum + (Number(item.price || 0) * (Number(item.cartQty) || 0)), 0);
  const openingDueVal = Math.max(0, Number(openingDue) || 0);
  const subtotal = itemsSubtotal + openingDueVal;
  const total = Math.max(0, subtotal - (Number(discount) || 0));
  const due = Math.max(0, total - (Number(paidAmount) || 0));
  const totalCartUnits = cart.reduce((sum, item) => sum + (Number(item.cartQty) || 0), 0);
  const canSaveSale = cart.length > 0 || openingDueVal > 0;

  const handleSave = (shouldPrint: boolean) => {
    if (!canSaveSale) return;
    if (openingDueVal > 0 && !customer.name.trim() && !customer.mobile.trim()) {
      if (showNotification) {
        showNotification('Opening Due সেভ করতে কাস্টমারের নাম অথবা মোবাইল নাম্বার লিখুন।');
      }
      return;
    }
    const normalizedItems = cart.map(item => ({
      ...item,
      cartQty: Math.min(Math.max(1, Number(item.cartQty) || 1), Number(item.quantity) || 1)
    }));
    const finalItems = openingDueVal > 0
      ? [
          ...normalizedItems,
          {
            id: 'OPENING-DUE',
            name: 'Opening Due (আগের বাকি)',
            price: Number(openingDueVal.toFixed(2)),
            cartQty: 1,
            category: 'Opening Due',
            expDate: ''
          }
        ]
      : normalizedItems;
    const finalSubtotal = finalItems.reduce((sum, item) => sum + (Number(item.price || 0) * item.cartQty), 0);
    const finalDiscount = Number(discount) || 0;
    const finalTotal = Math.max(0, finalSubtotal - finalDiscount);
    const finalPaid = Number(paidAmount) || 0;
    const finalDue = Math.max(0, finalTotal - finalPaid);

    const saleRecord = {
      id: cart.length === 0 && openingDueVal > 0
        ? `DUE-${Date.now().toString().slice(-6)}`
        : `INV-${Date.now().toString().slice(-6)}`,
      date: new Date().toLocaleString(),
      customerName: customer.name.trim(),
      customerMobile: customer.mobile.trim(),
      customerAddress: customer.address.trim(),
      items: finalItems,
      subtotal: finalSubtotal,
      discount: finalDiscount,
      totalAmount: finalTotal,
      paidAmount: finalPaid,
      dueAmount: finalDue
    };

    const updatedProducts = products.map(p => {
      const cartItem = normalizedItems.find(c => c.id === p.id);
      if (cartItem) {
        return { ...p, quantity: Math.max(0, p.quantity - cartItem.cartQty) };
      }
      return p;
    });

    onSaveSale(saleRecord, updatedProducts);

    if (shouldPrint) {
      setPrintInvoice(saleRecord);
      setTimeout(() => {
        window.print();
        setPrintInvoice(null);
      }, 500);
    }
    
    setCart([]);
    setCustomer({ name: '', mobile: '', address: '' });
    setCustomerSearch('');
    setShowCustomerDropdown(false);
    setDiscount('');
    setPaidAmount('');
    setOpeningDue('');
  };

  const scrollToCart = () => {
    const el = document.getElementById('cart-section');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <>
      <div className="flex flex-col lg:flex-row gap-5 lg:gap-6 print:hidden max-w-[1600px] mx-auto items-start">
        {/* Left Side: Products & Customer */}
        <div className="space-y-5 lg:space-y-6 flex-1 w-full min-w-0">
          <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4 border-b pb-2.5">
              <h3 className="text-base sm:text-lg font-bold text-slate-800 flex flex-wrap items-center gap-2">
                Customer Details (Optional)
                {selectedSavedCustomerDue > 0.009 && (
                  <span className="text-xs font-bold bg-red-50 text-red-600 border border-red-200 px-2.5 py-0.5 rounded-md">
                    Previous Due: ৳{selectedSavedCustomerDue.toFixed(2)}
                  </span>
                )}
              </h3>
              {(customer.name || customer.mobile || customer.address || openingDue !== '') && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomer({ name: '', mobile: '', address: '' });
                    setOpeningDue('');
                    setCustomerSearch('');
                  }}
                  className="text-xs font-bold text-slate-500 hover:text-red-600 bg-slate-100 hover:bg-red-50 px-3 py-1.5 rounded-lg transition"
                >
                  Clear Customer
                </button>
              )}
            </div>

            {savedCustomers.length > 0 && (
              <div ref={customerDropdownRef} className="relative mb-4">
                <div className="relative">
                  <Users className="w-4 h-4 text-indigo-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    placeholder={`Select Saved Customer (${savedCustomers.length})...`}
                    value={customerSearch}
                    onFocus={() => setShowCustomerDropdown(true)}
                    onClick={() => setShowCustomerDropdown(true)}
                    onChange={e => {
                      setCustomerSearch(e.target.value);
                      setShowCustomerDropdown(true);
                    }}
                    className="w-full pl-10 pr-10 py-3 bg-indigo-50/50 border border-indigo-200 text-base sm:text-sm rounded-xl focus:ring-2 focus:ring-indigo-500 outline-none font-medium text-slate-800 placeholder:text-indigo-400"
                  />
                  {showCustomerDropdown && (
                    <button
                      type="button"
                      onClick={() => setShowCustomerDropdown(false)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700"
                      aria-label="Close customer list"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {showCustomerDropdown && matchingSavedCustomers.length > 0 && (
                  <div className="absolute left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-2xl z-30 max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {matchingSavedCustomers.map((c, idx) => (
                      <button
                        key={c.key || idx}
                        type="button"
                        onClick={() => selectSavedCustomer(c)}
                        className="w-full text-left px-4 py-3 hover:bg-indigo-50 active:bg-indigo-100 transition flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-slate-800 text-sm truncate">{c.name}</p>
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {c.mobile || 'No mobile'}{c.address ? ` • ${c.address}` : ''}
                          </p>
                        </div>
                        {c.totalDue > 0.009 && (
                          <span className="text-xs font-bold text-red-600 bg-red-50 px-2 py-0.5 rounded shrink-0">
                            Due: ৳{c.totalDue.toFixed(2)}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
              <input type="text" placeholder="Customer Name" value={customer.name} onChange={e => setCustomer({...customer, name: e.target.value})} className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl outline-none focus:ring-2 focus:ring-blue-500" />
              <input type="tel" placeholder="Mobile Number" value={customer.mobile} onChange={e => setCustomer({...customer, mobile: e.target.value})} className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl outline-none focus:ring-2 focus:ring-blue-500" />
              <input type="text" placeholder="Address" value={customer.address} onChange={e => setCustomer({...customer, address: e.target.value})} className="w-full px-4 py-3 border border-gray-300 text-base rounded-xl outline-none focus:ring-2 focus:ring-blue-500" />
              <div className={`flex items-center gap-2 px-3.5 py-2 border rounded-xl transition ${openingDueVal > 0 ? 'border-amber-400 bg-amber-50/70 ring-1 ring-amber-200' : 'border-gray-300 bg-amber-50/25'}`}>
                <label htmlFor="opening-due-input" className="text-xs font-bold text-amber-800 whitespace-nowrap shrink-0">
                  Opening Due (৳)
                </label>
                <input
                  id="opening-due-input"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  placeholder="আগের বাকি 0.00"
                  value={openingDue}
                  onChange={e => setOpeningDue(e.target.value !== '' ? Math.max(0, Number(e.target.value)) : '')}
                  className="w-full bg-transparent text-right text-base font-bold text-slate-800 placeholder:text-slate-400 placeholder:font-medium outline-none"
                />
              </div>
            </div>
            {!isExistingSavedCustomer && (
              <p className="text-[11px] text-slate-500 mt-2">
                নতুন কাস্টমারের আগের কোনো বাকি থাকলে <span className="font-bold text-amber-700">Opening Due (৳)</span> ঘরে লিখুন — এটি বর্তমান বিলের সাথে যোগ হয়ে কাস্টমারের বাকির খাতায় সেভ হবে।
              </p>
            )}
          </div>

          <div className="bg-white p-4 sm:p-6 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 transition-all duration-300">
            <div className="flex items-center justify-between mb-3 sm:mb-4 border-b pb-2.5">
              <h3 className="text-base sm:text-lg font-bold text-slate-800">Search Product</h3>
              <span className="text-xs font-bold text-slate-500">{filteredProducts.length} available</span>
            </div>
            <div className="relative">
              <Search className="w-5 h-5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input 
                type="text" 
                placeholder="Search by product name..." 
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full pl-11 pr-10 py-3 border border-gray-300 text-base rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-semibold" 
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-1"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="mt-4 bg-gray-50 border border-slate-200 rounded-xl max-h-[380px] lg:h-[calc(100vh-340px)] lg:max-h-none overflow-y-auto shadow-inner">
              {products.length === 0 ? (
                <div className="py-12 flex flex-col items-center justify-center text-slate-400 px-6 text-center">
                  <Package className="w-14 h-14 mb-3 opacity-50" />
                  <p className="font-bold text-base sm:text-lg text-slate-600">No products available</p>
                  <p className="text-sm mt-1">Go to "Add Product" to stock your pharmacy.</p>
                </div>
              ) : filteredProducts.length > 0 ? (
                <div className="p-2 space-y-2">
                  {filteredProducts.map(p => {
                    const inCartItem = cart.find(c => c.id === p.id);
                    const isOutOfStock = Number(p.quantity) <= 0;
                    return (
                      <div
                        key={p.id}
                        onClick={() => addToCart(p)}
                        className={`p-3.5 sm:p-4 border rounded-xl flex justify-between items-center gap-3 transition-colors bg-white shadow-sm ${
                          isOutOfStock
                            ? 'border-red-100 opacity-60 cursor-not-allowed'
                            : inCartItem
                              ? 'border-blue-300 bg-blue-50/40 cursor-pointer active:bg-blue-100'
                              : 'border-slate-100 hover:bg-blue-50 active:bg-blue-100 cursor-pointer'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-gray-900 text-base sm:text-lg flex flex-wrap items-center gap-1.5">
                            <span className="break-words">{p.name}</span>
                            {p.category && <span className="text-[11px] px-2 py-0.5 bg-gray-100 text-slate-600 rounded-md font-semibold">{p.category}</span>}
                            {inCartItem && (
                              <span className="text-[11px] px-2 py-0.5 bg-blue-600 text-white rounded-md font-bold">
                                In Cart: {inCartItem.cartQty || 0}
                              </span>
                            )}
                          </div>
                          <p className="text-xs sm:text-sm font-medium text-slate-500 mt-1">
                            Stock: <span className={p.quantity <= 10 ? 'text-red-500 font-bold' : ''}>{p.quantity}</span> | EXP: {p.expDate || 'N/A'}
                          </p>
                        </div>
                        <div className="flex flex-col items-end gap-1.5 shrink-0">
                          <p className="font-black text-blue-600 text-lg sm:text-xl">৳{p.price}</p>
                          <span className={`text-xs font-bold px-2.5 py-1 rounded-lg ${isOutOfStock ? 'bg-red-100 text-red-600' : 'bg-blue-100 text-blue-700'}`}>
                            {isOutOfStock ? 'Out of Stock' : '+ Add'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-6 text-center text-slate-500 font-medium">No matching products found.</div>
              )}
            </div>
          </div>
        </div>

        {/* Right Side: Cart & Actions */}
        <div id="cart-section" className="bg-white flex flex-col rounded-2xl shadow-sm border border-slate-200 w-full lg:w-[400px] xl:w-[480px] shrink-0 lg:h-[calc(100vh-2rem)] lg:max-h-[820px] lg:sticky lg:top-4 lg:overflow-y-auto scroll-mt-20">
          <div className="p-4 sm:p-5 border-b bg-gray-50 rounded-t-2xl shrink-0">
            <h3 className="text-base sm:text-lg font-bold text-slate-800 flex items-center justify-between">
              Current Sale
              <span className="bg-blue-100 text-blue-700 px-3 py-1 rounded-full text-xs sm:text-sm">{cart.length} items</span>
            </h3>
          </div>
          
          <div className="flex-1 lg:overflow-y-auto p-3.5 sm:p-4 space-y-3 min-h-[140px] lg:min-h-[150px]">
            {cart.length === 0 && openingDueVal <= 0 ? (
              <div className="py-8 lg:h-full flex flex-col items-center justify-center text-gray-300 space-y-3">
                <ShoppingCart className="w-12 h-12 sm:w-16 sm:h-16" />
                <p className="font-bold text-base sm:text-lg text-slate-400">Cart is empty</p>
                <p className="text-xs text-slate-400 text-center">Tap any product above to add it to this sale</p>
              </div>
            ) : (
              <>
                {openingDueVal > 0 && (
                  <div className="p-3.5 border border-amber-300 rounded-xl bg-amber-50/70 shadow-sm flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-amber-900 text-sm sm:text-base leading-snug">Opening Due (আগের বাকি)</p>
                      <p className="text-xs font-medium text-amber-700 mt-0.5">
                        {customer.name.trim() || customer.mobile.trim() || 'Enter customer name/mobile'}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <p className="font-black text-base sm:text-lg text-amber-900">৳{openingDueVal.toFixed(2)}</p>
                      <button
                        type="button"
                        onClick={() => setOpeningDue('')}
                        className="text-red-500 hover:bg-red-100 active:bg-red-200 p-1.5 rounded-lg transition-colors"
                        aria-label="Remove Opening Due"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {cart.map(item => (
                <div key={item.id} className="p-3.5 sm:p-4 border border-slate-200/80 rounded-xl bg-gray-50 shadow-sm space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-gray-900 text-base leading-snug break-words">{item.name}</p>
                      <p className="text-xs sm:text-sm font-medium text-slate-500 mt-0.5">৳{item.price} / unit • Stock: {item.quantity}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeFromCart(item.id)}
                      className="text-red-500 hover:bg-red-100 active:bg-red-200 p-2 rounded-lg transition-colors shrink-0"
                      aria-label={`Remove ${item.name}`}
                    >
                      <Trash2 className="w-5 h-5" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => stepCartQty(item.id, -1, item.quantity)}
                        className="w-10 h-10 flex items-center justify-center bg-white border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200 font-bold"
                        aria-label="Decrease quantity"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input 
                        type="number" 
                        inputMode="numeric"
                        min="1" 
                        max={item.quantity}
                        value={item.cartQty} 
                        onChange={e => handleCartQtyInput(item.id, e.target.value, item.quantity)}
                        onBlur={() => normalizeCartQty(item.id, item.quantity)}
                        className="w-16 h-10 text-center border border-slate-300 bg-white rounded-xl font-bold outline-none focus:border-blue-500 text-base"
                      />
                      <button
                        type="button"
                        onClick={() => stepCartQty(item.id, 1, item.quantity)}
                        className="w-10 h-10 flex items-center justify-center bg-white border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200 font-bold"
                        aria-label="Increase quantity"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="font-black text-lg text-slate-900">৳{(Number(item.price || 0) * (Number(item.cartQty) || 0)).toFixed(2)}</p>
                  </div>
                </div>
                ))}
              </>
            )}
          </div>

          <div className="p-4 sm:p-6 border-t bg-white rounded-b-2xl space-y-5 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] shrink-0">
            <div className="space-y-3">
              <div className="flex justify-between items-center px-1 sm:px-2">
                <span className="text-slate-500 font-bold text-sm sm:text-base">Subtotal:</span>
                <span className="text-base sm:text-lg font-bold">৳{itemsSubtotal.toFixed(2)}</span>
              </div>
              {openingDueVal > 0 && (
                <div className="flex justify-between items-center px-1 sm:px-2">
                  <span className="text-amber-700 font-bold text-sm sm:text-base">Opening Due (আগের বাকি):</span>
                  <span className="text-base sm:text-lg font-bold text-amber-700">+ ৳{openingDueVal.toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between items-center gap-3 px-1 sm:px-2">
                <span className="text-slate-500 font-bold text-sm sm:text-base">Discount (৳):</span>
                <input 
                  type="number" 
                  inputMode="decimal"
                  min="0" 
                  value={discount} 
                  onChange={e => setDiscount(e.target.value !== '' ? Number(e.target.value) : '')} 
                  className="w-32 sm:w-36 px-3 py-2 border border-gray-300 rounded-xl text-right font-bold focus:ring-2 focus:ring-blue-500 outline-none" 
                  placeholder="0.00"
                />
              </div>
              <div className="flex justify-between items-center bg-gray-50 p-3.5 sm:p-4 rounded-xl border border-slate-200">
                <span className="text-base sm:text-xl font-bold text-slate-700">Total:</span>
                <span className="text-2xl sm:text-4xl font-black text-blue-600">৳{total.toFixed(2)}</span>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-2 px-1 sm:px-2 pt-1">
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-bold text-sm sm:text-base">Paid (৳):</span>
                  {total > 0 && (
                    <button
                      type="button"
                      onClick={() => setPaidAmount(Number(total.toFixed(2)))}
                      className="text-xs font-bold px-2.5 py-1 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded-lg hover:bg-emerald-100 active:bg-emerald-200 transition"
                    >
                      Full Paid
                    </button>
                  )}
                </div>
                <input 
                  type="number" 
                  inputMode="decimal"
                  min="0" 
                  value={paidAmount} 
                  onChange={e => setPaidAmount(e.target.value !== '' ? Number(e.target.value) : '')} 
                  className="w-32 sm:w-36 px-3 py-2 border border-gray-300 rounded-xl text-right font-bold focus:ring-2 focus:ring-emerald-500 outline-none" 
                  placeholder={total.toFixed(2)}
                />
              </div>
              <div className="flex justify-between items-center px-1 sm:px-2">
                <span className="text-red-500 font-bold text-sm sm:text-base">Due Amount:</span>
                <span className="text-lg sm:text-xl font-bold text-red-600">৳{due.toFixed(2)}</span>
              </div>
            </div>
            
            <div className="flex flex-col sm:flex-row gap-3">
              <button 
                type="button"
                onClick={() => handleSave(true)}
                disabled={!canSaveSale}
                className="flex-1 bg-blue-600 disabled:bg-gray-300 disabled:text-slate-500 hover:bg-blue-700 active:bg-blue-800 text-white py-3.5 rounded-xl font-bold text-base flex items-center justify-center gap-2 shadow-md transition"
              >
                <Printer className="w-5 h-5" /> Save & Print
              </button>
              <button 
                type="button"
                onClick={() => handleSave(false)}
                disabled={!canSaveSale}
                className="flex-1 bg-emerald-600 disabled:bg-gray-300 disabled:text-slate-500 hover:bg-emerald-700 active:bg-emerald-800 text-white py-3.5 rounded-xl font-bold text-base flex items-center justify-center gap-2 shadow-md transition"
              >
                <Save className="w-5 h-5" /> {cart.length === 0 && openingDueVal > 0 ? 'Save Opening Due' : 'Save Only'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Floating Cart Summary Bar */}
      {canSaveSale && (
        <div className="lg:hidden fixed bottom-[68px] left-3 right-3 z-20 print:hidden">
          <button
            type="button"
            onClick={scrollToCart}
            className="w-full bg-slate-900 hover:bg-slate-800 active:bg-black text-white px-4 py-3 rounded-2xl shadow-2xl border border-slate-700 flex items-center justify-between gap-3"
          >
            <div className="flex items-center gap-2.5">
              <span className="bg-indigo-500 text-white text-xs font-black px-2.5 py-1 rounded-lg">
                {cart.length === 0 && openingDueVal > 0 ? 'Opening Due' : `${totalCartUnits} ${totalCartUnits === 1 ? 'pc' : 'pcs'}`}
              </span>
              <span className="font-extrabold text-base">৳{total.toFixed(2)}</span>
            </div>
            <span className="text-xs font-bold bg-emerald-500 text-white px-3 py-1.5 rounded-xl">
              View Cart ↓
            </span>
          </button>
        </div>
      )}

      {/* Hidden Print Invoice Structure */}
      {printInvoice && (
        <div className="hidden print:block absolute inset-0 bg-white z-[9999] p-8 text-black">
          <div className="max-w-md mx-auto">
            <div className="text-center mb-4">
              <img 
                src="https://placehold.co/400x120/ffffff/049F54?text=SONAR+PHARMACY&font=Montserrat" 
                alt="Sonar Pharmacy Logo" 
                className="h-28 mx-auto object-contain"
              />
            </div>
            <h1 className="text-xl font-bold text-center mb-2">INVOICE</h1>
            <p className="text-center text-slate-600 mb-6 border-b pb-4">
              Invoice ID: {printInvoice.id}<br/>
              Date & Time: {printInvoice.date}
            </p>
            
            {(printInvoice.customerName || printInvoice.customerMobile || printInvoice.customerAddress) && (
              <div className="mb-6 bg-gray-50 p-4 rounded-lg">
                <h2 className="font-bold text-lg border-b border-gray-300 pb-1 mb-2">Billed To:</h2>
                {printInvoice.customerName && <p className="font-medium text-lg">{printInvoice.customerName}</p>}
                {printInvoice.customerMobile && <p className="text-slate-700">{printInvoice.customerMobile}</p>}
                {printInvoice.customerAddress && <p className="text-slate-700">{printInvoice.customerAddress}</p>}
              </div>
            )}

            <table className="w-full text-left mb-6 border-collapse">
              <thead>
                <tr className="border-b-2 border-black">
                  <th className="py-2 font-bold">Item Description</th>
                  <th className="py-2 text-center font-bold">Qty</th>
                  <th className="py-2 text-right font-bold">Total (৳)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {printInvoice.items.map((item: any, idx: number) => (
                  <tr key={idx}>
                    <td className="py-3 font-medium">
                      {item.name} <br/>
                      <span className="text-xs text-slate-500">
                        {item.id === 'OPENING-DUE' ? 'Previous / Opening Balance' : `৳${item.price} / unit`}
                      </span>
                    </td>
                    <td className="py-3 text-center">{item.id === 'OPENING-DUE' ? '—' : item.cartQty}</td>
                    <td className="py-3 text-right font-bold">৳{(item.price * item.cartQty).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            
            {printInvoice.discount > 0 && (
              <div className="flex justify-between items-center font-bold text-lg mb-2">
                <span>Subtotal:</span>
                <span>৳{printInvoice.subtotal.toFixed(2)}</span>
              </div>
            )}
            {printInvoice.discount > 0 && (
              <div className="flex justify-between items-center font-bold text-lg mb-4 text-slate-700">
                <span>Discount:</span>
                <span>- ৳{printInvoice.discount.toFixed(2)}</span>
              </div>
            )}
            <div className="border-t-2 border-black pt-4 flex justify-between items-center font-black text-2xl">
              <span>GRAND TOTAL:</span>
              <span>৳{printInvoice.totalAmount.toFixed(2)}</span>
            </div>
            <div className="flex justify-between items-center font-bold text-lg mt-2 text-slate-700">
              <span>Paid:</span>
              <span>৳{(printInvoice.paidAmount || 0).toFixed(2)}</span>
            </div>
            {(printInvoice.dueAmount || 0) > 0 && (
              <div className="flex justify-between items-center font-bold text-lg mt-1 text-red-600">
                <span>Due:</span>
                <span>৳{(printInvoice.dueAmount || 0).toFixed(2)}</span>
              </div>
            )}
            
            <div className="mt-12 text-center border-t pt-4 border-dashed border-gray-400">
              <p className="font-bold text-lg">Thank you for your business!</p>
            </div>
          </div>
        </div>
      )}

          </>
  );
}

function EditSaleModal({
  sale,
  products,
  onSave,
  onClose
}: {
  sale: any;
  products: any[];
  onSave: (updatedSale: any) => void;
  onClose: () => void;
}) {
  const [customerName, setCustomerName] = useState(sale.customerName || '');
  const [customerMobile, setCustomerMobile] = useState(sale.customerMobile || '');
  const [customerAddress, setCustomerAddress] = useState(sale.customerAddress || '');
  const [items, setItems] = useState<any[]>(() =>
    (sale.items || []).map((item: any) => ({ ...item }))
  );
  const [discount, setDiscount] = useState<string>(String(sale.discount ?? 0));
  const [paidAmount, setPaidAmount] = useState<string>(String(sale.paidAmount ?? 0));
  const [productSearch, setProductSearch] = useState('');

  const subtotal = items.reduce((sum, item) => sum + (Number(item.price) || 0) * (Number(item.cartQty) || 0), 0);
  const totalAmount = Math.max(0, subtotal - (Number(discount) || 0));
  const dueAmount = Math.max(0, totalAmount - (Number(paidAmount) || 0));

  const updateItemQtyRaw = (idx: number, raw: string) => {
    if (raw === '') {
      setItems(items.map((item, i) => (i === idx ? { ...item, cartQty: '' } : item)));
      return;
    }
    const parsed = parseInt(raw, 10);
    if (isNaN(parsed) || parsed < 0) return;
    setItems(items.map((item, i) => (i === idx ? { ...item, cartQty: parsed } : item)));
  };

  const normalizeItemQty = (idx: number) => {
    setItems(items.map((item, i) => {
      if (i !== idx) return item;
      const num = Number(item.cartQty);
      return { ...item, cartQty: !num || num < 1 ? 1 : num };
    }));
  };

  const stepItemQty = (idx: number, delta: number) => {
    setItems(items.map((item, i) => {
      if (i !== idx) return item;
      const next = Math.max(1, (Number(item.cartQty) || 1) + delta);
      return { ...item, cartQty: next };
    }));
  };

  const updateItemPriceRaw = (idx: number, raw: string) => {
    if (raw === '') {
      setItems(items.map((item, i) => (i === idx ? { ...item, price: '' } : item)));
      return;
    }
    const parsed = Number(raw);
    if (isNaN(parsed) || parsed < 0) return;
    setItems(items.map((item, i) => (i === idx ? { ...item, price: raw } : item)));
  };

  const removeItem = (idx: number) => {
    setItems(items.filter((_, i) => i !== idx));
  };

  const addProductToSale = (product: any) => {
    const existingIdx = items.findIndex(item => item.id === product.id);
    if (existingIdx >= 0) {
      stepItemQty(existingIdx, 1);
    } else {
      setItems([...items, { ...product, cartQty: 1 }]);
    }
    setProductSearch('');
  };

  const matchingProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    if (!q) return [];
    return products.filter(p => p.name.toLowerCase().includes(q)).slice(0, 6);
  }, [products, productSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0) return;
    const normalizedItems = items.map(item => ({
      ...item,
      price: Math.max(0, Number(item.price) || 0),
      cartQty: Math.max(1, Number(item.cartQty) || 1)
    }));
    const finalSub = normalizedItems.reduce((sum, item) => sum + item.price * item.cartQty, 0);
    const finalDisc = Math.max(0, Number(discount) || 0);
    const finalTotal = Math.max(0, finalSub - finalDisc);
    const finalPaid = Math.max(0, Number(paidAmount) || 0);
    const finalDue = Math.max(0, finalTotal - finalPaid);

    onSave({
      ...sale,
      customerName: customerName.trim(),
      customerMobile: customerMobile.trim(),
      customerAddress: customerAddress.trim(),
      items: normalizedItems,
      subtotal: Number(finalSub.toFixed(2)),
      discount: Number(finalDisc.toFixed(2)),
      totalAmount: Number(finalTotal.toFixed(2)),
      paidAmount: Number(finalPaid.toFixed(2)),
      dueAmount: Number(finalDue.toFixed(2))
    });
  };

  const isPrescription = String(sale.id || '').startsWith('RX-');

  const autoFillPricesFromStock = () => {
    setItems(prev =>
      prev.map(item => {
        const match =
          products.find(p => p.id === item.id) ||
          products.find(
            p => String(p.name || '').trim().toLowerCase() === String(item.name || '').trim().toLowerCase()
          );
        if (match && Number(match.price) > 0) {
          return { ...item, price: String(match.price) };
        }
        return item;
      })
    );
  };

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[70] flex items-center justify-center p-3 sm:p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
        <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
          <div className="min-w-0 pr-2">
            <h3 className="text-base sm:text-lg font-bold text-slate-900 truncate flex items-center gap-2">
              {isPrescription ? 'Edit Prescription & Set Price' : 'Edit Transaction'} #{sale.id}
            </h3>
            <p className="text-xs text-slate-500">{sale.date}</p>
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600 p-2 -mr-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {isPrescription && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-blue-900">
              <span>
                <strong>Prescription Medicines:</strong> Enter the unit price (৳) for each medicine below, set Paid/Due amount, and click Save Changes.
              </span>
              <button
                type="button"
                onClick={autoFillPricesFromStock}
                className="shrink-0 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold transition"
              >
                Auto-fill Stock Prices
              </button>
            </div>
          )}

          {/* Customer Info */}
          <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Customer Details</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                placeholder="Customer Name"
                value={customerName}
                onChange={e => setCustomerName(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
              <input
                type="tel"
                placeholder="Mobile Number"
                value={customerMobile}
                onChange={e => setCustomerMobile(e.target.value)}
                className="w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
              <input
                type="text"
                placeholder="Address"
                value={customerAddress}
                onChange={e => setCustomerAddress(e.target.value)}
                className="sm:col-span-2 w-full px-3.5 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
            </div>
          </div>

          {/* Items List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Items ({items.length})</h4>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Add another product..."
                value={productSearch}
                onChange={e => setProductSearch(e.target.value)}
                className="w-full pl-10 pr-3 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm outline-none focus:ring-2 focus:ring-indigo-500"
              />
              {matchingProducts.length > 0 && (
                <div className="absolute left-0 right-0 mt-1 bg-white border border-slate-200 rounded-xl shadow-xl z-20 max-h-48 overflow-y-auto divide-y divide-slate-100">
                  {matchingProducts.map(p => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToSale(p)}
                      className="w-full text-left px-3.5 py-3 hover:bg-indigo-50 active:bg-indigo-100 flex justify-between items-center text-sm"
                    >
                      <span className="font-bold text-slate-800">{p.name} <span className="text-xs text-slate-400 font-normal">(Stock: {p.quantity})</span></span>
                      <span className="font-bold text-indigo-600 shrink-0 ml-2">৳{p.price}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-100">
              {items.map((item, idx) => (
                <div key={`${item.id}-${idx}`} className="p-3.5 bg-white space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-slate-800 text-sm break-words">{item.name}</p>
                      {(item.dosage || item.timing || item.duration) && (
                        <p className="text-[11px] font-semibold text-blue-600">
                          Rx: {[item.dosage, item.timing, item.duration].filter(Boolean).join(' • ')}
                        </p>
                      )}
                      <p className="text-xs text-slate-500">Line Total: ৳{((Number(item.price) || 0) * (Number(item.cartQty) || 0)).toFixed(2)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeItem(idx)}
                      disabled={items.length <= 1}
                      className="p-2 text-red-500 hover:bg-red-50 rounded-lg disabled:opacity-30 transition shrink-0"
                      title="Remove item"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="w-28">
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Price (৳)</label>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0"
                        value={item.price}
                        onChange={e => updateItemPriceRaw(idx, e.target.value)}
                        className="w-full px-2.5 py-2 border border-slate-300 rounded-xl text-sm font-bold text-right outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Qty</label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => stepItemQty(idx, -1)}
                          className="w-9 h-9 flex items-center justify-center border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          inputMode="numeric"
                          min="1"
                          value={item.cartQty}
                          onChange={e => updateItemQtyRaw(idx, e.target.value)}
                          onBlur={() => normalizeItemQty(idx)}
                          className="w-14 h-9 border border-slate-300 rounded-xl text-sm font-bold text-center outline-none focus:border-indigo-500"
                        />
                        <button
                          type="button"
                          onClick={() => stepItemQty(idx, 1)}
                          className="w-9 h-9 flex items-center justify-center border border-slate-300 rounded-xl text-slate-700 hover:bg-slate-100 active:bg-slate-200"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Totals & Payment */}
          <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-600 mb-1">Discount (৳)</label>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={discount}
                onChange={e => setDiscount(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm font-bold outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-bold text-slate-600">Paid Amount (৳)</label>
                <button
                  type="button"
                  onClick={() => setPaidAmount(totalAmount.toFixed(2))}
                  className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md"
                >
                  Full Paid
                </button>
              </div>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={paidAmount}
                onChange={e => setPaidAmount(e.target.value)}
                className="w-full px-3 py-2.5 border border-slate-300 rounded-xl text-base sm:text-sm font-bold outline-none focus:ring-2 focus:ring-emerald-500 bg-white"
              />
            </div>
            <div className="sm:col-span-2 flex flex-wrap justify-between items-center gap-2 pt-2 border-t border-slate-200 text-sm">
              <div><span className="text-slate-500">Subtotal:</span> <strong>৳{subtotal.toFixed(2)}</strong></div>
              <div><span className="text-slate-500">Total:</span> <strong className="text-blue-600 text-base">৳{totalAmount.toFixed(2)}</strong></div>
              <div><span className="text-slate-500">Due:</span> <strong className={`text-base ${dueAmount > 0 ? 'text-red-600' : 'text-emerald-600'}`}>৳{dueAmount.toFixed(2)}</strong></div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-3 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl font-bold shadow-md transition flex items-center justify-center gap-2"
            >
              <Save className="w-4 h-4" /> Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function SalesHistoryView({ sales, products, onPayInvoiceDue, onUpdateSale, showNotification }: { sales: any[], products: any[], onPayInvoiceDue: (saleId: string, newPaid: number, newDue: number, paymentHistory: any[]) => void, onUpdateSale: (updatedSale: any) => void, showNotification?: (msg: string) => void }) {
  const [duePaySale, setDuePaySale] = useState<any | null>(null);
  const [editingSale, setEditingSale] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payNote, setPayNote] = useState<string>('');
  const [showDueOnly, setShowDueOnly] = useState(false);

  const chartData = useMemo(() => {
    const dataMap = new Map();
    const today = new Date();
    
    // Initialize last 7 days with 0
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const dateStr = d.toLocaleDateString();
      dataMap.set(dateStr, 0);
    }
    
    sales.forEach(sale => {
      // sale.date is like '8/15/2026, 12:00:00 PM'
      const saleDate = sale.date.split(',')[0].trim();
      if (dataMap.has(saleDate)) {
        dataMap.set(saleDate, dataMap.get(saleDate) + sale.totalAmount);
      }
    });

    return Array.from(dataMap.entries()).map(([date, total]) => ({
      date: date.substring(0, 5), // short date '8/15'
      total: total
    }));
  }, [sales]);

  const displayedSales = useMemo(() => {
    const list = showDueOnly ? sales.filter(s => (s.dueAmount || 0) > 0) : sales;
    return [...list].reverse();
  }, [sales, showDueOnly]);

  const openDuePayModal = (sale: any) => {
    setDuePaySale(sale);
    setPayAmount(String((sale.dueAmount || 0).toFixed(2)));
    setPayNote('');
  };

  const handleInvoiceDuePayment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!duePaySale) return;
    const amount = Number(payAmount);
    const currentDue = Number(duePaySale.dueAmount || 0);
    if (!amount || amount <= 0 || amount > currentDue + 0.01) {
      return;
    }
    const applied = Math.min(amount, currentDue);
    const newPaid = Number(((duePaySale.paidAmount || 0) + applied).toFixed(2));
    const newDue = Number(Math.max(0, (duePaySale.dueAmount || 0) - applied).toFixed(2));
    const history = Array.isArray(duePaySale.paymentHistory) ? duePaySale.paymentHistory : [];
    const newHistory = [
      ...history,
      { date: new Date().toLocaleString(), amount: applied, note: payNote.trim() || 'Due Payment' }
    ];
    onPayInvoiceDue(duePaySale.id, newPaid, newDue, newHistory);
    setDuePaySale(null);
    setPayAmount('');
    setPayNote('');
    if (showNotification) {
      showNotification(`৳${applied.toFixed(2)} due payment collected for ${duePaySale.id}!`);
    }
  };

  return (
    <div className="max-w-5xl mx-auto bg-white p-4 sm:p-6 md:p-8 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 space-y-6 sm:space-y-8">
      <div>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 mb-5 sm:mb-6 border-b border-slate-100 pb-4">
          <h2 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5 tracking-tight">
            <History className="w-6 h-6 text-indigo-600 shrink-0" /> Sales History
          </h2>
          <button
            type="button"
            onClick={() => setShowDueOnly(!showDueOnly)}
            className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-sm font-bold transition border ${showDueOnly ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'}`}
          >
            {showDueOnly ? 'Showing Due Invoices Only' : 'Filter: Due Invoices Only'}
          </button>
        </div>
        
        {sales.length > 0 && (
          <div className="mb-6 sm:mb-8 p-4 sm:p-6 bg-gray-50 rounded-xl border border-slate-100">
            <h3 className="text-base sm:text-lg font-bold text-slate-700 mb-3 sm:mb-4">Last 7 Days Revenue</h3>
            <div className="h-52 sm:h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E5E7EB" />
                  <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fill: '#6B7280', fontSize: 11 }} />
                  <YAxis axisLine={false} tickLine={false} tick={{ fill: '#6B7280', fontSize: 11 }} tickFormatter={(val) => `৳${val}`} />
                  <Tooltip 
                    cursor={{ fill: '#F3F4F6' }}
                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)' }}
                    formatter={(value: number) => [`৳${value.toFixed(2)}`, 'Revenue']}
                  />
                  <Bar dataKey="total" fill="#049F54" radius={[4, 4, 0, 0]} barSize={32} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {displayedSales.length === 0 ? (
          <div className="text-center py-12 text-slate-400">
            <History className="w-14 h-14 mx-auto mb-3 opacity-50" />
            <p className="font-bold text-base sm:text-lg">{showDueOnly ? 'No unpaid/due invoices found.' : 'No sales recorded yet.'}</p>
          </div>
        ) : (
          <>
            {/* Mobile Card List */}
            <div className="md:hidden space-y-3">
              {displayedSales.map((sale, idx) => (
                <div key={sale.id || idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-black text-slate-900 text-base truncate">{sale.customerName || 'Walk-in'}</p>
                      {sale.customerMobile && <p className="text-xs text-slate-500 font-medium">{sale.customerMobile}</p>}
                      <p className="text-[11px] text-slate-400 mt-0.5">{sale.id} • {sale.date}</p>
                    </div>
                    <span className="text-xs font-bold bg-white border border-slate-200 text-slate-600 px-2.5 py-1 rounded-lg shrink-0">
                      {sale.items.length} {sale.items.length === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 bg-white p-2.5 rounded-xl border border-slate-100 text-center">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Total</span>
                      <span className="font-black text-sm text-blue-600">৳{sale.totalAmount.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Paid</span>
                      <span className="font-black text-sm text-emerald-600">৳{(sale.paidAmount || 0).toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Due</span>
                      <span className={`font-black text-sm ${(sale.dueAmount || 0) > 0 ? 'text-red-600' : 'text-slate-400'}`}>
                        ৳{(sale.dueAmount || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSale(sale)}
                      className="flex-1 py-2.5 px-3 text-indigo-700 bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition"
                    >
                      <Edit2 className="w-4 h-4" /> Edit Sale
                    </button>
                    {(sale.dueAmount || 0) > 0 ? (
                      <button
                        type="button"
                        onClick={() => openDuePayModal(sale)}
                        className="flex-1 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold rounded-xl transition shadow-sm flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Pay Due
                      </button>
                    ) : (
                      <span className="flex-1 py-2.5 px-3 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-xl text-center">
                        Paid in Full
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-y border-slate-200">
                    <th className="py-3 px-4 font-bold text-slate-700">Invoice ID</th>
                    <th className="py-3 px-4 font-bold text-slate-700">Date</th>
                    <th className="py-3 px-4 font-bold text-slate-700">Customer</th>
                    <th className="py-3 px-4 font-bold text-slate-700">Items</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-right">Total</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-right">Paid</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-right">Due</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {displayedSales.map((sale, idx) => (
                    <tr key={sale.id || idx} className="hover:bg-gray-50">
                      <td className="py-3 px-4 font-medium">{sale.id}</td>
                      <td className="py-3 px-4 text-slate-600 text-sm">{sale.date}</td>
                      <td className="py-3 px-4 font-medium">{sale.customerName || 'Walk-in'}{sale.customerMobile ? <span className="block text-xs text-slate-400">{sale.customerMobile}</span> : null}</td>
                      <td className="py-3 px-4">{sale.items.length} items</td>
                      <td className="py-3 px-4 font-bold text-right text-blue-600">৳{sale.totalAmount.toFixed(2)}</td>
                      <td className="py-3 px-4 font-bold text-right text-emerald-600">৳{(sale.paidAmount || 0).toFixed(2)}</td>
                      <td className={`py-3 px-4 font-bold text-right ${(sale.dueAmount || 0) > 0 ? 'text-red-600' : 'text-slate-500'}`}>
                        ৳{(sale.dueAmount || 0).toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingSale(sale)}
                            className="p-1.5 text-indigo-600 hover:text-indigo-800 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                            title="Edit Transaction"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          {(sale.dueAmount || 0) > 0 ? (
                            <button
                              type="button"
                              onClick={() => openDuePayModal(sale)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition shadow-sm"
                            >
                              Pay Due
                            </button>
                          ) : (
                            <span className="inline-block px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-full">Paid</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {editingSale && (
        <EditSaleModal
          sale={editingSale}
          products={products}
          onSave={(updated) => {
            onUpdateSale(updated);
            setEditingSale(null);
          }}
          onClose={() => setEditingSale(null)}
        />
      )}

      {/* Invoice Due Payment Modal */}
      {duePaySale && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-3 sm:p-4" onClick={() => setDuePaySale(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Collect Due Payment</h3>
              <button type="button" onClick={() => setDuePaySale(null)} className="text-slate-400 hover:text-slate-600 p-1.5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleInvoiceDuePayment} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-1 text-sm">
                <div className="flex justify-between gap-2"><span className="text-slate-500">Invoice:</span><strong className="text-slate-800">{duePaySale.id}</strong></div>
                <div className="flex justify-between gap-2"><span className="text-slate-500">Customer:</span><strong className="text-slate-800 truncate">{duePaySale.customerName || 'Walk-in'}</strong></div>
                <div className="flex justify-between gap-2"><span className="text-slate-500">Total Bill:</span><strong className="text-slate-800">৳{duePaySale.totalAmount.toFixed(2)}</strong></div>
                <div className="flex justify-between gap-2"><span className="text-slate-500">Current Due:</span><strong className="text-red-600 text-base">৳{(duePaySale.dueAmount || 0).toFixed(2)}</strong></div>
              </div>
              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="block text-sm font-bold text-slate-700">Pay Amount (৳) *</label>
                  <button
                    type="button"
                    onClick={() => setPayAmount(String((duePaySale.dueAmount || 0).toFixed(2)))}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded-lg"
                  >
                    Full Due (৳{(duePaySale.dueAmount || 0).toFixed(2)})
                  </button>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  max={duePaySale.dueAmount || 0}
                  required
                  value={payAmount}
                  onChange={e => setPayAmount(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-lg"
                />
                {Number(payAmount) > 0 && (
                  <p className="text-xs text-slate-500 mt-1.5">
                    Remaining Due after payment: <strong className="text-slate-800">৳{Math.max(0, (duePaySale.dueAmount || 0) - Number(payAmount)).toFixed(2)}</strong>
                  </p>
                )}
              </div>
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">Note (Optional)</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={e => setPayNote(e.target.value)}
                  placeholder="e.g. Cash received"
                  className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-base sm:text-sm"
                />
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                <button type="button" onClick={() => setDuePaySale(null)} className="flex-1 py-3 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50">
                  Cancel
                </button>
                <button type="submit" className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-md transition">
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function InventoryView({ products, sales, onEditProduct, onDeleteProduct }: { products: any[], sales: any[], onEditProduct: (p: any) => void, onDeleteProduct: (productId: string, deletedName: string) => void, showNotification?: (msg: string) => void }) {
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editProductData, setEditProductData] = useState<any>(null);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [productToDelete, setProductToDelete] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');

  const salesMap = useMemo(() => {
    const map = new Map();
    sales.forEach(sale => {
      sale.items.forEach((item: any) => {
        map.set(item.id, (map.get(item.id) || 0) + item.cartQty);
      });
    });
    return map;
  }, [sales]);

  const lowStockThreshold = 10;
  const lowStockProducts = products.filter(p => p.quantity <= lowStockThreshold);

  // Filter products by search and category
  const filteredProducts = useMemo(() => {
    return products.filter(p => {
      const matchesSearch = p.name.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesCategory = selectedCategory === '' || p.category === selectedCategory;
      return matchesSearch && matchesCategory;
    });
  }, [products, searchTerm, selectedCategory]);

  const handleEditClick = (p: any) => {
    setEditProductData({
      ...p,
      quantity: String(p.quantity ?? ''),
      price: String(p.price ?? '')
    });
    setEditModalOpen(true);
  };

  const saveEdit = () => {
    if (!editProductData || !String(editProductData.name || '').trim()) return;
    const normalized = {
      ...editProductData,
      name: String(editProductData.name).trim(),
      quantity: Math.max(0, Number(editProductData.quantity) || 0),
      price: Math.max(0, Number(editProductData.price) || 0)
    };
    onEditProduct(normalized);
    setEditModalOpen(false);
  };

  const confirmDelete = (p: any) => {
    setProductToDelete(p);
    setDeleteModalOpen(true);
  };

  const executeDelete = () => {
    if (!productToDelete) return;
    const deletedName = productToDelete.name;
    onDeleteProduct(productToDelete.id, deletedName);
    setDeleteModalOpen(false);
    setProductToDelete(null);
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 sm:space-y-8 relative">
      {/* Low Stock Alert Section */}
      {lowStockProducts.length > 0 && (
        <div className="bg-red-50 p-4 sm:p-6 rounded-xl border border-red-200">
          <h3 className="text-base sm:text-lg font-bold text-red-700 flex items-center gap-2 mb-3 sm:mb-4">
            <AlertTriangle className="w-5 h-5 sm:w-6 sm:h-6 shrink-0" /> Low Stock Alerts ({lowStockProducts.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {lowStockProducts.map(p => (
              <div key={p.id} className="bg-white p-3.5 rounded-xl shadow-sm border border-red-100 flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-slate-800 truncate">{p.name}</p>
                  <p className="text-xs sm:text-sm text-slate-500">Stock: <span className="text-red-600 font-bold">{p.quantity}</span></p>
                </div>
                <button
                  type="button"
                  onClick={() => handleEditClick(p)}
                  className="px-3 py-1.5 text-xs font-bold bg-red-50 text-red-700 hover:bg-red-100 rounded-lg shrink-0"
                >
                  Restock
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Product Management Section */}
      <div className="bg-white p-4 sm:p-6 md:p-8 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 border-b border-slate-100 pb-4 sm:pb-5 mb-5 sm:mb-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5 tracking-tight">
              <Package className="w-6 h-6 text-indigo-600 shrink-0" /> Inventory & Products
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">View, edit, or delete saved medicines and update stock.</p>
          </div>
          <div className="bg-indigo-50 text-indigo-700 font-bold px-4 py-2 rounded-xl text-sm self-start md:self-auto">
            Total Products: {products.length}
          </div>
        </div>

        {/* Search & Filter Bar */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-5 sm:mb-6">
          <div className="md:col-span-2 relative">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input 
              type="text"
              placeholder="Search product to edit or delete..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-11 pr-16 py-3 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-base sm:text-sm font-medium"
            />
            {searchTerm && (
              <button 
                type="button"
                onClick={() => setSearchTerm('')} 
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 text-xs font-bold bg-slate-100 px-2.5 py-1 rounded-lg"
              >
                Clear
              </button>
            )}
          </div>
          <div>
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="w-full px-3.5 py-3 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-base sm:text-sm font-medium bg-white"
            >
              <option value="">All Categories</option>
              <option value="Tablet">Tablet</option>
              <option value="Capsule">Capsule</option>
              <option value="Syrup">Syrup</option>
              <option value="Suspension">Suspension</option>
              <option value="Powder">Powder</option>
              <option value="Cream">Cream</option>
              <option value="Ointment">Ointment</option>
              <option value="Gel">Gel</option>
              <option value="Paste">Paste</option>
              <option value="Drop">Drop</option>
              <option value="Sachet">Sachet</option>
              <option value="Pot">Pot</option>
              <option value="Injection">Injection</option>
              <option value="Nebu-Susp">Nebu-Susp</option>
              <option value="Nebu-Solution">Nebu-Solution</option>
              <option value="Mouth Wash">Mouth Wash</option>
            </select>
          </div>
        </div>

        {products.length === 0 ? (
          <div className="text-center py-14 text-slate-400 bg-slate-50/50 rounded-2xl border border-dashed border-slate-200 px-4">
            <Package className="w-14 h-14 mx-auto mb-3 opacity-40 text-slate-400" />
            <p className="font-bold text-base sm:text-lg text-slate-600">No products saved yet.</p>
            <p className="text-sm text-slate-400 mt-1">Add products from the "Add Product" menu to see them here.</p>
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="text-center py-12 text-slate-400 bg-slate-50/50 rounded-2xl px-4">
            <Search className="w-10 h-10 mx-auto mb-2 opacity-40" />
            <p className="font-bold text-slate-600">No products match your search "{searchTerm}"</p>
          </div>
        ) : (
          <>
            {/* Mobile Product Cards */}
            <div className="md:hidden space-y-3">
              {filteredProducts.map((p) => {
                const isNearExpiry = (() => {
                  if (!p.expDate) return false;
                  const exp = new Date(p.expDate);
                  if (isNaN(exp.getTime())) return false;
                  const diff = Math.ceil((exp.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
                  return diff <= 30;
                })();
                return (
                  <div key={p.id} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-black text-slate-900 text-base break-words">{p.name}</p>
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {p.category && (
                            <span className="px-2 py-0.5 bg-white border border-slate-200 text-slate-600 rounded text-[11px] font-bold">
                              {p.category}
                            </span>
                          )}
                          <span className={`px-2 py-0.5 rounded text-[11px] font-bold ${p.quantity <= lowStockThreshold ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                            {p.quantity} in stock
                          </span>
                        </div>
                      </div>
                      <p className="font-black text-lg text-blue-600 shrink-0">৳{Number(p.price || 0).toFixed(2)}</p>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 bg-white px-3 py-2 rounded-lg border border-slate-100">
                      <span>Sold: <strong className="text-slate-700">{salesMap.get(p.id) || 0}</strong></span>
                      <span className={isNearExpiry ? 'text-red-600 font-bold' : ''}>EXP: {p.expDate || 'N/A'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleEditClick(p)}
                        className="flex-1 py-2.5 px-3 bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 text-indigo-700 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <Edit2 className="w-4 h-4" /> Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => confirmDelete(p)}
                        className="flex-1 py-2.5 px-3 bg-red-50 hover:bg-red-100 active:bg-red-200 text-red-600 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition"
                      >
                        <Trash2 className="w-4 h-4" /> Delete
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto border border-slate-100 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-600">
                    <th className="py-3.5 px-4">Product Name</th>
                    <th className="py-3.5 px-4">Category</th>
                    <th className="py-3.5 px-4 text-center">Total Sales</th>
                    <th className="py-3.5 px-4 text-center">Stock</th>
                    <th className="py-3.5 px-4 text-center">Expiry</th>
                    <th className="py-3.5 px-4 text-right">Selling Price</th>
                    <th className="py-3.5 px-4 text-center">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {filteredProducts.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 font-bold text-slate-800">{p.name}</td>
                      <td className="py-3.5 px-4 text-slate-600">
                        <span className="inline-block px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-semibold">
                          {p.category || '-'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-bold text-slate-700">
                        {salesMap.get(p.id) || 0}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <span className={`px-2.5 py-1 rounded-full font-bold text-xs inline-block ${p.quantity <= lowStockThreshold ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {p.quantity} in stock
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center text-xs">
                        <span className={`font-medium ${
                          (() => {
                            if (!p.expDate) return 'text-slate-400';
                            const exp = new Date(p.expDate);
                            if (isNaN(exp.getTime())) return 'text-slate-400';
                            const diff = Math.ceil((exp.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24));
                            return diff <= 30 ? 'text-red-600 font-bold' : 'text-slate-600';
                          })()
                        }`}>
                          {p.expDate || '-'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-right">
                        <span className="font-bold text-slate-800">৳{Number(p.price || 0).toFixed(2)}</span>
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button 
                            type="button"
                            onClick={() => handleEditClick(p)}
                            className="text-indigo-600 hover:text-indigo-800 p-2 bg-indigo-50 hover:bg-indigo-100 rounded-lg transition"
                            title="Edit Product"
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button 
                            type="button"
                            onClick={() => confirmDelete(p)}
                            className="text-red-600 hover:text-red-800 p-2 bg-red-50 hover:bg-red-100 rounded-lg transition"
                            title="Delete Product"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteModalOpen && productToDelete && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-4"
          onClick={() => {
            setDeleteModalOpen(false);
            setProductToDelete(null);
          }}
        >
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="p-5 sm:p-6 text-center">
              <div className="w-14 h-14 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-4">
                <Trash2 className="w-7 h-7" />
              </div>
              <h3 className="text-xl font-bold text-slate-900 mb-2">Delete Product?</h3>
              <p className="text-slate-600 text-sm mb-4">
                Are you sure you want to permanently delete <strong className="text-slate-900">"{productToDelete.name}"</strong>?
              </p>
              <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-slate-600 mb-6 text-left space-y-1">
                <div><strong>Category:</strong> {productToDelete.category || 'N/A'}</div>
                <div><strong>Current Stock:</strong> {productToDelete.quantity}</div>
                <div><strong>Price:</strong> ৳{productToDelete.price}</div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setDeleteModalOpen(false);
                    setProductToDelete(null);
                  }}
                  className="flex-1 px-4 py-3 border border-slate-300 text-slate-700 rounded-xl font-bold hover:bg-slate-100 transition text-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeDelete}
                  className="flex-1 px-4 py-3 bg-red-600 hover:bg-red-700 text-white rounded-xl font-bold transition text-sm shadow-md shadow-red-500/20 flex items-center justify-center gap-1.5"
                >
                  <Trash2 className="w-4 h-4" /> Delete Now
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Edit Modal */}
      {editModalOpen && editProductData && (
        <div className="fixed inset-0 bg-gray-900/50 backdrop-blur-sm z-[60] flex items-center justify-center p-3 sm:p-4" onClick={() => setEditModalOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="p-4 sm:p-6 border-b border-slate-100 flex justify-between items-center bg-gray-50 shrink-0">
              <h3 className="text-lg sm:text-xl font-bold text-gray-900">Edit Product</h3>
              <button type="button" onClick={() => setEditModalOpen(false)} className="text-slate-400 hover:text-slate-600 p-1.5">
                <X className="w-6 h-6" />
              </button>
            </div>
            <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">Product Name</label>
                <input 
                  type="text" 
                  value={editProductData.name} 
                  onChange={e => setEditProductData({...editProductData, name: e.target.value})}
                  className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">Category</label>
                  <select
                    value={editProductData.category}
                    onChange={e => setEditProductData({...editProductData, category: e.target.value})}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                  >
                    <option value="">Select Category...</option>
                    <option value="Tablet">Tablet</option>
                    <option value="Capsule">Capsule</option>
                    <option value="Syrup">Syrup</option>
                    <option value="Suspension">Suspension</option>
                    <option value="Powder">Powder</option>
                    <option value="Cream">Cream</option>
                    <option value="Ointment">Ointment</option>
                    <option value="Gel">Gel</option>
                    <option value="Paste">Paste</option>
                    <option value="Drop">Drop</option>
                    <option value="Sachet">Sachet</option>
                    <option value="Pot">Pot</option>
                    <option value="Injection">Injection</option>
                    <option value="Nebu-Susp">Nebu-Susp</option>
                    <option value="Nebu-Solution">Nebu-Solution</option>
                    <option value="Mouth Wash">Mouth Wash</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">Stock Quantity</label>
                  <input 
                    type="number" 
                    inputMode="numeric"
                    min="0"
                    value={editProductData.quantity} 
                    onChange={e => setEditProductData({...editProductData, quantity: e.target.value})}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">Selling Price (৳)</label>
                  <input 
                    type="number" 
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={editProductData.price} 
                    onChange={e => setEditProductData({...editProductData, price: e.target.value})}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-sm font-bold text-slate-700 mb-1">Expiry Date</label>
                  <input 
                    type="date" 
                    value={editProductData.expDate || ''} 
                    onChange={e => setEditProductData({...editProductData, expDate: e.target.value})}
                    className="w-full px-4 py-2.5 border border-gray-300 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none bg-white"
                  />
                </div>
              </div>
              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-3 pt-4 border-t border-slate-100">
                <button type="button" onClick={() => setEditModalOpen(false)} className="w-full sm:w-auto px-5 py-3 border border-gray-300 rounded-xl text-slate-700 font-bold hover:bg-gray-50">
                  Cancel
                </button>
                <button type="button" onClick={saveEdit} className="w-full sm:w-auto px-5 py-3 bg-blue-600 text-white rounded-xl font-bold hover:bg-blue-700 flex items-center justify-center gap-2 shadow-md">
                  <Save className="w-4 h-4" /> Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CustomersView({
  sales,
  products,
  shopInfo,
  onPayCustomerDue,
  onUpdateSale,
  onStartNewSale,
  onStartNewPrescription,
  showNotification
}: {
  sales: any[];
  products: any[];
  shopInfo: { name: string; address: string; phone: string };
  onPayCustomerDue: (updatedSales: any[], changedSales: any[]) => void;
  onUpdateSale: (updatedSale: any) => void;
  onStartNewSale: (cust: { name: string; mobile: string; address: string }) => void;
  onStartNewPrescription: (cust: { name: string; mobile: string; address: string }) => void;
  showNotification?: (msg: string) => void;
}) {
  const [selectedCustomerKey, setSelectedCustomerKey] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [showDueOnly, setShowDueOnly] = useState(false);
  const [dueModalCustomer, setDueModalCustomer] = useState<any | null>(null);
  const [editingSale, setEditingSale] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState<string>('');
  const [payNote, setPayNote] = useState<string>('');

  const customerData = useMemo(() => {
    const map = new Map();
    sales.forEach(sale => {
      const mobile = (sale.customerMobile || '').trim();
      const name = (sale.customerName || '').trim();
      if (!name && !mobile) return;
      
      const key = mobile || name; // Prefer mobile as unique ID
      
      if (!map.has(key)) {
        map.set(key, {
          key,
          name: name || 'Unknown',
          mobile: mobile || 'N/A',
          address: (sale.customerAddress || '').trim() || 'N/A',
          totalOrders: 0,
          totalSpent: 0,
          totalPaid: 0,
          totalDue: 0,
          lastPurchase: sale.date,
          purchaseHistory: []
        });
      }
      
      const c = map.get(key);
      if (name && c.name === 'Unknown') c.name = name;
      if (sale.customerAddress && c.address === 'N/A') c.address = sale.customerAddress.trim();
      c.totalOrders += 1;
      c.totalSpent += Number(sale.totalAmount || 0);
      c.totalPaid += Number(sale.paidAmount || 0);
      c.totalDue += Number(sale.dueAmount || 0);
      c.lastPurchase = sale.date; 
      c.purchaseHistory.push(sale);
    });
    
    // Sort by due first (if any), then total spent
    return Array.from(map.values()).sort((a, b) => b.totalSpent - a.totalSpent);
  }, [sales]);

  const totalReceivableDue = useMemo(() => {
    return customerData.reduce((sum, c) => sum + c.totalDue, 0);
  }, [customerData]);

  const filteredCustomers = useMemo(() => {
    return customerData.filter(c => {
      const matchesSearch =
        c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.mobile.toLowerCase().includes(searchTerm.toLowerCase());
      const matchesDue = !showDueOnly || c.totalDue > 0.009;
      return matchesSearch && matchesDue;
    });
  }, [customerData, searchTerm, showDueOnly]);

  const selectedCustomer = useMemo(() => {
    if (!selectedCustomerKey) return null;
    return customerData.find(c => c.key === selectedCustomerKey) || null;
  }, [customerData, selectedCustomerKey]);

  const openDuePaymentModal = (customer: any, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setDueModalCustomer(customer);
    setPayAmount(String(customer.totalDue.toFixed(2)));
    setPayNote('');
  };

  const handleCollectDue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!dueModalCustomer) return;

    const entered = Number(payAmount);
    if (!entered || entered <= 0) return;

    let remainingToApply = Math.min(entered, dueModalCustomer.totalDue);
    const paidDate = new Date().toLocaleString();
    const noteText = payNote.trim() || 'Due Payment';
    const targetKey = dueModalCustomer.key;

    const changedSales: any[] = [];
    const updatedSales = sales.map(sale => {
      const mobile = (sale.customerMobile || '').trim();
      const name = (sale.customerName || '').trim();
      const saleKey = mobile || name;
      const saleDue = Number(sale.dueAmount || 0);

      if (saleKey === targetKey && saleDue > 0 && remainingToApply > 0.001) {
        const payHere = Math.min(remainingToApply, saleDue);
        remainingToApply = Number((remainingToApply - payHere).toFixed(2));
        const newPaid = Number(((sale.paidAmount || 0) + payHere).toFixed(2));
        const newDue = Number(Math.max(0, saleDue - payHere).toFixed(2));
        const history = Array.isArray(sale.paymentHistory) ? sale.paymentHistory : [];

        const updated = {
          ...sale,
          paidAmount: newPaid,
          dueAmount: newDue,
          paymentHistory: [
            ...history,
            { date: paidDate, amount: Number(payHere.toFixed(2)), note: noteText }
          ]
        };
        changedSales.push(updated);
        return updated;
      }
      return sale;
    });

    onPayCustomerDue(updatedSales, changedSales);
    const collectedAmount = Math.min(entered, dueModalCustomer.totalDue);
    const customerName = dueModalCustomer.name;
    setDueModalCustomer(null);
    setPayAmount('');
    setPayNote('');

    if (showNotification) {
      showNotification(`৳${collectedAmount.toFixed(2)} due payment saved for ${customerName}!`);
    }
  };

  return (
    <div className="max-w-5xl mx-auto bg-white p-4 sm:p-6 md:p-8 rounded-2xl shadow-xl shadow-slate-200/40 border border-slate-200/60 space-y-6 relative">
      <div>
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4 border-b border-slate-100 pb-4 sm:pb-5 mb-5 sm:mb-6">
          <div>
            <h2 className="text-xl sm:text-2xl font-black text-slate-800 flex items-center gap-2.5 tracking-tight">
              <Users className="w-6 h-6 text-indigo-600 shrink-0" /> Customers & Dues
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 mt-1">View balances, collect due payments, edit transactions, and print invoices.</p>
          </div>
          <div className="bg-red-50 border border-red-200 px-4 py-2.5 rounded-xl flex md:block items-center justify-between md:text-right">
            <span className="block text-xs font-bold text-red-500 uppercase">Total Receivable Due</span>
            <span className="text-xl font-black text-red-600">৳{totalReceivableDue.toFixed(2)}</span>
          </div>
        </div>

        {/* Search & Due Filter */}
        {customerData.length > 0 && (
          <div className="flex flex-col sm:flex-row gap-3 mb-5 sm:mb-6">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                placeholder="Search customer by name or mobile..."
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full pl-11 pr-4 py-3 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-indigo-500 text-base sm:text-sm font-medium"
              />
            </div>
            <button
              type="button"
              onClick={() => setShowDueOnly(!showDueOnly)}
              className={`px-4 py-3 rounded-xl text-sm font-bold transition border whitespace-nowrap ${showDueOnly ? 'bg-red-600 text-white border-red-600 shadow-sm' : 'bg-red-50 text-red-600 border-red-200 hover:bg-red-100'}`}
            >
              {showDueOnly ? 'Showing Due Customers Only' : 'Show Due Customers Only'}
            </button>
          </div>
        )}
        
        {customerData.length === 0 ? (
          <div className="text-center py-12 text-slate-400 px-4">
            <Users className="w-14 h-14 mx-auto mb-3 opacity-50" />
            <p className="font-bold text-base sm:text-lg">No customer records found.</p>
            <p className="text-sm mt-2">Customers will appear here when you add their details during a sale.</p>
          </div>
        ) : filteredCustomers.length === 0 ? (
          <div className="text-center py-12 text-slate-400 bg-slate-50/50 rounded-2xl px-4">
            <Users className="w-12 h-12 mx-auto mb-3 opacity-40" />
            <p className="font-bold text-slate-600">No matching customers found.</p>
          </div>
        ) : (
          <>
            {/* Mobile Customer Cards */}
            <div className="md:hidden space-y-3">
              {filteredCustomers.map((c, idx) => (
                <div key={c.key || idx} className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-black text-slate-900 text-base truncate">{c.name}</p>
                      <p className="text-xs font-medium text-slate-600">{c.mobile}</p>
                      {c.address && c.address !== 'N/A' && (
                        <p className="text-xs text-slate-400 truncate mt-0.5">{c.address}</p>
                      )}
                    </div>
                    <span className="text-xs font-bold bg-white border border-slate-200 text-slate-600 px-2.5 py-1 rounded-lg shrink-0">
                      {c.totalOrders} {c.totalOrders === 1 ? 'order' : 'orders'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 bg-white p-2.5 rounded-xl border border-slate-100 text-center">
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Total Spent</span>
                      <span className="font-black text-sm text-blue-600">৳{c.totalSpent.toFixed(2)}</span>
                    </div>
                    <div>
                      <span className="block text-[10px] font-bold uppercase text-slate-400">Total Due</span>
                      <span className={`font-black text-sm ${c.totalDue > 0.009 ? 'text-red-600' : 'text-emerald-600'}`}>
                        ৳{c.totalDue.toFixed(2)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCustomerKey(c.key)}
                      className="flex-1 py-2.5 px-3 bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 rounded-xl font-bold text-xs text-center transition"
                    >
                      History & Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onStartNewSale({
                          name: c.name === 'Unknown' ? '' : c.name,
                          mobile: c.mobile === 'N/A' ? '' : c.mobile,
                          address: c.address === 'N/A' ? '' : c.address
                        });
                      }}
                      className="py-2.5 px-3.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 rounded-xl font-bold text-xs whitespace-nowrap transition"
                    >
                      + Sale
                    </button>
                    {c.totalDue > 0.009 ? (
                      <button
                        type="button"
                        onClick={() => openDuePaymentModal(c)}
                        className="w-full py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-sm transition flex items-center justify-center gap-1.5"
                      >
                        <CheckCircle2 className="w-4 h-4" /> Pay Due (৳{c.totalDue.toFixed(2)})
                      </button>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50 border-y border-slate-200">
                    <th className="py-3 px-4 font-bold text-slate-700">Customer Name</th>
                    <th className="py-3 px-4 font-bold text-slate-700">Mobile</th>
                    <th className="py-3 px-4 font-bold text-slate-700">Address</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-center">Orders</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-right">Total Spent</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-right">Total Due</th>
                    <th className="py-3 px-4 font-bold text-slate-700 text-center">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredCustomers.map((c, idx) => (
                    <tr key={c.key || idx} className="hover:bg-blue-50 cursor-pointer transition-colors" onClick={() => setSelectedCustomerKey(c.key)}>
                      <td className="py-3 px-4 font-bold text-gray-900">
                        {c.name}
                        <span className="block text-xs text-slate-400 font-normal">Last: {c.lastPurchase}</span>
                      </td>
                      <td className="py-3 px-4 text-slate-600">{c.mobile}</td>
                      <td className="py-3 px-4 text-slate-600 truncate max-w-[180px]">{c.address}</td>
                      <td className="py-3 px-4 text-center font-bold text-slate-700">{c.totalOrders}</td>
                      <td className="py-3 px-4 font-bold text-right text-blue-600">৳{c.totalSpent.toFixed(2)}</td>
                      <td className={`py-3 px-4 font-bold text-right ${c.totalDue > 0 ? 'text-red-600' : 'text-emerald-600'}`}>
                        ৳{c.totalDue.toFixed(2)}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onStartNewSale({
                                name: c.name === 'Unknown' ? '' : c.name,
                                mobile: c.mobile === 'N/A' ? '' : c.mobile,
                                address: c.address === 'N/A' ? '' : c.address
                              });
                            }}
                            className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg transition whitespace-nowrap"
                            title="Start new sale for this customer"
                          >
                            + Sale
                          </button>
                          {c.totalDue > 0.009 ? (
                            <button
                              type="button"
                              onClick={(e) => openDuePaymentModal(c, e)}
                              className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition shadow-sm whitespace-nowrap"
                            >
                              Pay Due
                            </button>
                          ) : (
                            <span className="inline-block px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-full">Cleared</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-xs text-slate-400 mt-4 text-center">Click on a customer row to view & edit their transactions, click "+ Sale" for a quick repeat sale, or "Pay Due" to settle balance.</p>
            </div>
          </>
        )}
      </div>

      {/* Due Payment Modal */}
      {dueModalCustomer && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[60] flex items-center justify-center p-3 sm:p-4" onClick={() => setDueModalCustomer(null)}>
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md max-h-[90dvh] flex flex-col overflow-hidden border border-slate-200" onClick={e => e.stopPropagation()}>
            <div className="p-4 sm:p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50 shrink-0">
              <h3 className="text-base sm:text-lg font-bold text-slate-900">Collect Customer Due</h3>
              <button type="button" onClick={() => setDueModalCustomer(null)} className="text-slate-400 hover:text-slate-600 p-1.5">
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleCollectDue} className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
              <div className="bg-slate-50 p-3.5 sm:p-4 rounded-xl border border-slate-200 space-y-1.5 text-sm">
                <div className="flex justify-between gap-2"><span className="text-slate-500">Customer:</span><strong className="text-slate-900 truncate">{dueModalCustomer.name}</strong></div>
                <div className="flex justify-between gap-2"><span className="text-slate-500">Mobile:</span><strong className="text-slate-700">{dueModalCustomer.mobile}</strong></div>
                <div className="flex justify-between gap-2 border-t border-slate-200 pt-1.5 mt-1.5">
                  <span className="text-slate-600 font-bold">Total Due Balance:</span>
                  <strong className="text-red-600 text-lg">৳{dueModalCustomer.totalDue.toFixed(2)}</strong>
                </div>
              </div>

              <div>
                <div className="flex justify-between items-center mb-1.5">
                  <label className="block text-sm font-bold text-slate-700">Payment Amount (৳) *</label>
                  <button
                    type="button"
                    onClick={() => setPayAmount(String(dueModalCustomer.totalDue.toFixed(2)))}
                    className="text-xs font-bold text-indigo-600 hover:text-indigo-800 bg-indigo-50 px-2.5 py-1 rounded-lg"
                  >
                    Pay Full Due
                  </button>
                </div>
                <input
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  max={Number(dueModalCustomer.totalDue.toFixed(2))}
                  required
                  value={payAmount}
                  onChange={e => setPayAmount(e.target.value)}
                  className="w-full px-4 py-3 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-xl text-slate-900"
                  placeholder="0.00"
                />
                {Number(payAmount) > 0 && (
                  <p className="text-xs text-slate-500 mt-1.5">
                    Remaining Due after payment:{' '}
                    <strong className={Math.max(0, dueModalCustomer.totalDue - Number(payAmount)) <= 0.009 ? 'text-emerald-600' : 'text-red-600'}>
                      ৳{Math.max(0, dueModalCustomer.totalDue - Number(payAmount)).toFixed(2)}
                    </strong>
                  </p>
                )}
              </div>

              <div>
                <label className="block text-sm font-bold text-slate-700 mb-1">Payment Note (Optional)</label>
                <input
                  type="text"
                  value={payNote}
                  onChange={e => setPayNote(e.target.value)}
                  placeholder="e.g. Cash / bKash payment"
                  className="w-full px-4 py-2.5 border border-slate-300 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-base sm:text-sm"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setDueModalCustomer(null)}
                  className="flex-1 py-3 border border-slate-300 rounded-xl text-slate-700 font-bold hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-md transition flex items-center justify-center gap-2"
                >
                  <CheckCircle2 className="w-4 h-4" /> Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {selectedCustomer && (
        <div className="fixed inset-0 bg-gray-900/50 z-50 flex items-center justify-center p-2.5 sm:p-4 print:p-0 print:bg-white" onClick={() => setSelectedCustomerKey(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-4xl max-h-[92dvh] flex flex-col print:shadow-none print:max-h-none print:w-full overflow-hidden" onClick={e => e.stopPropagation()}>
            <div className="p-3 sm:p-4 bg-gray-100 flex flex-wrap justify-between items-center gap-2 border-b print:hidden rounded-t-2xl relative z-10 shrink-0">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onStartNewSale({
                      name: selectedCustomer.name === 'Unknown' ? '' : selectedCustomer.name,
                      mobile: selectedCustomer.mobile === 'N/A' ? '' : selectedCustomer.mobile,
                      address: selectedCustomer.address === 'N/A' ? '' : selectedCustomer.address
                    });
                    setSelectedCustomerKey(null);
                  }}
                  className="flex items-center gap-1.5 bg-blue-50 text-blue-700 border border-blue-200 px-3 py-2 rounded-xl font-bold hover:bg-blue-100 transition text-xs sm:text-sm"
                >
                  <PlusCircle className="w-4 h-4" /> New Sale
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onStartNewPrescription({
                      name: selectedCustomer.name === 'Unknown' ? '' : selectedCustomer.name,
                      mobile: selectedCustomer.mobile === 'N/A' ? '' : selectedCustomer.mobile,
                      address: selectedCustomer.address === 'N/A' ? '' : selectedCustomer.address
                    });
                    setSelectedCustomerKey(null);
                  }}
                  className="flex items-center gap-1.5 bg-indigo-50 text-indigo-700 border border-indigo-200 px-3 py-2 rounded-xl font-bold hover:bg-indigo-100 transition text-xs sm:text-sm"
                >
                  <FileText className="w-4 h-4" /> New Rx
                </button>
                {selectedCustomer.totalDue > 0.009 && (
                  <button
                    type="button"
                    onClick={() => openDuePaymentModal(selectedCustomer)}
                    className="flex items-center gap-1.5 bg-emerald-600 text-white px-3 py-2 rounded-xl font-bold hover:bg-emerald-700 transition shadow-sm text-xs sm:text-sm"
                  >
                    <CheckCircle2 className="w-4 h-4" /> Pay Due (৳{selectedCustomer.totalDue.toFixed(2)})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <button 
                  type="button"
                  onClick={async () => {
                    try {
                      const element = document.getElementById('invoice-printable');
                      const html2pdf = (await import('html2pdf.js')).default;
                      const opt = {
                        margin: 0.5,
                        filename: `Invoice_${selectedCustomer.name}.pdf`,
                        image: { type: 'jpeg' as const, quality: 0.98 },
                        html2canvas: { scale: 2 },
                        jsPDF: { unit: 'in', format: 'letter', orientation: 'portrait' as const }
                      };
                      html2pdf().set(opt).from(element).save();
                    } catch (err) {
                      console.error('PDF generation error:', err);
                      if (showNotification) showNotification('Error generating PDF. Please try again.');
                    }
                  }} 
                  className="flex items-center gap-1.5 bg-indigo-600 text-white px-3 py-2 rounded-xl font-bold hover:bg-indigo-700 transition text-xs sm:text-sm"
                >
                  <Download className="w-4 h-4" /> PDF
                </button>
                <button 
                  type="button"
                  onClick={() => {
                    try {
                      window.print();
                    } catch (e) {
                      if (showNotification) showNotification('Printing is not supported in this browser.');
                    }
                  }} 
                  className="flex items-center gap-1.5 bg-blue-600 text-white px-3 py-2 rounded-xl font-bold hover:bg-blue-700 transition text-xs sm:text-sm"
                >
                  <Printer className="w-4 h-4" /> Print
                </button>
                <button type="button" onClick={() => setSelectedCustomerKey(null)} className="flex items-center gap-1 bg-red-100 text-red-600 px-3 py-2 rounded-xl font-bold hover:bg-red-200 transition text-xs sm:text-sm">
                  <X className="w-4 h-4" /> Close
                </button>
              </div>
            </div>
            
            <div className="p-4 sm:p-8 overflow-y-auto flex-1 print:p-4 print:overflow-visible" id="invoice-printable">
              <div className="flex flex-col md:flex-row justify-between items-start mb-6 sm:mb-8 border-b-2 border-slate-200 pb-5 sm:pb-6 gap-4">
                <div className="w-full md:w-auto">
                  <h2 className="text-2xl sm:text-3xl font-black text-gray-900 uppercase">{shopInfo.name}</h2>
                  <p className="text-slate-700 font-medium text-sm sm:text-lg mt-1">{shopInfo.address}</p>
                  <p className="text-slate-700 font-medium text-sm sm:text-lg">Mobile: {shopInfo.phone}</p>
                  
                  <div className="mt-5 sm:mt-8 bg-gray-50 p-3.5 sm:p-4 rounded-xl border border-slate-100 w-full sm:inline-block sm:min-w-[250px] sm:w-auto">
                    <p className="font-bold text-slate-500 uppercase text-xs sm:text-sm mb-1.5 tracking-wider">Bill To:</p>
                    <p className="font-bold text-lg sm:text-xl text-gray-900">{selectedCustomer.name}</p>
                    <p className="text-slate-700 font-medium text-sm sm:text-base">{selectedCustomer.mobile}</p>
                    {selectedCustomer.address && selectedCustomer.address !== 'N/A' && <p className="text-slate-700 text-sm sm:text-base">{selectedCustomer.address}</p>}
                  </div>
                </div>
                
                <div className="w-full md:w-auto md:text-right">
                  <h1 className="text-3xl sm:text-5xl font-black text-blue-600 tracking-wider mb-3 sm:mb-4">INVOICE</h1>
                  <div className="text-left bg-gray-50 p-3.5 sm:p-4 rounded-xl border border-slate-100 w-full sm:inline-block sm:w-auto text-sm">
                    <p className="font-bold text-slate-700 flex justify-between gap-6 mb-1.5">
                      <span className="text-slate-500">Invoice No:</span>
                      <span className="text-gray-900">{selectedCustomer.purchaseHistory.length > 0 ? selectedCustomer.purchaseHistory[selectedCustomer.purchaseHistory.length - 1].id : 'N/A'}</span>
                    </p>
                    <p className="font-bold text-slate-700 flex justify-between gap-6">
                      <span className="text-slate-500">Date:</span>
                      <span className="text-gray-900">{new Date().toLocaleDateString()}</span>
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-5 sm:space-y-6">
                {[...selectedCustomer.purchaseHistory].reverse().map((sale: any, sIdx: number) => {
                   const isRx = String(sale.id || '').startsWith('RX-');
                   const isPricePending = isRx && Number(sale.totalAmount || 0) <= 0;
                   return (
                   <div key={sIdx} className="border-2 border-slate-100 rounded-xl overflow-hidden break-inside-avoid">
                      <div className="bg-gray-100 px-3.5 sm:px-4 py-3 border-b border-slate-200 flex flex-wrap justify-between items-center gap-2 font-bold text-slate-700 text-xs sm:text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span>{isRx ? 'Rx Date:' : 'Sale Date:'} {sale.date}</span>
                          {isRx && (
                            <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 text-[11px] font-black">
                              Rx Prescription
                            </span>
                          )}
                          {isPricePending && (
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 text-[11px] font-bold">
                              Price Pending
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2.5">
                          <span className="text-slate-500">#{sale.id}</span>
                          <button
                            type="button"
                            onClick={() => setEditingSale(sale)}
                            className={`print:hidden inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                              isPricePending
                                ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                                : 'bg-indigo-100 hover:bg-indigo-200 text-indigo-700'
                            }`}
                          >
                            <Edit2 className="w-3.5 h-3.5" /> {isPricePending ? 'Set Price' : 'Edit'}
                          </button>
                        </div>
                      </div>
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                          <thead>
                             <tr className="bg-white border-b-2 border-slate-200 text-xs sm:text-sm text-slate-500 uppercase">
                               <th className="px-3 sm:px-4 py-2.5 font-bold">Item</th>
                               <th className="px-3 sm:px-4 py-2.5 font-bold text-center">Qty</th>
                               <th className="px-3 sm:px-4 py-2.5 font-bold text-right">Total</th>
                             </tr>
                          </thead>
                          <tbody className="divide-y divide-gray-100">
                             {sale.items.map((item: any, iIdx: number) => (
                                <tr key={iIdx}>
                                  <td className="px-3 sm:px-4 py-2.5 font-bold text-gray-900">
                                    {item.name}
                                    {(item.dosage || item.timing || item.duration) && (
                                      <div className="text-[11px] text-blue-600 font-semibold">
                                        {[item.dosage, item.timing, item.duration].filter(Boolean).join(' • ')}
                                      </div>
                                    )}
                                    <span className="text-xs text-slate-500 font-medium">৳{item.price} / unit</span>
                                  </td>
                                  <td className="px-3 sm:px-4 py-2.5 text-center font-bold text-slate-700 bg-gray-50">{item.cartQty}</td>
                                  <td className="px-3 sm:px-4 py-2.5 text-right font-bold text-gray-900 whitespace-nowrap">৳{(item.price * item.cartQty).toFixed(2)}</td>
                                </tr>
                             ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="bg-gray-50 px-3.5 sm:px-4 py-3 border-t-2 border-slate-200 flex flex-wrap justify-end gap-4 sm:gap-6 text-sm">
                         <div className="font-bold text-slate-600">Total: ৳{sale.totalAmount.toFixed(2)}</div>
                         <div className="font-bold text-green-600">Paid: ৳{(sale.paidAmount || 0).toFixed(2)}</div>
                         {(sale.dueAmount || 0) > 0 && <div className="font-black text-red-600">Due: ৳{(sale.dueAmount || 0).toFixed(2)}</div>}
                      </div>
                      {Array.isArray(sale.paymentHistory) && sale.paymentHistory.length > 0 && (
                        <div className="bg-emerald-50/60 px-3.5 sm:px-4 py-2.5 border-t border-emerald-100 text-xs text-emerald-900 space-y-1">
                          <p className="font-bold uppercase tracking-wider text-emerald-700">Due Payment History:</p>
                          {sale.paymentHistory.map((ph: any, pIdx: number) => (
                            <div key={pIdx} className="flex justify-between gap-2">
                              <span className="break-words">{ph.date} — {ph.note}</span>
                              <span className="font-bold shrink-0">+ ৳{Number(ph.amount || 0).toFixed(2)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 sm:mt-8 border-t-4 border-gray-900 pt-5 sm:pt-6 flex justify-end break-inside-avoid">
                 <div className="w-full sm:w-72 space-y-2.5">
                    <div className="flex justify-between font-bold text-slate-600 text-base sm:text-xl">
                      <span>Total Spent:</span>
                      <span className="text-gray-900">৳{selectedCustomer.totalSpent.toFixed(2)}</span>
                    </div>
                    <div className="flex justify-between font-bold text-emerald-600 text-base sm:text-xl">
                      <span>Total Paid:</span>
                      <span>৳{selectedCustomer.totalPaid.toFixed(2)}</span>
                    </div>
                    <div className={`flex justify-between font-black text-xl sm:text-2xl border-t border-slate-200 pt-3 ${selectedCustomer.totalDue > 0.009 ? 'text-red-600' : 'text-emerald-600'}`}>
                      <span>Total Due:</span>
                      <span>৳{selectedCustomer.totalDue.toFixed(2)}</span>
                    </div>
                 </div>
              </div>
              
              <div className="mt-8 sm:mt-12 text-center border-t-2 pt-5 sm:pt-6 border-dashed border-gray-300 text-slate-500 font-bold break-inside-avoid">
                <p>Thank you for your business!</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {editingSale && (
        <EditSaleModal
          sale={editingSale}
          products={products}
          onSave={(updated) => {
            onUpdateSale(updated);
            const newKey = (updated.customerMobile || '').trim() || (updated.customerName || '').trim();
            if (newKey) setSelectedCustomerKey(newKey);
            setEditingSale(null);
          }}
          onClose={() => setEditingSale(null)}
        />
      )}
    </div>
  );
}
