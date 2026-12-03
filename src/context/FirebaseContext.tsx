import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  firebaseConfig,
  googleProvider,
  OperationType,
  testFirebaseConnection,
  type FirestoreErrorInfo,
} from '../firebase';
import { authFetch } from '../services/api';
import { offlineStorage } from '../services/offlineStorage';
import { useAuth } from './AuthContext';

export interface CloudSyncCheckpointNote {
  id: string;
  storeId: string;
  ownerUid: string;
  title: string;
  note: string;
  recordCount: number;
  status: 'active' | 'archived';
  createdAtIso: string;
  updatedAtIso: string;
}

export interface BusinessDataSummary {
  salesCount: number;
  saleItemsCount: number;
  saleReturnsCount: number;
  purchasesCount: number;
  purchaseItemsCount: number;
  purchaseReturnsCount: number;
  accountsCount: number;
  customersCount: number;
  suppliersCount: number;
  cashBankAccountsCount: number;
  itemsCount: number;
  inventoryBatchesCount: number;
  totalStockQuantity: number;
  journalEntriesCount: number;
  journalLinesCount: number;
  totalJournalDebit: number;
  totalJournalCredit: number;
  ledgerBalanced: boolean;
  cashBookVouchersCount: number;
  accountingVouchersCount: number;
  paymentVouchersCount: number;
  expensesCount: number;
  stockMovementsCount: number;
  totalBusinessRecords: number;
  tableCounts: Record<string, number>;
}

export interface FirebaseSyncErrorEntry {
  id: string;
  timestamp: string;
  operation: 'upload' | 'restore' | 'two_way_sync' | 'connection';
  message: string;
  details?: string;
}

export interface FirebaseSyncHistoryEntry {
  id: string;
  timestamp: string;
  operation: 'upload' | 'restore' | 'two_way_sync';
  status: 'Successful' | 'Failed';
  recordCount: number;
  batchCount: number;
  uploadedCount?: number;
  downloadedCount?: number;
  updatedCount?: number;
  deletedCount?: number;
  conflictCount?: number;
  failedCount?: number;
  operator: string;
  message: string;
}

export interface LocalFirebaseSyncStatus {
  primaryDatabase: string;
  databasePath: string;
  dDriveDatabasePath: string;
  localDatabaseConnected: boolean;
  cloudDestination: string;
  autoSyncEnabled: boolean;
  backgroundListenersEnabled: boolean;
  syncStatus: 'Successful' | 'Pending' | 'Failed' | 'Not Run' | 'Syncing';
  syncLocked?: boolean;
  lastSuccessfulSyncAt: string | null;
  lastSyncDirection: 'upload' | 'restore' | 'two_way_sync' | null;
  lastSyncRecordCount: number;
  lastSyncBatchCount: number;
  lastUploadedCount?: number;
  lastDownloadedCount?: number;
  lastUpdatedCount?: number;
  lastDeletedCount?: number;
  lastConflictCount?: number;
  lastFailedCount?: number;
  lastSyncSessionId: string | null;
  lastSyncSha256: string | null;
  lastSyncOperator: string | null;
  lastSyncError: string | null;
  pendingLocalChangesCount: number;
  syncErrors: FirebaseSyncErrorEntry[];
  syncHistory: FirebaseSyncHistoryEntry[];
  businessDataSummary: BusinessDataSummary;
}

export interface FirebaseCompareReport {
  success: boolean;
  safeToUpload: boolean;
  canMergeTwoWay: boolean;
  cloudTotalRecords: number;
  localTotalRecords: number;
  cloudOnlyCount: number;
  localOnlyCount: number;
  cloudNewerCount: number;
  localNewerCount: number;
  tombstonedCount: number;
  conflictCount: number;
  localNewerOrOnlyCount: number;
  tableBreakdown: Array<{
    tableName: string;
    localCount: number;
    cloudCount: number;
    newLocal: number;
    newCloud: number;
    conflicts: number;
  }>;
  conflictsPreview: Array<{
    tableName: string;
    recordId: string;
    recordLabel: string;
    changedFields: string[];
    localUpdatedAt: string | null;
    cloudUpdatedAt: string | null;
  }>;
  message: string;
  checkedAt: string;
}

