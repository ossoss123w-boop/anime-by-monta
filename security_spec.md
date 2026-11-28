# BY_MONTA Firestore Security Specification (Phase 0)

## Data Invariants
1. Un usuario solo puede leer, listar, crear, actualizar y eliminar su propio perfil (`/users/{userId}`), sus propios favoritos (`/users/{userId}/favorites/{favId}`) y su propio historial (`/users/{userId}/history/{historyId}`).
2. Todo documento en `favorites` y `history` requiere que exista el documento padre `/users/{userId}` (Master Gate) y que `uid == request.auth.uid == userId`.
3. Todas las escrituras requieren `request.auth != null && request.auth.token.email_verified == true`.
4. Todos los timestamps `createdAt` y `updatedAt` deben coincidir con `request.time`; `createdAt` y `uid` son inmutables tras la creación.
5. Ningún cliente puede añadir campos extra ("shadow fields") gracias a `keys().hasAll(...) && keys().hasOnly(...)` y `affectedKeys().hasOnly(...)`.
6. Los IDs de ruta (`userId`, `favId`, `historyId`) deben cumplir `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, máximo 128 caracteres).

## Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1/favorites/naruto`
2. Unverified email (`email_verified: false`) writing to `/users/uid1/history/naruto`
3. Cross-user read: `uid2` reading `/users/uid1/favorites/naruto`
4. Cross-user write spoofing `uid`: `uid2` creating `/users/uid1/favorites/naruto` with `{ uid: "uid1" }`
5. Spoofed `uid` under own path: `uid1` creating `/users/uid1/favorites/naruto` with `{ uid: "uid2" }`
6. Shadow field injection on create: `{ ..., isAdmin: true }`
7. Shadow field injection on update: `affectedKeys` including `createdAt` or `role`
8. Fake client timestamp: `createdAt: "2020-01-01T00:00:00Z"` instead of `request.time`
9. Invalid episode number in `history`: `{ episode: 0 }` or `{ episode: "1" }` or `{ episode: 999999 }`
10. Oversized string DoS: `{ title: "A".repeat(500) }` or `{ cover: "x".repeat(1000) }`
11. ID poisoning in document path: `/users/uid1/favorites/bad$id..slash`
12. Orphaned subcollection write without parent `/users/{userId}` existing (Master Gate enforcement)
