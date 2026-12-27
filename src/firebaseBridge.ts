import './services/providerGateway';
import { sanitizeHttpUrl } from './services/providerGateway';
import { initializeApp } from 'firebase/app';
import {
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import {
  generateVipCodeCandidate,
  getTodayKey,
  isOwnerEmail,
  normalizeVipCode,
  sha256CodeDigest,
} from './utils/membershipCore';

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

export interface CloudUserProfile {
  uid: string;
  username: string;
  usernameLower: string;
  displayName: string;
  photoUrl: string;
  bio: string;
  updatedAtMs?: number;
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
  positionSeconds: number;
  durationSeconds: number;
  updatedAtMs: number;
}

export interface CloudFriendRequest {
  id: string;
  fromUid: string;
  toUid: string;
  fromName: string;
  fromUsername: string;
  fromPhoto: string;
  toName: string;
  toUsername: string;
  toPhoto: string;
  participants: string[];
  status: 'pending' | 'accepted' | 'rejected';
  updatedAtMs: number;
}

export interface CloudPrivateChat {
  id: string;
  participants: string[];
  lastMessageText: string;
  lastSenderUid: string;
  updatedAtMs: number;
}

export interface CloudChatMessage {
  id: string;
  chatId: string;
  senderUid: string;
  senderName: string;
  text: string;
  inviteRoomId: string;
  inviteSlug: string;
  inviteTitle: string;
  inviteEp: number;
  createdAtMs: number;
}

export interface CloudWatchRoomState {
  roomId: string;
  hostUid: string;
  hostName: string;
  slug: string;
  title: string;
  episode: number;
  serverGroup: 'ES' | 'AR' | 'HD';
  serverIdx: number;
  serverLabel: string;
  serverUrl: string;
  playbackState: 'playing' | 'paused';
  positionSeconds: number;
  playbackUpdatedAtMs: number;
  updatedByUid: string;
  updatedByName: string;
  memberUids: string[];
  updatedAtMs: number;
}

export interface CloudRoomMessage {
  id: string;
  roomId: string;
  senderUid: string;
  senderName: string;
  text: string;
  createdAtMs: number;
}

export interface CloudEntitlementState {
  plan: 'free' | 'premium' | 'owner';
  codeHash: string;
  dailyDate: string;
  dailyCount: number;
  roomsCreatedToday: number;
  unlockedAtMs: number;
}

export interface CloudOwnerCodeNote {
  codeHash: string;
  code: string;
  label: string;
  maxUses: number;
  usedCount: number;
  active: boolean;
  updatedAtMs: number;
}

export interface CloudSnapshotState {
  ready: boolean;
  user: {
    uid: string;
    username: string;
    displayName: string;
    photoURL: string;
    bio: string;
    email: string;
    emailVerified: boolean;
  } | null;
  unverifiedUser: {
    uid: string;
    displayName: string;
    email: string;
  } | null;
  favorites: CloudFavoriteItem[];
  history: CloudHistoryItem[];
  friendRequests: CloudFriendRequest[];
  chats: CloudPrivateChat[];
  entitlement: CloudEntitlementState | null;
  ownerCodes: CloudOwnerCodeNote[];
}

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const LIMITS = {
  UID_MAX: 128,
  USERNAME_MAX: 32,
  DISPLAY_NAME_MAX: 120,
  BIO_MAX: 240,
  SLUG_MAX: 200,
  TITLE_MAX: 300,
  COVER_MAX: 600,
  TYPE_MAX: 60,
  URL_MAX: 2000,
  CHAT_TEXT_MAX: 1000,
  ROOM_TEXT_MAX: 800,
  EPISODE_MIN: 1,
  EPISODE_MAX: 50000,
  SECONDS_MAX: 86400,
} as const;

const PENDING_USERNAME_KEY = 'bymonta_pending_username_v1';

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

function clampInt(value: unknown, min: number, max: number, fallback = min): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeUsername(raw: unknown, fallbackUid = ''): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9_.\-]/g, '')
    .slice(0, LIMITS.USERNAME_MAX);
  if (cleaned.length >= 2) return cleaned;
  const suffix = (fallbackUid || 'user').replace(/[^a-zA-Z0-9]/g, '').slice(0, 6) || '10';
  return `u_${suffix}`.slice(0, LIMITS.USERNAME_MAX);
}

function toSafeDocId(rawId: string, fallback = 'item'): string {
  const normalized = (rawId || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '');
  return (normalized || fallback).slice(0, LIMITS.UID_MAX);
}

function sortedPairId(uidA: string, uidB: string): string {
  const a = toSafeDocId(uidA, 'u1').slice(0, 58);
  const b = toSafeDocId(uidB, 'u2').slice(0, 58);
  return [a, b].sort().join('__').slice(0, LIMITS.UID_MAX);
}

