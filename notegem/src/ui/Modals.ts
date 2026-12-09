import {
  fileToBase64,
  parseUploadedFile,
  parseUrlSource,
  pollResearch,
  requestImage,
  requestVideo,
  startResearch,
} from '../services/api.ts';
import { listGmailMessages, sendGmailMessage, type GmailMessagePreview } from '../services/gmail.ts';
import { store, type AppState } from '../state/store.ts';
import {
  escapeHtml,
  findPassageRange,
  highlightSourceDocumentHtml,
  renderMarkdownWithCitations,
} from '../utils/citations.ts';
import { collectResearchExcerpts } from '../utils/researchExport.ts';
import { renderExportSummaryModalBody } from './ExportModal.ts';
import { iconSvg } from './icons.ts';
import { liveVoiceController, renderLiveVoiceModalContent } from './LiveVoiceModal.ts';

// Local ephemeral modal state
let gmailMessages: GmailMessagePreview[] = [];
let gmailLoading = false;
let gmailError = '';
let gmailQuery = '';

let researchTopic = '';
let researchInteractionId: string | null = null;
let researchStatus = 'idle';
let researchThoughts: string[] = [];
let researchReport = '';
let researchError = '';
let researchTimer: number | null = null;

let mediaTab: 'image' | 'video' = 'image';
let mediaLoading = false;
let mediaError = '';
let generatedImageUrl = '';
let generatedImageBase64 = '';
let generatedImageMime = 'image/png';
let generatedImageCaption = '';
let generatedVideoUrl = '';

let emailTo = '';
let emailConfirmStep = false;
let emailSending = false;
let emailError = '';

function stopResearchPolling(): void {
  if (researchTimer !== null) {
    window.clearInterval(researchTimer);
    researchTimer = null;
  }
}

export function renderModalLayer(container: HTMLElement, state: AppState): void {
  const modal = state.activeModal;
  if (!modal) {
    liveVoiceController.stop();
    stopResearchPolling();
    emailConfirmStep = false;
    emailError = '';
    container.innerHTML = '';
    return;
  }

  let title = '';
  let maxWidth = 'max-w-2xl';
  if (modal.type === 'inspector') {
    const src = state.session.sources.find((s) => s.id === modal.sourceId);
    title = src?.title || 'Source Inspector';
    maxWidth = 'max-w-3xl';
  } else if (modal.type === 'export-summary') {
    title = 'Export Research Summary';
    maxWidth = 'max-w-4xl';
  } else if (modal.type === 'add-source') {
    title = 'Add Research Source';
  } else if (modal.type === 'live') {
    title = 'Live Voice & Speech Translation';
  } else if (modal.type === 'research') {
    title = 'Autonomous Deep Research';
    maxWidth = 'max-w-3xl';
  } else if (modal.type === 'media') {
    title = 'Media Lab · Image & Video';
    maxWidth = 'max-w-3xl';
  } else if (modal.type === 'gmail-send') {
    title = 'Share Studio Artifact via Gmail';
  }

  container.innerHTML = `
    <div
      id="ng-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ng-modal-title"
      class="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-center justify-center p-4"
    >
      <div class="w-full ${maxWidth} max-h-[88vh] flex flex-col rounded-[6px] border border-[var(--ng-border-strong)] border-t-2 border-t-[var(--ng-gold)] bg-[var(--ng-surface)] ng-dialog-shadow overflow-hidden">
        <div class="px-6 py-4 border-b border-[var(--ng-border)] flex items-center justify-between gap-3 shrink-0">
          <h2 id="ng-modal-title" class="font-serif-editorial text-[19px] font-semibold tracking-[-0.01em] text-[var(--ng-text)] truncate">${escapeHtml(title)}</h2>
          <button
            type="button"
            id="ng-modal-close"
            aria-label="Close modal"
            class="p-1.5 rounded-[4px] text-[var(--ng-text-muted)] hover:text-[var(--ng-text)] hover:bg-[var(--ng-surface-alt)] transition-colors"
          >
            ${iconSvg('x', 16)}
          </button>
        </div>
        <div id="ng-modal-body" class="flex-1 overflow-y-auto p-6"></div>
      </div>
    </div>
  `;

  const close = () => {
    liveVoiceController.stop();
    stopResearchPolling();
    store.closeModal();
  };

  container.querySelector('#ng-modal-close')?.addEventListener('click', close);
  container.querySelector('#ng-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target === e.currentTarget) close();
  });

  const bodyEl = container.querySelector<HTMLElement>('#ng-modal-body')!;

  if (modal.type === 'inspector') {
    renderInspectorBody(bodyEl, state, modal.sourceId, modal.highlightQuote, modal.citationIndex);
  } else if (modal.type === 'export-summary') {
    renderExportSummaryModalBody(bodyEl, state);
  } else if (modal.type === 'add-source') {
    renderAddSourceBody(bodyEl, modal.tab);
  } else if (modal.type === 'live') {
    renderLiveVoiceModalContent(bodyEl, state, modal.mode);
  } else if (modal.type === 'research') {
    renderDeepResearchBody(bodyEl, state);
  } else if (modal.type === 'media') {
    renderMediaLabBody(bodyEl);
  } else if (modal.type === 'gmail-send') {
    renderGmailSendBody(bodyEl, modal.subject, modal.body);
  }
}

