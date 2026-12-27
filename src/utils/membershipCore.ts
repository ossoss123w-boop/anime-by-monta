export type PlanTier = 'free' | 'premium' | 'owner';

export const FREE_LIMITS = {
  DAILY_EPISODES: 0,
  MAX_FAVORITES: 10,
  MAX_W2G_ROOMS: 0,
} as const;

export const PREMIUM_PLANS = [
  {
    id: 'fan',
    name: 'Plan Fan',
    priceMonthly: '4,99 €',
    period: '/ mes',
    badge: 'Popular',
    features: [
      'Acceso total a servidores ES, AR y 1080p HD',
      'Episodios y series ilimitados sin esperas',
      'Membresía vinculada para siempre a tu cuenta Firebase',
      'Favoritos (Mi Lista) ilimitados',
    ],
  },
  {
    id: 'megafan',
    name: 'Mega Fan VIP',
    priceMonthly: '6,99 €',
    period: '/ mes',
    badge: 'Mejor valor',
    features: [
      'Todo lo incluido en Plan Fan sin restricciones',
      'Salas Watch2Together ilimitadas con amigos',
      'Sincronización permanente en todos tus dispositivos',
      'Soporte completo Smart TV y mando PS4',
    ],
  },
] as const;

export interface MembershipState {
  tier: PlanTier;
  dailyDate: string;
  watchedKeysToday: string[];
  roomsCreatedToday: number;
  unlockedAtMs: number;
}

const CODE_SALT = 'BYMONTA_SALT_2026::';
const OWNER_DIGEST_HEX = 'b02f4bcb48055ce04ba2c3fcaae7851a20164c26de303d50877c5de9ec166e63';
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const OWNER_EMAILS = ['ossoss123w@gmail.com', 'ouhachlaf@gmail.com'] as const;

export function isOwnerEmail(email: string | null | undefined): boolean {
  const norm = String(email || '').trim().toLowerCase();
  return (OWNER_EMAILS as readonly string[]).includes(norm);
}

export function normalizeVipCode(rawCode: string): string {
  return String(rawCode || '').trim().toUpperCase();
}

export function generateVipCodeCandidate(prefix = 'MONTA'): string {
  const cleanPrefix = (prefix || 'MONTA')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 8) || 'MONTA';
  const bytes = new Uint8Array(8);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const seg = (start: number) =>
    Array.from(bytes.slice(start, start + 4))
      .map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length])
      .join('');
  return `${cleanPrefix}-${seg(0)}-${seg(4)}`;
}

export function getTodayKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function createDefaultMembershipState(nowMs = Date.now()): MembershipState {
  return {
    tier: 'free',
    dailyDate: getTodayKey(nowMs),
    watchedKeysToday: [],
    roomsCreatedToday: 0,
    unlockedAtMs: 0,
  };
}

export function normalizeMembershipForToday(
  raw: Partial<MembershipState> | null | undefined,
  nowMs = Date.now()
): MembershipState {
  const today = getTodayKey(nowMs);
  const tier: PlanTier =
    raw?.tier === 'owner' || raw?.tier === 'premium' ? raw.tier : 'free';
  const sameDay = raw?.dailyDate === today;
  const watched =
    sameDay && Array.isArray(raw?.watchedKeysToday)
      ? raw.watchedKeysToday.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 50)
      : [];
  const rooms =
    sameDay && typeof raw?.roomsCreatedToday === 'number' && Number.isFinite(raw.roomsCreatedToday)
      ? Math.max(0, Math.floor(raw.roomsCreatedToday))
      : 0;
  return {
    tier,
    dailyDate: today,
    watchedKeysToday: watched,
    roomsCreatedToday: rooms,
    unlockedAtMs: typeof raw?.unlockedAtMs === 'number' && raw.unlockedAtMs > 0 ? raw.unlockedAtMs : 0,
  };
}

export async function sha256CodeDigest(rawCode: string): Promise<string> {
  const normalized = normalizeVipCode(rawCode);
  const input = new TextEncoder().encode(`${CODE_SALT}${normalized}`);
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto subtle API no disponible');
  }
  const digest = await subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function verifyVipCode(
  rawCode: string
): Promise<{ valid: boolean; tier: PlanTier; label: string }> {
  const cleaned = normalizeVipCode(rawCode);
  if (!cleaned) {
    return { valid: false, tier: 'free', label: '' };
  }
  const hex = await sha256CodeDigest(cleaned);
  if (hex === OWNER_DIGEST_HEX) {
    return { valid: true, tier: 'owner', label: 'Propietario Ilimitado' };
  }
  return { valid: false, tier: 'free', label: '' };
}

export function isUnlimitedTier(tier: PlanTier): boolean {
  return tier === 'owner' || tier === 'premium';
}

export function canWatchEpisode(
  state: MembershipState,
  episodeKey: string,
  nowMs = Date.now()
): { allowed: boolean; remaining: number; limit: number } {
  const normalized = normalizeMembershipForToday(state, nowMs);
  if (isUnlimitedTier(normalized.tier)) {
    return { allowed: true, remaining: Infinity, limit: Infinity };
  }
  if (FREE_LIMITS.DAILY_EPISODES <= 0) {
    return { allowed: false, remaining: 0, limit: 0 };
  }
  const alreadyWatched = normalized.watchedKeysToday.includes(episodeKey);
  const used = normalized.watchedKeysToday.length;
  const remaining = Math.max(0, FREE_LIMITS.DAILY_EPISODES - used);
  if (alreadyWatched || used < FREE_LIMITS.DAILY_EPISODES) {
    return {
      allowed: true,
      remaining: alreadyWatched ? remaining : Math.max(0, FREE_LIMITS.DAILY_EPISODES - (used + 1)),
      limit: FREE_LIMITS.DAILY_EPISODES,
    };
  }
  return {
    allowed: false,
    remaining: 0,
    limit: FREE_LIMITS.DAILY_EPISODES,
  };
}

export function recordWatchedEpisode(
  state: MembershipState,
  episodeKey: string,
  nowMs = Date.now()
): MembershipState {
  const norm = normalizeMembershipForToday(state, nowMs);
  if (!episodeKey || norm.watchedKeysToday.includes(episodeKey)) {
    return norm;
  }
  return {
    ...norm,
    watchedKeysToday: [...norm.watchedKeysToday, episodeKey].slice(0, 50),
  };
}

export function canUseServerGroup(tier: PlanTier, _group: 'ES' | 'AR' | 'HD'): boolean {
  return isUnlimitedTier(tier);
}

export function canAddFavorite(tier: PlanTier, currentCount: number): boolean {
  if (isUnlimitedTier(tier)) return true;
  return currentCount < FREE_LIMITS.MAX_FAVORITES;
}

export function canCreateWatchRoom(tier: PlanTier, roomsCreatedToday: number): boolean {
  if (isUnlimitedTier(tier)) return true;
  return roomsCreatedToday < FREE_LIMITS.MAX_W2G_ROOMS;
}

export function formatRemainingBadge(positionSeconds: number, durationSeconds: number): string {
  const pos = Math.max(0, Math.floor(Number(positionSeconds) || 0));
  const dur = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (dur > pos + 30) {
    const remMin = Math.max(1, Math.ceil((dur - pos) / 60));
    return `${remMin}m restantes`;
  }
  if (pos > 0) {
    const m = Math.floor(pos / 60);
    const s = pos % 60;
    return `Min. ${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return 'En curso';
}
