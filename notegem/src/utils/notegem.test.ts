import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findPassageRange,
  verifyCitations,
  highlightPassageHtml,
  highlightSourceDocumentHtml,
  renderMarkdownWithCitations,
  countWords,
} from './citations';
import { cosineSimilarity, chunkSourceText, rankMatches } from './embeddings';
import { formatStudioCardMarkdown, sanitizeNotebookForFirestore } from './storage';
import {
  buildResearchSummaryFilename,
  collectResearchExcerpts,
  formatResearchSummaryMarkdown,
  sanitizeExportFilename,
} from './researchExport';
import { float32ToPcm16Base64, pcm16Base64ToFloat32 } from './audioPcm';
import { createInitialSession, SEED_SOURCES } from '../constants';

test('findPassageRange locates exact and whitespace-normalized passages', () => {
  const source = 'Line one.\n\nGiant tube worms lack a mouth and   digestive tract.';
  const exact = findPassageRange(source, 'Giant tube worms');
  assert.ok(exact);
  assert.equal(source.slice(exact.start, exact.end), 'Giant tube worms');

  const normalized = findPassageRange(source, 'lack a mouth and digestive tract.');
  assert.ok(normalized);
  assert.ok(source.slice(normalized.start, normalized.end).includes('digestive tract.'));

  const missing = findPassageRange(source, 'This fabricated passage never existed.');
  assert.equal(missing, null);
});

test('verifyCitations retains real passages and drops invented citations', () => {
  const verified = verifyCitations(
    [
      {
        index: 1,
        sourceId: 'src-deep-sea-hydrothermal',
        quote: 'Water exiting black smokers can reach 380 degrees Celsius',
      },
      {
        index: 2,
        sourceId: 'src-deep-sea-hydrothermal',
        quote: 'Completely hallucinated quote about Mars oceans',
      },
    ],
    SEED_SOURCES,
  );
  assert.equal(verified.length, 1);
  assert.equal(verified[0].index, 1);
  assert.equal(verified[0].verified, true);
});

test('highlightPassageHtml wraps verified quote in mark tag and escapes HTML', () => {
  const html = highlightPassageHtml('Hello <script>bad</script> world of science.', 'world of science.');
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('<mark class="cited-passage" id="cited-passage-anchor">world of science.</mark>'));
});

test('renderMarkdownWithCitations builds clickable buttons for verified citations', () => {
  const html = renderMarkdownWithCitations(
    'Chemosynthesis powers vent ecosystems [1].',
    [
      {
        index: 1,
        sourceId: 'src-deep-sea-hydrothermal',
        sourceTitle: 'Hydrothermal Vents',
        quote: 'powered by chemosynthesis',
        verified: true,
      },
    ],
    'msg-1',
  );
  assert.ok(html.includes('data-citation-index="1"'));
  assert.ok(html.includes('data-source-id="src-deep-sea-hydrothermal"'));
  assert.equal(countWords('one two   three'), 3);
});

test('cosineSimilarity and rankMatches rank closest embedding first', () => {
  assert.equal(Math.round(cosineSimilarity([1, 0], [1, 0]) * 1000), 1000);
  assert.equal(Math.round(cosineSimilarity([1, 0], [0, 1]) * 1000), 0);

  const chunks = chunkSourceText(SEED_SOURCES, 400);
  assert.ok(chunks.length >= 2);
  const ranked = rankMatches(
    [1, 0],
    chunks.slice(0, 2),
    [
      [0.2, 0.9],
      [0.98, 0.1],
    ],
    2,
  );
  assert.equal(ranked[0].sourceId, chunks[1].sourceId);
  assert.ok(ranked[0].score > ranked[1].score);
});

test('formatStudioCardMarkdown and sanitizeNotebookForFirestore obey blueprint limits', () => {
  const session = createInitialSession();
  session.title = 'A'.repeat(500);
  const sanitized = sanitizeNotebookForFirestore('uid-123', session);
  assert.equal(sanitized.title.length, 160);
  assert.equal(sanitized.ownerId, 'uid-123');

  const md = formatStudioCardMarkdown(session.studioCards[0]);
  assert.ok(md.includes('# Core Concepts Flashcards'));
  assert.ok(md.includes('Trophosome'));
});

test('PCM16 base64 round-trip preserves audio amplitude within int16 precision', () => {
  const input = new Float32Array([0, 0.5, -0.5, 0.95, -0.95]);
  const encoded = float32ToPcm16Base64(input);
  const decoded = pcm16Base64ToFloat32(encoded);
  assert.equal(decoded.length, input.length);
  for (let i = 0; i < input.length; i++) {
    assert.ok(Math.abs(decoded[i] - input[i]) < 0.001);
  }
});

