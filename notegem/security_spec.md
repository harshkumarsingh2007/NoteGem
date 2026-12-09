# NoteGem Firestore Security Specification

## Data Invariants
1. All notebook records live under `/users/{userId}/notebooks/{notebookId}` and are strictly private to the authenticated owner whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. Path wildcards `{userId}` and `{notebookId}` must match `^[a-zA-Z0-9_-]{1,128}$`.
3. `ownerId` must equal `{userId}` on creation and is immutable on update.
4. `createdAt` must equal `request.time` on create and is immutable on update; `updatedAt` must equal `request.time` on every create and update.
5. Exact schema keys enforced via `hasAll` and `hasOnly` (`ownerId`, `title`, `chatMode`, `modelId`, `sourceCount`, `studioCardCount`, `createdAt`, `updatedAt`).
6. Volumetric limits synchronized with `firebase-blueprint.json` and `src/constants.ts`:
   - `title`: `1..160` chars
   - `chatMode`: `'grounded'` or `'general'`
   - `modelId`: `1..64` chars
   - `sourceCount`: int `0..30`
   - `studioCardCount`: int `0..40`
7. `list` queries require `request.query.limit != null && request.query.limit <= 20`.
8. Default-deny catch-all rule (`match /{document=**} { allow read, write: if false; }`) blocks every other collection or document path.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated read/write to `/users/alice/notebooks/nb1` -> DENY.
2. Unverified email JWT (`email_verified: false`) writing to own path -> DENY.
3. Cross-user read/list/update/delete (`bob` accessing `/users/alice/notebooks/nb1`) -> DENY.
4. Extra undeclared field (`isAdmin: true` or `role: 'admin'`) -> DENY.
5. `ownerId` spoofing (`ownerId: 'alice'` under `/users/bob/notebooks/nb1` or mutating `ownerId` on update) -> DENY.
6. Backdated or future `createdAt` / `updatedAt` not equal to `request.time` -> DENY.
7. Oversized `title` (`161` chars) or empty `title` (`""`) -> DENY.
8. Invalid `chatMode` (`"unrestricted"`) -> DENY.
9. Out-of-range `sourceCount: 999` or negative `studioCardCount: -1` -> DENY.
10. Unbounded `list` query without `limit <= 20` -> DENY.
11. Path traversal / malformed ID (`notebookId: "../admin"` or length > 128) -> DENY.
12. Accessing root test/arbitrary collections (`/test/connection`, `/notebooks/global`) -> DENY.
