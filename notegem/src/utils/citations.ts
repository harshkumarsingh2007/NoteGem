import type { Citation, SourceItem } from '../types.ts';

export interface PassageRange {
  start: number;
  end: number;
}

export function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Finds the exact (or whitespace/case-normalized) character range of `quote` inside `sourceText`.
 * Returns null if the quote does not genuinely appear in the source text.
 */
export function findPassageRange(sourceText: string, quote: string): PassageRange | null {
  const cleanQuote = quote.trim();
  if (!cleanQuote || !sourceText) return null;

  // 1. Exact match
  const exactIdx = sourceText.indexOf(cleanQuote);
  if (exactIdx !== -1) {
    return { start: exactIdx, end: exactIdx + cleanQuote.length };
  }

  // 2. Case-insensitive exact match
  const lowerIdx = sourceText.toLowerCase().indexOf(cleanQuote.toLowerCase());
  if (lowerIdx !== -1) {
    return { start: lowerIdx, end: lowerIdx + cleanQuote.length };
  }

  // 3. Whitespace-collapsed normalized matching mapped back to original indices
  const normalizedChars: string[] = [];
  const origIndices: number[] = [];
  let prevWasSpace = true;

  for (let i = 0; i < sourceText.length; i++) {
    const ch = sourceText[i];
    const isWs = /\s/.test(ch);
    if (isWs) {
      if (!prevWasSpace) {
        normalizedChars.push(' ');
        origIndices.push(i);
        prevWasSpace = true;
      }
    } else {
      normalizedChars.push(ch.toLowerCase());
      origIndices.push(i);
      prevWasSpace = false;
    }
  }

  const normalizedSource = normalizedChars.join('');
  const normalizedQuote = cleanQuote.replace(/\s+/g, ' ').trim().toLowerCase();
  if (normalizedQuote.length < 6) return null;

  const normIdx = normalizedSource.indexOf(normalizedQuote);
  if (normIdx !== -1) {
    const start = origIndices[normIdx];
    const lastNormIdx = Math.min(normIdx + normalizedQuote.length - 1, origIndices.length - 1);
    const end = origIndices[lastNormIdx] + 1;
    return { start, end };
  }

  // 4. Anchor match on first 8 words if quote has minor trailing punctuation differences
  const words = normalizedQuote.split(' ').filter(Boolean);
  if (words.length >= 6) {
    const prefix = words.slice(0, 6).join(' ');
    const prefixIdx = normalizedSource.indexOf(prefix);
    if (prefixIdx !== -1) {
      const start = origIndices[prefixIdx];
      const approxEndNorm = Math.min(
        prefixIdx + normalizedQuote.length - 1,
        origIndices.length - 1,
      );
      return { start, end: origIndices[approxEndNorm] + 1 };
    }
  }

  return null;
}

/**
 * Verifies raw structured citations returned by the model against the selected sources.
 * Drops any invented or unverifiable citation whose quote does not exist in its source.
 */
export function verifyCitations(
  rawCitations: Array<{ index?: number; sourceId?: string; quote?: string }>,
  sources: SourceItem[],
): Citation[] {
  const sourceById = new Map<string, SourceItem>();
  for (const s of sources) {
    sourceById.set(s.id, s);
  }

  const verified: Citation[] = [];
  for (let i = 0; i < rawCitations.length; i++) {
    const item = rawCitations[i];
    if (!item || typeof item.quote !== 'string' || !item.quote.trim()) continue;
    const targetSource = item.sourceId ? sourceById.get(item.sourceId) : undefined;

    if (targetSource && findPassageRange(targetSource.content, item.quote)) {
      verified.push({
        index: typeof item.index === 'number' && item.index > 0 ? item.index : verified.length + 1,
        sourceId: targetSource.id,
        sourceTitle: targetSource.title,
        quote: item.quote.trim(),
        verified: true,
      });
      continue;
    }

    // Fallback: check if the model mismatched sourceId but the exact quote exists in another selected source
    let matchedOther: SourceItem | null = null;
    for (const s of sources) {
      if (findPassageRange(s.content, item.quote)) {
        matchedOther = s;
        break;
      }
    }
    if (matchedOther) {
      verified.push({
        index: typeof item.index === 'number' && item.index > 0 ? item.index : verified.length + 1,
        sourceId: matchedOther.id,
        sourceTitle: matchedOther.title,
        quote: item.quote.trim(),
        verified: true,
      });
    }
  }

  return verified;
}

/**
 * Renders full source text with the cited passage wrapped in `<mark class="cited-passage" id="cited-passage-anchor">`.
 */
