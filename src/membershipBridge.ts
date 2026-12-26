import {
  canAddFavorite,
  canCreateWatchRoom,
  canUseServerGroup,
  canWatchEpisode,
  createDefaultMembershipState,
  formatRemainingBadge,
  FREE_LIMITS,
  getTodayKey,
  isUnlimitedTier,
  normalizeMembershipForToday,
  PREMIUM_PLANS,
  recordWatchedEpisode,
  sha256CodeDigest,
  verifyVipCode,
  type MembershipState,
  type PlanTier,
} from './utils/membershipCore';

const STORAGE_PREFIX = 'bymonta_membership_v2_';
const HASH_PREFIX = 'bymonta_membership_hash_v2_';
const PREVIEW_FREE_KEY = 'bymonta_owner_preview_free_v1';
const OWNER_EMAIL = 'ossoss123w@gmail.com';

export interface OwnerCodeRecord {
  codeHash: string;
  code: string;
  label: string;
  maxUses: number;
  usedCount: number;
  active: boolean;
  updatedAtMs: number;
}

interface CloudBridgeShape {
  getState?: () => {
    ready?: boolean;
    user?: { uid: string; email?: string; emailVerified?: boolean } | null;
    entitlement?: {
      plan?: PlanTier;
      codeHash?: string;
      dailyDate?: string;
      dailyCount?: number;
      roomsCreatedToday?: number;
      unlockedAtMs?: number;
    } | null;
    ownerCodes?: OwnerCodeRecord[];
  };
  syncEntitlement?: (input: {
    plan: PlanTier;
    codeHash?: string;
    dailyDate: string;
    dailyCount: number;
    roomsCreatedToday: number;
    unlockedAtMs?: number;
  }) => Promise<void>;
  createVipCode?: (input?: {
    label?: string;
    maxUses?: number;
    customCode?: string;
  }) => Promise<{ code: string; codeHash: string; label: string; maxUses: number }>;
  toggleVipCodeActive?: (codeHash: string, active: boolean) => Promise<void>;
  redeemDynamicVipCode?: (rawCode: string) => Promise<{
    valid: boolean;
    tier: PlanTier;
    label: string;
    codeHash?: string;
    reason?: string;
  }>;
}

function getCloudBridge(): CloudBridgeShape | undefined {
  return (window as unknown as { BYMONTA_CLOUD?: CloudBridgeShape }).BYMONTA_CLOUD;
}

export interface RedeemResult {
  valid: boolean;
  tier: PlanTier;
  label: string;
  requiresAuth?: boolean;
  reason?: string;
}

declare global {
  interface Window {
    BYMONTA_MEMBERSHIP?: {
      getState: () => MembershipState;
      getUnlockedTier: () => PlanTier;
      getEffectiveTier: () => PlanTier;
      isPreviewFree: () => boolean;
      setPreviewFree: (enabled: boolean) => void;
      isUnlimited: () => boolean;
      canWatchEpisode: (slug: string, ep: number | string) => { allowed: boolean; remaining: number; limit: number };
      recordEpisodeWatch: (slug: string, ep: number | string) => MembershipState;
      canUseServer: (group: 'ES' | 'AR' | 'HD') => boolean;
      canAddFav: (currentCount: number) => boolean;
      canCreateRoom: () => boolean;
      recordRoomCreated: () => MembershipState;
      redeemCode: (rawCode: string) => Promise<RedeemResult>;
      createVipCode: (input?: {
        label?: string;
        maxUses?: number;
        customCode?: string;
      }) => Promise<{ code: string; codeHash: string; label: string; maxUses: number }>;
      toggleVipCodeActive: (codeHash: string, active: boolean) => Promise<void>;
      getOwnerCodes: () => OwnerCodeRecord[];
      formatRemainingBadge: (posSec: number, durSec: number) => string;
      getPlans: () => typeof PREMIUM_PLANS;
      limits: typeof FREE_LIMITS;
    };
  }
}

let activeAccountScope = 'guest';