function timestampToMs(ts: unknown): number {
  if (
    ts &&
    typeof ts === 'object' &&
    'toMillis' in ts &&
    typeof (ts as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (ts as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function safeImageUrl(raw: unknown): string {
  const clean = sanitizeHttpUrl(raw, false);
  return clean ? clean.slice(0, LIMITS.COVER_MAX) : '';
}

function isVerifiedUser(user: User | null): user is User {
  return Boolean(user && user.emailVerified);
}

const cloudState: CloudSnapshotState = {
  ready: false,
  user: null,
  unverifiedUser: null,
  favorites: [],
  history: [],
  friendRequests: [],
  chats: [],
  entitlement: null,
  ownerCodes: [],
};

const listeners = new Set<(snapshot: CloudSnapshotState) => void>();
let unsubFavs: Unsubscribe | null = null;
let unsubHistory: Unsubscribe | null = null;
let unsubRequests: Unsubscribe | null = null;
let unsubChats: Unsubscribe | null = null;
let unsubProfile: Unsubscribe | null = null;
let unsubEntitlement: Unsubscribe | null = null;
let unsubOwnerCodes: Unsubscribe | null = null;
let profileEnsuredUid: string | null = null;

function notifyListeners(): void {
  const snapshot: CloudSnapshotState = {
    ready: cloudState.ready,
    user: cloudState.user ? { ...cloudState.user } : null,
    unverifiedUser: cloudState.unverifiedUser ? { ...cloudState.unverifiedUser } : null,
    favorites: cloudState.favorites.map((x) => ({ ...x })),
    history: cloudState.history.map((x) => ({ ...x })),
    friendRequests: cloudState.friendRequests.map((x) => ({ ...x, participants: [...x.participants] })),
    chats: cloudState.chats.map((x) => ({ ...x, participants: [...x.participants] })),
    entitlement: cloudState.entitlement ? { ...cloudState.entitlement } : null,
    ownerCodes: cloudState.ownerCodes.map((x) => ({ ...x })),
  };
  listeners.forEach((cb) => cb(snapshot));
  window.dispatchEvent(new CustomEvent('bymonta:cloud-update', { detail: snapshot }));
}

function stopSubListeners(): void {
  unsubFavs?.();
  unsubFavs = null;
  unsubHistory?.();
  unsubHistory = null;
  unsubRequests?.();
  unsubRequests = null;
  unsubChats?.();
  unsubChats = null;
  unsubProfile?.();
  unsubProfile = null;
  unsubEntitlement?.();
  unsubEntitlement = null;
  unsubOwnerCodes?.();
  unsubOwnerCodes = null;
}

function getPendingUsername(): string {
  try {
    return localStorage.getItem(PENDING_USERNAME_KEY) || '';
  } catch {
    return '';
  }
}

function clearPendingUsername(): void {
  try {
    localStorage.removeItem(PENDING_USERNAME_KEY);
  } catch {
    // ignore
  }
}

async function ensureFreshVerifiedToken(user: User, force = false): Promise<void> {
  if (!user.emailVerified) return;
  try {
    const tokenRes = await user.getIdTokenResult(force);
    if (tokenRes?.claims?.email_verified !== true) {
      await user.getIdToken(true);
    }
  } catch {
    await user.getIdToken(true).catch(() => '');
  }
}

async function ensureUserProfile(user: User, retried = false): Promise<void> {
  if (!isVerifiedUser(user)) return;
  if (profileEnsuredUid === user.uid) return;

  await ensureFreshVerifiedToken(user, retried);

  const userPath = `users/${user.uid}`;
  const pubPath = `publicProfiles/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const pubRef = doc(db, 'publicProfiles', user.uid);

  const pendingUser = getPendingUsername();
  const fallbackName = clip(
    user.displayName || pendingUser || user.email?.split('@')[0],
    LIMITS.DISPLAY_NAME_MAX,
    'Usuario'
  );
  const fallbackUsername = normalizeUsername(
    pendingUser || user.displayName || user.email?.split('@')[0],
    user.uid
  );
  const fallbackPhoto = safeImageUrl(user.photoURL);

  try {
    const snap = await getDoc(userRef);
    let finalProfile: {
      uid: string;
      username: string;
      usernameLower: string;
      displayName: string;
      photoUrl: string;
      bio: string;
    };

    if (!snap.exists()) {
      finalProfile = {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        username: fallbackUsername,
        usernameLower: fallbackUsername.toLowerCase(),
        displayName: fallbackName,
        photoUrl: fallbackPhoto,
        bio: '',
      };
      await setDoc(userRef, {
        ...finalProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data() || {};
      const resolvedUsername = normalizeUsername(
        existing.username || fallbackUsername,
        user.uid
      );
      finalProfile = {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        username: resolvedUsername,
        usernameLower: resolvedUsername.toLowerCase(),
        displayName: clip(existing.displayName, LIMITS.DISPLAY_NAME_MAX, fallbackName),
        photoUrl: safeImageUrl(existing.photoUrl ?? existing.photoURL ?? fallbackPhoto),
        bio: clip(existing.bio, LIMITS.BIO_MAX, ''),
      };
      const needsSchemaUpgrade =
        !existing.username ||
        !existing.usernameLower ||
        typeof existing.bio !== 'string' ||
        'email' in existing ||
        'photoURL' in existing ||
        !existing.createdAt;
      if (needsSchemaUpgrade) {
        await setDoc(userRef, {
          ...finalProfile,
          createdAt: existing.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    clearPendingUsername();

    // Sincronizar perfil público para búsqueda y amigos
    try {
      const pubSnap = await getDoc(pubRef);
      if (!pubSnap.exists()) {
        await setDoc(pubRef, {
          ...finalProfile,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const pubData = pubSnap.data() || {};
        if (
          pubData.username !== finalProfile.username ||
          pubData.usernameLower !== finalProfile.usernameLower ||
          pubData.displayName !== finalProfile.displayName ||
          pubData.photoUrl !== finalProfile.photoUrl ||
          pubData.bio !== finalProfile.bio ||
          !pubData.createdAt
        ) {
          await setDoc(pubRef, {
            ...finalProfile,
            createdAt: pubData.createdAt || serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (pubErr) {
      handleFirestoreError(pubErr, OperationType.WRITE, pubPath);
    }

    if (cloudState.user && cloudState.user.uid === user.uid) {
      cloudState.user = {
        ...cloudState.user,
        username: finalProfile.username,
        displayName: finalProfile.displayName,
        photoURL: finalProfile.photoUrl,
        bio: finalProfile.bio,
      };
      notifyListeners();
    }
    profileEnsuredUid = user.uid;
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (!retried && msg.toLowerCase().includes('permission')) {
      return ensureUserProfile(user, true);
    }
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

async function updateMyProfile(input: {
  username: string;
  displayName: string;
  photoUrl?: string;
  bio?: string;
}): Promise<CloudUserProfile> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) {
    throw new Error('Debes iniciar sesión y verificar tu correo para editar tu perfil.');
  }
  await ensureUserProfile(user);

  const cleanUsername = normalizeUsername(input.username, user.uid);
  const cleanDisplay = clip(input.displayName, LIMITS.DISPLAY_NAME_MAX, cleanUsername);
  const cleanPhoto = safeImageUrl(input.photoUrl ?? cloudState.user?.photoURL ?? '');
  const cleanBio = clip(input.bio, LIMITS.BIO_MAX, '');

  const userRef = doc(db, 'users', user.uid);
  const pubRef = doc(db, 'publicProfiles', user.uid);

  const patch = {
    username: cleanUsername,
    usernameLower: cleanUsername.toLowerCase(),
    displayName: cleanDisplay,
    photoUrl: cleanPhoto,
    bio: cleanBio,
    updatedAt: serverTimestamp(),
  };

  try {
    await updateDoc(userRef, patch);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${user.uid}`);
  }

  try {
    const pubSnap = await getDoc(pubRef);
    if (!pubSnap.exists()) {
      await setDoc(pubRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        ...patch,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(pubRef, patch);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `publicProfiles/${user.uid}`);
  }

  try {
    await updateProfile(user, { displayName: cleanDisplay });
  } catch {
    // non-fatal
  }

  if (cloudState.user) {
    cloudState.user = {
      ...cloudState.user,
      username: cleanUsername,
      displayName: cleanDisplay,
      photoURL: cleanPhoto,
      bio: cleanBio,
    };
    notifyListeners();
  }

  return {
    uid: user.uid,
    username: cleanUsername,
    usernameLower: cleanUsername.toLowerCase(),
    displayName: cleanDisplay,
    photoUrl: cleanPhoto,
    bio: cleanBio,
    updatedAtMs: Date.now(),
  };
}

async function syncFavorite(item: {
  slug: string;
  title?: string;
  cover?: string;
  type?: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !item?.slug) return;

  await ensureUserProfile(user);
  const docId = toSafeDocId(item.slug, 'anime');
  const path = `users/${user.uid}/favorites/${docId}`;
  const favRef = doc(db, 'users', user.uid, 'favorites', docId);
  const cleanSlug = clip(item.slug, LIMITS.SLUG_MAX, docId);
  const cleanTitle = clip(item.title, LIMITS.TITLE_MAX, cleanSlug);
  const cleanCover = safeImageUrl(item.cover) || clip(item.cover, LIMITS.COVER_MAX, '');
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
  if (!isVerifiedUser(user) || !slug) return;
  await ensureUserProfile(user);
  const docId = toSafeDocId(slug, 'anime');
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
  positionSeconds?: number;
  durationSeconds?: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !item?.slug) return;

  await ensureUserProfile(user);
  const docId = toSafeDocId(item.slug, 'anime');
  const path = `users/${user.uid}/history/${docId}`;
  const histRef = doc(db, 'users', user.uid, 'history', docId);
  const cleanSlug = clip(item.slug, LIMITS.SLUG_MAX, docId);
  const cleanTitle = clip(item.title, LIMITS.TITLE_MAX, cleanSlug);
  const cleanCover = safeImageUrl(item.cover) || clip(item.cover, LIMITS.COVER_MAX, '');
  const cleanEp = clampInt(item.episode, LIMITS.EPISODE_MIN, LIMITS.EPISODE_MAX, 1);
  const cleanPos = clampInt(item.positionSeconds, 0, LIMITS.SECONDS_MAX, 0);
  const cleanDur = clampInt(item.durationSeconds, 0, LIMITS.SECONDS_MAX, 0);

  try {
    const existing = await getDoc(histRef);
    if (!existing.exists()) {
      await setDoc(histRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        slug: cleanSlug,
        title: cleanTitle,
        cover: cleanCover,
        episode: cleanEp,
        positionSeconds: cleanPos,
        durationSeconds: cleanDur,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(histRef, {
        title: cleanTitle,
        cover: cleanCover,
        episode: cleanEp,
        positionSeconds: cleanPos,
        durationSeconds: cleanDur,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function removeHistoryItem(slug: string): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !slug) return;
  await ensureUserProfile(user);
  const docId = toSafeDocId(slug, 'anime');
  const path = `users/${user.uid}/history/${docId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'history', docId));
    cloudState.history = cloudState.history.filter(
      (item) => item.slug !== slug && toSafeDocId(item.slug, 'anime') !== docId
    );
    notifyListeners();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function clearAllHistory(): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) return;
  await ensureUserProfile(user);
  const path = `users/${user.uid}/history`;
  try {
    const snap = await getDocs(
      query(collection(db, 'users', user.uid, 'history'), where('uid', '==', user.uid))
    );
    if (!snap.empty) {
      const docs = snap.docs;
      for (let i = 0; i < docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of docs.slice(i, i + 400)) {
          batch.delete(d.ref);
        }
        await batch.commit();
      }
    }
    cloudState.history = [];
    notifyListeners();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function syncEntitlement(input: {
  plan: 'free' | 'premium' | 'owner';
  codeHash?: string;
  dailyDate: string;
  dailyCount: number;
  roomsCreatedToday: number;
  unlockedAtMs?: number;
}): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) return;
  await ensureUserProfile(user);

  const path = `users/${user.uid}/entitlement/current`;
  const entRef = doc(db, 'users', user.uid, 'entitlement', 'current');
  const cleanPlan = input.plan === 'owner' || input.plan === 'premium' ? input.plan : 'free';
  const cleanCodeHash = clip(input.codeHash, 64, '');
  const cleanDate = /^\d{4}-\d{2}-\d{2}$/.test(String(input.dailyDate || ''))
    ? String(input.dailyDate)
    : new Date().toISOString().slice(0, 10);
  const cleanCount = clampInt(input.dailyCount, 0, 500, 0);
  const cleanRooms = clampInt(input.roomsCreatedToday, 0, 200, 0);
  const cleanUnlocked = Math.max(0, Math.floor(Number(input.unlockedAtMs) || 0));

  try {
    const existing = await getDoc(entRef);
    if (!existing.exists()) {
      await setDoc(entRef, {
        uid: user.uid.slice(0, LIMITS.UID_MAX),
        plan: cleanPlan,
        codeHash: cleanCodeHash,
        dailyDate: cleanDate,
        dailyCount: cleanCount,
        roomsCreatedToday: cleanRooms,
        unlockedAtMs: cleanUnlocked,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(entRef, {
        plan: cleanPlan,
        codeHash: cleanCodeHash,
        dailyDate: cleanDate,
        dailyCount: cleanCount,
        roomsCreatedToday: cleanRooms,
        unlockedAtMs: cleanUnlocked,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function createVipCode(input: {
  label?: string;
  maxUses?: number;
  customCode?: string;
} = {}): Promise<{ code: string; codeHash: string; label: string; maxUses: number }> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) {
    throw new Error('Inicia sesión y verifica tu correo para generar códigos VIP.');
  }
  await ensureUserProfile(user);

  const rawCode = normalizeVipCode(input.customCode || '') || generateVipCodeCandidate('MONTA');
  const code = clip(rawCode.replace(/[^A-Z0-9_-]/g, ''), 64, generateVipCodeCandidate('MONTA'));
  if (code.length < 4) {
    throw new Error('El código debe tener al menos 4 caracteres.');
  }
  const codeHash = await sha256CodeDigest(code);
  const label = clip(input.label, 100, 'Pase VIP');
  const maxUses = clampInt(input.maxUses, 1, 5000, 1);

  const vipPath = `vipCodes/${codeHash}`;
  const notePath = `users/${user.uid}/ownerCodes/${codeHash}`;

  try {
    await setDoc(doc(db, 'vipCodes', codeHash), {
      codeHash,
      plan: 'premium',
      active: true,
      maxUses,
      usedCount: 0,
      createdByUid: user.uid.slice(0, LIMITS.UID_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, vipPath);
  }

  try {
    await setDoc(doc(db, 'users', user.uid, 'ownerCodes', codeHash), {
      codeHash,
      code,
      label,
      maxUses,
      usedCount: 0,
      active: true,
      createdByUid: user.uid.slice(0, LIMITS.UID_MAX),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, notePath);
  }

  return { code, codeHash, label, maxUses };
}

async function toggleVipCodeActive(codeHash: string, active: boolean): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !/^[a-f0-9]{64}$/.test(String(codeHash || ''))) return;
  await ensureUserProfile(user);
  const vipPath = `vipCodes/${codeHash}`;
  const notePath = `users/${user.uid}/ownerCodes/${codeHash}`;

  try {
    await updateDoc(doc(db, 'vipCodes', codeHash), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, vipPath);
  }

  try {
    await updateDoc(doc(db, 'users', user.uid, 'ownerCodes', codeHash), {
      active: Boolean(active),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, notePath);
  }
}

async function redeemDynamicVipCode(rawCode: string): Promise<{
  valid: boolean;
  tier: 'free' | 'premium' | 'owner';
  label: string;
  codeHash?: string;
  reason?: string;
}> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) {
    return { valid: false, tier: 'free', label: '', reason: 'requires_auth' };
  }
  const cleaned = normalizeVipCode(rawCode);
  if (!cleaned) {
    return { valid: false, tier: 'free', label: '', reason: 'empty' };
  }
  await ensureUserProfile(user);

  const codeHash = await sha256CodeDigest(cleaned);
  const vipPath = `vipCodes/${codeHash}`;
  const vipRef = doc(db, 'vipCodes', codeHash);

  let snap;
  try {
    snap = await getDoc(vipRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, vipPath);
  }

  if (!snap || !snap.exists()) {
    return { valid: false, tier: 'free', label: '', reason: 'not_found' };
  }

  const data = snap.data() || {};
  const active = data.active === true;
  const maxUses = Math.max(1, Number(data.maxUses) || 1);
  const usedCount = Math.max(0, Number(data.usedCount) || 0);

  if (!active || usedCount >= maxUses) {
    return { valid: false, tier: 'free', label: '', reason: 'expired' };
  }

  try {
    await updateDoc(vipRef, {
      usedCount: usedCount + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, vipPath);
  }

  const unlockedAtMs = Date.now();
  await syncEntitlement({
    plan: 'premium',
    codeHash,
    dailyDate: getTodayKey(),
    dailyCount: 0,
    roomsCreatedToday: 0,
    unlockedAtMs,
  });

  return {
    valid: true,
    tier: 'premium',
    label: 'Mega Fan VIP',
    codeHash,
  };
}

async function searchUsersByUsername(rawQuery: string): Promise<CloudUserProfile[]> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) {
    throw new Error('Inicia sesión para buscar perfiles de usuarios.');
  }
  await ensureUserProfile(user);

  const rawTrim = String(rawQuery || '').trim().toLowerCase();
  const qStr = rawTrim
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.\-]/g, '');

  const path = 'publicProfiles';
  const mapDoc = (d: { id: string; data: () => Record<string, unknown> }): CloudUserProfile => {
    const data = d.data();
    return {
      uid: String(data.uid || d.id),
      username: String(data.username || 'usuario'),
      usernameLower: String(data.usernameLower || ''),
      displayName: String(data.displayName || data.username || 'Usuario'),
      photoUrl: String(data.photoUrl || ''),
      bio: String(data.bio || ''),
      updatedAtMs: timestampToMs(data.updatedAt),
    };
  };

  try {
    const colRef = collection(db, 'publicProfiles');
    const qRef = qStr
      ? query(
          colRef,
          where('usernameLower', '>=', qStr),
          where('usernameLower', '<=', `${qStr}\uf8ff`),
          limit(20)
        )
      : query(colRef, limit(20));

    let list = (await getDocs(qRef)).docs.map(mapDoc).filter((p) => p.uid !== user.uid);

    if (qStr && list.length === 0) {
      const broadSnap = await getDocs(query(colRef, limit(20)));
      list = broadSnap.docs
        .map(mapDoc)
        .filter(
          (p) =>
            p.uid !== user.uid &&
            (p.usernameLower.includes(qStr) || p.displayName.toLowerCase().includes(rawTrim))
        );
    }

    return list;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function sendFriendRequest(target: CloudUserProfile): Promise<'sent' | 'pending' | 'accepted'> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !target?.uid || target.uid === user.uid) {
    throw new Error('Perfil de destino no válido.');
  }
  await ensureUserProfile(user);

  const myProfile = cloudState.user;
  if (!myProfile) throw new Error('Perfil actual no disponible.');

  const requestId = sortedPairId(user.uid, target.uid);
  const path = `friendRequests/${requestId}`;
  const reqRef = doc(db, 'friendRequests', requestId);

  const existingLocal = cloudState.friendRequests.find((r) => r.id === requestId);
  if (existingLocal?.status === 'accepted') return 'accepted';
  if (existingLocal?.status === 'pending') return 'pending';

  const fromName = clip(myProfile.displayName, LIMITS.DISPLAY_NAME_MAX, myProfile.username);
  const fromUsername = normalizeUsername(myProfile.username, user.uid);
  const fromPhoto = safeImageUrl(myProfile.photoURL);
  const toName = clip(target.displayName, LIMITS.DISPLAY_NAME_MAX, target.username);
  const toUsername = normalizeUsername(target.username, target.uid);
  const toPhoto = safeImageUrl(target.photoUrl);

  try {
    if (existingLocal?.status === 'rejected') {
      await updateDoc(reqRef, {
        fromUid: user.uid,
        toUid: target.uid,
        fromName,
        fromUsername,
        fromPhoto,
        toName,
        toUsername,
        toPhoto,
        status: 'pending',
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(reqRef, {
        id: requestId,
        fromUid: user.uid,
        toUid: target.uid,
        fromName,
        fromUsername,
        fromPhoto,
        toName,
        toUsername,
        toPhoto,
        participants: [user.uid, target.uid].sort(),
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return 'sent';
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function respondFriendRequest(
  requestId: string,
  decision: 'accepted' | 'rejected'
): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !requestId) return;
  const safeId = toSafeDocId(requestId);
  const path = `friendRequests/${safeId}`;
  try {
    await updateDoc(doc(db, 'friendRequests', safeId), {
      status: decision,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function removeFriendOrCancelRequest(requestId: string): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !requestId) return;
  const safeId = toSafeDocId(requestId);
  const path = `friendRequests/${safeId}`;
  try {
    await deleteDoc(doc(db, 'friendRequests', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function ensureFriendChatDoc(friendUid: string): Promise<string> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user)) {
    throw new Error('Debes iniciar sesión para chatear.');
  }
  const chatId = sortedPairId(user.uid, friendUid);
  const existing = cloudState.chats.find((c) => c.id === chatId);
  if (existing) return chatId;

  const chatRef = doc(db, 'chats', chatId);
  const path = `chats/${chatId}`;
  try {
    const existingSnap = await getDoc(chatRef).catch(() => null);
    if (existingSnap && existingSnap.exists()) {
      return chatId;
    }
    await setDoc(chatRef, {
      id: chatId,
      participants: [user.uid, friendUid].sort(),
      lastMessageText: '',
      lastSenderUid: user.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return chatId;
  } catch (error) {
    const found = cloudState.chats.find((c) => c.id === chatId);
    if (found) return chatId;
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function sendPrivateMessage(
  friendUid: string,
  rawText: string,
  invite?: { roomId: string; slug: string; title: string; ep: number }
): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !friendUid) return;
  await ensureUserProfile(user);

  const text = clip(rawText, LIMITS.CHAT_TEXT_MAX, '');
  if (!text) return;

  const chatId = await ensureFriendChatDoc(friendUid);
  const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const msgRef = doc(db, 'chats', chatId, 'messages', msgId);
  const msgPath = `chats/${chatId}/messages/${msgId}`;
  const senderName = clip(
    cloudState.user?.displayName || cloudState.user?.username,
    LIMITS.DISPLAY_NAME_MAX,
    'Usuario'
  );

  try {
    await setDoc(msgRef, {
      id: msgId,
      chatId,
      senderUid: user.uid,
      senderName,
      text,
      inviteRoomId: clip(invite?.roomId, LIMITS.UID_MAX, ''),
      inviteSlug: clip(invite?.slug, LIMITS.SLUG_MAX, ''),
      inviteTitle: clip(invite?.title, LIMITS.TITLE_MAX, ''),
      inviteEp: invite?.roomId ? clampInt(invite.ep, 1, LIMITS.EPISODE_MAX, 1) : 0,
      createdAt: serverTimestamp(),
    });
    await updateDoc(doc(db, 'chats', chatId), {
      lastMessageText: text.slice(0, 600),
      lastSenderUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, msgPath);
  }
}

function subscribeChatMessages(
  friendUid: string,
  onMessages: (msgs: CloudChatMessage[]) => void
): () => void {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !friendUid) {
    onMessages([]);
    return () => {};
  }

  let unsub: Unsubscribe | null = null;
  let cancelled = false;
  const chatId = sortedPairId(user.uid, friendUid);
  const msgPath = `chats/${chatId}/messages`;

  void ensureFriendChatDoc(friendUid)
    .then(() => {
      if (cancelled) return;
      const qRef = query(
        collection(db, 'chats', chatId, 'messages'),
        where('chatId', '==', chatId)
      );
      unsub = onSnapshot(
        qRef,
        (snap) => {
          const list: CloudChatMessage[] = snap.docs.map((d) => {
            const data = d.data();
            return {
              id: String(data.id || d.id),
              chatId: String(data.chatId || chatId),
              senderUid: String(data.senderUid || ''),
              senderName: String(data.senderName || 'Usuario'),
              text: String(data.text || ''),
              inviteRoomId: String(data.inviteRoomId || ''),
              inviteSlug: String(data.inviteSlug || ''),
              inviteTitle: String(data.inviteTitle || ''),
              inviteEp: Number(data.inviteEp) || 0,
              createdAtMs: timestampToMs(data.createdAt),
            };
          });
          list.sort((a, b) => a.createdAtMs - b.createdAtMs);
          onMessages(list);
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, msgPath);
        }
      );
    })
    .catch((err) => {
      console.error('Chat subscription failed:', err);
      onMessages([]);
    });

  return () => {
    cancelled = true;
    unsub?.();
  };
}

async function createOrJoinWatchRoom(
  rawRoomId: string,
  initial: {
    slug?: string;
    title?: string;
    episode?: number;
    serverGroup?: 'ES' | 'AR' | 'HD';
    serverIdx?: number;
    serverLabel?: string;
    serverUrl?: string;
    positionSeconds?: number;
    playbackState?: 'playing' | 'paused';
  } = {}
): Promise<CloudWatchRoomState | null> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !rawRoomId) return null;
  await ensureUserProfile(user);

  const roomId = toSafeDocId(rawRoomId, 'room');
  const roomRef = doc(db, 'watchRooms', roomId);
  const path = `watchRooms/${roomId}`;
  const myName = clip(
    cloudState.user?.displayName || cloudState.user?.username,
    LIMITS.DISPLAY_NAME_MAX,
    'Usuario'
  );

  try {
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      const payload = {
        roomId,
        hostUid: user.uid,
        hostName: myName,
        slug: clip(initial.slug, LIMITS.SLUG_MAX, ''),
        title: clip(initial.title, LIMITS.TITLE_MAX, ''),
        episode: clampInt(initial.episode, 1, LIMITS.EPISODE_MAX, 1),
        serverGroup:
          initial.serverGroup === 'AR' || initial.serverGroup === 'HD'
            ? initial.serverGroup
            : ('ES' as const),
        serverIdx: clampInt(initial.serverIdx, -1, 200, 0),
        serverLabel: clip(initial.serverLabel, 160, ''),
        serverUrl: sanitizeHttpUrl(initial.serverUrl, false).slice(0, LIMITS.URL_MAX),
        playbackState: initial.playbackState === 'paused' ? ('paused' as const) : ('playing' as const),
        positionSeconds: clampInt(initial.positionSeconds, 0, LIMITS.SECONDS_MAX, 0),
        playbackUpdatedAtMs: Date.now(),
        updatedByUid: user.uid,
        updatedByName: myName,
        memberUids: [user.uid],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(roomRef, payload);
      return { ...payload, updatedAtMs: Date.now() };
    }

    const data = snap.data();
    const members: string[] = Array.isArray(data.memberUids) ? data.memberUids.map(String) : [];
    if (!members.includes(user.uid)) {
      const nextMembers = [...members, user.uid].slice(0, 12);
      await updateDoc(roomRef, {
        memberUids: nextMembers,
        updatedByUid: user.uid,
        updatedByName: myName,
        updatedAt: serverTimestamp(),
      });
    }
    return {
      roomId: String(data.roomId || roomId),
      hostUid: String(data.hostUid || ''),
      hostName: String(data.hostName || 'Host'),
      slug: String(data.slug || ''),
      title: String(data.title || ''),
      episode: Number(data.episode) || 1,
      serverGroup:
        data.serverGroup === 'AR' || data.serverGroup === 'HD' ? data.serverGroup : 'ES',
      serverIdx: typeof data.serverIdx === 'number' ? data.serverIdx : 0,
      serverLabel: String(data.serverLabel || ''),
      serverUrl: String(data.serverUrl || ''),
      playbackState: data.playbackState === 'paused' ? 'paused' : 'playing',
      positionSeconds: Number(data.positionSeconds) || 0,
      playbackUpdatedAtMs: Number(data.playbackUpdatedAtMs) || Date.now(),
      updatedByUid: String(data.updatedByUid || ''),
      updatedByName: String(data.updatedByName || ''),
      memberUids: members.includes(user.uid) ? members : [...members, user.uid],
      updatedAtMs: timestampToMs(data.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

async function syncWatchRoomState(
  rawRoomId: string,
  patch: Partial<{
    slug: string;
    title: string;
    episode: number;
    serverGroup: 'ES' | 'AR' | 'HD';
    serverIdx: number;
    serverLabel: string;
    serverUrl: string;
    playbackState: 'playing' | 'paused';
    positionSeconds: number;
    playbackUpdatedAtMs: number;
  }>
): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !rawRoomId) return;
  const roomId = toSafeDocId(rawRoomId, 'room');
  const roomRef = doc(db, 'watchRooms', roomId);
  const path = `watchRooms/${roomId}`;
  const myName = clip(
    cloudState.user?.displayName || cloudState.user?.username,
    LIMITS.DISPLAY_NAME_MAX,
    'Usuario'
  );

  const out: Record<string, unknown> = {
    updatedByUid: user.uid,
    updatedByName: myName,
    updatedAt: serverTimestamp(),
  };

  if (patch.slug !== undefined) out.slug = clip(patch.slug, LIMITS.SLUG_MAX, '');
  if (patch.title !== undefined) out.title = clip(patch.title, LIMITS.TITLE_MAX, '');
  if (patch.episode !== undefined) {
    out.episode = clampInt(patch.episode, 1, LIMITS.EPISODE_MAX, 1);
  }
  if (patch.serverGroup !== undefined) {
    out.serverGroup =
      patch.serverGroup === 'AR' || patch.serverGroup === 'HD' ? patch.serverGroup : 'ES';
  }
  if (patch.serverIdx !== undefined) {
    out.serverIdx = clampInt(patch.serverIdx, -1, 200, 0);
  }
  if (patch.serverLabel !== undefined) out.serverLabel = clip(patch.serverLabel, 160, '');
  if (patch.serverUrl !== undefined) {
    out.serverUrl = sanitizeHttpUrl(patch.serverUrl, false).slice(0, LIMITS.URL_MAX);
  }
  if (patch.playbackState !== undefined) {
    out.playbackState = patch.playbackState === 'paused' ? 'paused' : 'playing';
  }
  if (patch.positionSeconds !== undefined) {
    out.positionSeconds = clampInt(patch.positionSeconds, 0, LIMITS.SECONDS_MAX, 0);
  }
  if (patch.playbackUpdatedAtMs !== undefined) {
    out.playbackUpdatedAtMs = Math.max(0, Math.floor(Number(patch.playbackUpdatedAtMs) || Date.now()));
  }

  try {
    await updateDoc(roomRef, out);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function sendWatchRoomMessage(rawRoomId: string, rawText: string): Promise<void> {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !rawRoomId) return;
  const text = clip(rawText, LIMITS.ROOM_TEXT_MAX, '');
  if (!text) return;

  const roomId = toSafeDocId(rawRoomId, 'room');
  const msgId = `rmsg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const path = `watchRooms/${roomId}/messages/${msgId}`;
  const senderName = clip(
    cloudState.user?.displayName || cloudState.user?.username,
    LIMITS.DISPLAY_NAME_MAX,
    'Usuario'
  );

  try {
    await setDoc(doc(db, 'watchRooms', roomId, 'messages', msgId), {
      id: msgId,
      roomId,
      senderUid: user.uid,
      senderName,
      text,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

function subscribeWatchRoom(
  rawRoomId: string,
  onRoomUpdate: (room: CloudWatchRoomState | null) => void,
  onMessages: (msgs: CloudRoomMessage[]) => void
): () => void {
  const user = auth.currentUser;
  if (!isVerifiedUser(user) || !rawRoomId) {
    return () => {};
  }
  const roomId = toSafeDocId(rawRoomId, 'room');
  const roomRef = doc(db, 'watchRooms', roomId);

  const unsubRoom = onSnapshot(
    roomRef,
    (snap) => {
      if (!snap.exists()) {
        onRoomUpdate(null);
        return;
      }
      const data = snap.data();
      onRoomUpdate({
        roomId: String(data.roomId || roomId),
        hostUid: String(data.hostUid || ''),
        hostName: String(data.hostName || 'Host'),
        slug: String(data.slug || ''),
        title: String(data.title || ''),
        episode: Number(data.episode) || 1,
        serverGroup:
          data.serverGroup === 'AR' || data.serverGroup === 'HD' ? data.serverGroup : 'ES',
        serverIdx: typeof data.serverIdx === 'number' ? data.serverIdx : 0,
        serverLabel: String(data.serverLabel || ''),
        serverUrl: String(data.serverUrl || ''),
        playbackState: data.playbackState === 'paused' ? 'paused' : 'playing',
        positionSeconds: Number(data.positionSeconds) || 0,
        playbackUpdatedAtMs: Number(data.playbackUpdatedAtMs) || Date.now(),
        updatedByUid: String(data.updatedByUid || ''),
        updatedByName: String(data.updatedByName || ''),
        memberUids: Array.isArray(data.memberUids) ? data.memberUids.map(String) : [],
        updatedAtMs: timestampToMs(data.updatedAt),
      });
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, `watchRooms/${roomId}`);
    }
  );

  const msgQ = query(
    collection(db, 'watchRooms', roomId, 'messages'),
    where('roomId', '==', roomId)
  );
  const unsubMsgs = onSnapshot(
    msgQ,
    (snap) => {
      const msgs: CloudRoomMessage[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          roomId: String(data.roomId || roomId),
          senderUid: String(data.senderUid || ''),
          senderName: String(data.senderName || 'Usuario'),
          text: String(data.text || ''),
          createdAtMs: timestampToMs(data.createdAt),
        };
      });
      msgs.sort((a, b) => a.createdAtMs - b.createdAtMs);
      onMessages(msgs);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, `watchRooms/${roomId}/messages`);
    }
  );

  return () => {
    unsubRoom();
    unsubMsgs();
  };
}

async function migrateLocalStorageToCloud(user: User): Promise<void> {
  if (!isVerifiedUser(user)) return;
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
  if (!isVerifiedUser(user)) return;

  const userDocPath = `users/${user.uid}`;
  unsubProfile = onSnapshot(
    doc(db, 'users', user.uid),
    (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      if (cloudState.user && cloudState.user.uid === user.uid) {
        cloudState.user = {
          ...cloudState.user,
          username: String(d.username || cloudState.user.username),
          displayName: String(d.displayName || cloudState.user.displayName),
          photoURL: String(d.photoUrl || ''),
          bio: String(d.bio || ''),
        };
        notifyListeners();
      }
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, userDocPath);
    }
  );

  const attachOwnerCodesListener = () => {
    if (unsubOwnerCodes) return;
    const codesPath = `users/${user.uid}/ownerCodes`;
    const codesQ = query(collection(db, 'users', user.uid, 'ownerCodes'), where('createdByUid', '==', user.uid));
    unsubOwnerCodes = onSnapshot(
      codesQ,
      (snap) => {
        const list: CloudOwnerCodeNote[] = snap.docs.map((d) => {
          const dt = d.data();
          return {
            codeHash: String(dt.codeHash || d.id),
            code: String(dt.code || ''),
            label: String(dt.label || 'Pase VIP'),
            maxUses: Number(dt.maxUses) || 1,
            usedCount: Number(dt.usedCount) || 0,
            active: dt.active !== false,
            updatedAtMs: timestampToMs(dt.updatedAt),
          };
        });
        list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
        cloudState.ownerCodes = list;
        notifyListeners();
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, codesPath);
      }
    );
  };

  if (isOwnerEmail(user.email)) {
    attachOwnerCodesListener();
  }

  const entPath = `users/${user.uid}/entitlement/current`;
  unsubEntitlement = onSnapshot(
    doc(db, 'users', user.uid, 'entitlement', 'current'),
    (snap) => {
      if (!snap.exists()) {
        cloudState.entitlement = null;
        notifyListeners();
        return;
      }
      const d = snap.data();
      const plan = d.plan === 'owner' || d.plan === 'premium' ? d.plan : 'free';
      cloudState.entitlement = {
        plan,
        codeHash: String(d.codeHash || ''),
        dailyDate: String(d.dailyDate || ''),
        dailyCount: Number(d.dailyCount) || 0,
        roomsCreatedToday: Number(d.roomsCreatedToday) || 0,
        unlockedAtMs: Number(d.unlockedAtMs) || 0,
      };
      if (plan === 'owner' || isOwnerEmail(user.email)) {
        attachOwnerCodesListener();
      }
      notifyListeners();
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, entPath);
    }
  );

  const favPath = `users/${user.uid}/favorites`;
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

  const histPath = `users/${user.uid}/history`;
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
          positionSeconds: Number(data.positionSeconds) || 0,
          durationSeconds: Number(data.durationSeconds) || 0,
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

  const reqQ = query(
    collection(db, 'friendRequests'),
    where('participants', 'array-contains', user.uid)
  );
  unsubRequests = onSnapshot(
    reqQ,
    (snap) => {
      const reqs: CloudFriendRequest[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          fromUid: String(data.fromUid || ''),
          toUid: String(data.toUid || ''),
          fromName: String(data.fromName || 'Usuario'),
          fromUsername: String(data.fromUsername || 'usuario'),
          fromPhoto: String(data.fromPhoto || ''),
          toName: String(data.toName || 'Usuario'),
          toUsername: String(data.toUsername || 'usuario'),
          toPhoto: String(data.toPhoto || ''),
          participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
          status:
            data.status === 'accepted' || data.status === 'rejected' ? data.status : 'pending',
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      reqs.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      cloudState.friendRequests = reqs;
      notifyListeners();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'friendRequests');
    }
  );

  const chatsQ = query(
    collection(db, 'chats'),
    where('participants', 'array-contains', user.uid)
  );
  unsubChats = onSnapshot(
    chatsQ,
    (snap) => {
      const chats: CloudPrivateChat[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: String(data.id || d.id),
          participants: Array.isArray(data.participants) ? data.participants.map(String) : [],
          lastMessageText: String(data.lastMessageText || ''),
          lastSenderUid: String(data.lastSenderUid || ''),
          updatedAtMs: timestampToMs(data.updatedAt),
        };
      });
      chats.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      cloudState.chats = chats;
      notifyListeners();
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'chats');
    }
  );
}

