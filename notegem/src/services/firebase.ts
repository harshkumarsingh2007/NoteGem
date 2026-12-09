import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { AuthUserSummary, NotebookSession } from '../types.ts';
import { sanitizeNotebookForFirestore } from '../utils/storage.ts';

const PROVISIONED_DB_ID =
  (firebaseConfig as { firestoreDatabaseId?: string }).firestoreDatabaseId ||
  'ai-studio-e16943b7-7611-4ec5-908c-6ae3aff8b3ef';

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, PROVISIONED_DB_ID);

const GMAIL_SCOPES = [
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
];

let cachedAccessToken: string | null = null;
let authReady = false;
let currentUser: User | null = null;
let connectionTested = false;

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: Array<{
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }>;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  if (connectionTested) return;
  connectionTested = true;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

function toSummary(user: User | null): AuthUserSummary | null {
  if (!user) return null;
  return {
    uid: user.uid,
    displayName: user.displayName || user.email || 'Google Scholar',
    email: user.email || '',
    photoURL: user.photoURL || undefined,
  };
}

export function initAuth(onChange: (user: AuthUserSummary | null, ready: boolean) => void): () => void {
  void testConnection();
  return onAuthStateChanged(auth, (user) => {
    currentUser = user;
    authReady = true;
    if (!user) {
      cachedAccessToken = null;
    }
    onChange(toSummary(user), true);
  });
}

export async function googleSignIn(requestGmailScopes = true): Promise<AuthUserSummary> {
  const provider = new GoogleAuthProvider();
  if (requestGmailScopes) {
    for (const scope of GMAIL_SCOPES) {
      provider.addScope(scope);
    }
  }
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  if (credential?.accessToken) {
    cachedAccessToken = credential.accessToken;
  }
  currentUser = result.user;
  authReady = true;
  const summary = toSummary(result.user);
  if (!summary) throw new Error('Google sign-in did not return a user profile.');
  return summary;
}

export async function getAccessToken(interactive = true): Promise<string | null> {
  if (cachedAccessToken) return cachedAccessToken;
  if (!interactive) return null;
  await googleSignIn(true);
  return cachedAccessToken;
}

export function clearAccessToken(): void {
  cachedAccessToken = null;
}

export async function logout(): Promise<void> {
  cachedAccessToken = null;
  await signOut(auth);
}

export async function syncNotebookToFirestore(session: NotebookSession): Promise<void> {
  if (!authReady || !currentUser) return;
  const userId = currentUser.uid;
  const notebookId = session.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128) || 'notebook_primary';
  const docPath = `users/${userId}/notebooks/${notebookId}`;
  const docRef = doc(db, 'users', userId, 'notebooks', notebookId);
  const payload = sanitizeNotebookForFirestore(userId, session);

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        title: payload.title,
        chatMode: payload.chatMode,
        modelId: payload.modelId,
        sourceCount: payload.sourceCount,
        studioCardCount: payload.studioCardCount,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, docPath);
  }
}

export interface CloudNotebookMeta {
  id: string;
  title: string;
  sourceCount: number;
  studioCardCount: number;
  chatMode: 'grounded' | 'general';
}

export async function listCloudNotebooks(): Promise<CloudNotebookMeta[]> {
  if (!authReady || !currentUser) return [];
  const userId = currentUser.uid;
  const colPath = `users/${userId}/notebooks`;
  try {
    const q = query(collection(db, 'users', userId, 'notebooks'), limit(20));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: typeof data.title === 'string' ? data.title : 'Research Notebook',
        sourceCount: typeof data.sourceCount === 'number' ? data.sourceCount : 0,
        studioCardCount: typeof data.studioCardCount === 'number' ? data.studioCardCount : 0,
        chatMode: data.chatMode === 'general' ? 'general' : 'grounded',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, colPath);
  }
}