function renderInspectorBody(
  body: HTMLElement,
  state: AppState,
  sourceId: string,
  highlightQuote?: string,
  citationIndex?: number,
  scrollToCitation = true,
): void {
  const source = state.session.sources.find((s) => s.id === sourceId);
  if (!source) {
    body.innerHTML = `<p class="text-[13px] text-[var(--ng-text-muted)]">Source not found.</p>`;
    return;
  }

  const sourceHighlights = (state.session.highlights ?? []).filter((h) => h.sourceId === source.id);
  const excerpts = collectResearchExcerpts(state.session);
  const matched = Boolean(highlightQuote && findPassageRange(source.content, highlightQuote));
  const html = highlightSourceDocumentHtml(
    source.content,
    highlightQuote,
    sourceHighlights.map((h) => h.text),
  );

  body.innerHTML = `
    <div class="space-y-4">
      <div class="sticky -top-6 z-10 -mx-6 -mt-6 px-6 py-3 bg-[var(--ng-surface)] border-b border-[var(--ng-border)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--ng-text-muted)]">
        <div class="flex items-center gap-2 flex-wrap">
          <span class="font-mono-tabular uppercase tracking-[0.08em] text-[10.5px] font-semibold text-[var(--ng-royal)]">${escapeHtml(source.kind)}</span>
          <span aria-hidden="true" class="text-[var(--ng-border-strong)]">·</span>
          <span class="font-mono-tabular">${source.wordCount.toLocaleString()} words</span>
          ${
            sourceHighlights.length > 0
              ? `<span aria-hidden="true" class="text-[var(--ng-border-strong)]">·</span><span class="font-mono-tabular text-[var(--ng-gold-text)]">${sourceHighlights.length} ${sourceHighlights.length === 1 ? 'highlight' : 'highlights'}</span>`
              : ''
          }
          ${
            source.url
              ? `<span aria-hidden="true" class="text-[var(--ng-border-strong)]">·</span><a href="${escapeHtml(source.url)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[var(--ng-royal)] hover:underline">${iconSvg('external', 13)}<span>Original URL</span></a>`
              : ''
          }
        </div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <input
            id="ng-highlight-note-input"
            type="text"
            maxlength="240"
            placeholder="Optional note for highlight…"
            aria-label="Optional research note for highlight"
            class="h-8 w-44 sm:w-52 px-2.5 rounded-[4px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] text-[var(--ng-text)] placeholder:text-[var(--ng-text-subtle)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
          <button
            type="button"
            id="ng-save-highlight-btn"
            class="inline-flex items-center gap-1.5 h-8 px-3 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[12px] font-medium transition-colors"
            title="Select any text in the document below, then click to save it as a highlighted snippet"
          >
            ${iconSvg('plus', 13)}
            <span>Highlight Selection</span>
          </button>
          <button
            type="button"
            id="ng-inspector-export-btn"
            class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[4px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface)] hover:bg-[var(--ng-surface-alt)] hover:border-[var(--ng-royal)] text-[12px] font-medium text-[var(--ng-text)] transition-colors"
            title="Preview and download cited passages, user highlights, and structured source references as Markdown"
          >
            <span class="text-[var(--ng-royal)]">${iconSvg('download', 13)}</span>
            <span>Export .md</span>
            ${
              excerpts.totalCount > 0
                ? `<span class="font-mono-tabular text-[11px] text-[var(--ng-gold-text)]">${excerpts.totalCount}</span>`
                : ''
            }
          </button>
        </div>
      </div>

      ${
        highlightQuote
          ? `
            <div class="p-3.5 rounded-[4px] border ${
              matched
                ? 'border-[var(--ng-gold)]/75 bg-[var(--ng-gold-soft)]/50 text-[var(--ng-text)]'
                : 'border-[var(--ng-border)] bg-[var(--ng-bg)] text-[var(--ng-text-muted)]'
            } text-[12.5px] leading-relaxed">
              <div class="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[var(--ng-gold-text)] mb-1">
                ${citationIndex ? `Citation [${citationIndex}]` : 'Highlighted Passage'} · ${matched ? 'Exact match highlighted below' : 'Closest excerpt'}
              </div>
              <p class="font-serif-editorial italic text-[14px] text-[var(--ng-text)]">“${escapeHtml(highlightQuote)}”</p>
            </div>
          `
          : ''
      }

      ${
        sourceHighlights.length > 0
          ? `
            <div class="p-3.5 rounded-[4px] border border-[var(--ng-border)] bg-[var(--ng-surface-alt)]/60 space-y-2">
              <div class="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-[var(--ng-royal)]">
                Saved Highlights (${sourceHighlights.length})
              </div>
              <ul class="space-y-2">
                ${sourceHighlights
                  .map(
                    (hl) => `
                      <li class="flex items-start justify-between gap-2 text-[12.5px] text-[var(--ng-text)] leading-relaxed">
                        <div class="min-w-0 space-y-0.5">
                          <div class="italic">“${escapeHtml(hl.text)}”</div>
                          ${
                            hl.note
                              ? `<div class="text-[11.5px] text-[var(--ng-text-muted)]"><strong class="font-semibold text-[var(--ng-navy)]">Note:</strong> ${escapeHtml(hl.note)}</div>`
                              : ''
                          }
                        </div>
                        <button
                          type="button"
                          data-remove-highlight="${escapeHtml(hl.id)}"
                          aria-label="Remove highlight"
                          title="Remove highlight"
                          class="p-1 rounded-[3px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-danger)] hover:bg-[var(--ng-danger)]/10 shrink-0 transition-colors"
                        >
                          ${iconSvg('x', 13)}
                        </button>
                      </li>
                    `,
                  )
                  .join('')}
              </ul>
            </div>
          `
          : `<p class="text-[12px] text-[var(--ng-text-subtle)]">Tip: Select any passage below, add an optional note, and click <strong>Highlight Selection</strong> to include it in your Markdown research summary.</p>`
      }

      <div id="ng-inspector-doc" class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] p-5 text-[14.5px] leading-[1.78] text-[var(--ng-text)] whitespace-pre-wrap font-normal">${html}</div>
    </div>
  `;

  body.querySelector('#ng-save-highlight-btn')?.addEventListener('click', () => {
    const docEl = body.querySelector<HTMLElement>('#ng-inspector-doc');
    const noteInput = body.querySelector<HTMLInputElement>('#ng-highlight-note-input');
    const selection = window.getSelection();
    const selectedText = selection?.toString().trim() ?? '';
    const insideDoc =
      Boolean(selection && selection.rangeCount > 0 && docEl && docEl.contains(selection.anchorNode));

    if (!selectedText || !insideDoc) {
      store.showToast('Select a passage inside the source text first, then click Highlight Selection.', 'info');
      return;
    }

    const saved = store.addHighlight(source.id, selectedText, noteInput?.value);
    if (saved) {
      selection?.removeAllRanges();
      renderInspectorBody(body, store.getState(), sourceId, highlightQuote, citationIndex, false);
    }
  });

  body.querySelector('#ng-inspector-export-btn')?.addEventListener('click', () => {
    store.openModal({ type: 'export-summary' });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-remove-highlight]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!btn.dataset.removeHighlight) return;
      store.removeHighlight(btn.dataset.removeHighlight);
      renderInspectorBody(body, store.getState(), sourceId, highlightQuote, citationIndex, false);
    });
  });

  if (scrollToCitation) {
    window.requestAnimationFrame(() => {
      const mark = body.querySelector<HTMLElement>('#cited-passage-anchor');
      if (mark) {
        mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    });
  }
}