async function applySignedInUser(user: User | null): Promise<void> {
  stopSubListeners();
  if (!user) {
    profileEnsuredUid = null;
    cloudState.ready = true;
    cloudState.user = null;
    cloudState.unverifiedUser = null;
    cloudState.favorites = [];
    cloudState.history = [];
    cloudState.friendRequests = [];
    cloudState.chats = [];
    cloudState.entitlement = null;
    cloudState.ownerCodes = [];
    notifyListeners();
    return;
  }

  if (!user.emailVerified) {
    profileEnsuredUid = null;
    cloudState.ready = true;
    cloudState.user = null;
    cloudState.unverifiedUser = {
      uid: user.uid,
      displayName: clip(user.displayName || user.email?.split('@')[0], LIMITS.DISPLAY_NAME_MAX, 'Usuario'),
      email: user.email || '',
    };
    cloudState.favorites = [];
    cloudState.history = [];
    cloudState.friendRequests = [];
    cloudState.chats = [];
    cloudState.entitlement = null;
    cloudState.ownerCodes = [];
    notifyListeners();
    return;
  }

  const initUsername = normalizeUsername(
    getPendingUsername() || user.displayName || user.email?.split('@')[0],
    user.uid
  );
  cloudState.ready = true;
  cloudState.unverifiedUser = null;
  cloudState.user = {
    uid: user.uid,
    username: initUsername,
    displayName: clip(user.displayName || user.email?.split('@')[0], LIMITS.DISPLAY_NAME_MAX, 'Usuario'),
    photoURL: safeImageUrl(user.photoURL),
    bio: '',
    email: user.email || '',
    emailVerified: true,
  };
  notifyListeners();

  try {
    await ensureUserProfile(user);
    attachUserListeners(user);
    await migrateLocalStorageToCloud(user);
  } catch (err) {
    console.error('Firebase user initialization error:', err);
  }
}