test('collectResearchExcerpts and formatResearchSummaryMarkdown compile verified citations, highlights, notes, and structured source references', () => {
  const session = createInitialSession();
  session.title = 'Abyssal & Sleep Research';
  // Add a duplicate verified citation, an unverified citation, and a web grounding link
  session.messages.push({
    id: 'msg-extra',
    role: 'assistant',
    mode: 'grounded',
    createdAt: '2026-12-08T11:00:00.000Z',
    content: 'Extra check [1].',
    citations: [
      { ...session.messages[1].citations![0] },
      {
        index: 9,
        sourceId: 'src-deep-sea-hydrothermal',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
        quote: 'Unverified phantom quote',
        verified: false,
      },
    ],
    webLinks: [
      { title: 'NOAA Hydrothermal Vents', uri: 'https://oceanservice.noaa.gov/facts/vents.html' },
    ],
  });
  // Add an unreferenced source to test includeAllSources option
  session.sources.push({
    id: 'src-unreferenced',
    title: 'Oceanic Trench | Pressure Notes',
    kind: 'url',
    selected: false,
    wordCount: 92,
    createdAt: '2026-12-04T08:00:00.000Z',
    url: 'https://example.org/trench-pressure',
    content: 'Deep ocean trenches exceed 10,000 meters in depth.',
  });
  session.highlights = [
    {
      id: 'hl-1',
      sourceId: 'src-memory-consolidation',
      sourceTitle: 'Sleep Spindles & Memory Consolidation Review',
      text: 'thalamocortical sleep spindles (11 to 16 Hz bursts lasting 0.5 to 2 seconds)',
      note: 'Core frequency band for spindle nesting.',
      createdAt: '2026-12-09T02:00:00.000Z',
    },
  ];

  const excerpts = collectResearchExcerpts(session);
  assert.equal(excerpts.citedPassages.length, 3);
  assert.equal(excerpts.highlightedSnippets.length, 1);
  assert.equal(excerpts.structuredReferences.length, 2);
  assert.equal(excerpts.webReferences.length, 1);
  assert.equal(excerpts.totalCount, 4);
  assert.equal(excerpts.citedPassages[0].refKey, 'Ref 1');
  assert.equal(excerpts.highlightedSnippets[0].refKey, 'Ref 2');

  const md = formatResearchSummaryMarkdown(session, new Date('2026-12-09T10:30:00.000Z'));
  assert.ok(md.startsWith('---\ntitle: "Abyssal & Sleep Research — Research Summary"'));
  assert.ok(md.includes('source_references: 2'));
  assert.ok(md.includes('# Abyssal & Sleep Research — Research Summary'));
  assert.ok(md.includes('- **Cited Passages:** 3'));
  assert.ok(md.includes('- **Highlighted Snippets:** 1'));
  assert.ok(md.includes('- **Source References:** 2'));
  assert.ok(md.includes('## Cited Research Passages'));
  assert.ok(md.includes('## User Highlights'));
  assert.ok(md.includes('> Giant tube worms (Riftia pachyptila)'));
  assert.ok(md.includes('> thalamocortical sleep spindles (11 to 16 Hz bursts lasting 0.5 to 2 seconds)'));
  assert.ok(md.includes('- **Research Note:** Core frequency band for spindle nesting.'));
  assert.ok(md.includes('## Structured Source References'));
  assert.ok(md.includes('| Ref | Source Title | Format | Scope | Words | Cited | Highlights | Added |'));
  assert.ok(md.includes('### Detailed Citations'));
  assert.ok(md.includes('- **Citation Key:**'));
  assert.ok(md.includes('### Web Grounding References'));
  assert.ok(md.includes('[NOAA Hydrothermal Vents](https://oceanservice.noaa.gov/facts/vents.html)'));
  assert.ok(!md.includes('Unverified phantom quote'));
  assert.ok(!md.includes('Oceanic Trench'));

  // Test includeAllSources + pipe escaping + toggling off frontmatter & question context
  const fullMd = formatResearchSummaryMarkdown(session, new Date('2026-12-09T10:30:00.000Z'), {
    includeFrontmatter: false,
    includeAllSources: true,
    includeQuestionContext: false,
  });
  assert.ok(!fullMd.startsWith('---\n'));
  assert.ok(fullMd.includes('Oceanic Trench \\| Pressure Notes'));
  assert.ok(fullMd.includes('https://example.org/trench-pressure'));
  assert.ok(!fullMd.includes('Cited in response to:'));

  assert.equal(
    buildResearchSummaryFilename('Abyssal & Sleep Research!'),
    'abyssal-sleep-research-research-summary.md',
  );
  assert.equal(
    sanitizeExportFilename('  My Custom / Notes  ', 'Fallback'),
    'My-Custom-Notes.md',
  );
  assert.equal(
    sanitizeExportFilename('brief.md', 'Fallback'),
    'brief.md',
  );
});

test('highlightSourceDocumentHtml renders cited passage and non-overlapping saved highlights safely', () => {
  const doc = 'Alpha <tag> beta gamma delta epsilon.';
  const html = highlightSourceDocumentHtml(doc, 'beta', ['delta epsilon', 'beta gamma']);
  assert.ok(!html.includes('<tag>'));
  assert.ok(html.includes('<mark class="cited-passage" id="cited-passage-anchor">beta</mark>'));
  assert.ok(html.includes('<mark class="saved-highlight">delta epsilon</mark>'));
});

test('renderMarkdownWithCitations renders frontmatter, blockquotes, and pipe tables safely', () => {
  const md = [
    '---',
    'title: "Demo"',
    '---',
    '',
    '> Quoted <script>alert(1)</script> passage',
    '',
    '| Ref | Title |',
    '| --- | --- |',
    '| **Ref 1** | Source A \\| Part 1 |',
  ].join('\n');
  const html = renderMarkdownWithCitations(md, []);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('<blockquote'));
  assert.ok(html.includes('<table'));
  assert.ok(html.includes('Source A | Part 1'));
});
