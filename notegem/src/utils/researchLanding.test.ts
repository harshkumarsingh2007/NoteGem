import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatResearchError,
  parseArxivAtomXml,
  splitWebsiteName,
  validateResearchTopic,
  WEBSITE_NAME,
} from './researchLanding.ts';

test('splitWebsiteName splits CamelCase and space-separated brand names cleanly', () => {
  assert.deepEqual(splitWebsiteName(WEBSITE_NAME), ['Research', 'Pilot']);
  assert.deepEqual(splitWebsiteName('Scholar Atlas'), ['Scholar ', 'Atlas']);
  assert.deepEqual(splitWebsiteName('NoteGem'), ['Note', 'Gem']);
  assert.deepEqual(splitWebsiteName('Single'), ['Single', '']);
});

test('validateResearchTopic enforces minimum 3 characters and trims whitespace', () => {
  assert.equal(validateResearchTopic('').valid, false);
  assert.equal(validateResearchTopic('  ai  ').valid, false);
  assert.equal(validateResearchTopic('RAG').valid, true);
  assert.equal(validateResearchTopic('  RAG vs.   long-context LLMs  ').normalized, 'RAG vs. long-context LLMs');
});

test('parseArxivAtomXml extracts structured arXiv paper metadata cleanly', () => {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
  <feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <id>http://arxiv.org/abs/2407.12345v1</id>
      <published>2024-07-18T17:00:00Z</published>
      <title>Retrieval-Augmented Generation vs. Long-Context\n  Transformers</title>
      <summary>We compare retrieval pipelines &amp; long-context windows across QA benchmarks.</summary>
      <author><name>Ada Lovelace</name></author>
      <author><name>Alan Turing</name></author>
      <category term="cs.CL" />
      <category term="cs.AI" />
    </entry>
  </feed>`;

  const papers = parseArxivAtomXml(sampleXml);
  assert.equal(papers.length, 1);
  assert.equal(papers[0].id, '2407.12345v1');
  assert.equal(papers[0].title, 'Retrieval-Augmented Generation vs. Long-Context Transformers');
  assert.equal(papers[0].published, '2024-07-18');
  assert.deepEqual(papers[0].authors, ['Ada Lovelace', 'Alan Turing']);
  assert.deepEqual(papers[0].categories, ['cs.CL', 'cs.AI']);
  assert.equal(papers[0].absUrl, 'https://arxiv.org/abs/2407.12345v1');
  assert.equal(papers[0].pdfUrl, 'https://arxiv.org/pdf/2407.12345v1');
  assert.match(papers[0].summary, /& long-context/);
});

test('formatResearchError produces clear 429 rate-limit messaging', () => {
  const msg = formatResearchError(429);
  assert.match(msg, /429|Rate limit/i);
});