onAuthStateChanged(auth, (user) => {
  void applySignedInUser(user);
});

async function signInWithGoogle(): Promise<void> {
  const provider = new GoogleAuthProvider();
  await signInWithPopup(auth, provider);
}

async function signUpWithUsernameEmailPassword(
  username: string,
  email: string,
  password: string
): Promise<{ emailVerified: boolean; email: string }> {
  const cleanUser = normalizeUsername(username, '');
  if (cleanUser.length < 2) {
    throw new Error('El nombre de usuario debe tener al menos 2 caracteres (letras, números, . _ -).');
  }
  const cleanEmail = String(email || '').trim();
  if (!cleanEmail || !cleanEmail.includes('@')) {
    throw new Error('Introduce un correo electrónico válido.');
  }
  if (!password || password.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }

  try {
    localStorage.setItem(PENDING_USERNAME_KEY, cleanUser);
  } catch {
    // ignore
  }

  const cred = await createUserWithEmailAndPassword(auth, cleanEmail, password);
  await updateProfile(cred.user, { displayName: cleanUser });
  try {
    await sendEmailVerification(cred.user);
  } catch {
    // If verification throttle occurs, user still gets unverified banner with resend button
  }
  await applySignedInUser(cred.user);
  return { emailVerified: cred.user.emailVerified, email: cred.user.email || cleanEmail };
}

