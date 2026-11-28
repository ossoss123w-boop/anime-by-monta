import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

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

export interface CloudFavoriteItem {
  slug: string;
  title: string;
  cover: string;
  type: string;
  updatedAtMs: number;
}

export interface CloudHistoryItem {
  slug: string;
  title: string;
  cover: string;
  episode: number;
  updatedAtMs: number;
}

export interface CloudSnapshotState {
  ready: boolean;
  user: {
    uid: string;
    displayName: string;
    photoURL: string;
    email: string;
  } | null;
  favorites: CloudFavoriteItem[];
  history: CloudHistoryItem[];
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const LIMITS = {
  UID_MAX: 128,
  DISPLAY_NAME_MAX: 120,
  SLUG_MAX: 200,
  TITLE_MAX: 300,
  COVER_MAX: 600,
  TYPE_MAX: 60,
  EPISODE_MIN: 1,
  EPISODE_MAX: 50000,
} as const;

function handleFirestoreError(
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
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

function clip(value: unknown, max: number, fallback = ''): string {
  const s = typeof value === 'string' ? value.trim() : '';
  const out = s || fallback;
  return out.slice(0, max);
}

function toSafeDocId(rawSlug: string): string {
  const normalized = (rawSlug || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '');
  const base = normalized || 'anime';
  return base.slice(0, LIMITS.UID_MAX);
}

function timestampToMs(ts: unknown): number {
  if (ts && typeof ts === 'object' && 'toMillis' in ts && typeof (ts as { toMillis: () => number }).toMillis === 'function') {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

const cloudState: CloudSnapshotState = {
  ready: false,
  user: null,
  favorites: [],
  history: [],
};

const listeners = new Set<(snapshot: CloudSnapshotState) => void>();
let unsubFavs: Unsubscribe | null = null;
let unsubHistory: Unsubscribe | null = null;
let profileEnsuredUid: string | null = null;

function notifyListeners(): void {
  const snapshot: CloudSnapshotState = {
    ready: cloudState.ready,
    user: cloudState.user ? { ...cloudState.user } : null,
    favorites: cloudState.favorites.map((x) => ({ ...x })),
    history: cloudState.history.map((x) => ({ ...x })),
  };
  listeners.forEach((cb) => cb(snapshot));
  window.dispatchEvent(new CustomEvent('bymonta:cloud-update', { detail: snapshot }));
}

function stopSubListeners(): void {
  unsubFavs?.();
  unsubFavs = null;
  unsubHistory?.();
  unsubHistory = null;
}

async function ensureUserProfile(user: User): Promise<void> {
  if (profileEnsuredUid === user.uid) return;
  const path = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const displayName = clip(user.displayName || user.email?.split('@')[0], LIMITS.DISPLAY_NAME_MAX, 'Usuario');
  const photoUrl = clip(user.photoURL, LIMITS.COVER_MAX, '');

  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        displayName,
        photoUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(userRef, {
        displayName,
        photoUrl,
        updatedAt: serverTimestamp(),
      });
    }
    profileEnsuredUid = user.uid;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function syncFavorite(item: {
  slug: string;
  title?: string;
  cover?: string;
  type?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !item?.slug) return;

  await ensureUserProfile(user);
  const docId = toSafeDocId(item.slug);
  const path = `users/${user.uid}/favorites/${docId}`;
  const favRef = doc(db, 'users', user.uid, 'favorites', docId);
  const cleanSlug = clip(item.slug, LIMITS.SLUG_MAX, docId);
  const cleanTitle = clip(item.title, LIMITS.TITLE_MAX, cleanSlug);
  const cleanCover = clip(item.cover, LIMITS.COVER_MAX, '');
  const cleanType = clip(item.type, LIMITS.TYPE_MAX, 'Anime');

  try {
    const existing = await getDoc(favRef);
    if (!existing.exists()) {
      await setDoc(favRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        slug: cleanSlug,
        title: cleanTitle,
        cover: cleanCover,
        type: cleanType,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(favRef, {
        title: cleanTitle,
        cover: cleanCover,
        type: cleanType,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function removeFavorite(slug: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !slug) return;
  await ensureUserProfile(user);
  const docId = toSafeDocId(slug);
  const path = `users/${user.uid}/favorites/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'favorites', docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function syncHistoryItem(item: {
  slug: string;
  title?: string;
  cover?: string;
  episode?: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !item?.slug) return;

  await ensureUserProfile(user);
  const docId = toSafeDocId(item.slug);
  const path = `users/${user.uid}/history/${docId}`;
  const histRef = doc(db, 'users', user.uid, 'history', docId);
  const cleanSlug = clip(item.slug, LIMITS.SLUG_MAX, docId);
  const cleanTitle = clip(item.title, LIMITS.TITLE_MAX, cleanSlug);
  const cleanCover = clip(item.cover, LIMITS.COVER_MAX, '');
  const cleanEp = Math.max(
    LIMITS.EPISODE_MIN,
    Math.min(LIMITS.EPISODE_MAX, Math.floor(Number(item.episode) || 1))
  );

  try {
    const existing = await getDoc(histRef);
    if (!existing.exists()) {
      await setDoc(histRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        slug: cleanSlug,
        title: cleanTitle,
        cover: cleanCover,
        episode: cleanEp,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(histRef, {
        title: cleanTitle,
        cover: cleanCover,
        episode: cleanEp,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function clearCloudHistory(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  await ensureUserProfile(user);
  const current = [...cloudState.history];
  await Promise.all(
    current.map(async (entry) => {
      const docId = toSafeDocId(entry.slug);
      const path = `users/${user.uid}/history/${docId}`;
      try {
        await deleteDoc(doc(db, 'users', user.uid, 'history', docId));
      } catch (error) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    })
  );
}

async function migrateLocalStorageToCloud(user: User): Promise<void> {
  try {
    const localFavs = JSON.parse(localStorage.getItem('bymonta_av1_favorites_v1') || '[]');
    const localHist = JSON.parse(localStorage.getItem('bymonta_av1_history_v1') || '[]');
    if (Array.isArray(localFavs)) {
      for (const f of localFavs.slice(0, 20)) {
        if (f?.slug) await syncFavorite(f);
      }
    }
    if (Array.isArray(localHist)) {
      for (const h of localHist.slice(0, 20)) {
        if (h?.slug) await syncHistoryItem(h);
      }
    }
  } catch (err) {
    console.warn('Local-to-cloud migration note:', err);
  }
}

function attachUserListeners(user: User): void {
  stopSubListeners();
  const favPath = `users/${user.uid}/favorites`;
  const histPath = `users/${user.uid}/history`;

  const favQ = query(collection(db, 'users', user.uid, 'favorites'), where('uid', '==', user.uid));
  unsubFavs = onSnapshot(
    favQ,
    (snap) => {
      const items: CloudFavoriteItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          slug: String(data.slug || d.id),
          title: String(data.title || d.id),
          cover: String(data.cover || ''),
          type: String(data.type || 'Anime'),
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      cloudState.favorites = items;
      notifyListeners();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, favPath);
    }
  );

  const histQ = query(collection(db, 'users', user.uid, 'history'), where('uid', '==', user.uid));
  unsubHistory = onSnapshot(
    histQ,
    (snap) => {
      const items: CloudHistoryItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          slug: String(data.slug || d.id),
          title: String(data.title || d.id),
          cover: String(data.cover || ''),
          episode: Number(data.episode) || 1,
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      items.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      cloudState.history = items;
      notifyListeners();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, histPath);
    }
  );
}

onAuthStateChanged(auth, async (user) => {
  stopSubListeners();
  if (!user) {
    profileEnsuredUid = null;
    cloudState.ready = true;
    cloudState.user = null;
    cloudState.favorites = [];
    cloudState.history = [];
    notifyListeners();
    return;
  }

  cloudState.ready = true;
  cloudState.user = {
    uid: user.uid,
    displayName: clip(user.displayName || user.email?.split('@')[0], LIMITS.DISPLAY_NAME_MAX, 'Usuario'),
    photoURL: clip(user.photoURL, LIMITS.COVER_MAX, ''),
    email: user.email || '',
  };
  notifyListeners();

  try {
    await ensureUserProfile(user);
    attachUserListeners(user);
    await migrateLocalStorageToCloud(user);
  } catch (err) {
    console.error('Firebase user initialization error:', err);
  }
});

async function signInWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  await signInWithPopup(auth, provider);
}

async function signOutUser(): Promise<void> {
  stopSubListeners();
  await signOut(auth);
}

const api = {
  getState: (): CloudSnapshotState => ({
    ready: cloudState.ready,
    user: cloudState.user ? { ...cloudState.user } : null,
    favorites: cloudState.favorites.map((x) => ({ ...x })),
    history: cloudState.history.map((x) => ({ ...x })),
  }),
  subscribe(cb: (snapshot: CloudSnapshotState) => void): () => void {
    listeners.add(cb);
    cb(api.getState());
    return () => listeners.delete(cb);
  },
  signInWithGoogle,
  signOutUser,
  syncFavorite,
  removeFavorite,
  syncHistoryItem,
  clearCloudHistory,
};

declare global {
  interface Window {
    BYMONTA_CLOUD?: typeof api;
  }
}

window.BYMONTA_CLOUD = api;
export default api;
