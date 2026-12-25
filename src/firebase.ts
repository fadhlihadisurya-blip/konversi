import { deleteApp, initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

export const db = initializeFirestore(
  app,
  { experimentalAutoDetectLongPolling: true },
  firebaseConfig.firestoreDatabaseId
);
export const auth = getAuth(app);

export const USERNAME_AUTH_DOMAIN = 'akun.skala-akademik.local';
export const SUPERADMIN_EMAIL = 'fadhlihadisurya@gmail.com';

export function isUsernameSyntheticEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  return email.toLowerCase().endsWith(`@${USERNAME_AUTH_DOMAIN}`);
}

export function extractUsernameFromEmail(email: string | null | undefined): string {
  if (!email) return '';
  if (isUsernameSyntheticEmail(email)) {
    return email.slice(0, email.indexOf('@')).toLowerCase();
  }
  return '';
}

export function resolveLoginIdentifierToEmail(identifier: string): {
  email: string;
  isEmailInput: boolean;
} {
  const trimmed = identifier.trim();
  if (trimmed.includes('@')) {
    return {
      email: trimmed.toLowerCase(),
      isEmailInput: true,
    };
  }
  const normalizedUsername = trimmed.toLowerCase();
  return {
    email: `${normalizedUsername}@${USERNAME_AUTH_DOMAIN}`,
    isEmailInput: false,
  };
}

export async function createSecondaryAuthAccount(
  email: string,
  password: string
): Promise<string> {
  const secondaryApp = initializeApp(
    firebaseConfig,
    `user-provisioner-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
  );
  const secondaryAuth = getAuth(secondaryApp);
  try {
    const credential = await createUserWithEmailAndPassword(
      secondaryAuth,
      email,
      password
    );
    return credential.user.uid;
  } finally {
    try {
      await signOut(secondaryAuth);
    } catch {
      // Ignore signOut cleanup error
    }
    try {
      await deleteApp(secondaryApp);
    } catch {
      // Ignore deleteApp cleanup error
    }
  }
}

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

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();