function readScopedState(scope: string): MembershipState {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${scope}`);
    if (!raw) return createDefaultMembershipState();
    return normalizeMembershipForToday(JSON.parse(raw));
  } catch {
    return createDefaultMembershipState();
  }
}

function readScopedHash(scope: string): string {
  try {
    return String(localStorage.getItem(`${HASH_PREFIX}${scope}`) || '').trim();
  } catch {
    return '';
  }
}

function persistScopedState(scope: string, next: MembershipState, codeHash?: string): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${scope}`, JSON.stringify(next));
    if (typeof codeHash === 'string') {
      localStorage.setItem(`${HASH_PREFIX}${scope}`, codeHash);
    }
  } catch {
    // ignore storage quota errors
  }
}

function isPreviewFreeEnabled(): boolean {
  try {
    return sessionStorage.getItem(PREVIEW_FREE_KEY) === '1';
  } catch {
    return false;
  }
}

let currentState: MembershipState = readScopedState('guest');
let currentCodeHash = readScopedHash('guest');
let pendingOwnerUnlock: { codeHash: string; unlockedAtMs: number } | null =
  currentState.tier === 'owner'
    ? { codeHash: currentCodeHash, unlockedAtMs: currentState.unlockedAtMs || Date.now() }
    : null;
let previewFreeMode = isPreviewFreeEnabled() && currentState.tier === 'owner';

function getEffectiveState(): MembershipState {
  currentState = normalizeMembershipForToday(currentState);
  if (previewFreeMode && currentState.tier === 'owner') {
    return {
      ...currentState,
      tier: 'free',
    };
  }
  return currentState;
}

function emitUpdate(): void {
  const effective = getEffectiveState();
  window.dispatchEvent(
    new CustomEvent('bymonta:membership-update', {
      detail: {
        state: effective,
        unlockedTier: currentState.tier,
        previewFree: previewFreeMode && currentState.tier === 'owner',
      },
    })
  );
}

async function syncToCloudIfAuthenticated(stateToSync: MembershipState, codeHashToSync: string): Promise<void> {
  const cloud = getCloudBridge();
  if (!cloud?.syncEntitlement || !cloud.getState?.()?.user) return;
  try {
    await cloud.syncEntitlement({
      plan: stateToSync.tier,
      codeHash: codeHashToSync || '',
      dailyDate: stateToSync.dailyDate,
      dailyCount: stateToSync.watchedKeysToday.length,
      roomsCreatedToday: stateToSync.roomsCreatedToday,
      unlockedAtMs: stateToSync.unlockedAtMs,
    });
  } catch {
    // keep local continuity while cloud retries on next sync
  }
}

