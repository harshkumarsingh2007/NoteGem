import type {
  HighlightedSnippet,
  NotebookSession,
  SourceItem,
  WebGroundingLink,
} from '../types.ts';

export interface ResearchExportOptions {
  includeFrontmatter?: boolean;
  includeCitedPassages?: boolean;
  includeHighlights?: boolean;
  includeAllSources?: boolean;
  includeQuestionContext?: boolean;
  includeWebLinks?: boolean;
}

export interface CollectedCitedPassage {
  sourceId: string;
  sourceTitle: string;
  refNumber: number;
  refKey: string;
  citationIndex: number;
  quote: string;
  questionContext?: string;
  createdAt?: string;
}

export interface CollectedHighlight extends HighlightedSnippet {
  refNumber: number;
  refKey: string;
}

export interface StructuredSourceReference {
  refNumber: number;
  refKey: string;
  sourceId: string;
  title: string;
  kind: string;
  selected: boolean;
  wordCount: number;
  createdAt: string;
  url?: string;
  citedCount: number;
  highlightCount: number;
  citationKey: string;
  formattedReference: string;
}

export interface ResearchExcerptCollection {
  citedPassages: CollectedCitedPassage[];
  highlightedSnippets: CollectedHighlight[];
  structuredReferences: StructuredSourceReference[];
  webReferences: WebGroundingLink[];
  totalCount: number;
}

const DEFAULT_EXPORT_OPTIONS: Required<ResearchExportOptions> = {
  includeFrontmatter: true,
  includeCitedPassages: true,
  includeHighlights: true,
  includeAllSources: false,
  includeQuestionContext: true,
  includeWebLinks: true,
};