export function highlightPassageHtml(sourceText: string, quote?: string | null): string {
  if (!quote) {
    return escapeHtml(sourceText);
  }
  const range = findPassageRange(sourceText, quote);
  if (!range) {
    return escapeHtml(sourceText);
  }
  const before = escapeHtml(sourceText.slice(0, range.start));
  const match = escapeHtml(sourceText.slice(range.start, range.end));
  const after = escapeHtml(sourceText.slice(range.end));
  return `${before}<mark class="cited-passage" id="cited-passage-anchor">${match}</mark>${after}`;
}

/**
 * Renders full source text with both an optional cited passage (`cited-passage`)
 * and any saved user highlights (`saved-highlight`) wrapped cleanly in `<mark>` tags.
 * Overlapping ranges prioritize the cited passage first so HTML tags never nest or break.
 */
export function highlightSourceDocumentHtml(
  sourceText: string,
  citedQuote?: string | null,
  savedHighlights?: ReadonlyArray<string>,
): string {
  interface MarkedRange {
    start: number;
    end: number;
    kind: 'cited' | 'highlight';
  }

  const candidates: MarkedRange[] = [];

  if (citedQuote) {
    const citedRange = findPassageRange(sourceText, citedQuote);
    if (citedRange && citedRange.end > citedRange.start) {
      candidates.push({ ...citedRange, kind: 'cited' });
    }
  }

  if (savedHighlights && savedHighlights.length > 0) {
    for (const snippet of savedHighlights) {
      const range = findPassageRange(sourceText, snippet);
      if (range && range.end > range.start) {
        candidates.push({ ...range, kind: 'highlight' });
      }
    }
  }

  if (candidates.length === 0) {
    return escapeHtml(sourceText);
  }

  // Keep cited passage with highest priority, then add non-overlapping saved highlights
  const accepted: MarkedRange[] = [];
  for (const cand of candidates) {
    const overlaps = accepted.some((r) => cand.start < r.end && cand.end > r.start);
    if (!overlaps) {
      accepted.push(cand);
    }
  }

  accepted.sort((a, b) => a.start - b.start);

  let html = '';
  let cursor = 0;
  let anchored = false;

  for (const r of accepted) {
    if (r.start > cursor) {
      html += escapeHtml(sourceText.slice(cursor, r.start));
    }
    const segment = escapeHtml(sourceText.slice(r.start, r.end));
    if (r.kind === 'cited') {
      const idAttr = anchored ? '' : ' id="cited-passage-anchor"';
      anchored = true;
      html += `<mark class="cited-passage"${idAttr}>${segment}</mark>`;
    } else {
      html += `<mark class="saved-highlight">${segment}</mark>`;
    }
    cursor = r.end;
  }

  if (cursor < sourceText.length) {
    html += escapeHtml(sourceText.slice(cursor));
  }

  return html;
}

/**
 * Safe lightweight Markdown-to-HTML renderer with interactive `[n]` citation buttons.
 */
