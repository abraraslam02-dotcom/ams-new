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
  getDoc,
  getDocs,
  limit,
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
import { api, authFetch, getClientDeviceId } from '../services/api';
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

export interface CloudDatabaseBackupMeta {
  cloudBackupId: string;
  storeId: string;
  ownerUid: string;
  filename: string;
  fileSizeBytes: number;
  sha256: string;
  totalChunks: number;
  tablesCount: number;
  itemsCount: number;
  accountsCount: number;
  salesCount: number;
  purchasesCount: number;
  createdBy: string;
  status: 'active' | 'archived';
  createdAtIso: string;
}

export interface StagedCloudDatabaseRestore {
  backupId?: number;
  stagedFilename: string;
  sha256: string;
  tablesCount: number;
  coreCounts: Record<string, number>;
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
  cloudDbBackups: CloudDatabaseBackupMeta[];
  stagedCloudDbRestore: StagedCloudDatabaseRestore | null;
  localSyncStatus: LocalFirebaseSyncStatus | null;
  compareReport: FirebaseCompareReport | null;
  syncProgress: ManualSyncProgress;
  lastActionNotice: { type: 'success' | 'error' | 'info'; message: string } | null;
  clearLastFirestoreError: () => void;
  clearActionNotice: () => void;
  clearStagedCloudDbRestore: () => void;
  signInWithGoogle: () => Promise<void>;
  signOutFirebase: () => Promise<void>;
  recheckConnection: () => Promise<void>;
  refreshLocalSyncStatus: () => Promise<void>;
  previewSyncComparison: () => Promise<FirebaseCompareReport | null>;
  runTwoWayManualSync: () => Promise<boolean>;
  uploadLocalBusinessDataToFirebase: () => Promise<boolean>;
  restoreBusinessDataFromFirebase: () => Promise<boolean>;
  fetchCloudDatabaseBackups: () => Promise<CloudDatabaseBackupMeta[]>;
  uploadFullDatabaseBackupToCloud: () => Promise<boolean>;
  downloadAndVerifyCloudDatabaseBackup: (cloudBackupId: string) => Promise<StagedCloudDatabaseRestore | null>;
  confirmStagedCloudDatabaseRestore: (confirmationText: string) => Promise<boolean>;
  clearSyncErrors: () => Promise<void>;
  createSyncCheckpointNote: (input: {
    title: string;
    note: string;
    recordCount: number;
  }) => Promise<void>;
  archiveSyncCheckpointNote: (noteId: string) => Promise<void>;
  deleteSyncCheckpointNote: (noteId: string) => Promise<void>;
  clearCloudDatabaseRecords: () => Promise<boolean>;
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
  const [cloudDbBackups, setCloudDbBackups] = useState<CloudDatabaseBackupMeta[]>([]);
  const [stagedCloudDbRestore, setStagedCloudDbRestore] = useState<StagedCloudDatabaseRestore | null>(null);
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

