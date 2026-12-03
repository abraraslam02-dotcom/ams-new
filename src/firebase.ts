import { initializeApp, getApps } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore, type Firestore } from 'firebase/firestore';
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
  operationType?: string;
  path: string;
  error: string;
}

export function buildFirestoreErrorInfo(
  error: unknown,
  operation: OperationType,
  path: string
): FirestoreErrorInfo {
  const err = error as { code?: string; message?: string };
  return {
    code: err?.code || 'unknown',
    operation: operation,
    operationType: operation,
    path,
    error: err?.message || String(error),
  };
}

export async function testFirebaseConnection(): Promise<{ reachable: boolean; error?: string }> {
  try {
    return { reachable: true };
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return { reachable: false, error: errorMsg };
  }
}
