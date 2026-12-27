# BY_MONTA Firestore Security Specification (Phase 0)

## Data Invariants
1. **Perfiles Privados (`/users/{userId}`)**: Solo el propietario (`isOwner(userId)`) puede leer, crear o actualizar su propio perfil privado; `list` y `delete` están bloqueados.
2. **Perfiles Públicos (`/publicProfiles/{userId}`)**: Contienen únicamente campos públicos sin PII (sin correo electrónico) para búsqueda por `@usuario`. Solo usuarios autenticados y verificados pueden leer o buscar (`limit <= 20`), y solo el propietario puede crear o editar su propio documento.
3. **Favoritos (`/users/{userId}/favorites/{favId}`) e Historial (`/users/{userId}/history/{historyId}`)**: Protegidos por Master Gate (`hasParentUser(userId)`), `uid == request.auth.uid == userId`, validación estricta de `episode` (`1..50000`) y minuto/segundo (`positionSeconds` y `durationSeconds` entre `0..86400`).
4. **Solicitudes de Amistad (`/friendRequests/{requestId}`)**: Solo los dos UIDs en `participants` (`size == 2`) pueden leer o listar (`where('participants', 'array-contains', uid)`). Solo el remitente (`fromUid == request.auth.uid`) puede crear con estado inicial `'pending'`, solo el destinatario (`toUid == request.auth.uid`) puede pasar de `'pending'` a `'accepted'` o `'rejected'`, y ambos participantes pueden eliminar/cancelar.
5. **Chats Privados (`/chats/{chatId}` y `/chats/{chatId}/messages/{messageId}`)**: Protegidos por Master Gate doble: el usuario debe figurar en `participants` del chat **y** debe existir la amistad aceptada en `/friendRequests/{chatId}` con `status == 'accepted'`. Nadie puede editar ni borrar mensajes ajenos ni falsificar `senderUid`.
6. **Salas Watch2Together (`/watchRooms/{roomId}` y `/watchRooms/{roomId}/messages/{messageId}`)**: Solo usuarios autenticados y verificados pueden crear o unirse a una sala (`memberUids.size() <= 12`). Solo los miembros presentes en `memberUids` pueden leer mensajes o sincronizar estado de reproducción (`episode`, `serverUrl`, `positionSeconds`, `playbackState`).
7. **Integridad Temporal y Esquema**: Todas las escrituras exigen `request.auth != null && request.auth.token.email_verified == true`, timestamps del servidor (`request.time`), `keys().hasAll(...) && keys().hasOnly(...)` en creación y `affectedKeys().hasOnly(...)` en actualización.
8. **Membresía VIP y Códigos Generados (`/vipCodes/{codeHash}` y `/users/{userId}/ownerCodes/{codeHash}`)**: `/vipCodes` nunca permite `list` y no guarda texto plano (solo hash SHA-256); solo el propietario (`ossoss123w@gmail.com`, `ouhachlaf@gmail.com` o cuenta con `entitlement/current.plan == 'owner'`) puede crear o desactivar códigos y leer su registro privado `/users/{userId}/ownerCodes`. Los usuarios autenticados solo pueden obtener VIP mediante un código activo generado por el propietario (`usedCount < maxUses`), incrementando `usedCount` en `+1` y fijando su `users/{uid}/entitlement/current` de forma permanente en Firebase.

## Dirty Dozen Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/uid1/favorites/naruto` or `/publicProfiles/uid1`
2. Unverified email (`email_verified: false`) writing to `/users/uid1`, `/friendRequests/...`, or `/chats/...`
3. Reading or listing `/publicProfiles` without `limit <= 20` or while unauthenticated
4. Cross-user write spoofing `uid` in `/users/uid1/history/ao-ashi` (`uid: "uid2"`)
5. Sender trying to self-accept their own friend request (`fromUid == request.auth.uid`, updating `status` from `'pending'` to `'accepted'`)
6. Creating a friend request to oneself (`fromUid == toUid`) or to a non-existent `toUid`
7. Stranger sending a message to `/chats/uid1_uid2/messages/msg1` when `/friendRequests/uid1_uid2` is `'pending'` or `'rejected'`
8. Spoofing `senderUid` in `/chats/{chatId}/messages/{messageId}` (`senderUid != request.auth.uid`)
9. Shadow field injection (`{ ..., isAdmin: true, role: "admin" }`) on any create or update
10. Fake client timestamp (`createdAt: "2020-01-01T00:00:00Z"`) instead of `request.time`
11. Resource poisoning: injecting >128 chars in document IDs or >12 members in `watchRooms/{roomId}.memberUids`
12. Out-of-bounds `positionSeconds` (`-5` or `999999`) in `history` or `watchRooms`