function mergeWithCloudEntitlement(): void {
  const cloudSnap = getCloudBridge()?.getState?.();
  if (!cloudSnap) return;

  const user = cloudSnap.user || null;
  const nextScope = user?.uid || 'guest';

  if (!user) {
    if (activeAccountScope !== 'guest') {
      activeAccountScope = 'guest';
      currentState = readScopedState('guest');
      currentCodeHash = readScopedHash('guest');
      previewFreeMode = isPreviewFreeEnabled() && currentState.tier === 'owner';
      emitUpdate();
    }
    return;
  }

  let changed = false;
  if (activeAccountScope !== nextScope) {
    activeAccountScope = nextScope;
    currentState = readScopedState(nextScope);
    currentCodeHash = readScopedHash(nextScope);
    previewFreeMode = isPreviewFreeEnabled() && currentState.tier === 'owner';
    changed = true;
  }

  const ent = cloudSnap.entitlement;
  const today = getTodayKey();
  const next = normalizeMembershipForToday(currentState);
  const isOwnerAccount =
    String(user.email || '').trim().toLowerCase() === OWNER_EMAIL;

  if (ent) {
    const cloudTier: PlanTier =
      ent.plan === 'owner' || ent.plan === 'premium' ? ent.plan : 'free';
    if (cloudTier !== next.tier) {
      if (cloudTier === 'owner' || cloudTier === 'premium') {
        next.tier = cloudTier;
        next.unlockedAtMs = ent.unlockedAtMs || Date.now();
        if (ent.codeHash) currentCodeHash = ent.codeHash;
        changed = true;
      } else if (pendingOwnerUnlock) {
        next.tier = 'owner';
        next.unlockedAtMs = pendingOwnerUnlock.unlockedAtMs;
        currentCodeHash = pendingOwnerUnlock.codeHash;
        changed = true;
        void syncToCloudIfAuthenticated(next, currentCodeHash);
      } else if (isOwnerAccount) {
        next.tier = 'owner';
        next.unlockedAtMs = Date.now();
        changed = true;
        void syncToCloudIfAuthenticated(next, currentCodeHash);
      } else if (next.tier !== 'free') {
        next.tier = 'free';
        next.unlockedAtMs = 0;
        currentCodeHash = '';
        changed = true;
      }
    }

    if (ent.dailyDate === today && typeof ent.roomsCreatedToday === 'number') {
      if (ent.roomsCreatedToday > next.roomsCreatedToday) {
        next.roomsCreatedToday = ent.roomsCreatedToday;
        changed = true;
      }
    }

    if (ent.dailyDate === today && typeof ent.dailyCount === 'number' && ent.dailyCount > next.watchedKeysToday.length) {
      const padded = [...next.watchedKeysToday];
      while (padded.length < Math.min(ent.dailyCount, 20)) {
        padded.push(`cloud_ep_${padded.length + 1}`);
      }
      next.watchedKeysToday = padded;
      changed = true;
    }
  } else {
    if (pendingOwnerUnlock) {
      next.tier = 'owner';
      next.unlockedAtMs = pendingOwnerUnlock.unlockedAtMs;
      currentCodeHash = pendingOwnerUnlock.codeHash;
      changed = true;
      void syncToCloudIfAuthenticated(next, currentCodeHash);
    } else if (isOwnerAccount && next.tier !== 'owner') {
      next.tier = 'owner';
      next.unlockedAtMs = Date.now();
      changed = true;
      void syncToCloudIfAuthenticated(next, currentCodeHash);
    }
  }

  if (next.tier === 'owner') {
    pendingOwnerUnlock = null;
  }

  if (changed) {
    currentState = next;
    previewFreeMode = isPreviewFreeEnabled() && currentState.tier === 'owner';
    persistScopedState(activeAccountScope, currentState, currentCodeHash);
    emitUpdate();
  }
}

window.addEventListener('bymonta:cloud-update', () => {
  mergeWithCloudEntitlement();
});

function buildEpKey(slug: string, ep: number | string): string {
  const s = String(slug || '').trim().toLowerCase();
  const n = Math.max(1, parseInt(String(ep || '1'), 10) || 1);
  return s ? `${s}#${n}` : `ep#${n}`;
}

