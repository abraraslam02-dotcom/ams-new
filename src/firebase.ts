import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApps()[0];
export const auth = getAuth(app);
export const db: Firestore = getFirestore(app, firebaseConfig.firestoreDatabaseId || '(default)');
export const googleProvider = new GoogleAuthProvider();

export { firebaseConfig };

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  READ = 'read',
  WRITE = 'write',
  LIST = 'list',
}

export interface FirestoreErrorInfo {
  code: string;
  operation: string;
  operationType: OperationType;
  path: string;
  error: string;
  authInfo?: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: Array<{
      providerId?: string | null;
      email?: string | null;
    }>;
  };
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operation: OperationType,
  path: string
): FirestoreErrorInfo {
  const err = error as { code?: string; message?: string };
  const currentUser = auth.currentUser;
  const info: FirestoreErrorInfo = {
    code: err?.code || 'unknown',
    operation,
    operationType: operation,
    path,
    error: err?.message || String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId ?? null,
          email: provider.email ?? null,
        })) || [],
    },
  };
  return info;
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirebaseConnection(): Promise<{ reachable: boolean; error?: string }> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return { reachable: false, error: 'Internet is disconnected (client is offline).' };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { reachable: true };
  } catch (err: unknown) {
    const code = String((err as { code?: string })?.code || '').toLowerCase();
    const errorMsg = err instanceof Error ? err.message : String(err);
    if (code === 'permission-denied' || errorMsg.toLowerCase().includes('permission')) {
      // Server responded with rule denial, confirming Firestore network reachability
      return { reachable: true };
    }
    if (errorMsg.toLowerCase().includes('client is offline') || code === 'unavailable') {
      return { reachable: false, error: 'Firestore server unreachable (client is offline).' };
    }
    return { reachable: false, error: errorMsg };
  }
}