function normalizeExcerptKey(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

function formatBlockquote(text: string): string {
  return text
    .trim()
    .split(/\r?\n/)
    .map((line) => (line.trim() ? `> ${line.trim()}` : '>'))
    .join('\n');
}

function escapeYamlScalar(value: string): string {
  const clean = value.replace(/\r?\n/g, ' ').trim();
  return `"${clean.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function escapeTableCell(value: string): string {
  return value.replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim();
}

function formatIsoDate(iso?: string): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '—';
  return parsed.toISOString().slice(0, 10);
}

function buildCitationKey(title: string, createdAt: string, fallbackNumber: number): string {
  const words = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2)
    .slice(0, 3);
  const yearMatch = createdAt.match(/^(\d{4})/);
  const year = yearMatch ? yearMatch[1] : String(new Date().getFullYear());
  const stem = words.length > 0 ? words.join('-') : `source-${fallbackNumber}`;
  return `${stem}-${year}`;
}

function buildFormattedReference(src: SourceItem, refKey: string): string {
  const added = formatIsoDate(src.createdAt);
  const kindLabel = src.kind.toUpperCase();
  const base = `[${refKey}] *${src.title.trim()}* (${kindLabel}, ${src.wordCount.toLocaleString()} words; added ${added}).`;
  return src.url ? `${base} Available at: ${src.url}` : base;
}

/**
 * Collects all verified cited passages (paired with their preceding prompt when available),
 * all user-highlighted text snippets, structured source references, and web grounding links,
 * deduplicating identical quotes per source.
 */
export function collectResearchExcerpts(
  session: NotebookSession,
  options: ResearchExportOptions = {},
): ResearchExcerptCollection {
  const opts = { ...DEFAULT_EXPORT_OPTIONS, ...options };
  const sourceById = new Map<string, SourceItem>();
  for (const s of session.sources) {
    sourceById.set(s.id, s);
  }

  const rawCited: Array<{
    sourceId: string;
    sourceTitle: string;
    citationIndex: number;
    quote: string;
    questionContext?: string;
    createdAt?: string;
  }> = [];
  const seenCitations = new Set<string>();
  const webReferences: WebGroundingLink[] = [];
  const seenWebUris = new Set<string>();

  for (let i = 0; i < session.messages.length; i++) {
    const msg = session.messages[i];
    if (msg.role !== 'assistant') continue;

    if (Array.isArray(msg.webLinks)) {
      for (const link of msg.webLinks) {
        const uri = link.uri?.trim();
        if (!uri || seenWebUris.has(uri)) continue;
        seenWebUris.add(uri);
        webReferences.push({
          title: link.title?.trim() || uri,
          uri,
        });
      }
    }

    if (!Array.isArray(msg.citations) || msg.citations.length === 0) {
      continue;
    }

    let questionContext: string | undefined;
    for (let j = i - 1; j >= 0; j--) {
      if (session.messages[j].role === 'user') {
        const cleanQ = session.messages[j].content.replace(/\s+/g, ' ').trim();
        if (cleanQ) questionContext = cleanQ;
        break;
      }
    }

    for (const cit of msg.citations) {
      if (!cit.verified || !cit.quote || !cit.quote.trim()) continue;
      const key = `${cit.sourceId}::${normalizeExcerptKey(cit.quote)}`;
      if (seenCitations.has(key)) continue;
      seenCitations.add(key);

      const resolvedTitle = sourceById.get(cit.sourceId)?.title || cit.sourceTitle || 'Untitled Source';
      rawCited.push({
        sourceId: cit.sourceId,
        sourceTitle: resolvedTitle,
        citationIndex: cit.index,
        quote: cit.quote.trim(),
        questionContext,
        createdAt: msg.createdAt,
      });
    }
  }

  const rawHighlights: HighlightedSnippet[] = [];
  const seenHighlights = new Set<string>();

  for (const hl of session.highlights ?? []) {
    const cleanText = hl.text?.trim();
    if (!cleanText) continue;
    const key = `${hl.sourceId}::${normalizeExcerptKey(cleanText)}`;
    if (seenHighlights.has(key)) continue;
    seenHighlights.add(key);

    const resolvedTitle = sourceById.get(hl.sourceId)?.title || hl.sourceTitle || 'Untitled Source';
    rawHighlights.push({
      ...hl,
      sourceTitle: resolvedTitle,
      text: cleanText,
      note: hl.note?.trim() || undefined,
    });
  }

  // Build deterministic ordered list of source IDs for structured references
  const orderedSourceIds: string[] = [];
  const addedIds = new Set<string>();
  const registerSourceId = (id: string) => {
    if (!addedIds.has(id)) {
      addedIds.add(id);
      orderedSourceIds.push(id);
    }
  };

  if (opts.includeCitedPassages) {
    for (const c of rawCited) registerSourceId(c.sourceId);
  }
  if (opts.includeHighlights) {
    for (const h of rawHighlights) registerSourceId(h.sourceId);
  }
  if (opts.includeAllSources || orderedSourceIds.length === 0) {
    for (const s of session.sources) registerSourceId(s.id);
  }

  const citedCountBySource = new Map<string, number>();
  for (const c of rawCited) {
    citedCountBySource.set(c.sourceId, (citedCountBySource.get(c.sourceId) ?? 0) + 1);
  }
  const highlightCountBySource = new Map<string, number>();
  for (const h of rawHighlights) {
    highlightCountBySource.set(h.sourceId, (highlightCountBySource.get(h.sourceId) ?? 0) + 1);
  }

  const refNumberBySourceId = new Map<string, number>();
  const structuredReferences: StructuredSourceReference[] = [];

  orderedSourceIds.forEach((sourceId) => {
    const src = sourceById.get(sourceId);
    const refNumber = structuredReferences.length + 1;
    const refKey = `Ref ${refNumber}`;
    refNumberBySourceId.set(sourceId, refNumber);

    if (src) {
      structuredReferences.push({
        refNumber,
        refKey,
        sourceId: src.id,
        title: src.title.trim() || 'Untitled Source',
        kind: src.kind.toUpperCase(),
        selected: src.selected,
        wordCount: src.wordCount,
        createdAt: src.createdAt,
        url: src.url,
        citedCount: citedCountBySource.get(src.id) ?? 0,
        highlightCount: highlightCountBySource.get(src.id) ?? 0,
        citationKey: buildCitationKey(src.title, src.createdAt, refNumber),
        formattedReference: buildFormattedReference(src, refKey),
      });
    } else {
      const fallbackTitle =
        rawCited.find((c) => c.sourceId === sourceId)?.sourceTitle ||
        rawHighlights.find((h) => h.sourceId === sourceId)?.sourceTitle ||
        'Archived Source';
      const fallbackCreated = new Date().toISOString();
      structuredReferences.push({
        refNumber,
        refKey,
        sourceId,
        title: fallbackTitle,
        kind: 'SOURCE',
        selected: false,
        wordCount: 0,
        createdAt: fallbackCreated,
        citedCount: citedCountBySource.get(sourceId) ?? 0,
        highlightCount: highlightCountBySource.get(sourceId) ?? 0,
        citationKey: buildCitationKey(fallbackTitle, fallbackCreated, refNumber),
        formattedReference: `[${refKey}] *${fallbackTitle}* (Archived notebook source).`,
      });
    }
  });

  const citedPassages: CollectedCitedPassage[] = rawCited.map((item) => {
    const refNumber = refNumberBySourceId.get(item.sourceId) ?? 0;
    return {
      ...item,
      refNumber,
      refKey: refNumber > 0 ? `Ref ${refNumber}` : 'Ref',
    };
  });

  const highlightedSnippets: CollectedHighlight[] = rawHighlights.map((item) => {
    const refNumber = refNumberBySourceId.get(item.sourceId) ?? 0;
    return {
      ...item,
      refNumber,
      refKey: refNumber > 0 ? `Ref ${refNumber}` : 'Ref',
    };
  });

  return {
    citedPassages,
    highlightedSnippets,
    structuredReferences,
    webReferences,
    totalCount: citedPassages.length + highlightedSnippets.length,
  };
}

/**
 * Formats all cited research passages, user highlights, and structured source references
 * in the notebook as a cleanly formatted, publication-ready Markdown summary file.
 */
export function formatResearchSummaryMarkdown(
  session: NotebookSession,
  exportedAt: Date = new Date(),
  options: ResearchExportOptions = {},
): string {
  const opts = { ...DEFAULT_EXPORT_OPTIONS, ...options };
  const { citedPassages, highlightedSnippets, structuredReferences, webReferences } =
    collectResearchExcerpts(session, opts);

  const activeCited = opts.includeCitedPassages ? citedPassages : [];
  const activeHighlights = opts.includeHighlights ? highlightedSnippets : [];
  const activeWebLinks = opts.includeWebLinks ? webReferences : [];

  const sourceById = new Map<string, SourceItem>();
  for (const s of session.sources) {
    sourceById.set(s.id, s);
  }

  const lines: string[] = [];
  const title = session.title.trim() || 'Research Notebook';
  const exportedIso = exportedAt.toISOString();
  const exportedUtc = `${exportedIso.replace('T', ' ').slice(0, 16)} UTC`;

  if (opts.includeFrontmatter) {
    lines.push('---');
    lines.push(`title: ${escapeYamlScalar(`${title} — Research Summary`)}`);
    lines.push(`notebook: ${escapeYamlScalar(title)}`);
    lines.push(`exported_at: ${escapeYamlScalar(exportedIso)}`);
    lines.push(`cited_passages: ${activeCited.length}`);
    lines.push(`user_highlights: ${activeHighlights.length}`);
    lines.push(`source_references: ${structuredReferences.length}`);
    lines.push('generator: "NoteGem Research Notebook"');
    lines.push('---');
    lines.push('');
  }

  lines.push(`# ${title} — Research Summary`);
  lines.push('');
  lines.push(`- **Exported:** ${exportedUtc}`);
  lines.push(`- **Cited Passages:** ${activeCited.length}`);
  lines.push(`- **Highlighted Snippets:** ${activeHighlights.length}`);
  lines.push(`- **Source References:** ${structuredReferences.length}`);
  lines.push('');

  // Quick table of contents
  lines.push('## Contents');
  lines.push('');
  if (opts.includeCitedPassages) {
    lines.push(`1. [Cited Research Passages](#cited-research-passages) (${activeCited.length})`);
  }
  if (opts.includeHighlights) {
    lines.push(`2. [User Highlights](#user-highlights) (${activeHighlights.length})`);
  }
  lines.push(`3. [Structured Source References](#structured-source-references) (${structuredReferences.length})`);
  lines.push('');
  lines.push('---');
  lines.push('');

  // Section 1: Cited Research Passages grouped by source
  if (opts.includeCitedPassages) {
    lines.push('## Cited Research Passages');
    lines.push('');
    if (activeCited.length === 0) {
      lines.push('_No verified cited passages recorded in this notebook yet._');
      lines.push('');
    } else {
      const bySource = new Map<
        string,
        { title: string; refKey: string; url?: string; items: CollectedCitedPassage[] }
      >();
      for (const item of activeCited) {
        const existing = bySource.get(item.sourceId);
        if (existing) {
          existing.items.push(item);
        } else {
          bySource.set(item.sourceId, {
            title: item.sourceTitle,
            refKey: item.refKey,
            url: sourceById.get(item.sourceId)?.url,
            items: [item],
          });
        }
      }

      for (const group of bySource.values()) {
        lines.push(`### ${group.title} (${group.refKey})`);
        if (group.url) {
          lines.push(`_Source URL: ${group.url}_`);
        }
        lines.push('');
        for (const item of group.items) {
          lines.push(`**[${item.citationIndex}] · ${item.refKey}**`);
          lines.push('');
          lines.push(formatBlockquote(item.quote));
          if (opts.includeQuestionContext && item.questionContext) {
            lines.push('');
            lines.push(`_Cited in response to: "${item.questionContext}"_`);
          }
          lines.push('');
        }
      }
    }
  }

  // Section 2: User Highlights grouped by source
  if (opts.includeHighlights) {
    lines.push('## User Highlights');
    lines.push('');
    if (activeHighlights.length === 0) {
      lines.push(
        '_No user highlights saved yet. Open any source in the Source Inspector, select text, and click Highlight Selection._',
      );
      lines.push('');
    } else {
      const bySource = new Map<
        string,
        { title: string; refKey: string; url?: string; items: CollectedHighlight[] }
      >();
      for (const item of activeHighlights) {
        const existing = bySource.get(item.sourceId);
        if (existing) {
          existing.items.push(item);
        } else {
          bySource.set(item.sourceId, {
            title: item.sourceTitle,
            refKey: item.refKey,
            url: sourceById.get(item.sourceId)?.url,
            items: [item],
          });
        }
      }

      for (const group of bySource.values()) {
        lines.push(`### ${group.title} (${group.refKey})`);
        if (group.url) {
          lines.push(`_Source URL: ${group.url}_`);
        }
        lines.push('');
        group.items.forEach((hl, idx) => {
          const savedDate = formatIsoDate(hl.createdAt);
          lines.push(`**Highlight ${idx + 1} · ${hl.refKey}** _(${savedDate})_`);
          lines.push('');
          lines.push(formatBlockquote(hl.text));
          if (hl.note) {
            lines.push('');
            lines.push(`- **Research Note:** ${hl.note}`);
          }
          lines.push('');
        });
      }
    }
  }

  // Section 3: Structured Source References
  lines.push('---');
  lines.push('');
  lines.push('## Structured Source References');
  lines.push('');

  if (structuredReferences.length === 0) {
    lines.push('_No sources in this notebook yet._');
    lines.push('');
  } else {
    lines.push('### Reference Index');
    lines.push('');
    lines.push('| Ref | Source Title | Format | Scope | Words | Cited | Highlights | Added |');
    lines.push('| --- | --- | --- | --- | ---: | ---: | ---: | --- |');
    for (const ref of structuredReferences) {
      const scope = ref.selected ? 'Included' : 'Excluded';
      lines.push(
        `| **${escapeTableCell(ref.refKey)}** | ${escapeTableCell(ref.title)} | ${escapeTableCell(ref.kind)} | ${scope} | ${ref.wordCount.toLocaleString()} | ${ref.citedCount} | ${ref.highlightCount} | ${formatIsoDate(ref.createdAt)} |`,
      );
    }
    lines.push('');

    lines.push('### Detailed Citations');
    lines.push('');
    for (const ref of structuredReferences) {
      lines.push(`#### ${ref.refKey} — ${ref.title}`);
      lines.push(`- **Citation Key:** \`${ref.citationKey}\``);
      lines.push(`- **Format:** ${ref.kind} · ${ref.wordCount.toLocaleString()} words`);
      lines.push(`- **Notebook Scope:** ${ref.selected ? 'Included in grounded context' : 'Excluded from grounded context'}`);
      lines.push(`- **Recorded Evidence:** ${ref.citedCount} cited ${ref.citedCount === 1 ? 'passage' : 'passages'}, ${ref.highlightCount} user ${ref.highlightCount === 1 ? 'highlight' : 'highlights'}`);
      lines.push(`- **Added:** ${formatIsoDate(ref.createdAt)}`);
      if (ref.url) {
        lines.push(`- **URL:** [${ref.url}](${ref.url})`);
      }
      lines.push(`- **Reference:** ${ref.formattedReference}`);
      lines.push('');
    }
  }

  if (activeWebLinks.length > 0) {
    lines.push('### Web Grounding References');
    lines.push('');
    activeWebLinks.forEach((link, idx) => {
      lines.push(`${idx + 1}. [${link.title}](${link.uri})`);
    });
    lines.push('');
  }

  return `${lines.join('\n').trimEnd()}\n`;
}

export function buildResearchSummaryFilename(notebookTitle: string): string {
  const slug = notebookTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return `${slug || 'notegem'}-research-summary.md`;
}

export function sanitizeExportFilename(rawFilename: string, fallbackTitle: string): string {
  const cleaned = rawFilename
    .trim()
    .replace(/\.md$/i, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  if (!cleaned) {
    return buildResearchSummaryFilename(fallbackTitle);
  }
  return `${cleaned}.md`;
}

export function downloadResearchSummaryMarkdown(
  session: NotebookSession,
  options: ResearchExportOptions = {},
  customFilename?: string,
): {
  filename: string;
  markdown: string;
  citedCount: number;
  highlightCount: number;
  referenceCount: number;
} {
  const excerpts = collectResearchExcerpts(session, options);
  const markdown = formatResearchSummaryMarkdown(session, new Date(), options);
  const filename = customFilename
    ? sanitizeExportFilename(customFilename, session.title)
    : buildResearchSummaryFilename(session.title);

  const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);

  return {
    filename,
    markdown,
    citedCount: options.includeCitedPassages === false ? 0 : excerpts.citedPassages.length,
    highlightCount: options.includeHighlights === false ? 0 : excerpts.highlightedSnippets.length,
    referenceCount: excerpts.structuredReferences.length,
  };
}
