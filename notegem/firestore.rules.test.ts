import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { BLUEPRINT_LIMITS, createInitialSession } from './src/constants.ts';
import { sanitizeNotebookForFirestore } from './src/utils/storage.ts';

test('firestore.rules enforces default-deny, email_verified, exact fields, and blueprint limits', () => {
  const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
  const rules = fs.readFileSync(rulesPath, 'utf8');

  assert.match(rules, /rules_version\s*=\s*'2';/);
  assert.match(rules, /email_verified\s*==\s*true/);
  assert.match(rules, /request\.query\.limit\s*<=\s*20/);
  assert.match(rules, new RegExp(`data\\.title\\.size\\(\\)\\s*<=\\s*${BLUEPRINT_LIMITS.NOTEBOOK_TITLE_MAX}`));
  assert.match(rules, new RegExp(`data\\.sourceCount\\s*<=\\s*${BLUEPRINT_LIMITS.MAX_SOURCES_PER_NOTEBOOK}`));
  assert.match(rules, new RegExp(`data\\.studioCardCount\\s*<=\\s*${BLUEPRINT_LIMITS.MAX_STUDIO_CARDS}`));
  assert.match(rules, /match \/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/);
});

test('sanitizeNotebookForFirestore strictly obeys blueprint limits', () => {
  const session = createInitialSession();
  session.title = 'X'.repeat(400);
  session.modelId = 'M'.repeat(120);
  const payload = sanitizeNotebookForFirestore('user_123', session);

  assert.equal(payload.ownerId, 'user_123');
  assert.equal(payload.title.length, BLUEPRINT_LIMITS.NOTEBOOK_TITLE_MAX);
  assert.equal(payload.modelId.length, 64);
  assert.ok(payload.sourceCount <= BLUEPRINT_LIMITS.MAX_SOURCES_PER_NOTEBOOK);
  assert.ok(payload.studioCardCount <= BLUEPRINT_LIMITS.MAX_STUDIO_CARDS);
});