function renderAddSourceBody(body: HTMLElement, activeTab: 'upload' | 'paste' | 'url' | 'gmail'): void {
  const tabs: Array<{ id: 'upload' | 'paste' | 'url' | 'gmail'; label: string; icon: string }> = [
    { id: 'upload', label: 'Upload File', icon: 'upload' },
    { id: 'paste', label: 'Paste Text', icon: 'file' },
    { id: 'url', label: 'Web URL', icon: 'link' },
    { id: 'gmail', label: 'Gmail Inbox', icon: 'mail' },
  ];

  body.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-wrap gap-1 border-b border-[var(--ng-border)]" role="tablist">
        ${tabs
          .map(
            (t) => `
              <button
                type="button"
                role="tab"
                aria-selected="${activeTab === t.id ? 'true' : 'false'}"
                data-intake-tab="${t.id}"
                class="inline-flex items-center gap-1.5 h-9 px-3.5 -mb-px text-[13px] font-medium border-b-2 transition-colors ${
                  activeTab === t.id
                    ? 'border-[var(--ng-gold)] text-[var(--ng-text)] bg-[var(--ng-surface-alt)]/60 rounded-t-[4px]'
                    : 'border-transparent text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]'
                }"
              >
                <span class="${activeTab === t.id ? 'text-[var(--ng-royal)]' : ''}">${iconSvg(t.icon, 14)}</span>
                <span>${t.label}</span>
              </button>
            `,
          )
          .join('')}
      </div>

      <div id="ng-intake-panel"></div>
    </div>
  `;

  body.querySelectorAll<HTMLButtonElement>('[data-intake-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTab = btn.dataset.intakeTab as 'upload' | 'paste' | 'url' | 'gmail';
      store.openModal({ type: 'add-source', tab: nextTab });
    });
  });

  const panel = body.querySelector<HTMLElement>('#ng-intake-panel')!;

  if (activeTab === 'upload') {
    panel.innerHTML = `
      <div class="space-y-3">
        <label class="flex flex-col items-center justify-center gap-2.5 p-9 rounded-[6px] border border-dashed border-[var(--ng-border-strong)] hover:border-[var(--ng-royal)] bg-[var(--ng-bg)] cursor-pointer transition-colors">
          <span class="w-10 h-10 rounded-[4px] border border-[var(--ng-border)] bg-[var(--ng-surface)] text-[var(--ng-royal)] flex items-center justify-center ng-card-shadow">${iconSvg('upload', 18)}</span>
          <span class="font-serif-editorial text-[16px] font-semibold text-[var(--ng-text)]">Choose PDF, DOCX, TXT, or Markdown files</span>
          <span class="text-[12.5px] text-[var(--ng-text-muted)]">Documents are parsed and indexed for verifiable grounded citations</span>
          <input id="ng-modal-file-input" type="file" accept=".pdf,.txt,.md,.docx" multiple class="sr-only" />
        </label>
        <p id="ng-upload-status" class="text-[12px] text-[var(--ng-text-muted)]"></p>
      </div>
    `;
    const input = panel.querySelector<HTMLInputElement>('#ng-modal-file-input');
    const status = panel.querySelector<HTMLElement>('#ng-upload-status')!;
    input?.addEventListener('change', async () => {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) return;
      status.textContent = 'Parsing files…';
      try {
        for (const file of files) {
          const parsed = await parseUploadedFile(file);
          store.addSource(parsed);
        }
        store.closeModal();
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : 'Failed to parse file.';
        status.className = 'text-[12px] text-[var(--ng-danger)]';
      }
    });
    return;
  }

  if (activeTab === 'paste') {
    panel.innerHTML = `
      <form id="ng-paste-form" class="space-y-3.5">
        <div>
          <label for="ng-paste-title" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Source title</label>
          <input
            id="ng-paste-title"
            type="text"
            required
            maxlength="200"
            placeholder="e.g., Lecture 04 — Quantum Decoherence Notes"
            class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
        </div>
        <div>
          <label for="ng-paste-content" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Content</label>
          <textarea
            id="ng-paste-content"
            rows="8"
            required
            placeholder="Paste notes, paper excerpts, or transcripts here…"
            class="w-full p-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)] leading-relaxed"
          ></textarea>
        </div>
        <div class="flex justify-end gap-2">
          <button type="submit" class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium transition-colors">Add Source</button>
        </div>
      </form>
    `;
    panel.querySelector<HTMLFormElement>('#ng-paste-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const title = panel.querySelector<HTMLInputElement>('#ng-paste-title')!.value;
      const content = panel.querySelector<HTMLTextAreaElement>('#ng-paste-content')!.value;
      if (store.addSource({ title, kind: 'paste', content })) {
        store.closeModal();
      }
    });
    return;
  }

  if (activeTab === 'url') {
    panel.innerHTML = `
      <form id="ng-url-form" class="space-y-3.5">
        <div>
          <label for="ng-url-input" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Public article or documentation URL</label>
          <input
            id="ng-url-input"
            type="url"
            required
            placeholder="https://example.org/research-article"
            class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
        </div>
        <p id="ng-url-status" class="text-[12px] text-[var(--ng-text-muted)]"></p>
        <div class="flex justify-end">
          <button type="submit" id="ng-url-submit" class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium transition-colors">Fetch &amp; Add</button>
        </div>
      </form>
    `;
    panel.querySelector<HTMLFormElement>('#ng-url-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const url = panel.querySelector<HTMLInputElement>('#ng-url-input')!.value.trim();
      const btn = panel.querySelector<HTMLButtonElement>('#ng-url-submit')!;
      const status = panel.querySelector<HTMLElement>('#ng-url-status')!;
      btn.disabled = true;
      status.textContent = 'Fetching article text…';
      status.className = 'text-[12px] text-[var(--ng-text-muted)]';
      try {
        const parsed = await parseUrlSource(url);
        store.addSource({ title: parsed.title, kind: 'url', content: parsed.content, url });
        store.closeModal();
      } catch (err) {
        status.textContent = err instanceof Error ? err.message : 'Unable to fetch URL.';
        status.className = 'text-[12px] text-[var(--ng-danger)]';
        btn.disabled = false;
      }
    });
    return;
  }

  // Gmail Inbox Import tab
  panel.innerHTML = `
    <div class="space-y-3.5">
      <form id="ng-gmail-search" class="flex gap-2">
        <input
          id="ng-gmail-query"
          type="text"
          value="${escapeHtml(gmailQuery)}"
          placeholder="Search Gmail (e.g., research, newsletter, syllabus)…"
          class="flex-1 h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
        />
        <button type="submit" ${gmailLoading ? 'disabled' : ''} class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium transition-colors">
          ${gmailLoading ? 'Loading…' : 'Load Emails'}
        </button>
      </form>
      ${
        gmailError
          ? `<div class="p-3 rounded-[4px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)]">${escapeHtml(gmailError)}</div>`
          : ''
      }
      <div class="space-y-2 max-h-72 overflow-y-auto">
        ${
          gmailMessages.length === 0
            ? `<p class="text-[12.5px] text-[var(--ng-text-muted)] leading-relaxed">Click “Load Emails” to authorize Gmail (read-only) and select correspondence to import as notebook sources.</p>`
            : gmailMessages
                .map(
                  (m, idx) => `
                    <div class="p-3 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] flex items-start justify-between gap-3">
                      <div class="min-w-0">
                        <div class="text-[13px] font-semibold text-[var(--ng-text)] truncate">${escapeHtml(m.subject)}</div>
                        <div class="text-[11px] text-[var(--ng-text-subtle)] truncate">${escapeHtml(m.from)}</div>
                        <p class="mt-1 text-[12px] text-[var(--ng-text-muted)] line-clamp-2">${escapeHtml(m.snippet)}</p>
                      </div>
                      <button
                        type="button"
                        data-gmail-import="${idx}"
                        class="shrink-0 h-8 px-3 rounded-[4px] border border-[var(--ng-royal)]/60 bg-[var(--ng-surface)] text-[var(--ng-royal)] text-[12px] font-medium hover:bg-[var(--ng-primary)] hover:border-[var(--ng-primary)] hover:text-[#FAF9F6] transition-colors"
                      >
                        Import
                      </button>
                    </div>
                  `,
                )
                .join('')
        }
      </div>
    </div>
  `;

  panel.querySelector<HTMLFormElement>('#ng-gmail-search')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    gmailQuery = panel.querySelector<HTMLInputElement>('#ng-gmail-query')!.value;
    gmailLoading = true;
    gmailError = '';
    renderAddSourceBody(body, 'gmail');
    try {
      gmailMessages = await listGmailMessages(gmailQuery);
    } catch (err) {
      gmailError = err instanceof Error ? err.message : 'Unable to read Gmail inbox.';
    } finally {
      gmailLoading = false;
      renderAddSourceBody(body, 'gmail');
    }
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-gmail-import]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = gmailMessages[Number(btn.dataset.gmailImport)];
      if (!m) return;
      const content = `Subject: ${m.subject}\nFrom: ${m.from}\nDate: ${m.date}\n\n${m.body}`;
      store.addSource({ title: m.subject, kind: 'gmail', content });
      store.closeModal();
    });
  });
}

function renderDeepResearchBody(body: HTMLElement, state: AppState): void {
  const isBusy = researchStatus === 'in_progress' || researchStatus === 'starting';

  body.innerHTML = `
    <div class="space-y-4">
      <p class="text-[13.5px] text-[var(--ng-text-muted)] leading-relaxed">
        Launch an autonomous multi-step Gemini Deep Research agent to investigate a topic across the web and synthesize a comprehensive report you can add directly into your notebook.
      </p>

      <form id="ng-research-form" class="flex gap-2">
        <input
          id="ng-research-topic"
          type="text"
          value="${escapeHtml(researchTopic)}"
          required
          placeholder="e.g., Compare hydrothermal vent chemosynthesis with subsurface ocean worlds like Europa"
          class="flex-1 h-10 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
        />
        <button
          type="submit"
          ${isBusy ? 'disabled' : ''}
          class="h-10 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium disabled:opacity-50 shrink-0 transition-colors"
        >
          ${isBusy ? 'Researching…' : 'Start Research'}
        </button>
      </form>

      ${
        researchError
          ? `<div class="p-3 rounded-[4px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)]">${escapeHtml(researchError)}</div>`
          : ''
      }

      ${
        isBusy
          ? `
            <div class="p-4 rounded-[6px] border border-[var(--ng-royal)]/45 bg-[var(--ng-bg)] space-y-2">
              <div class="flex items-center gap-2 text-[13px] font-medium text-[var(--ng-text)]">
                <span class="w-4 h-4 rounded-full border-2 border-[var(--ng-royal)] border-t-transparent animate-spin"></span>
                <span>Deep Research Agent running (${escapeHtml(researchStatus)})…</span>
              </div>
              ${
                researchThoughts.length > 0
                  ? `<ul class="text-[12px] text-[var(--ng-text-muted)] list-disc pl-5 space-y-1">${researchThoughts
                      .slice(-4)
                      .map((t) => `<li>${escapeHtml(t)}</li>`)
                      .join('')}</ul>`
                  : `<p class="text-[12px] text-[var(--ng-text-muted)]">Planning search queries and gathering literature…</p>`
              }
            </div>
          `
          : ''
      }

      ${
        researchReport
          ? `
            <div class="space-y-3">
              <div class="flex items-center justify-between gap-2">
                <span class="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[var(--ng-gold-text)]">Research Report Ready</span>
                <button
                  type="button"
                  id="ng-research-add-source"
                  class="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[12px] font-medium"
                >
                  ${iconSvg('plus', 13)}
                  <span>Add Report as Source</span>
                </button>
              </div>
              <div class="p-5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] prose-notegem text-[13.5px] text-[var(--ng-text)] max-h-80 overflow-y-auto">
                ${renderMarkdownWithCitations(researchReport, [])}
              </div>
            </div>
          `
          : ''
      }
    </div>
  `;

  body.querySelector<HTMLFormElement>('#ng-research-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    researchTopic = body.querySelector<HTMLInputElement>('#ng-research-topic')!.value.trim();
    if (!researchTopic) return;
    stopResearchPolling();
    researchStatus = 'starting';
    researchError = '';
    researchReport = '';
    researchThoughts = [];
    renderDeepResearchBody(body, state);

    const contextSummary = state.session.sources
      .filter((s) => s.selected)
      .map((s) => s.title)
      .join(', ');

    try {
      const started = await startResearch(researchTopic, contextSummary);
      researchInteractionId = started.id;
      researchStatus = started.status || 'in_progress';
      renderDeepResearchBody(body, state);

      researchTimer = window.setInterval(async () => {
        if (!researchInteractionId) return;
        try {
          const poll = await pollResearch(researchInteractionId);
          researchStatus = poll.status;
          if (poll.thoughts) researchThoughts = poll.thoughts;
          if (poll.status === 'completed') {
            stopResearchPolling();
            researchReport = poll.report || 'Research completed with no text output.';
          } else if (poll.status === 'failed' || poll.status === 'cancelled') {
            stopResearchPolling();
            researchError = poll.error || 'Deep research stopped before completing.';
          }
          renderDeepResearchBody(body, store.getState());
        } catch (err) {
          stopResearchPolling();
          researchStatus = 'failed';
          researchError = err instanceof Error ? err.message : 'Polling failed.';
          renderDeepResearchBody(body, store.getState());
        }
      }, 3000);
    } catch (err) {
      researchStatus = 'idle';
      researchError = err instanceof Error ? err.message : 'Could not start Deep Research.';
      renderDeepResearchBody(body, state);
    }
  });

  body.querySelector('#ng-research-add-source')?.addEventListener('click', () => {
    if (!researchReport) return;
    store.addSource({
      title: `Deep Research: ${researchTopic.slice(0, 120)}`,
      kind: 'research',
      content: researchReport,
    });
    store.closeModal();
  });
}

function renderMediaLabBody(body: HTMLElement): void {
  body.innerHTML = `
    <div class="space-y-4">
      <div class="inline-flex p-0.5 rounded-[4px] bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]">
        <button
          type="button"
          data-media-tab="image"
          class="inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[13px] font-medium transition-colors ${
            mediaTab === 'image' ? 'bg-[var(--ng-primary)] text-[#FAF9F6]' : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]'
          }"
        >
          ${iconSvg('image', 14)}
          <span>Create / Edit Image</span>
        </button>
        <button
          type="button"
          data-media-tab="video"
          class="inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[13px] font-medium transition-colors ${
            mediaTab === 'video' ? 'bg-[var(--ng-primary)] text-[#FAF9F6]' : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]'
          }"
        >
          ${iconSvg('video', 14)}
          <span>Animate Image to Video</span>
        </button>
      </div>

      ${
        mediaError
          ? `<div class="p-3 rounded-[4px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)]">${escapeHtml(mediaError)}</div>`
          : ''
      }

      ${
        mediaTab === 'image'
          ? `
            <form id="ng-image-form" class="space-y-3.5">
              <div>
                <label for="ng-img-prompt" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Visual diagram or edit prompt</label>
                <textarea id="ng-img-prompt" rows="3" required placeholder="e.g., Clean scientific cross-section diagram of a deep-sea hydrothermal black smoker chimney with giant tube worms, minimalist scholarly illustration" class="w-full p-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"></textarea>
              </div>
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label for="ng-img-aspect" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Aspect Ratio</label>
                  <select id="ng-img-aspect" class="w-full h-9 px-2.5 rounded-[4px] bg-[var(--ng-bg)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)]">
                    <option value="16:9">16:9 Landscape</option>
                    <option value="1:1">1:1 Square</option>
                    <option value="4:3">4:3 Presentation</option>
                    <option value="9:16">9:16 Vertical</option>
                  </select>
                </div>
                <div>
                  <label for="ng-img-size" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Resolution</label>
                  <select id="ng-img-size" class="w-full h-9 px-2.5 rounded-[4px] bg-[var(--ng-bg)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)]">
                    <option value="1K">1K</option>
                    <option value="2K">2K</option>
                  </select>
                </div>
                <div>
                  <label for="ng-img-ref" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Optional image to edit</label>
                  <input id="ng-img-ref" type="file" accept="image/*" class="w-full text-[12px] text-[var(--ng-text-muted)] pt-1" />
                </div>
              </div>
              <div class="flex justify-end">
                <button type="submit" ${mediaLoading ? 'disabled' : ''} class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium disabled:opacity-50 transition-colors">
                  ${mediaLoading ? 'Generating image…' : 'Generate Image'}
                </button>
              </div>
            </form>

            ${
              generatedImageUrl
                ? `
                  <div class="space-y-3 pt-3 border-t border-[var(--ng-border)]">
                    <img src="${escapeHtml(generatedImageUrl)}" alt="Generated visual" referrerpolicy="no-referrer" class="w-full max-h-80 object-contain rounded-[4px] border border-[var(--ng-border)] bg-[var(--ng-bg)]" />
                    <div class="flex justify-end gap-2">
                      <button type="button" id="ng-save-img-studio" class="h-8 px-3.5 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[12px] font-medium">Save to Studio</button>
                    </div>
                  </div>
                `
                : ''
            }
          `
          : `
            <form id="ng-video-form" class="space-y-3.5">
              <div>
                <label for="ng-vid-file" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Source image ${generatedImageBase64 ? '(or reuse generated image above)' : '(required)'}</label>
                <input id="ng-vid-file" type="file" accept="image/*" class="w-full text-[12px] text-[var(--ng-text-muted)]" />
              </div>
              <div>
                <label for="ng-vid-prompt" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Motion &amp; camera prompt</label>
                <textarea id="ng-vid-prompt" rows="2" required placeholder="Slow cinematic camera push-in with gentle ambient particles drifting upward" class="w-full p-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"></textarea>
              </div>
              <div class="flex items-center justify-between gap-3">
                <select id="ng-vid-aspect" aria-label="Video aspect ratio" class="h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)]">
                  <option value="16:9">16:9 Landscape</option>
                  <option value="9:16">9:16 Portrait</option>
                </select>
                <button type="submit" ${mediaLoading ? 'disabled' : ''} class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium disabled:opacity-50 transition-colors">
                  ${mediaLoading ? 'Animating video…' : 'Animate to Video'}
                </button>
              </div>
            </form>

            ${
              generatedVideoUrl
                ? `
                  <div class="space-y-3 pt-3 border-t border-[var(--ng-border)]">
                    <video controls playsinline src="${escapeHtml(generatedVideoUrl)}" class="w-full max-h-80 rounded-[4px] border border-[var(--ng-border)] bg-black"></video>
                    <div class="flex justify-end">
                      <button type="button" id="ng-save-vid-studio" class="h-8 px-3.5 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[12px] font-medium">Save to Studio</button>
                    </div>
                  </div>
                `
                : ''
            }
          `
      }
    </div>
  `;

  body.querySelectorAll<HTMLButtonElement>('[data-media-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      mediaTab = btn.dataset.mediaTab === 'video' ? 'video' : 'image';
      mediaError = '';
      renderMediaLabBody(body);
    });
  });

  body.querySelector<HTMLFormElement>('#ng-image-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const prompt = body.querySelector<HTMLTextAreaElement>('#ng-img-prompt')!.value.trim();
    const aspectRatio = body.querySelector<HTMLSelectElement>('#ng-img-aspect')!.value;
    const imageSize = body.querySelector<HTMLSelectElement>('#ng-img-size')!.value;
    const refFile = body.querySelector<HTMLInputElement>('#ng-img-ref')?.files?.[0];

    mediaLoading = true;
    mediaError = '';
    renderMediaLabBody(body);

    try {
      const refBase64 = refFile ? await fileToBase64(refFile) : undefined;
      const res = await requestImage({
        prompt,
        aspectRatio,
        imageSize,
        referenceImageBase64: refBase64,
        referenceMimeType: refFile?.type || 'image/png',
      });
      generatedImageUrl = res.imageDataUrl;
      generatedImageCaption = res.caption || prompt;
      const commaIdx = res.imageDataUrl.indexOf(',');
      if (commaIdx > -1) {
        generatedImageBase64 = res.imageDataUrl.slice(commaIdx + 1);
        const m = res.imageDataUrl.match(/^data:([^;]+);/);
        generatedImageMime = m?.[1] || 'image/png';
      }
    } catch (err) {
      mediaError = err instanceof Error ? err.message : 'Image generation failed.';
    } finally {
      mediaLoading = false;
      renderMediaLabBody(body);
    }
  });

  body.querySelector('#ng-save-img-studio')?.addEventListener('click', () => {
    if (!generatedImageUrl) return;
    store.addCustomStudioCard({
      id: `studio-img-${Date.now().toString(36)}`,
      kind: 'image',
      title: 'Visual Concept Diagram',
      markdown: generatedImageCaption,
      imageDataUrl: generatedImageUrl,
      createdAt: new Date().toISOString(),
      sourceIds: store.getState().session.sources.filter((s) => s.selected).map((s) => s.id),
    });
    store.closeModal();
  });

  body.querySelector<HTMLFormElement>('#ng-video-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const file = body.querySelector<HTMLInputElement>('#ng-vid-file')?.files?.[0];
    const prompt = body.querySelector<HTMLTextAreaElement>('#ng-vid-prompt')!.value.trim();
    const aspectRatio = (body.querySelector<HTMLSelectElement>('#ng-vid-aspect')!.value === '9:16'
      ? '9:16'
      : '16:9') as '16:9' | '9:16';

    let b64 = generatedImageBase64;
    let mime = generatedImageMime;
    if (file) {
      b64 = await fileToBase64(file);
      mime = file.type || 'image/png';
    }
    if (!b64) {
      mediaError = 'Upload an image or generate one in the Image tab first.';
      renderMediaLabBody(body);
      return;
    }

    mediaLoading = true;
    mediaError = '';
    renderMediaLabBody(body);

    try {
      const res = await requestVideo({ imageBase64: b64, mimeType: mime, prompt, aspectRatio });
      generatedVideoUrl = res.videoDataUrl;
    } catch (err) {
      mediaError = err instanceof Error ? err.message : 'Video animation failed.';
    } finally {
      mediaLoading = false;
      renderMediaLabBody(body);
    }
  });

  body.querySelector('#ng-save-vid-studio')?.addEventListener('click', () => {
    if (!generatedVideoUrl) return;
    store.addCustomStudioCard({
      id: `studio-vid-${Date.now().toString(36)}`,
      kind: 'video',
      title: 'Animated Research Clip',
      markdown: 'Generated via Media Lab image-to-video animation.',
      videoDataUrl: generatedVideoUrl,
      createdAt: new Date().toISOString(),
      sourceIds: store.getState().session.sources.filter((s) => s.selected).map((s) => s.id),
    });
    store.closeModal();
  });
}

function renderGmailSendBody(body: HTMLElement, initialSubject: string, initialBody: string): void {
  body.innerHTML = `
    <div class="space-y-4">
      <div class="space-y-3">
        <div>
          <label for="ng-email-to" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Recipient email</label>
          <input
            id="ng-email-to"
            type="email"
            required
            value="${escapeHtml(emailTo)}"
            ${emailConfirmStep ? 'readonly' : ''}
            placeholder="colleague@university.edu"
            class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
        </div>
        <div>
          <label for="ng-email-subject" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Subject</label>
          <input
            id="ng-email-subject"
            type="text"
            value="${escapeHtml(initialSubject)}"
            ${emailConfirmStep ? 'readonly' : ''}
            class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
        </div>
        <div>
          <label for="ng-email-body" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Message preview</label>
          <textarea
            id="ng-email-body"
            rows="6"
            ${emailConfirmStep ? 'readonly' : ''}
            class="w-full p-3 rounded-[4px] bg-[var(--ng-bg)] focus:bg-[var(--ng-surface)] border border-[var(--ng-border-strong)] text-[12px] font-mono-tabular text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          >${escapeHtml(initialBody)}</textarea>
        </div>
      </div>

      ${
        emailError
          ? `<div class="p-3 rounded-[4px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)]">${escapeHtml(emailError)}</div>`
          : ''
      }

      ${
        emailConfirmStep
          ? `
            <div class="p-4 rounded-[6px] border border-[var(--ng-gold)]/75 bg-[var(--ng-gold-soft)]/50 text-[13px] text-[var(--ng-text)] space-y-2">
              <p class="font-semibold">Confirm email dispatch</p>
              <p class="text-[12.5px] text-[var(--ng-text-muted)] leading-relaxed">
                This will send an email from your signed-in Gmail account to <strong class="text-[var(--ng-text)]">${escapeHtml(emailTo)}</strong>. Please verify the recipient and content before confirming.
              </p>
              <div class="flex justify-end gap-2 pt-1">
                <button type="button" id="ng-email-back" class="h-8 px-3 rounded-[4px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface)] text-[12px] text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]">Edit</button>
                <button type="button" id="ng-email-confirm-send" ${emailSending ? 'disabled' : ''} class="h-8 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[12px] font-medium">
                  ${emailSending ? 'Sending…' : 'Confirm & Send Email'}
                </button>
              </div>
            </div>
          `
          : `
            <div class="flex justify-end gap-2">
              <button type="button" id="ng-email-cancel" class="h-9 px-3.5 rounded-[4px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface)] text-[13px] text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]">Cancel</button>
              <button type="button" id="ng-email-review" class="h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium">Review &amp; Confirm</button>
            </div>
          `
      }
    </div>
  `;

  body.querySelector('#ng-email-cancel')?.addEventListener('click', () => store.closeModal());

  body.querySelector('#ng-email-review')?.addEventListener('click', () => {
    const toVal = body.querySelector<HTMLInputElement>('#ng-email-to')!.value.trim();
    const subjVal = body.querySelector<HTMLInputElement>('#ng-email-subject')!.value.trim();
    const bodyVal = body.querySelector<HTMLTextAreaElement>('#ng-email-body')!.value;
    if (!toVal || !toVal.includes('@')) {
      emailError = 'Please enter a valid recipient email address.';
      renderGmailSendBody(body, subjVal, bodyVal);
      return;
    }
    emailTo = toVal;
    emailError = '';
    emailConfirmStep = true;
    renderGmailSendBody(body, subjVal, bodyVal);
  });

  body.querySelector('#ng-email-back')?.addEventListener('click', () => {
    const subjVal = body.querySelector<HTMLInputElement>('#ng-email-subject')!.value;
    const bodyVal = body.querySelector<HTMLTextAreaElement>('#ng-email-body')!.value;
    emailConfirmStep = false;
    renderGmailSendBody(body, subjVal, bodyVal);
  });

  body.querySelector('#ng-email-confirm-send')?.addEventListener('click', async () => {
    const subjVal = body.querySelector<HTMLInputElement>('#ng-email-subject')!.value;
    const bodyVal = body.querySelector<HTMLTextAreaElement>('#ng-email-body')!.value;
    emailSending = true;
    emailError = '';
    renderGmailSendBody(body, subjVal, bodyVal);
    try {
      await sendGmailMessage(emailTo, subjVal, bodyVal);
      emailConfirmStep = false;
      emailTo = '';
      store.showToast('Email sent via Gmail.', 'success');
      store.closeModal();
    } catch (err) {
      emailError = err instanceof Error ? err.message : 'Failed to send email.';
    } finally {
      emailSending = false;
      if (store.getState().activeModal?.type === 'gmail-send') {
        renderGmailSendBody(body, subjVal, bodyVal);
      }
    }
  });
}
