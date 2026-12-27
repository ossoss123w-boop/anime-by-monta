import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAddFavorite,
  canCreateWatchRoom,
  canUseServerGroup,
  canWatchEpisode,
  createDefaultMembershipState,
  formatRemainingBadge,
  generateVipCodeCandidate,
  isOwnerEmail,
  normalizeMembershipForToday,
  sha256CodeDigest,
  verifyVipCode,
} from './membershipCore';

test('verifyVipCode validates Owner code via SHA-256 and rejects retired static shared VIP codes', async () => {
  const ownerRes = await verifyVipCode('  monta-owner-2026-vip  ');
  assert.deepEqual(ownerRes, {
    valid: true,
    tier: 'owner',
    label: 'Propietario Ilimitado',
  });

  const retiredStaticVip = await verifyVipCode('BYMONTA-VIP-30D');
  assert.deepEqual(retiredStaticVip, {
    valid: false,
    tier: 'free',
    label: '',
  });

  const badRes = await verifyVipCode('FAKE-CODE-123');
  assert.deepEqual(badRes, { valid: false, tier: 'free', label: '' });

  assert.equal(isOwnerEmail('ossoss123w@gmail.com'), true);
  assert.equal(isOwnerEmail('Ouhachlaf@gmail.com'), true);
  assert.equal(isOwnerEmail('user@example.com'), false);
});

test('generateVipCodeCandidate builds valid SHA-256 hashable VIP codes', async () => {
  const c1 = generateVipCodeCandidate('MONTA');
  const c2 = generateVipCodeCandidate('MONTA');
  assert.match(c1, /^MONTA-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.notEqual(c1, c2);
  const digest = await sha256CodeDigest(c1);
  assert.match(digest, /^[a-f0-9]{64}$/);
});

test('canWatchEpisode blocks Free playback completely and allows unlimited playback for Owner/Premium', () => {
  const now = new Date('2026-12-26T15:00:00Z').getTime();
  const state = createDefaultMembershipState(now);

  const freeAttempt = canWatchEpisode(state, 'slug:1', now);
  assert.equal(freeAttempt.allowed, false);
  assert.equal(freeAttempt.remaining, 0);

  const vipState = { ...state, tier: 'premium' as const };
  assert.equal(canWatchEpisode(vipState, 'slug:1', now).allowed, true);

  const ownerState = { ...state, tier: 'owner' as const };
  assert.equal(canWatchEpisode(ownerState, 'slug:99', now).allowed, true);
});

test('all server groups (ES, AR, HD) and Watch2Together rooms require VIP or Owner', () => {
  assert.equal(canUseServerGroup('free', 'ES'), false);
  assert.equal(canUseServerGroup('free', 'HD'), false);
  assert.equal(canUseServerGroup('free', 'AR'), false);

  assert.equal(canUseServerGroup('premium', 'ES'), true);
  assert.equal(canUseServerGroup('premium', 'HD'), true);
  assert.equal(canUseServerGroup('premium', 'AR'), true);

  assert.equal(canUseServerGroup('owner', 'ES'), true);
  assert.equal(canUseServerGroup('owner', 'HD'), true);
  assert.equal(canUseServerGroup('owner', 'AR'), true);

  assert.equal(canAddFavorite('free', 9), true);
  assert.equal(canAddFavorite('free', 10), false);
  assert.equal(canAddFavorite('owner', 500), true);

  assert.equal(canCreateWatchRoom('free', 0), false);
  assert.equal(canCreateWatchRoom('premium', 5), true);
  assert.equal(canCreateWatchRoom('owner', 25), true);

  const normalized = normalizeMembershipForToday({ tier: 'owner', dailyDate: '2020-01-01', roomsCreatedToday: 9 });
  assert.equal(normalized.tier, 'owner');
  assert.equal(normalized.roomsCreatedToday, 0);
  assert.equal(formatRemainingBadge(120, 1440), '22m restantes');
});