export function renderMarkdownWithCitations(
  markdown: string,
  citations?: Citation[],
  messageId?: string,
): string {
  const citationMap = new Map<number, Citation>();
  if (citations) {
    for (const c of citations) {
      citationMap.set(c.index, c);
    }
  }

  const lines = markdown.split(/\r?\n/);
  const blocks: string[] = [];
  let inCode = false;
  let codeLines: string[] = [];
  let listType: 'ul' | 'ol' | null = null;
  let listItems: string[] = [];
  let quoteLines: string[] = [];
  let tableLines: string[] = [];

  const flushList = () => {
    if (listType && listItems.length > 0) {
      blocks.push(`<${listType}>${listItems.join('')}</${listType}>`);
    }
    listType = null;
    listItems = [];
  };

  const renderInline = (text: string): string => {
    let safe = escapeHtml(text);
    // Inline code
    safe = safe.replace(/`([^`]+)`/g, '<code>$1</code>');
    // Bold
    safe = safe.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    // Italic (*text* or _text_)
    safe = safe.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    safe = safe.replace(/(^|[\s(])_([^_]+)_(?=[\s).,;:]|$)/g, '$1<em>$2</em>');
    // Links (safe http/https or internal #anchor only)
    safe = safe.replace(
      /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer" class="underline text-[var(--ng-royal)]">$1</a>',
    );
    safe = safe.replace(
      /\[([^\]]+)\]\((#[a-z0-9-]+)\)/gi,
      '<span class="font-medium text-[var(--ng-royal)]">$1</span>',
    );
    // Numbered inline citations [1], [2]
    safe = safe.replace(/\[(\d+)\]/g, (_m, numStr: string) => {
      const idx = Number(numStr);
      const cite = citationMap.get(idx);
      if (cite) {
        const msgAttr = messageId ? ` data-message-id="${escapeHtml(messageId)}"` : '';
        return `<button type="button" class="citation-btn" data-citation-index="${idx}" data-source-id="${escapeHtml(cite.sourceId)}"${msgAttr} aria-label="Open citation ${idx} from ${escapeHtml(cite.sourceTitle)}" title="${escapeHtml(cite.sourceTitle)}">[${idx}]</button>`;
      }
      return `<span class="font-mono-tabular text-xs text-[var(--ng-text-muted)]">[${idx}]</span>`;
    });
    return safe;
  };

  const flushQuote = () => {
    if (quoteLines.length > 0) {
      blocks.push(
        `<blockquote class="my-2 pl-3.5 py-1.5 border-l-2 border-[var(--ng-gold)] bg-[var(--ng-surface-alt)]/60 rounded-r-[4px] italic text-[var(--ng-text)]">${quoteLines.map((l) => renderInline(l)).join('<br />')}</blockquote>`,
      );
      quoteLines = [];
    }
  };

  const splitTableRow = (row: string): string[] => {
    const trimmedRow = row.trim().replace(/^\|/, '').replace(/\|$/, '');
    const cells: string[] = [];
    let current = '';
    for (let i = 0; i < trimmedRow.length; i++) {
      if (trimmedRow[i] === '\\' && trimmedRow[i + 1] === '|') {
        current += '|';
        i++;
      } else if (trimmedRow[i] === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += trimmedRow[i];
      }
    }
    cells.push(current.trim());
    return cells;
  };

  const flushTable = () => {
    if (tableLines.length === 0) return;
    if (tableLines.length >= 2 && /^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?$/.test(tableLines[1].trim())) {
      const headers = splitTableRow(tableLines[0]);
      const bodyRows = tableLines.slice(2).map(splitTableRow);
      blocks.push(
        `<div class="my-3 overflow-x-auto rounded-[6px] border border-[var(--ng-border)]">` +
          `<table class="w-full text-left border-collapse text-[12px]">` +
          `<thead class="bg-[var(--ng-surface-alt)] border-b border-[var(--ng-border)]"><tr>` +
          headers
            .map((h) => `<th class="px-2.5 py-2 font-semibold text-[var(--ng-navy)] whitespace-nowrap">${renderInline(h)}</th>`)
            .join('') +
          `</tr></thead><tbody>` +
          bodyRows
            .map(
              (r) =>
                `<tr class="border-b border-[var(--ng-border)]/70 last:border-b-0">${r
                  .map((c) => `<td class="px-2.5 py-1.5 text-[var(--ng-text)] align-top">${renderInline(c)}</td>`)
                  .join('')}</tr>`,
            )
            .join('') +
          `</tbody></table></div>`,
      );
    } else {
      for (const raw of tableLines) {
        blocks.push(`<p>${renderInline(raw)}</p>`);
      }
    }
    tableLines = [];
  };

  const flushAll = () => {
    flushList();
    flushQuote();
    flushTable();
  };

  // Detect optional YAML frontmatter at top of document
  let startLine = 0;
  if (lines.length >= 3 && lines[0].trim() === '---') {
    const endIdx = lines.slice(1).findIndex((l) => l.trim() === '---');
    if (endIdx > 0) {
      const fmLines = lines.slice(1, endIdx + 1);
      blocks.push(
        `<div class="mb-3 px-3 py-2 rounded-[5px] border border-[var(--ng-border)] bg-[var(--ng-surface-alt)]/70 font-mono-tabular text-[11px] text-[var(--ng-text-muted)] space-y-0.5">${fmLines
          .map((l) => `<div>${escapeHtml(l)}</div>`)
          .join('')}</div>`,
      );
      startLine = endIdx + 2;
    }
  }

  for (let i = startLine; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim().startsWith('```')) {
      flushAll();
      if (inCode) {
        blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        codeLines = [];
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }

    if (inCode) {
      codeLines.push(line);
      continue;
    }

    const trimmed = line.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }

    if (/^---+$/.test(trimmed)) {
      flushAll();
      blocks.push('<hr class="my-3 border-t border-[var(--ng-border)]" />');
      continue;
    }

    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 2) {
      flushList();
      flushQuote();
      tableLines.push(trimmed);
      continue;
    } else if (tableLines.length > 0) {
      flushTable();
    }

    if (trimmed.startsWith('>')) {
      flushList();
      quoteLines.push(trimmed.replace(/^>\s?/, ''));
      continue;
    } else if (quoteLines.length > 0) {
      flushQuote();
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushAll();
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*]\s+(.+)$/);
    if (ulMatch) {
      if (listType !== 'ul') {
        flushList();
        listType = 'ul';
      }
      listItems.push(`<li>${renderInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      if (listType !== 'ol') {
        flushList();
        listType = 'ol';
      }
      listItems.push(`<li>${renderInline(olMatch[1])}</li>`);
      continue;
    }

    flushAll();
    blocks.push(`<p>${renderInline(trimmed)}</p>`);
  }

  flushAll();
  if (inCode && codeLines.length > 0) {
    blocks.push(`<pre><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }

  return blocks.join('');
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}
