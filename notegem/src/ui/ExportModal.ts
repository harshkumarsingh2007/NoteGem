import { store, type AppState } from '../state/store.ts';
import { escapeHtml, renderMarkdownWithCitations } from '../utils/citations.ts';
import {
  buildResearchSummaryFilename,
  collectResearchExcerpts,
  downloadResearchSummaryMarkdown,
  formatResearchSummaryMarkdown,
  sanitizeExportFilename,
  type ResearchExportOptions,
} from '../utils/researchExport.ts';
import { iconSvg } from './icons.ts';

interface ExportModalLocalState {
  options: Required<ResearchExportOptions>;
  previewTab: 'markdown' | 'rendered';
  filenameDraft: string;
  sessionTitleSeed: string;
}

const localState: ExportModalLocalState = {
  options: {
    includeFrontmatter: true,
    includeCitedPassages: true,
    includeHighlights: true,
    includeAllSources: false,
    includeQuestionContext: true,
    includeWebLinks: true,
  },
  previewTab: 'rendered',
  filenameDraft: '',
  sessionTitleSeed: '',
};

export function renderExportSummaryModalBody(body: HTMLElement, state: AppState): void {
  const { session } = state;

  if (!localState.filenameDraft || localState.sessionTitleSeed !== session.title) {
    localState.filenameDraft = buildResearchSummaryFilename(session.title);
    localState.sessionTitleSeed = session.title;
  }

  const excerpts = collectResearchExcerpts(session, localState.options);
  const markdown = formatResearchSummaryMarkdown(session, new Date(), localState.options);
  const activeCitedCount = localState.options.includeCitedPassages ? excerpts.citedPassages.length : 0;
  const activeHighlightCount = localState.options.includeHighlights
    ? excerpts.highlightedSnippets.length
    : 0;
  const activeReferenceCount = excerpts.structuredReferences.length;
  const lineCount = markdown.split('\n').length;
  const byteSizeKb = (new Blob([markdown]).size / 1024).toFixed(1);
  const resolvedFilename = sanitizeExportFilename(localState.filenameDraft, session.title);
  const hasExportableContent =
    activeCitedCount > 0 || activeHighlightCount > 0 || activeReferenceCount > 0;

  body.innerHTML = `
    <div class="space-y-4">
      <!-- Top Summary Metrics -->
      <div class="grid grid-cols-3 gap-2.5">
        <div class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] px-3.5 py-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ng-text-subtle)]">Cited Passages</div>
          <div class="mt-0.5 flex items-baseline gap-1.5">
            <span class="font-mono-tabular text-[20px] font-semibold text-[var(--ng-navy)]" data-testid="export-cited-count">${activeCitedCount}</span>
            <span class="text-[11.5px] text-[var(--ng-text-muted)]">verified</span>
          </div>
        </div>
        <div class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] px-3.5 py-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ng-text-subtle)]">User Highlights</div>
          <div class="mt-0.5 flex items-baseline gap-1.5">
            <span class="font-mono-tabular text-[20px] font-semibold text-[var(--ng-gold-text)]" data-testid="export-highlight-count">${activeHighlightCount}</span>
            <span class="text-[11.5px] text-[var(--ng-text-muted)]">saved</span>
          </div>
        </div>
        <div class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] px-3.5 py-2.5">
          <div class="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--ng-text-subtle)]">Source References</div>
          <div class="mt-0.5 flex items-baseline gap-1.5">
            <span class="font-mono-tabular text-[20px] font-semibold text-[var(--ng-royal)]" data-testid="export-ref-count">${activeReferenceCount}</span>
            <span class="text-[11.5px] text-[var(--ng-text-muted)]">structured</span>
          </div>
        </div>
      </div>

      <!-- Export Section & Formatting Options -->
      <div class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-alt)]/65 p-3.5 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11.5px] font-semibold uppercase tracking-[0.07em] text-[var(--ng-navy)]">Included Sections & Format</span>
          ${
            session.sources.length > 0
              ? `
                <button
                  type="button"
                  id="ng-export-open-source-btn"
                  class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ng-royal)] hover:underline"
                >
                  ${iconSvg('book-open', 13)}
                  <span>Highlight more passages in a source</span>
                </button>
              `
              : ''
          }
        </div>
        <div class="flex flex-wrap gap-x-4 gap-y-2 text-[12.5px] text-[var(--ng-text)]">
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" data-export-opt="includeCitedPassages" ${localState.options.includeCitedPassages ? 'checked' : ''} class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer" />
            <span>Cited passages</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" data-export-opt="includeHighlights" ${localState.options.includeHighlights ? 'checked' : ''} class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer" />
            <span>User highlights</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" data-export-opt="includeQuestionContext" ${localState.options.includeQuestionContext ? 'checked' : ''} class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer" />
            <span>Question context</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" data-export-opt="includeFrontmatter" ${localState.options.includeFrontmatter ? 'checked' : ''} class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer" />
            <span>YAML frontmatter</span>
          </label>
          <label class="inline-flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" data-export-opt="includeAllSources" ${localState.options.includeAllSources ? 'checked' : ''} class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer" />
            <span>All notebook sources (${session.sources.length})</span>
          </label>
        </div>
      </div>

      <!-- Preview Header & Tabs -->
      <div class="rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] overflow-hidden">
        <div class="px-3.5 py-2 border-b border-[var(--ng-border)] bg-[var(--ng-surface)] flex flex-wrap items-center justify-between gap-2">
          <div class="inline-flex p-0.5 rounded-[5px] bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]" role="tablist" aria-label="Markdown preview mode">
            <button
              type="button"
              role="tab"
              data-export-tab="rendered"
              aria-selected="${localState.previewTab === 'rendered' ? 'true' : 'false'}"
              class="h-7 px-2.5 rounded-[4px] text-[12px] font-semibold transition-colors ${
                localState.previewTab === 'rendered'
                  ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)]'
                  : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)]'
              }"
            >
              Rendered Preview
            </button>
            <button
              type="button"
              role="tab"
              data-export-tab="markdown"
              aria-selected="${localState.previewTab === 'markdown' ? 'true' : 'false'}"
              class="h-7 px-2.5 rounded-[4px] text-[12px] font-semibold transition-colors ${
                localState.previewTab === 'markdown'
                  ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)]'
                  : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)]'
              }"
            >
              Markdown Source
            </button>
          </div>
          <span class="font-mono-tabular text-[11px] text-[var(--ng-text-subtle)]">
            ${escapeHtml(resolvedFilename)} · ${lineCount} lines · ${byteSizeKb} KB
          </span>
        </div>

        <div class="max-h-[250px] sm:max-h-[340px] overflow-y-auto p-4 bg-[var(--ng-bg)]" data-testid="export-preview-pane">
          ${
            localState.previewTab === 'markdown'
              ? `<pre id="ng-export-raw-md" class="font-mono-tabular text-[12px] leading-[1.6] text-[var(--ng-text)] whitespace-pre-wrap break-words">${escapeHtml(markdown)}</pre>`
              : `<div id="ng-export-rendered-md" class="prose-notegem text-[13.5px] text-[var(--ng-text)]">${renderMarkdownWithCitations(markdown, [])}</div>`
          }
        </div>
      </div>

      <!-- Filename & Export Actions -->
      <div class="pt-1 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div class="flex-1 min-w-0">
          <label for="ng-export-filename" class="block text-[11.5px] font-semibold text-[var(--ng-text-muted)] mb-1">
            Download filename
          </label>
          <input
            id="ng-export-filename"
            type="text"
            value="${escapeHtml(localState.filenameDraft)}"
            placeholder="research-summary.md"
            class="w-full h-9 px-3 rounded-[6px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface-white)] font-mono-tabular text-[12.5px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            type="button"
            id="ng-export-copy-btn"
            class="inline-flex items-center justify-center gap-1.5 h-9 px-3.5 rounded-[6px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] hover:border-[var(--ng-royal)] text-[13px] font-medium text-[var(--ng-text)] transition-colors"
          >
            ${iconSvg('copy', 14)}
            <span>Copy Markdown</span>
          </button>
          <button
            type="button"
            id="ng-export-download-btn"
            ${hasExportableContent ? '' : 'disabled'}
            class="inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-[6px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] disabled:opacity-50 text-white text-[13px] font-semibold transition-colors"
          >
            ${iconSvg('download', 14)}
            <span>Download .md</span>
          </button>
        </div>
      </div>
    </div>
  `;

  body.querySelectorAll<HTMLInputElement>('[data-export-opt]').forEach((input) => {
    input.addEventListener('change', () => {
      const key = input.dataset.exportOpt as keyof Required<ResearchExportOptions>;
      if (key in localState.options) {
        localState.options[key] = input.checked;
        renderExportSummaryModalBody(body, store.getState());
      }
    });
  });

  body.querySelectorAll<HTMLButtonElement>('[data-export-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.exportTab as 'markdown' | 'rendered';
      if (tab) {
        localState.previewTab = tab;
        renderExportSummaryModalBody(body, store.getState());
      }
    });
  });

  const filenameInput = body.querySelector<HTMLInputElement>('#ng-export-filename');
  filenameInput?.addEventListener('input', () => {
    localState.filenameDraft = filenameInput.value;
  });

  body.querySelector('#ng-export-open-source-btn')?.addEventListener('click', () => {
    const firstSource = store.getState().session.sources[0];
    if (firstSource) {
      store.inspectSource(firstSource.id);
    }
  });

  body.querySelector('#ng-export-copy-btn')?.addEventListener('click', () => {
    const latestMarkdown = formatResearchSummaryMarkdown(
      store.getState().session,
      new Date(),
      localState.options,
    );
    void navigator.clipboard
      ?.writeText(latestMarkdown)
      .then(() => store.showToast('Research summary Markdown copied to clipboard.', 'success'))
      .catch(() => store.showToast('Could not access clipboard in this browser context.', 'error'));
  });

  body.querySelector('#ng-export-download-btn')?.addEventListener('click', () => {
    const result = downloadResearchSummaryMarkdown(
      store.getState().session,
      localState.options,
      localState.filenameDraft,
    );
    store.showToast(
      `Downloaded ${result.filename} (${result.citedCount} cited, ${result.highlightCount} highlights, ${result.referenceCount} references).`,
      'success',
    );
  });
}