window.BYMONTA_MEMBERSHIP = {
  getState: () => getEffectiveState(),
  getUnlockedTier: () => {
    currentState = normalizeMembershipForToday(currentState);
    return currentState.tier;
  },
  getEffectiveTier: () => getEffectiveState().tier,
  isPreviewFree: () => previewFreeMode && currentState.tier === 'owner',
  setPreviewFree: (enabled: boolean) => {
    if (currentState.tier !== 'owner') {
      previewFreeMode = false;
      return;
    }
    previewFreeMode = Boolean(enabled);
    try {
      if (previewFreeMode) sessionStorage.setItem(PREVIEW_FREE_KEY, '1');
      else sessionStorage.removeItem(PREVIEW_FREE_KEY);
    } catch {
      // ignore
    }
    emitUpdate();
  },
  isUnlimited: () => isUnlimitedTier(getEffectiveState().tier),
  canWatchEpisode: (slug: string, ep: number | string) => {
    return canWatchEpisode(getEffectiveState(), buildEpKey(slug, ep));
  },
  recordEpisodeWatch: (slug: string, ep: number | string) => {
    const key = buildEpKey(slug, ep);
    const updated = recordWatchedEpisode(currentState, key);
    currentState = updated;
    persistScopedState(activeAccountScope, updated);
    emitUpdate();
    void syncToCloudIfAuthenticated(updated, currentCodeHash);
    return getEffectiveState();
  },
  canUseServer: (group: 'ES' | 'AR' | 'HD') => {
    return canUseServerGroup(getEffectiveState().tier, group);
  },
  canAddFav: (currentCount: number) => {
    return canAddFavorite(getEffectiveState().tier, currentCount);
  },
  canCreateRoom: () => {
    const eff = getEffectiveState();
    return canCreateWatchRoom(eff.tier, eff.roomsCreatedToday);
  },
  recordRoomCreated: () => {
    const norm = normalizeMembershipForToday(currentState);
    const updated: MembershipState = {
      ...norm,
      roomsCreatedToday: norm.roomsCreatedToday + 1,
    };
    currentState = updated;
    persistScopedState(activeAccountScope, updated);
    emitUpdate();
    void syncToCloudIfAuthenticated(updated, currentCodeHash);
    return getEffectiveState();
  },
  redeemCode: async (rawCode: string): Promise<RedeemResult> => {
    const cloud = getCloudBridge();
    const isSignedIn = Boolean(cloud?.getState?.()?.user);

    const staticRes = await verifyVipCode(rawCode);
    if (staticRes.valid) {
      if (staticRes.tier === 'premium' && !isSignedIn) {
        return {
          valid: false,
          tier: 'free',
          label: '',
          requiresAuth: true,
          reason: 'requires_auth',
        };
      }
      const hex = await sha256CodeDigest(rawCode);
      const norm = normalizeMembershipForToday(currentState);
      const unlockedAtMs = Date.now();
      const updated: MembershipState = {
        ...norm,
        tier: staticRes.tier,
        unlockedAtMs,
      };
      currentState = updated;
      currentCodeHash = hex;
      if (staticRes.tier === 'owner' && !isSignedIn) {
        pendingOwnerUnlock = { codeHash: hex, unlockedAtMs };
      } else {
        pendingOwnerUnlock = null;
      }
      previewFreeMode = false;
      try {
        sessionStorage.removeItem(PREVIEW_FREE_KEY);
      } catch {
        // ignore
      }
      persistScopedState(activeAccountScope, updated, hex);
      emitUpdate();
      await syncToCloudIfAuthenticated(updated, hex);
      return staticRes;
    }

    if (!isSignedIn || !cloud?.redeemDynamicVipCode) {
      return {
        valid: false,
        tier: 'free',
        label: '',
        requiresAuth: !isSignedIn,
        reason: isSignedIn ? 'not_found' : 'requires_auth',
      };
    }

    const dynRes = await cloud.redeemDynamicVipCode(rawCode);
    if (!dynRes.valid) {
      return {
        valid: false,
        tier: 'free',
        label: '',
        reason: dynRes.reason || 'not_found',
      };
    }

    const norm = normalizeMembershipForToday(currentState);
    const updated: MembershipState = {
      ...norm,
      tier: 'premium',
      unlockedAtMs: Date.now(),
    };
    currentState = updated;
    currentCodeHash = dynRes.codeHash || '';
    previewFreeMode = false;
    try {
      sessionStorage.removeItem(PREVIEW_FREE_KEY);
    } catch {
      // ignore
    }
    persistScopedState(activeAccountScope, updated, currentCodeHash);
    emitUpdate();
    return {
      valid: true,
      tier: 'premium',
      label: dynRes.label || 'Mega Fan VIP',
    };
  },
  createVipCode: async (input) => {
    const cloud = getCloudBridge();
    if (!cloud?.createVipCode) {
      throw new Error('Inicia sesión en Firebase para generar códigos VIP.');
    }
    return cloud.createVipCode(input);
  },
  toggleVipCodeActive: async (codeHash, active) => {
    const cloud = getCloudBridge();
    if (!cloud?.toggleVipCodeActive) return;
    return cloud.toggleVipCodeActive(codeHash, active);
  },
  getOwnerCodes: () => {
    return getCloudBridge()?.getState?.()?.ownerCodes || [];
  },
  formatRemainingBadge,
  getPlans: () => PREMIUM_PLANS,
  limits: FREE_LIMITS,
};

emitUpdate();