export interface ManualSyncProgress {
  active: boolean;
  operation: 'upload' | 'restore' | 'two_way_sync' | 'compare' | null;
  percent: number;
  currentStep: number;
  totalSteps: number;
  currentTable: string;
  message: string;
}

interface FirebaseContextValue {
  firebaseUser: FirebaseUser | null;
  isAuthReady: boolean;
  isSigningIn: boolean;
  connectionStatus: 'checking' | 'connected' | 'offline' | 'error';
  connectionMessage: string | null;
  lastFirestoreError: FirestoreErrorInfo | null;
  projectId: string;
  firestoreDatabaseId: string;
  activeStoreId: string | null;
  syncNotes: CloudSyncCheckpointNote[];
  localSyncStatus: LocalFirebaseSyncStatus | null;
  compareReport: FirebaseCompareReport | null;
  syncProgress: ManualSyncProgress;
  lastActionNotice: { type: 'success' | 'error' | 'info'; message: string } | null;
  clearLastFirestoreError: () => void;
  clearActionNotice: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutFirebase: () => Promise<void>;
  recheckConnection: () => Promise<void>;
  refreshLocalSyncStatus: () => Promise<void>;
  previewSyncComparison: () => Promise<FirebaseCompareReport | null>;
  runTwoWayManualSync: () => Promise<boolean>;
  uploadLocalBusinessDataToFirebase: () => Promise<boolean>;
  restoreBusinessDataFromFirebase: () => Promise<boolean>;
  clearSyncErrors: () => Promise<void>;
  createSyncCheckpointNote: (input: {
    title: string;
    note: string;
    recordCount: number;
  }) => Promise<void>;
  archiveSyncCheckpointNote: (noteId: string) => Promise<void>;
  deleteSyncCheckpointNote: (noteId: string) => Promise<void>;
  fetchCloudSyncBatchesForInspection: () => Promise<{
    storeId: string;
    batches: Array<{
      batchId: string;
      syncSessionId: string;
      tableName: string;
      batchIndex: number;
      recordCount: number;
      recordsPayload: string;
      checksum: string;
    }>;
  } | null>;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

function sanitizeStoreId(uid: string): string {
  const cleaned = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  return `store_${cleaned}`.slice(0, 64);
}

function sanitizeNoteId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned.length >= 3 ? cleaned.slice(0, 64) : `note_${Date.now()}`;
}

function formatTimestampIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return new Date().toISOString();
}

