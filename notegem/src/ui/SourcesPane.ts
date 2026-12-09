import sidebarBookUrl from '../assets/images/sidebar_open_book_1796812813649.jpg';
import { parseUploadedFile } from '../services/api.ts';
import { store, type AppState } from '../state/store.ts';
import { escapeHtml } from '../utils/citations.ts';
import { iconSvg } from './icons.ts';

function sourceKindLabel(kind: string): string {
  switch (kind) {
    case 'pdf':
      return 'PDF';
    case 'docx':
      return 'DOCX';
    case 'md':
      return 'MD';
    case 'txt':
      return 'TXT';
    case 'url':
      return 'URL';
    case 'gmail':
      return 'GMAIL';
    case 'research':
      return 'REPORT';
    default:
      return 'NOTE';
  }
}

export function renderSourcesPane(container: HTMLElement, state: AppState): void {
  const {
    session,
    sourcesLoading,
    sourcesError,
    searchQuery,
    searchLoading,
    searchError,
    searchResults,
  } = state;

  const sources = session.sources;
  const selectedCount = sources.filter((s) => s.selected).length;
  const allSelected = sources.length > 0 && selectedCount === sources.length;

  container.innerHTML = `
    <aside aria-label="Sources" class="h-full flex flex-col bg-[var(--ng-surface)] border-r border-[var(--ng-border)]">
      <!-- Pane Header -->
      <div class="min-h-[50px] px-3.5 py-2 bg-[var(--ng-surface)] border-b border-[var(--ng-border)] flex items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-[var(--ng-navy-secondary)]">${iconSvg('book', 15)}</span>
          <h2 class="font-serif-editorial text-[16.5px] font-semibold text-[var(--ng-navy)] tracking-[-0.01em]">Sources</h2>
          <span class="text-[11px] font-mono-tabular text-[var(--ng-text-subtle)]">${selectedCount}/${sources.length}</span>
        </div>
        <button
          type="button"
          id="ng-add-source-btn"
          class="inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[6px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-white text-[12px] font-semibold transition-colors whitespace-nowrap shrink-0"
        >
          ${iconSvg('plus', 13)}
          <span>Add</span>
        </button>
      </div>

      <!-- Quick Intake Actions -->
      <div class="px-3.5 pt-2.5 pb-2 bg-[var(--ng-surface)] grid grid-cols-4 gap-1.5 shrink-0">
        <label
          class="flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] cursor-pointer text-[11px] font-medium transition-colors"
          title="Upload PDF, DOCX, TXT, or Markdown"
        >
          <span class="text-[var(--ng-royal)]">${iconSvg('upload', 13)}</span>
          <span>Upload</span>
          <input id="ng-quick-file-input" type="file" accept=".pdf,.txt,.md,.docx,text/plain,text/markdown,application/pdf" multiple class="sr-only" />
        </label>
        <button
          type="button"
          data-open-intake="paste"
          class="flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] text-[11px] font-medium transition-colors"
        >
          <span class="text-[var(--ng-royal)]">${iconSvg('file', 13)}</span>
          <span>Paste</span>
        </button>
        <button
          type="button"
          data-open-intake="url"
          class="flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] text-[11px] font-medium transition-colors"
        >
          <span class="text-[var(--ng-royal)]">${iconSvg('link', 13)}</span>
          <span>URL</span>
        </button>
        <button
          type="button"
          data-open-intake="gmail"
          class="flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] text-[11px] font-medium transition-colors"
        >
          <span class="text-[var(--ng-royal)]">${iconSvg('mail', 13)}</span>
          <span>Gmail</span>
        </button>
      </div>

      <!-- Semantic Search Bar -->
      <form id="ng-semantic-search-form" class="px-3.5 pb-2.5 bg-[var(--ng-surface)] border-b border-[var(--ng-border)] shrink-0">
        <div class="relative flex items-center">
          <span class="absolute left-2.5 text-[var(--ng-text-subtle)] pointer-events-none">${iconSvg('search', 13)}</span>
          <input
            id="ng-semantic-search-input"
            type="search"
            value="${escapeHtml(searchQuery)}"
            placeholder="Search across sources…"
            aria-label="Semantic search across sources"
            class="w-full h-8.5 pl-8 pr-14 rounded-[6px] bg-[var(--ng-surface-white)] border border-[var(--ng-border)] text-[12.5px] text-[var(--ng-text)] placeholder:text-[var(--ng-text-subtle)] focus:outline-none focus:border-[var(--ng-royal)]"
          />
          ${
            searchQuery
              ? `<button type="button" id="ng-clear-search" aria-label="Clear search" class="absolute right-11 p-1 text-[var(--ng-text-subtle)] hover:text-[var(--ng-text)]">${iconSvg('x', 13)}</button>`
              : ''
          }
          <button
            type="submit"
            ${searchLoading ? 'disabled' : ''}
            class="absolute right-1.5 h-6 px-2 rounded-[4px] bg-[var(--ng-surface-alt)] hover:bg-[var(--ng-primary-soft)] text-[11px] font-semibold text-[var(--ng-text-muted)] hover:text-[var(--ng-royal)] border border-[var(--ng-border)] transition-colors"
          >
            ${searchLoading ? '…' : 'Find'}
          </button>
        </div>
        ${
          searchError
            ? `<p class="mt-1.5 text-[12px] text-[var(--ng-danger)] flex items-center gap-1">${iconSvg('alert', 13)}<span>${escapeHtml(searchError)}</span></p>`
            : ''
        }
      </form>

      <!-- Scrollable Source Body + Bottom Academic Vignette -->
      <div class="flex-1 overflow-y-auto px-3.5 py-3 flex flex-col gap-3">
        ${
          sourcesLoading
            ? `
              <div class="p-3 rounded-[6px] border border-[var(--ng-royal)]/40 bg-[var(--ng-surface-white)] text-[12.5px] text-[var(--ng-text)] flex items-center gap-2.5 ng-card-shadow" role="status">
                <span class="w-4 h-4 rounded-full border-2 border-[var(--ng-royal)] border-t-transparent animate-spin shrink-0"></span>
                <span>Parsing and indexing source…</span>
              </div>
            `
            : ''
        }

        ${
          sourcesError
            ? `
              <div class="p-3 rounded-[6px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)] flex items-start gap-2" role="alert">
                ${iconSvg('alert', 15, 'mt-0.5')}
                <span>${escapeHtml(sourcesError)}</span>
              </div>
            `
            : ''
        }

        ${
          searchResults !== null
            ? `
              <div class="space-y-2 pb-2.5 border-b border-[var(--ng-border)]">
                <div class="flex items-center justify-between">
                  <span class="text-[11px] font-semibold text-[var(--ng-gold-text)]">Semantic Matches (${searchResults.length})</span>
                  <button type="button" id="ng-dismiss-results" class="text-[11px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-text)]">Close</button>
                </div>
                ${
                  searchResults.length === 0
                    ? `<p class="text-[12px] text-[var(--ng-text-muted)]">No closely matching passages found.</p>`
                    : searchResults
                        .map(
                          (m, idx) => `
                            <button
                              type="button"
                              data-search-match="${idx}"
                              class="w-full text-left p-2.5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:border-[var(--ng-royal)]/65 transition-colors ng-card-shadow"
                            >
                              <div class="flex items-center justify-between gap-2 mb-1">
                                <span class="text-[12.5px] font-semibold text-[var(--ng-navy)] truncate">${escapeHtml(m.sourceTitle)}</span>
                                <span class="text-[11px] font-mono-tabular text-[var(--ng-royal)] shrink-0">${Math.round(m.score * 100)}%</span>
                              </div>
                              <p class="text-[12px] text-[var(--ng-text-muted)] line-clamp-3 leading-relaxed">${escapeHtml(m.excerpt)}</p>
                            </button>
                          `,
                        )
                        .join('')
                }
              </div>
            `
            : ''
        }

        ${
          sources.length > 0
            ? `
              <div class="flex items-center justify-between pb-1.5 border-b border-[var(--ng-border)]/80">
                <label class="inline-flex items-center gap-2 text-[12px] font-medium text-[var(--ng-text-muted)] cursor-pointer select-none">
                  <input
                    id="ng-toggle-all-sources"
                    type="checkbox"
                    ${allSelected ? 'checked' : ''}
                    class="w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer"
                  />
                  <span>Select all sources</span>
                </label>
                <span class="text-[11px] font-mono-tabular text-[var(--ng-text-subtle)]">
                  ${sources.reduce((sum, s) => sum + (s.selected ? s.wordCount : 0), 0).toLocaleString()} words
                </span>
              </div>

              <ul class="space-y-2" role="list">
                ${sources
                  .map((src) => {
                    const hlCount = (session.highlights ?? []).filter((h) => h.sourceId === src.id).length;
                    return `
                      <li class="group rounded-[6px] border transition-colors ${
                        src.selected
                          ? 'border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:border-[var(--ng-royal)]/50 ng-card-shadow'
                          : 'border-[var(--ng-border)]/80 bg-[var(--ng-bg)]/70 opacity-70'
                      }">
                        <div class="p-2.5 flex items-start gap-2">
                          <input
                            type="checkbox"
                            data-source-toggle="${escapeHtml(src.id)}"
                            ${src.selected ? 'checked' : ''}
                            aria-label="Include ${escapeHtml(src.title)} in context"
                            class="mt-0.5 w-3.5 h-3.5 rounded-[3px] accent-[var(--ng-primary)] cursor-pointer shrink-0"
                          />
                          <button
                            type="button"
                            data-source-inspect="${escapeHtml(src.id)}"
                            class="flex-1 min-w-0 text-left focus:outline-none"
                          >
                            <div class="text-[12.5px] font-semibold text-[var(--ng-navy)] group-hover:text-[var(--ng-royal)] leading-snug line-clamp-2 transition-colors">
                              ${escapeHtml(src.title)}
                            </div>
                            <div class="mt-1 flex items-center gap-1.5 text-[11px] text-[var(--ng-text-subtle)]">
                              <span class="font-mono-tabular uppercase tracking-[0.05em] text-[10px] font-semibold text-[var(--ng-royal)]">${sourceKindLabel(src.kind)}</span>
                              <span aria-hidden="true" class="text-[var(--ng-border-strong)]">·</span>
                              <span class="font-mono-tabular whitespace-nowrap">${src.wordCount.toLocaleString()} words</span>
                            </div>
                            ${
                              hlCount > 0
                                ? `<div class="mt-1 font-mono-tabular text-[10.5px] text-[var(--ng-gold-text)]">${hlCount} saved ${hlCount === 1 ? 'highlight' : 'highlights'}</div>`
                                : ''
                            }
                          </button>
                          <div class="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              data-source-inspect="${escapeHtml(src.id)}"
                              aria-label="Inspect ${escapeHtml(src.title)}"
                              title="Read source"
                              class="p-1 rounded-[4px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-royal)] hover:bg-[var(--ng-primary-soft)]/60 transition-colors"
                            >
                              ${iconSvg('eye', 13)}
                            </button>
                            <button
                              type="button"
                              data-source-delete="${escapeHtml(src.id)}"
                              aria-label="Delete ${escapeHtml(src.title)}"
                              title="Remove source"
                              class="p-1 rounded-[4px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-danger)] hover:bg-[var(--ng-danger)]/10 transition-colors"
                            >
                              ${iconSvg('trash', 13)}
                            </button>
                          </div>
                        </div>
                      </li>
                    `;
                  })
                  .join('')}
              </ul>
            `
            : `
              <div class="mt-4 p-5 rounded-[6px] border border-dashed border-[var(--ng-border-strong)] bg-[var(--ng-surface-white)] text-center space-y-2.5 ng-card-shadow">
                <div class="w-9 h-9 mx-auto rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] flex items-center justify-center text-[var(--ng-royal)]">
                  ${iconSvg('book', 17)}
                </div>
                <h3 class="font-serif-editorial text-[15.5px] font-semibold text-[var(--ng-navy)]">No sources added</h3>
                <p class="text-[12px] text-[var(--ng-text-muted)] leading-relaxed">
                  Upload PDF, DOCX, TXT, or Markdown documents, paste notes, fetch a web article, or import from Gmail.
                </p>
                <button
                  type="button"
                  id="ng-empty-add-source"
                  class="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[6px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-white text-[12px] font-semibold"
                >
                  ${iconSvg('plus', 13)}
                  <span>Add your first source</span>
                </button>
              </div>
            `
        }

        <!-- Bottom Academic Book Vignette & Motto -->
        <div class="mt-auto pt-4 border-t border-[var(--ng-border)]/70 flex flex-col items-center text-center px-2 pb-1">
          <div class="ng-artwork-frame overflow-hidden">
            <img
              id="ng-sidebar-book-art"
              src="${sidebarBookUrl}"
              alt="Open scholarly notebook illustration"
              referrerpolicy="no-referrer"
              class="ng-ivory-artwork w-[88px] h-[56px] object-cover object-center rounded-[5px] select-none"
            />
          </div>
          <div id="ng-sidebar-book-fallback" class="hidden w-[84px] h-[54px] items-center justify-center text-[var(--ng-navy-secondary)]">
            ${iconSvg('book-open', 34)}
          </div>
          <p class="mt-2 font-serif-editorial italic text-[12px] leading-snug text-[var(--ng-text-subtle)] max-w-[195px]">
            “Knowledge is the first step to innovation.”
          </p>
        </div>
      </div>
    </aside>
  `;

  const bookImg = container.querySelector<HTMLImageElement>('#ng-sidebar-book-art');
  const bookFallback = container.querySelector<HTMLElement>('#ng-sidebar-book-fallback');
  bookImg?.addEventListener('error', () => {
    bookImg.classList.add('hidden');
    if (bookFallback) {
      bookFallback.classList.remove('hidden');
      bookFallback.classList.add('flex');
    }
  });

  container.querySelector('#ng-add-source-btn')?.addEventListener('click', () => {
    store.openModal({ type: 'add-source', tab: 'upload' });
  });
  container.querySelector('#ng-empty-add-source')?.addEventListener('click', () => {
    store.openModal({ type: 'add-source', tab: 'upload' });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-open-intake]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.openIntake as 'upload' | 'paste' | 'url' | 'gmail';
      store.openModal({ type: 'add-source', tab });
    });
  });

  const fileInput = container.querySelector<HTMLInputElement>('#ng-quick-file-input');
  fileInput?.addEventListener('change', async () => {
    const files = Array.from(fileInput.files ?? []);
    if (files.length === 0) return;
    store.setSourcesLoading(true, null);
    try {
      for (const file of files) {
        const parsed = await parseUploadedFile(file);
        store.addSource(parsed);
      }
      store.setSourcesLoading(false, null);
    } catch (err) {
      store.setSourcesLoading(false, err instanceof Error ? err.message : 'Failed to read uploaded file.');
    } finally {
      fileInput.value = '';
    }
  });

  const searchForm = container.querySelector<HTMLFormElement>('#ng-semantic-search-form');
  const searchInput = container.querySelector<HTMLInputElement>('#ng-semantic-search-input');
  searchForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    void store.runSemanticSearch(searchInput?.value ?? '');
  });
  container.querySelector('#ng-clear-search')?.addEventListener('click', () => store.clearSemanticSearch());
  container.querySelector('#ng-dismiss-results')?.addEventListener('click', () => store.clearSemanticSearch());

  container.querySelectorAll<HTMLButtonElement>('[data-search-match]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.searchMatch);
      const match = state.searchResults?.[idx];
      if (match) {
        store.inspectSource(match.sourceId, match.excerpt);
      }
    });
  });

  container.querySelector<HTMLInputElement>('#ng-toggle-all-sources')?.addEventListener('change', (e) => {
    store.toggleAllSources((e.target as HTMLInputElement).checked);
  });

  container.querySelectorAll<HTMLInputElement>('[data-source-toggle]').forEach((cb) => {
    cb.addEventListener('change', () => {
      if (cb.dataset.sourceToggle) store.toggleSource(cb.dataset.sourceToggle);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-source-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.sourceInspect) store.inspectSource(btn.dataset.sourceInspect);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-source-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.sourceDelete) store.deleteSource(btn.dataset.sourceDelete);
    });
  });
}