async function signInWithEmailPassword(
  email: string,
  password: string
): Promise<{ emailVerified: boolean; email: string }> {
  const cleanEmail = String(email || '').trim();
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  await applySignedInUser(cred.user);
  return { emailVerified: cred.user.emailVerified, email: cred.user.email || cleanEmail };
}

async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('No hay sesión activa.');
  await sendEmailVerification(auth.currentUser);
}

async function refreshEmailVerification(): Promise<boolean> {
  if (!auth.currentUser) return false;
  await reload(auth.currentUser);
  if (auth.currentUser.emailVerified) {
    await auth.currentUser.getIdToken(true);
  }
  await applySignedInUser(auth.currentUser);
  return Boolean(auth.currentUser.emailVerified);
}

async function signOutUser(): Promise<void> {
  stopSubListeners();
  clearPendingUsername();
  await signOut(auth);
}

const api = {
  getState: (): CloudSnapshotState => ({
    ready: cloudState.ready,
    user: cloudState.user ? { ...cloudState.user } : null,
    unverifiedUser: cloudState.unverifiedUser ? { ...cloudState.unverifiedUser } : null,
    favorites: cloudState.favorites.map((x) => ({ ...x })),
    history: cloudState.history.map((x) => ({ ...x })),
    friendRequests: cloudState.friendRequests.map((x) => ({
      ...x,
      participants: [...x.participants],
    })),
    chats: cloudState.chats.map((x) => ({ ...x, participants: [...x.participants] })),
    entitlement: cloudState.entitlement ? { ...cloudState.entitlement } : null,
    ownerCodes: cloudState.ownerCodes.map((x) => ({ ...x })),
  }),
  subscribe(cb: (snapshot: CloudSnapshotState) => void): () => void {
    listeners.add(cb);
    cb(api.getState());
    return () => listeners.delete(cb);
  },
  signInWithGoogle,
  signUpWithUsernameEmailPassword,
  signInWithEmailPassword,
  resendVerificationEmail,
  refreshEmailVerification,
  signOutUser,
  updateMyProfile,
  syncFavorite,
  removeFavorite,
  syncHistoryItem,
  removeHistoryItem,
  clearAllHistory,
  syncEntitlement,
  createVipCode,
  toggleVipCodeActive,
  redeemDynamicVipCode,
  searchUsersByUsername,
  sendFriendRequest,
  respondFriendRequest,
  removeFriendOrCancelRequest,
  sendPrivateMessage,
  subscribeChatMessages,
  createOrJoinWatchRoom,
  syncWatchRoomState,
  sendWatchRoomMessage,
  subscribeWatchRoom,
  sortedPairId,
};

declare global {
  interface Window {
    BYMONTA_CLOUD?: typeof api;
  }
}

window.BYMONTA_CLOUD = api;
export default api;