function trimTrailingDot(msg: string): string {
  return msg.trim().replace(/\.+$/, '');
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isSuperAdmin } = useAuth();
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<
    'checking' | 'connected' | 'offline' | 'error'
  >('offline');
  const [connectionMessage, setConnectionMessage] = useState<string | null>(
    '100% Offline-First Mode — Firebase connects only when you click Manual Sync.'
  );
  const [lastFirestoreError, setLastFirestoreError] = useState<FirestoreErrorInfo | null>(null);
  const [activeStoreId, setActiveStoreId] = useState<string | null>(null);
  const [syncNotes, setSyncNotes] = useState<CloudSyncCheckpointNote[]>([]);
  const [localSyncStatus, setLocalSyncStatus] = useState<LocalFirebaseSyncStatus | null>(null);
  const [compareReport, setCompareReport] = useState<FirebaseCompareReport | null>(null);
  const [syncProgress, setSyncProgress] = useState<ManualSyncProgress>({
    active: false,
    operation: null,
    percent: 0,
    currentStep: 0,
    totalSteps: 0,
    currentTable: '',
    message: '',
  });
  const [lastActionNotice, setLastActionNotice] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const clearLastFirestoreError = useCallback(() => {
    setLastFirestoreError(null);
  }, []);

  const clearActionNotice = useCallback(() => {
    setLastActionNotice(null);
  }, []);

  const refreshLocalSyncStatus = useCallback(async () => {
    try {
      const res = await authFetch('/api/system/firebase-sync/status');
      if (res.ok) {
        const data = (await res.json()) as LocalFirebaseSyncStatus;
        setLocalSyncStatus(data);
      }
    } catch {
      // Local status refresh is non-fatal
    }
  }, []);

  useEffect(() => {
    void refreshLocalSyncStatus();
  }, [refreshLocalSyncStatus]);

  const recheckConnection = useCallback(async () => {
    setConnectionStatus('checking');
    const result = await testFirebaseConnection();
    if (result.reachable) {
      setConnectionStatus('connected');
      setConnectionMessage(null);
    } else if (result.error?.includes('client is offline')) {
      setConnectionStatus('offline');
      setConnectionMessage(result.error || null);
    } else {
      setConnectionStatus('error');
      setConnectionMessage(result.error || null);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setIsAuthReady(true);
      if (user) {
        setActiveStoreId(sanitizeStoreId(user.uid));
      } else {
        setActiveStoreId(null);
        setSyncNotes([]);
        setCompareReport(null);
      }
    });

    return () => unsubscribe();
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (isSigningIn) return;
    setIsSigningIn(true);
    setLastActionNotice(null);
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(auth, provider);
      setLastActionNotice({
        type: 'success',
        message: 'Successfully connected Google Account for manual cloud backup & sync.',
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      if (!errMsg.includes('closed') && !errMsg.includes('cancelled')) {
        setLastActionNotice({
          type: 'error',
          message: `Google Sign-In failed: ${errMsg}`,
        });
      }
    } finally {
      setIsSigningIn(false);
    }
  }, [isSigningIn]);

  const signOutFirebase = useCallback(async () => {
    try {
      await signOut(auth);
      setFirebaseUser(null);
      setActiveStoreId(null);
      setLastActionNotice({
        type: 'info',
        message: 'Signed out of Google Cloud account.',
      });
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      setLastActionNotice({
        type: 'error',
        message: `Sign out failed: ${errMsg}`,
      });
    }
  }, []);

  const ensureWorkspaceForManualSync = useCallback(async (user: FirebaseUser): Promise<string> => {
    const storeId = sanitizeStoreId(user.uid);
    const displayName =
      (user.displayName || 'Abrar Medical Operator').trim().slice(0, 100) ||
      'Abrar Medical Operator';
    const storeName = 'Abrar Medical Store';
    const rawEmail = (user.email || 'operator@example.com').trim().slice(0, 254);
    const email = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(rawEmail)
      ? rawEmail
      : 'operator@example.com';
    const roleLabel = email === 'abrar.aslam02@gmail.com' ? 'super_admin' : 'operator';

    const storePath = `stores/${storeId}`;
    try {
      const storeRef = doc(db, 'stores', storeId);
      await setDoc(storeRef, {
        storeId,
        storeName,
        ownerUid: user.uid,
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (storeErr) {
      const info = buildFirestoreErrorInfo(storeErr, OperationType.WRITE, storePath);
      setLastFirestoreError(info);
      throw new Error(
        `Firestore permission error on ${storePath}: ${trimTrailingDot(info.error)}`
      );
    }

    try {
      const publicRef = doc(db, 'users', user.uid);
      await setDoc(publicRef, {
        uid: user.uid,
        displayName,
        storeName,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const privateRef = doc(db, 'users', user.uid, 'private', 'info');
      await setDoc(privateRef, {
        uid: user.uid,
        email,
        roleLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal profile metadata sync
    }

    setActiveStoreId(storeId);
    return storeId;
  }, []);

  const acquireDistributedSyncLocks = useCallback(
    async (
      storeId: string,
      user: FirebaseUser,
      operation: 'upload' | 'restore' | 'two_way_sync'
    ): Promise<string> => {
      const lockId = `lock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const rawDeviceId = await offlineStorage.getOrCreateDeviceId().catch(() => 'POS-WEB');
      const deviceId =
        String(rawDeviceId || 'POS-WEB')
          .replace(/[^a-zA-Z0-9_-]/g, '_')
          .slice(0, 64) || 'POS-WEB';

      const srvLockRes = await authFetch('/api/system/firebase-sync/lock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operation, lockId }),
      });
      const srvLockData = await srvLockRes.json().catch(() => ({}));
      if (!srvLockRes.ok || !srvLockData.success) {
        throw new Error(
          String(
            srvLockData.error || 'Another Firebase sync operation is already running on this server.'
          )
        );
      }

      const lockPath = `stores/${storeId}/syncLocks/active`;
      const lockRef = doc(db, 'stores', storeId, 'syncLocks', 'active');
      const nowMs = Date.now();
      const lockPayload = {
        lockId,
        storeId,
        ownerUid: user.uid,
        deviceId,
        operation,
        lockedBy: (user.email || user.displayName || 'Super Admin').slice(0, 150),
        status: 'active',
        acquiredAtMs: nowMs,
        expiresAtMs: nowMs + 10 * 60 * 1000,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      try {
        await runTransaction(db, async (tx) => {
          const snap = await tx.get(lockRef);
          if (snap.exists()) {
            const existing = snap.data();
            const isActive = existing.status === 'active';
            const notExpired = Number(existing.expiresAtMs || 0) > Date.now();
            const otherDevice = String(existing.deviceId || '') !== deviceId;
            if (isActive && notExpired && otherDevice) {
              throw new Error(
                `Sync paused: another workstation (${existing.lockedBy || existing.deviceId}) is currently running a "${existing.operation}" sync. Please retry once it completes.`
              );
            }
            tx.update(lockRef, lockPayload);
          } else {
            tx.set(lockRef, lockPayload);
          }
        });
      } catch (fsErr) {
        await authFetch('/api/system/firebase-sync/unlock', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lockId }),
        }).catch(() => {});
        const msg = fsErr instanceof Error ? fsErr.message : String(fsErr);
        if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
          const info = buildFirestoreErrorInfo(fsErr, OperationType.WRITE, lockPath);
          setLastFirestoreError(info);
        }
        throw new Error(msg);
      }

      return lockId;
    },
    []
  );

  const releaseDistributedSyncLocks = useCallback(async (storeId: string | null, lockId: string | null) => {
    if (storeId && lockId) {
      try {
        const lockRef = doc(db, 'stores', storeId, 'syncLocks', 'active');
        await updateDoc(lockRef, {
          status: 'released',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // non-fatal
      }
      await authFetch('/api/system/firebase-sync/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lockId }),
      }).catch(() => {});
    }
  }, []);

  const fetchRemoteSyncBatches = useCallback(
    async (
      storeId: string,
      ownerUid: string
    ): Promise<{
      batches: Array<{
        batchId: string;
        syncSessionId: string;
        tableName: string;
        batchIndex: number;
        recordCount: number;
        recordsPayload: string;
        checksum: string;
      }>;
    }> => {
      const batchesCol = collection(db, 'stores', storeId, 'syncBatches');
      const qSnap = await getDocs(query(batchesCol, where('ownerUid', '==', ownerUid)));
      const batches: Array<{
        batchId: string;
        syncSessionId: string;
        tableName: string;
        batchIndex: number;
        recordCount: number;
        recordsPayload: string;
        checksum: string;
      }> = [];

      qSnap.forEach((docSnap) => {
        const dat = docSnap.data();
        if (dat && dat.recordsPayload) {
          batches.push({
            batchId: String(dat.batchId || docSnap.id),
            syncSessionId: String(dat.syncSessionId || 'session_default'),
            tableName: String(dat.tableName || 'unknown'),
            batchIndex: Number(dat.batchIndex || 0),
            recordCount: Number(dat.recordCount || 0),
            recordsPayload: String(dat.recordsPayload || '[]'),
            checksum: String(dat.checksum || ''),
          });
        }
      });

      return { batches };
    },
    []
  );

  const fetchManualSyncNotes = useCallback(async (storeId: string, ownerUid: string) => {
    try {
      const notesCol = collection(db, 'stores', storeId, 'syncNotes');
      const qSnap = await getDocs(query(notesCol, where('ownerUid', '==', ownerUid)));
      const loaded: CloudSyncCheckpointNote[] = [];
      qSnap.forEach((dSnap) => {
        const dat = dSnap.data();
        loaded.push({
          id: dSnap.id,
          storeId: String(dat.storeId || storeId),
          ownerUid: String(dat.ownerUid || ownerUid),
          title: String(dat.title || 'Checkpoint'),
          note: String(dat.note || ''),
          recordCount: Number(dat.recordCount || 0),
          status: dat.status === 'archived' ? 'archived' : 'active',
          createdAtIso: formatTimestampIso(dat.createdAt),
          updatedAtIso: formatTimestampIso(dat.updatedAt),
        });
      });
      loaded.sort((a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime());
      setSyncNotes(loaded);
    } catch {
      // non-fatal
    }
  }, []);

  const previewSyncComparison = useCallback(async (): Promise<FirebaseCompareReport | null> => {
    if (!firebaseUser) return null;
    try {
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      const { batches: cloudBatches } = await fetchRemoteSyncBatches(storeId, firebaseUser.uid);
      const compRes = await authFetch('/api/system/firebase-sync/compare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batches: cloudBatches }),
      });
      const compData = await compRes.json();
      if (compRes.ok && compData.success) {
        const report = compData.report as FirebaseCompareReport;
        setCompareReport(report);
        return report;
      }
    } catch {
      // non-fatal
    }
    return null;
  }, [ensureWorkspaceForManualSync, fetchRemoteSyncBatches, firebaseUser]);

  const uploadLocalBusinessDataToFirebase = useCallback(async (): Promise<boolean> => {
    setLastFirestoreError(null);
    setLastActionNotice(null);

    if (!isSuperAdmin) {
      setLastActionNotice({
        type: 'error',
        message: 'Access Denied: Only Super Admin can upload business data to Firebase.',
      });
      return false;
    }

    if (!firebaseUser) {
      setLastActionNotice({
        type: 'error',
        message: 'Please sign in with your Google Account first to upload data to Firebase.',
      });
      return false;
    }

    let acquiredStoreId: string | null = null;
    let acquiredLockId: string | null = null;

    setSyncProgress({
      active: true,
      operation: 'upload',
      percent: 10,
      currentStep: 1,
      totalSteps: 4,
      currentTable: 'Preparing Local Transactions & Exporting Batches...',
      message: 'Exporting Local SQLite business records into encrypted checksum-verified JSON batches...',
    });

    try {
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      acquiredStoreId = storeId;
      setConnectionStatus('connected');
      setConnectionMessage(null);

      acquiredLockId = await acquireDistributedSyncLocks(storeId, firebaseUser, 'upload');

      setSyncProgress({
        active: true,
        operation: 'upload',
        percent: 35,
        currentStep: 2,
        totalSteps: 4,
        currentTable: 'Exporting Database Snapshot...',
        message: 'Reading Local SQLite database snapshot from server...',
      });

      const exportRes = await authFetch(
        `/api/system/firebase-sync/export?lockId=${encodeURIComponent(acquiredLockId)}`
      );
      const exportData = await exportRes.json();

      if (!exportRes.ok || !exportData.success) {
        throw new Error(exportData.error || 'Failed to export local database snapshot from SQLite.');
      }

      const batches = exportData.batches as Array<{
        batchId: string;
        syncSessionId: string;
        tableName: string;
        batchIndex: number;
        recordCount: number;
        recordsPayload: string;
        checksum: string;
      }>;
      const syncSessionId = String(exportData.syncSessionId || `session_${Date.now()}`);

      setSyncProgress({
        active: true,
        operation: 'upload',
        percent: 60,
        currentStep: 3,
        totalSteps: 4,
        currentTable: 'Uploading Verified Batches to Firestore...',
        message: `Uploading ${batches.length} batch(es) to Firestore securely under store workspace...`,
      });

      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        const batchRef = doc(db, 'stores', storeId, 'syncBatches', b.batchId);
        await setDoc(batchRef, {
          batchId: b.batchId,
          syncSessionId,
          storeId,
          ownerUid: firebaseUser.uid,
          tableName: b.tableName,
          batchIndex: b.batchIndex,
          recordCount: b.recordCount,
          recordsPayload: b.recordsPayload,
          checksum: b.checksum,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const recordResultRes = await authFetch('/api/system/firebase-sync/record-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upload',
          status: 'Successful',
          batchCount: batches.length,
          recordCount: Number(exportData.totalRecords || 0),
          syncSessionId,
          sha256: exportData.sha256 || 'local_sqlite_snapshot',
          operator: firebaseUser.email || firebaseUser.displayName || 'Super Admin',
          message: 'Upload to Firebase completed successfully.',
        }),
      });
      await recordResultRes.json().catch(() => ({}));

      await fetchManualSyncNotes(storeId, firebaseUser.uid);
      await refreshLocalSyncStatus();

      setSyncProgress({
        active: false,
        operation: null,
        percent: 100,
        currentStep: 4,
        totalSteps: 4,
        currentTable: 'Completed',
        message: 'Upload to Firebase completed successfully.',
      });

      setLastActionNotice({
        type: 'success',
        message: `Successfully uploaded ${batches.length} batch(es) (${exportData.totalRecords} records) to Firestore.`,
      });
      return true;
    } catch (error) {
      const rawErrMsg = error instanceof Error ? error.message : String(error);
      const errMsg = trimTrailingDot(rawErrMsg);
      await authFetch('/api/system/firebase-sync/record-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upload',
          status: 'Failed',
          batchCount: 0,
          recordCount: 0,
          syncSessionId: 'failed_session',
          sha256: 'failed_upload',
          operator: firebaseUser.email || firebaseUser.displayName || 'Super Admin',
          message: errMsg,
        }),
      }).catch(() => {});

      await refreshLocalSyncStatus();
      setSyncProgress({
        active: false,
        operation: null,
        percent: 0,
        currentStep: 0,
        totalSteps: 0,
        currentTable: '',
        message: '',
      });
      setLastActionNotice({
        type: 'error',
        message: `Upload to Firebase failed: ${errMsg}`,
      });
      return false;
    } finally {
      await releaseDistributedSyncLocks(acquiredStoreId, acquiredLockId);
    }
  }, [
    acquireDistributedSyncLocks,
    ensureWorkspaceForManualSync,
    fetchManualSyncNotes,
    firebaseUser,
    isSuperAdmin,
    refreshLocalSyncStatus,
    releaseDistributedSyncLocks,
  ]);

  const runTwoWayManualSync = useCallback(async (): Promise<boolean> => {
    setLastFirestoreError(null);
    setLastActionNotice(null);

    if (!isSuperAdmin) {
      setLastActionNotice({
        type: 'error',
        message: 'Access Denied: Only Super Admin can perform two-way manual synchronization.',
      });
      return false;
    }

    if (!firebaseUser) {
      setLastActionNotice({
        type: 'error',
        message: 'Please sign in with your Google Account first to synchronize with Firebase.',
      });
      return false;
    }

    let acquiredStoreId: string | null = null;
    let acquiredLockId: string | null = null;

    setSyncProgress({
      active: true,
      operation: 'two_way_sync',
      percent: 15,
      currentStep: 1,
      totalSteps: 4,
      currentTable: 'Comparing Local SQLite & Cloud Firestore...',
      message: 'Analyzing local and cloud records to detect conflicts and missing items...',
    });

    try {
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      acquiredStoreId = storeId;
      setConnectionStatus('connected');
      setConnectionMessage(null);

      acquiredLockId = await acquireDistributedSyncLocks(storeId, firebaseUser, 'two_way_sync');

      const { batches: cloudBatches } = await fetchRemoteSyncBatches(storeId, firebaseUser.uid);

      setSyncProgress({
        active: true,
        operation: 'two_way_sync',
        percent: 50,
        currentStep: 2,
        totalSteps: 4,
        currentTable: 'Merging Records & Resolving Conflicts...',
        message: 'Merging cloud and local records safely using deterministic UUID/FK mapping...',
      });

      const syncRes = await authFetch('/api/system/firebase-sync/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batches: cloudBatches,
          lockId: acquiredLockId,
          twoWayMode: true,
        }),
      });
      const syncData = await syncRes.json();

      if (!syncRes.ok || !syncData.success) {
        throw new Error(syncData.error || 'Failed to complete two-way synchronization.');
      }

      await fetchManualSyncNotes(storeId, firebaseUser.uid);
      await refreshLocalSyncStatus();

      setSyncProgress({
        active: false,
        operation: null,
        percent: 100,
        currentStep: 4,
        totalSteps: 4,
        currentTable: 'Completed',
        message: String(syncData.message || 'Two-way manual synchronization completed successfully.'),
      });

      setLastActionNotice({
        type: 'success',
        message: String(syncData.message || 'Two-way manual synchronization completed successfully.'),
      });
      return true;
    } catch (error) {
      const rawErrMsg = error instanceof Error ? error.message : String(error);
      const errMsg = trimTrailingDot(rawErrMsg);
      await refreshLocalSyncStatus();
      setSyncProgress({
        active: false,
        operation: null,
        percent: 0,
        currentStep: 0,
        totalSteps: 0,
        currentTable: '',
        message: '',
      });
      setLastActionNotice({
        type: 'error',
        message: `Two-way sync failed: ${errMsg}`,
      });
      return false;
    } finally {
      await releaseDistributedSyncLocks(acquiredStoreId, acquiredLockId);
    }
  }, [
    acquireDistributedSyncLocks,
    ensureWorkspaceForManualSync,
    fetchManualSyncNotes,
    fetchRemoteSyncBatches,
    firebaseUser,
    isSuperAdmin,
    refreshLocalSyncStatus,
    releaseDistributedSyncLocks,
  ]);

  const restoreBusinessDataFromFirebase = useCallback(async (): Promise<boolean> => {
    setLastFirestoreError(null);
    setLastActionNotice(null);

    if (!isSuperAdmin) {
      setLastActionNotice({
        type: 'error',
        message: 'Access Denied: Only Super Admin can restore business data from Firebase.',
      });
      return false;
    }

    if (!firebaseUser) {
      setLastActionNotice({
        type: 'error',
        message: 'Please sign in with your Google Account first to restore business data from Firebase.',
      });
      return false;
    }

    let acquiredStoreId: string | null = null;
    let acquiredLockId: string | null = null;

    setSyncProgress({
      active: true,
      operation: 'restore',
      percent: 10,
      currentStep: 1,
      totalSteps: 3,
      currentTable: 'Acquiring Sync Lock & Connecting to Firestore...',
      message: 'Fetching business transaction batches from Firebase...',
    });

    try {
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      acquiredStoreId = storeId;
      setConnectionStatus('connected');
      setConnectionMessage(null);

      acquiredLockId = await acquireDistributedSyncLocks(storeId, firebaseUser, 'restore');

      const { batches: downloadedBatches } = await fetchRemoteSyncBatches(
        storeId,
        firebaseUser.uid
      );

      if (downloadedBatches.length === 0) {
        throw new Error(
          'No business transaction batches found in Firebase for this store account. Please upload local data to Firebase first.'
        );
      }

      setSyncProgress({
        active: true,
        operation: 'restore',
        percent: 55,
        currentStep: 2,
        totalSteps: 3,
        currentTable: 'Creating Local Safety Backup & Merging SQLite...',
        message: `Downloaded ${downloadedBatches.length} batch(es). Creating pre-restore Local SQLite backup and merging transactions...`,
      });

      const restoreRes = await authFetch('/api/system/firebase-sync/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          batches: downloadedBatches,
          lockId: acquiredLockId,
        }),
      });
      const restoreData = await restoreRes.json();

      if (!restoreRes.ok || !restoreData.success) {
        throw new Error(restoreData.error || 'Failed to restore business transactions into Local SQLite.');
      }

      await fetchManualSyncNotes(storeId, firebaseUser.uid);
      await refreshLocalSyncStatus();

      setSyncProgress({
        active: false,
        operation: null,
        percent: 100,
        currentStep: 3,
        totalSteps: 3,
        currentTable: 'Completed',
        message: String(restoreData.message || 'Restore from Firebase completed successfully.'),
      });

      const conflictsDetected = Number(restoreData.conflictsDetected || 0);
      setLastActionNotice({
        type: conflictsDetected > 0 ? 'info' : 'success',
        message:
          conflictsDetected > 0
            ? `${String(restoreData.message || 'Restore completed.')} ${conflictsDetected} conflicting record(s) were preserved in Sync Conflicts.`
            : String(restoreData.message || 'Restore from Firebase completed successfully.'),
      });
      return true;
    } catch (error) {
      const rawErrMsg = error instanceof Error ? error.message : String(error);
      const errMsg = trimTrailingDot(rawErrMsg);
      await refreshLocalSyncStatus();
      setSyncProgress({
        active: false,
        operation: null,
        percent: 0,
        currentStep: 0,
        totalSteps: 0,
        currentTable: '',
        message: '',
      });
      setLastActionNotice({
        type: 'error',
        message: `Restore from Firebase failed: ${errMsg}. Your Local SQLite database was not modified.`,
      });
      return false;
    } finally {
      await releaseDistributedSyncLocks(acquiredStoreId, acquiredLockId);
    }
  }, [
    acquireDistributedSyncLocks,
    ensureWorkspaceForManualSync,
    fetchManualSyncNotes,
    fetchRemoteSyncBatches,
    firebaseUser,
    isSuperAdmin,
    refreshLocalSyncStatus,
    releaseDistributedSyncLocks,
  ]);

  const clearSyncErrors = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      await authFetch('/api/system/firebase-sync/clear-errors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      await refreshLocalSyncStatus();
      setLastActionNotice({
        type: 'info',
        message: 'Cleared synchronization error history.',
      });
    } catch {
      // ignore
    }
  }, [isSuperAdmin, refreshLocalSyncStatus]);

  const createSyncCheckpointNote = useCallback(
    async (input: { title: string; note: string; recordCount: number }) => {
      if (!firebaseUser) {
        throw new Error('You must be signed in to create a cloud sync checkpoint.');
      }
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      const cleanTitle = input.title.trim().slice(0, 120);
      const cleanNote = input.note.trim().slice(0, 600);
      const cleanCount = Math.max(0, Math.min(10000000, Math.floor(Number(input.recordCount) || 0)));
      const noteId = sanitizeNoteId(
        `note_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      );
      const path = `stores/${storeId}/syncNotes/${noteId}`;

      try {
        await setDoc(doc(db, 'stores', storeId, 'syncNotes', noteId), {
          storeId,
          ownerUid: firebaseUser.uid,
          title: cleanTitle,
          note: cleanNote,
          recordCount: cleanCount,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        await fetchManualSyncNotes(storeId, firebaseUser.uid);
      } catch (error) {
        const info = buildFirestoreErrorInfo(error, OperationType.CREATE, path);
        setLastFirestoreError(info);
      }
    },
    [ensureWorkspaceForManualSync, fetchManualSyncNotes, firebaseUser]
  );

  const archiveSyncCheckpointNote = useCallback(
    async (noteId: string) => {
      if (!firebaseUser || !activeStoreId) return;
      const existing = syncNotes.find((n) => n.id === noteId);
      if (!existing) return;
      const path = `stores/${activeStoreId}/syncNotes/${noteId}`;

      try {
        await updateDoc(doc(db, 'stores', activeStoreId, 'syncNotes', noteId), {
          status: 'archived',
          updatedAt: serverTimestamp(),
        });
        await fetchManualSyncNotes(activeStoreId, firebaseUser.uid);
      } catch (error) {
        const info = buildFirestoreErrorInfo(error, OperationType.UPDATE, path);
        setLastFirestoreError(info);
      }
    },
    [activeStoreId, fetchManualSyncNotes, firebaseUser, syncNotes]
  );

  const deleteSyncCheckpointNote = useCallback(
    async (noteId: string) => {
      if (!firebaseUser || !activeStoreId) return;
      const path = `stores/${activeStoreId}/syncNotes/${noteId}`;
      try {
        await deleteDoc(doc(db, 'stores', activeStoreId, 'syncNotes', noteId));
        await fetchManualSyncNotes(activeStoreId, firebaseUser.uid);
      } catch (error) {
        const info = buildFirestoreErrorInfo(error, OperationType.DELETE, path);
        setLastFirestoreError(info);
      }
    },
    [activeStoreId, fetchManualSyncNotes, firebaseUser]
  );

  const fetchCloudSyncBatchesForInspection = useCallback(async () => {
    if (!firebaseUser) {
      return null;
    }
    const storeId = await ensureWorkspaceForManualSync(firebaseUser);
    const { batches } = await fetchRemoteSyncBatches(storeId, firebaseUser.uid);
    return { storeId, batches };
  }, [ensureWorkspaceForManualSync, fetchRemoteSyncBatches, firebaseUser]);

  return (
    <FirebaseContext.Provider
      value={{
        firebaseUser,
        isAuthReady,
        isSigningIn,
        connectionStatus,
        connectionMessage,
        lastFirestoreError,
        projectId: firebaseConfig.projectId,
        firestoreDatabaseId: firebaseConfig.firestoreDatabaseId || '(default)',
        activeStoreId,
        syncNotes,
        localSyncStatus,
        compareReport,
        syncProgress,
        lastActionNotice,
        clearLastFirestoreError,
        clearActionNotice,
        signInWithGoogle,
        signOutFirebase,
        recheckConnection,
        refreshLocalSyncStatus,
        previewSyncComparison,
        runTwoWayManualSync,
        uploadLocalBusinessDataToFirebase,
        restoreBusinessDataFromFirebase,
        clearSyncErrors,
        createSyncCheckpointNote,
        archiveSyncCheckpointNote,
        deleteSyncCheckpointNote,
        fetchCloudSyncBatchesForInspection,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
};

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase must be used within a FirebaseProvider');
  }
  return ctx;
}