  const clearStagedCloudDbRestore = useCallback(() => {
    setStagedCloudDbRestore(null);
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
      const storeSnap = await getDoc(storeRef);
      if (storeSnap.exists()) {
        const existingData = storeSnap.data() || {};
        const keys = Object.keys(existingData);
        const alreadyCanonical =
          keys.length === 6 &&
          existingData.storeId === storeId &&
          existingData.storeName === storeName &&
          existingData.ownerUid === user.uid &&
          existingData.status === 'active' &&
          existingData.createdAt instanceof Timestamp &&
          existingData.updatedAt instanceof Timestamp;

        if (!alreadyCanonical) {
          await setDoc(storeRef, {
            storeId,
            storeName,
            ownerUid:
              typeof existingData.ownerUid === 'string' && existingData.ownerUid.trim()
                ? existingData.ownerUid
                : user.uid,
            status: 'active',
            createdAt:
              existingData.createdAt instanceof Timestamp
                ? existingData.createdAt
                : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await setDoc(storeRef, {
          storeId,
          storeName,
          ownerUid: user.uid,
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (storeErr) {
      const info = buildFirestoreErrorInfo(storeErr, OperationType.WRITE, storePath);
      console.error('Firestore Error: ', JSON.stringify(info));
      setLastFirestoreError(info);
      throw new Error(
        `Firestore permission error on ${storePath}: ${trimTrailingDot(info.error)}`
      );
    }

    try {
      const publicRef = doc(db, 'users', user.uid);
      const publicSnap = await getDoc(publicRef);
      if (publicSnap.exists()) {
        const existingPub = publicSnap.data() || {};
        const pubCanonical =
          Object.keys(existingPub).length === 5 &&
          existingPub.uid === user.uid &&
          existingPub.displayName === displayName &&
          existingPub.storeName === storeName &&
          existingPub.createdAt instanceof Timestamp;
        if (!pubCanonical) {
          await setDoc(publicRef, {
            uid: user.uid,
            displayName,
            storeName,
            createdAt:
              existingPub.createdAt instanceof Timestamp
                ? existingPub.createdAt
                : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await setDoc(publicRef, {
          uid: user.uid,
          displayName,
          storeName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const privateRef = doc(db, 'users', user.uid, 'private', 'info');
      const privateSnap = await getDoc(privateRef);
      if (privateSnap.exists()) {
        const existingPriv = privateSnap.data() || {};
        const privCanonical =
          Object.keys(existingPriv).length === 5 &&
          existingPriv.uid === user.uid &&
          existingPriv.email === email &&
          existingPriv.roleLabel === roleLabel &&
          existingPriv.createdAt instanceof Timestamp;
        if (!privCanonical) {
          await setDoc(privateRef, {
            uid: user.uid,
            email,
            roleLabel,
            createdAt:
              existingPriv.createdAt instanceof Timestamp
                ? existingPriv.createdAt
                : serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        await setDoc(privateRef, {
          uid: user.uid,
          email,
          roleLabel,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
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
      const rawDeviceId = getClientDeviceId();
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
            const existing = snap.data() || {};
            const isActive = existing.status === 'active';
            const notExpired = Number(existing.expiresAtMs || 0) > Date.now();
            const otherDevice = String(existing.deviceId || '') !== deviceId;
            if (isActive && notExpired && otherDevice) {
              throw new Error(
                `Sync paused: another workstation (${existing.lockedBy || existing.deviceId}) is currently running a "${existing.operation}" sync. Please retry once it completes.`
              );
            }
            tx.set(lockRef, {
              ...lockPayload,
              ownerUid:
                typeof existing.ownerUid === 'string' && existing.ownerUid.trim()
                  ? existing.ownerUid
                  : user.uid,
              createdAt:
                existing.createdAt instanceof Timestamp ? existing.createdAt : serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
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
        if (!msg.startsWith('Sync paused:')) {
          const info = buildFirestoreErrorInfo(fsErr, OperationType.WRITE, lockPath);
          console.error('Firestore Error: ', JSON.stringify(info));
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
      const batchesPath = `stores/${storeId}/syncBatches`;
      try {
        const batchesCol = collection(db, 'stores', storeId, 'syncBatches');
        const qSnap = await getDocs(
          query(batchesCol, where('ownerUid', '==', ownerUid), limit(2000))
        );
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
          if (dat && dat.recordsPayload && dat.status !== 'archived') {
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
      } catch (err) {
        const info = buildFirestoreErrorInfo(err, OperationType.LIST, batchesPath);
        console.error('Firestore Error: ', JSON.stringify(info));
        setLastFirestoreError(info);
        throw err;
      }
    },
    []
  );

  const fetchManualSyncNotes = useCallback(async (storeId: string, ownerUid: string) => {
    try {
      const notesCol = collection(db, 'stores', storeId, 'syncNotes');
      const qSnap = await getDocs(query(notesCol, where('ownerUid', '==', ownerUid), limit(200)));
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
      if (compRes.ok && compData?.success) {
        const rawReport = (compData.report || compData) as FirebaseCompareReport;
        const report: FirebaseCompareReport = {
          ...rawReport,
          checkedAt: rawReport.checkedAt || new Date().toISOString(),
        };
        setCompareReport(report);
        return report;
      }
    } catch {
      // non-fatal
    }
    return null;
  }, [ensureWorkspaceForManualSync, fetchRemoteSyncBatches, firebaseUser]);

  const writeSyncedBatchesToFirestore = useCallback(
    async (
      storeId: string,
      user: FirebaseUser,
      batches: Array<{
        batchId: string;
        syncSessionId: string;
        tableName: string;
        batchIndex: number;
        recordCount: number;
        recordsPayload: string;
        checksum: string;
      }>,
      syncSessionId: string,
      operation: 'upload' | 'two_way_sync'
    ): Promise<void> => {
      const batchesPath = `stores/${storeId}/syncBatches`;
      const existingCreatedAtById = new Map<string, Timestamp>();
      const existingBatchIds: string[] = [];

      try {
        const existingBatchSnap = await getDocs(
          query(
            collection(db, 'stores', storeId, 'syncBatches'),
            where('ownerUid', '==', user.uid),
            limit(2000)
          )
        );
        existingBatchSnap.forEach((d) => {
          existingBatchIds.push(d.id);
          const created = d.data()?.createdAt;
          if (created instanceof Timestamp) {
            existingCreatedAtById.set(d.id, created);
          }
        });
      } catch (listErr) {
        const info = buildFirestoreErrorInfo(listErr, OperationType.LIST, batchesPath);
        console.error('Firestore Error: ', JSON.stringify(info));
        setLastFirestoreError(info);
        throw listErr;
      }

      const uploadedBatchIds = new Set<string>();
      for (let i = 0; i < batches.length; i++) {
        const b = batches[i];
        uploadedBatchIds.add(b.batchId);
        const batchPath = `${batchesPath}/${b.batchId}`;
        const batchRef = doc(db, 'stores', storeId, 'syncBatches', b.batchId);
        const existingCreatedAt = existingCreatedAtById.get(b.batchId);

        setSyncProgress({
          active: true,
          operation,
          percent: Math.min(92, 60 + Math.round(((i + 1) / Math.max(1, batches.length)) * 30)),
          currentStep: 3,
          totalSteps: 4,
          currentTable: `Uploading ${b.tableName} (${i + 1}/${batches.length})...`,
          message: `Sending ${b.tableName} (${b.recordCount} record(s)) to Firestore...`,
        });

        try {
          await setDoc(batchRef, {
            batchId: b.batchId,
            syncSessionId,
            storeId,
            ownerUid: user.uid,
            tableName: b.tableName,
            batchIndex: b.batchIndex,
            totalBatches: batches.length,
            recordCount: b.recordCount,
            recordsPayload: b.recordsPayload,
            checksum: b.checksum,
            status: 'active',
            createdAt: existingCreatedAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (writeErr) {
          const info = buildFirestoreErrorInfo(writeErr, OperationType.WRITE, batchPath);
          console.error('Firestore Error: ', JSON.stringify(info));
          setLastFirestoreError(info);
          throw writeErr;
        }
      }

      // Remove stale excess batch documents from earlier uploads so restore never reads outdated tables
      for (const oldBatchId of existingBatchIds) {
        if (!uploadedBatchIds.has(oldBatchId)) {
          const oldPath = `${batchesPath}/${oldBatchId}`;
          try {
            await deleteDoc(doc(db, 'stores', storeId, 'syncBatches', oldBatchId));
          } catch (delErr) {
            const info = buildFirestoreErrorInfo(delErr, OperationType.DELETE, oldPath);
            console.error('Firestore Error: ', JSON.stringify(info));
            setLastFirestoreError(info);
            throw delErr;
          }
        }
      }
    },
    []
  );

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
      currentTable: 'Comparing & Preparing Local Snapshot...',
      message: 'Checking Firebase store workspace and comparing against remote cloud batches...',
    });

    try {
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);
      acquiredStoreId = storeId;
      setConnectionStatus('connected');
      setConnectionMessage(null);

      acquiredLockId = await acquireDistributedSyncLocks(storeId, firebaseUser, 'upload');

      const { batches: existingCloudBatches } = await fetchRemoteSyncBatches(
        storeId,
        firebaseUser.uid
      );
      if (existingCloudBatches.length > 0) {
        const compRes = await authFetch('/api/system/firebase-sync/compare', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ batches: existingCloudBatches }),
        });
        const compData = await compRes.json().catch(() => null);
        if (compRes.ok && compData?.success) {
          const rawReport = (compData.report || compData) as FirebaseCompareReport;
          const report: FirebaseCompareReport = {
            ...rawReport,
            checkedAt: rawReport.checkedAt || new Date().toISOString(),
          };
          setCompareReport(report);
          if (!report.safeToUpload) {
            throw new Error(
              report.message ||
                'Cloud contains unmerged or newer records. Run Two-Way Safe Merge + Upload instead.'
            );
          }
        }
      }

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
      const overallSha256 = String(
        exportData.overallSha256 || exportData.sha256 || 'local_sqlite_snapshot'
      );

      setSyncProgress({
        active: true,
        operation: 'upload',
        percent: 55,
        currentStep: 3,
        totalSteps: 4,
        currentTable: 'Uploading Verified Batches to Firestore...',
        message: `Uploading ${batches.length} batch(es) to Firestore securely under store workspace...`,
      });

      await writeSyncedBatchesToFirestore(storeId, firebaseUser, batches, syncSessionId, 'upload');

      const recordResultRes = await authFetch('/api/system/firebase-sync/record-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'upload',
          status: 'Successful',
          batchCount: batches.length,
          recordCount: Number(exportData.totalRecords || 0),
          uploadedCount: Number(exportData.totalRecords || 0),
          syncSessionId,
          sha256: overallSha256,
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
          errorDetails: rawErrMsg,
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
    fetchRemoteSyncBatches,
    firebaseUser,
    isSuperAdmin,
    refreshLocalSyncStatus,
    releaseDistributedSyncLocks,
    writeSyncedBatchesToFirestore,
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

      let downloadedCount = 0;
      let updatedCount = 0;
      let deletedCount = 0;
      let conflictCount = 0;
      let mergeSummaryMsg = 'Cloud store had no prior batches; uploading local snapshot.';

      if (cloudBatches.length > 0) {
        setSyncProgress({
          active: true,
          operation: 'two_way_sync',
          percent: 35,
          currentStep: 2,
          totalSteps: 4,
          currentTable: 'Merging Cloud Records into Local SQLite...',
          message: `Safely merging ${cloudBatches.length} cloud batch(es) using deterministic UUID/FK mapping...`,
        });

        const syncRes = await authFetch('/api/system/firebase-sync/restore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            batches: cloudBatches,
            lockId: acquiredLockId,
            skipHistoryLog: true,
            twoWayMode: true,
          }),
        });
        const syncData = await syncRes.json();

        if (!syncRes.ok || !syncData.success) {
          throw new Error(syncData.error || 'Failed to merge cloud records during two-way sync.');
        }

        downloadedCount = Number(syncData.insertedCount || 0);
        updatedCount = Number(syncData.updatedCount || 0);
        deletedCount = Number(syncData.deletedByTombstoneCount || 0);
        conflictCount = Number(syncData.conflictsDetected || 0);
        mergeSummaryMsg = String(syncData.message || 'Cloud merge completed.');
      }

      setSyncProgress({
        active: true,
        operation: 'two_way_sync',
        percent: 55,
        currentStep: 3,
        totalSteps: 4,
        currentTable: 'Exporting Merged Local Database to Firestore...',
        message: 'Exporting canonical Local SQLite transactions for upload to Firestore...',
      });

      const exportRes = await authFetch(
        `/api/system/firebase-sync/export?lockId=${encodeURIComponent(acquiredLockId)}`
      );
      const exportData = await exportRes.json();
      if (!exportRes.ok || !exportData.success) {
        throw new Error(exportData.error || 'Failed to export local database snapshot for Firestore upload.');
      }

      const localBatches = exportData.batches as Array<{
        batchId: string;
        syncSessionId: string;
        tableName: string;
        batchIndex: number;
        recordCount: number;
        recordsPayload: string;
        checksum: string;
      }>;
      const syncSessionId = String(exportData.syncSessionId || `sync_${Date.now()}`);
      const overallSha256 = String(
        exportData.overallSha256 || exportData.sha256 || 'two_way_sync_snapshot'
      );
      const uploadedCount = Number(exportData.totalRecords || 0);

      await writeSyncedBatchesToFirestore(
        storeId,
        firebaseUser,
        localBatches,
        syncSessionId,
        'two_way_sync'
      );

      const finalMsg =
        cloudBatches.length > 0
          ? `Two-way sync complete: merged ${downloadedCount} new / ${updatedCount} updated from cloud and uploaded ${localBatches.length} batch(es) (${uploadedCount} local records) to Firestore.${conflictCount > 0 ? ` ${conflictCount} conflict(s) preserved in Sync Conflicts.` : ''}`
          : `Two-way sync complete: uploaded ${localBatches.length} batch(es) (${uploadedCount} local records) to Firestore. (${mergeSummaryMsg})`;

      await authFetch('/api/system/firebase-sync/record-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'two_way_sync',
          status: 'Successful',
          recordCount: uploadedCount,
          batchCount: localBatches.length,
          uploadedCount,
          downloadedCount,
          updatedCount,
          deletedCount,
          conflictCount,
          syncSessionId,
          sha256: overallSha256,
          operator: firebaseUser.email || firebaseUser.displayName || 'Super Admin',
          message: finalMsg,
        }),
      }).catch(() => {});

      await fetchManualSyncNotes(storeId, firebaseUser.uid);
      await refreshLocalSyncStatus();

      setSyncProgress({
        active: false,
        operation: null,
        percent: 100,
        currentStep: 4,
        totalSteps: 4,
        currentTable: 'Completed',
        message: finalMsg,
      });

      setLastActionNotice({
        type: conflictCount > 0 ? 'info' : 'success',
        message: finalMsg,
      });
      return true;
    } catch (error) {
      const rawErrMsg = error instanceof Error ? error.message : String(error);
      const errMsg = trimTrailingDot(rawErrMsg);
      await authFetch('/api/system/firebase-sync/record-result', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          operation: 'two_way_sync',
          status: 'Failed',
          batchCount: 0,
          recordCount: 0,
          syncSessionId: 'failed_two_way_session',
          sha256: 'failed_two_way_sync',
          operator: firebaseUser.email || firebaseUser.displayName || 'Super Admin',
          message: errMsg,
          errorDetails: rawErrMsg,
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
    writeSyncedBatchesToFirestore,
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

  const fetchCloudDatabaseBackups = useCallback(async (): Promise<CloudDatabaseBackupMeta[]> => {
    if (!firebaseUser) return [];
    const storeId = await ensureWorkspaceForManualSync(firebaseUser);
    const colPath = `stores/${storeId}/cloudBackups`;
    try {
      const backupsCol = collection(db, 'stores', storeId, 'cloudBackups');
      const qSnap = await getDocs(query(backupsCol, where('ownerUid', '==', firebaseUser.uid), limit(100)));
      const list: CloudDatabaseBackupMeta[] = [];
      qSnap.forEach((dSnap) => {
        const dat = dSnap.data();
        list.push({
          cloudBackupId: String(dat.cloudBackupId || dSnap.id),
          storeId: String(dat.storeId || storeId),
          ownerUid: String(dat.ownerUid || firebaseUser.uid),
          filename: String(dat.filename || 'AMS_Backup.db'),
          fileSizeBytes: Number(dat.fileSizeBytes || 0),
          sha256: String(dat.sha256 || ''),
          totalChunks: Number(dat.totalChunks || 0),
          tablesCount: Number(dat.tablesCount || 0),
          itemsCount: Number(dat.itemsCount || 0),
          accountsCount: Number(dat.accountsCount || 0),
          salesCount: Number(dat.salesCount || 0),
          purchasesCount: Number(dat.purchasesCount || 0),
          createdBy: String(dat.createdBy || 'Super Admin'),
          status: dat.status === 'archived' ? 'archived' : 'active',
          createdAtIso: formatTimestampIso(dat.createdAt),
        });
      });
      list.sort((a, b) => new Date(b.createdAtIso).getTime() - new Date(a.createdAtIso).getTime());
      setCloudDbBackups(list);
      return list;
    } catch (err) {
      const info = buildFirestoreErrorInfo(err, OperationType.LIST, colPath);
      setLastFirestoreError(info);
      return [];
    }
  }, [ensureWorkspaceForManualSync, firebaseUser]);

  const uploadFullDatabaseBackupToCloud = useCallback(async (): Promise<boolean> => {
    setLastFirestoreError(null);
    setLastActionNotice(null);

    if (!isSuperAdmin) {
      setLastActionNotice({
        type: 'error',
        message: 'Access Denied: Only Super Admin can upload full database backups to Cloud.',
      });
      return false;
    }
    if (!firebaseUser) {
      setLastActionNotice({
        type: 'error',
        message: 'Please sign in with your Google Account first to upload a cloud backup.',
      });
      return false;
    }

    setSyncProgress({
      active: true,
      operation: 'upload',
      percent: 15,
      currentStep: 1,
      totalSteps: 3,
      currentTable: 'Preparing Verified Local SQLite Backup (.db)...',
      message: 'Validating local database integrity & ensuring non-empty records...',
    });

    try {
      const prepared = await api.prepareCloudBackup({});
      const storeId = await ensureWorkspaceForManualSync(firebaseUser);

      const CHUNK_CHAR_SIZE = 450000;
      const chunks: string[] = [];
      for (let i = 0; i < prepared.base64Data.length; i += CHUNK_CHAR_SIZE) {
        chunks.push(prepared.base64Data.slice(i, i + CHUNK_CHAR_SIZE));
      }
      if (chunks.length === 0) {
        throw new Error('Prepared cloud backup archive is empty.');
      }

      const cloudBackupId = sanitizeNoteId(`cbk_${Date.now()}_${prepared.sha256.slice(0, 8)}`);
      const metaPath = `stores/${storeId}/cloudBackups/${cloudBackupId}`;

      setSyncProgress({
        active: true,
        operation: 'upload',
        percent: 45,
        currentStep: 2,
        totalSteps: 3,
        currentTable: `Uploading ${prepared.filename} (${chunks.length} verified chunk(s))...`,
        message: `Uploading full SQLite snapshot (${(prepared.fileSizeBytes / 1024).toFixed(1)} KB, SHA-256 verified)...`,
      });

      try {
        await setDoc(doc(db, 'stores', storeId, 'cloudBackups', cloudBackupId), {
          cloudBackupId,
          storeId,
          ownerUid: firebaseUser.uid,
          filename: prepared.filename.slice(0, 180),
          fileSizeBytes: prepared.fileSizeBytes,
          sha256: prepared.sha256,
          totalChunks: chunks.length,
          tablesCount: Number(prepared.verification?.tablesCount || 0),
          itemsCount: Number(prepared.verification?.coreCounts?.items || 0),
          accountsCount: Number(prepared.verification?.coreCounts?.accounts || 0),
          salesCount: Number(prepared.verification?.coreCounts?.sales || 0),
          purchasesCount: Number(prepared.verification?.coreCounts?.purchases || 0),
          createdBy: (firebaseUser.email || firebaseUser.displayName || 'Super Admin').slice(0, 150),
          status: 'active',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        for (let idx = 0; idx < chunks.length; idx++) {
          const chunkId = `chunk_${String(idx).padStart(4, '0')}`;
          const chunkPath = `${metaPath}/chunks/${chunkId}`;
          try {
            await setDoc(doc(db, 'stores', storeId, 'cloudBackups', cloudBackupId, 'chunks', chunkId), {
              chunkId,
              cloudBackupId,
              storeId,
              ownerUid: firebaseUser.uid,
              chunkIndex: idx,
              totalChunks: chunks.length,
              dataBase64: chunks[idx],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          } catch (chunkErr) {
            const info = buildFirestoreErrorInfo(chunkErr, OperationType.WRITE, chunkPath);
            setLastFirestoreError(info);
            throw chunkErr;
          }
        }
      } catch (fsErr) {
        const info = buildFirestoreErrorInfo(fsErr, OperationType.WRITE, metaPath);
        setLastFirestoreError(info);
        throw fsErr;
      }

      await fetchCloudDatabaseBackups();
      await refreshLocalSyncStatus();

      setSyncProgress({
        active: false,
        operation: null,
        percent: 100,
        currentStep: 3,
        totalSteps: 3,
        currentTable: 'Completed',
        message: `Full .db backup "${prepared.filename}" uploaded safely to Cloud.`,
      });
      setLastActionNotice({
        type: 'success',
        message: `Uploaded full verified SQLite backup "${prepared.filename}" (${(
          prepared.fileSizeBytes / 1024
        ).toFixed(1)} KB, SHA-256: ${prepared.sha256.slice(0, 12)}...) to Cloud.`,
      });
      return true;
    } catch (error) {
      const msg = trimTrailingDot(error instanceof Error ? error.message : String(error));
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
        message: `Cloud .db backup upload failed: ${msg}`,
      });
      return false;
    }
  }, [
    ensureWorkspaceForManualSync,
    fetchCloudDatabaseBackups,
    firebaseUser,
    isSuperAdmin,
    refreshLocalSyncStatus,
  ]);

  const downloadAndVerifyCloudDatabaseBackup = useCallback(
    async (cloudBackupId: string): Promise<StagedCloudDatabaseRestore | null> => {
      setLastFirestoreError(null);
      setLastActionNotice(null);

      if (!isSuperAdmin || !firebaseUser) {
        setLastActionNotice({
          type: 'error',
          message: 'Super Admin Google Cloud sign-in is required to download cloud backups.',
        });
        return null;
      }

      setSyncProgress({
        active: true,
        operation: 'restore',
        percent: 20,
        currentStep: 1,
        totalSteps: 2,
        currentTable: 'Downloading Cloud Backup Snapshot (.db)...',
        message: 'Fetching verified chunks from Firebase Cloud (local database remains untouched)...',
      });

      try {
        const storeId = await ensureWorkspaceForManualSync(firebaseUser);
        const meta = cloudDbBackups.find((b) => b.cloudBackupId === cloudBackupId);
        if (!meta) {
          throw new Error('Selected cloud backup metadata was not found.');
        }

        const chunksPath = `stores/${storeId}/cloudBackups/${cloudBackupId}/chunks`;
        const chunksCol = collection(db, 'stores', storeId, 'cloudBackups', cloudBackupId, 'chunks');
        let cSnap;
        try {
          cSnap = await getDocs(query(chunksCol, where('ownerUid', '==', firebaseUser.uid), limit(500)));
        } catch (chunkListErr) {
          const info = buildFirestoreErrorInfo(chunkListErr, OperationType.LIST, chunksPath);
          console.error('Firestore Error: ', JSON.stringify(info));
          setLastFirestoreError(info);
          throw chunkListErr;
        }
        const chunkList: Array<{ chunkIndex: number; dataBase64: string }> = [];
        cSnap.forEach((docSnap) => {
          const dat = docSnap.data();
          chunkList.push({
            chunkIndex: Number(dat.chunkIndex || 0),
            dataBase64: String(dat.dataBase64 || ''),
          });
        });
        chunkList.sort((a, b) => a.chunkIndex - b.chunkIndex);

        if (chunkList.length === 0 || (meta.totalChunks > 0 && chunkList.length < meta.totalChunks)) {
          throw new Error(
            `Cloud backup download incomplete (received ${chunkList.length} of ${meta.totalChunks} chunks). Local database untouched.`
          );
        }

        const base64Data = chunkList.map((c) => c.dataBase64).join('');
        setSyncProgress({
          active: true,
          operation: 'restore',
          percent: 70,
          currentStep: 2,
          totalSteps: 2,
          currentTable: 'Verifying SHA-256 & SQLite Integrity...',
          message: 'Staging downloaded cloud backup and running PRAGMA integrity_check before restore...',
        });

        const staged = await api.stageDownloadedCloudBackup({
          filename: meta.filename,
          base64Data,
          expectedSha256: meta.sha256 || undefined,
        });

        const stagedInfo: StagedCloudDatabaseRestore = {
          backupId: staged.backupId,
          stagedFilename: staged.stagedFilename,
          sha256: staged.sha256 || meta.sha256,
          tablesCount: staged.verification?.tablesCount || meta.tablesCount,
          coreCounts: staged.verification?.coreCounts || {},
          message: staged.message,
        };
        setStagedCloudDbRestore(stagedInfo);
        setSyncProgress({
          active: false,
          operation: null,
          percent: 100,
          currentStep: 2,
          totalSteps: 2,
          currentTable: 'Ready for Confirmation',
          message: staged.message,
        });
        setLastActionNotice({
          type: 'info',
          message: `${staged.message} Your live local database has NOT been modified yet.`,
        });
        return stagedInfo;
      } catch (error) {
        const msg = trimTrailingDot(error instanceof Error ? error.message : String(error));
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
          message: `Cloud backup download/verification failed: ${msg}`,
        });
        return null;
      }
    },
    [cloudDbBackups, ensureWorkspaceForManualSync, firebaseUser, isSuperAdmin]
  );

  const confirmStagedCloudDatabaseRestore = useCallback(
    async (confirmationText: string): Promise<boolean> => {
      if (!stagedCloudDbRestore) return false;
      try {
        const res = await api.executeLocalRestore({
          backup_id: stagedCloudDbRestore.backupId,
          staged_file_name: stagedCloudDbRestore.stagedFilename,
          confirmation_text: confirmationText.trim().toUpperCase(),
        });
        setStagedCloudDbRestore(null);
        await refreshLocalSyncStatus();
        setLastActionNotice({
          type: 'success',
          message: res.message || 'Database restored safely from verified Cloud Backup!',
        });
        window.dispatchEvent(new CustomEvent('ams-data-synchronized'));
        return true;
      } catch (err) {
        setLastActionNotice({
          type: 'error',
          message: err instanceof Error ? err.message : 'Restore failed',
        });
        return false;
      }
    },
    [refreshLocalSyncStatus, stagedCloudDbRestore]
  );

  const clearCloudDatabaseRecords = useCallback(async (): Promise<boolean> => {
    if (!isSuperAdmin || !firebaseUser) {
      setLastActionNotice({ type: 'error', message: 'Super Admin access required to clear cloud database records.' });
      return false;
    }
    const storeId = await ensureWorkspaceForManualSync(firebaseUser);
    if (!storeId) return false;
    try {
      setSyncProgress({
        active: true,
        operation: 'restore',
        percent: 0,
        currentStep: 1,
        totalSteps: 3,
        currentTable: 'Clearing cloud records',
        message: 'Clearing Firebase cloud transaction records and sync batches...',
      });

      const batchesRef = collection(db, 'stores', storeId, 'syncBatches');
      const batchesSnap = await getDocs(batchesRef);
      for (const d of batchesSnap.docs) {
        await deleteDoc(d.ref);
      }

      const backupsRef = collection(db, 'stores', storeId, 'cloudBackups');
      const backupsSnap = await getDocs(backupsRef);
      for (const bDoc of backupsSnap.docs) {
        const chunksRef = collection(db, 'stores', storeId, 'cloudBackups', bDoc.id, 'chunks');
        const chunksSnap = await getDocs(chunksRef);
        for (const cDoc of chunksSnap.docs) {
          await deleteDoc(cDoc.ref);
        }
        await deleteDoc(bDoc.ref);
      }

      const notesRef = collection(db, 'stores', storeId, 'syncNotes');
      const notesSnap = await getDocs(notesRef);
      for (const nDoc of notesSnap.docs) {
        await deleteDoc(nDoc.ref);
      }

      setSyncProgress({ active: false, operation: null, percent: 100, currentStep: 3, totalSteps: 3, currentTable: 'Done', message: '' });
      setLastActionNotice({
        type: 'success',
        message: 'Firebase cloud transaction records, sync batches, and cloud backups successfully cleared! Firebase Auth users were preserved untouched.',
      });
      await refreshLocalSyncStatus();
      return true;
    } catch (err) {
      setSyncProgress({ active: false, operation: null, percent: 0, currentStep: 0, totalSteps: 0, currentTable: '', message: '' });
      setLastActionNotice({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to clear cloud records',
      });
      return false;
    }
  }, [ensureWorkspaceForManualSync, firebaseUser, isSuperAdmin, refreshLocalSyncStatus]);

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
        cloudDbBackups,
        stagedCloudDbRestore,
        localSyncStatus,
        compareReport,
        syncProgress,
        lastActionNotice,
        clearLastFirestoreError,
        clearActionNotice,
        clearStagedCloudDbRestore,
        signInWithGoogle,
        signOutFirebase,
        recheckConnection,
        refreshLocalSyncStatus,
        previewSyncComparison,
        runTwoWayManualSync,
        uploadLocalBusinessDataToFirebase,
        restoreBusinessDataFromFirebase,
        fetchCloudDatabaseBackups,
        uploadFullDatabaseBackupToCloud,
        downloadAndVerifyCloudDatabaseBackup,
        confirmStagedCloudDatabaseRestore,
        clearSyncErrors,
        createSyncCheckpointNote,
        archiveSyncCheckpointNote,
        deleteSyncCheckpointNote,
        fetchCloudSyncBatchesForInspection,
        clearCloudDatabaseRecords,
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
