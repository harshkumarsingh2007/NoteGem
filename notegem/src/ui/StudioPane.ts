import { store, type AppState } from '../state/store.ts';
import type { MindMapNode, StudioCard, StudioKind } from '../types.ts';
import { escapeHtml, renderMarkdownWithCitations } from '../utils/citations.ts';
import { formatStudioCardMarkdown } from '../utils/storage.ts';
import { iconSvg } from './icons.ts';

const STUDIO_GENERATORS: ReadonlyArray<{ kind: StudioKind; label: string; icon: string }> = [
  { kind: 'summary', label: 'Summary', icon: 'file' },
  { kind: 'study-guide', label: 'Study Guide', icon: 'book' },
  { kind: 'faq', label: 'FAQ', icon: 'message' },
  { kind: 'timeline', label: 'Timeline', icon: 'compass' },
  { kind: 'quiz', label: 'Quiz', icon: 'check' },
  { kind: 'flashcards', label: 'Flashcards', icon: 'layers' },
  { kind: 'mind-map', label: 'Mind Map', icon: 'sparkles' },
  { kind: 'audio-overview', label: 'Audio Overview', icon: 'headphones' },
];

// Local interactive card UI state preserved across re-renders
const flashcardState = new Map<string, { index: number; flipped: boolean }>();
const quizAnswers = new Map<string, Record<number, number>>();
const collapsedMindNodes = new Set<string>();

function renderMindMapTree(node: MindMapNode, cardId: string, depth = 0): string {
  const nodeKey = `${cardId}:${node.id}`;
  const hasChildren = Array.isArray(node.children) && node.children.length > 0;
  const collapsed = collapsedMindNodes.has(nodeKey);

  return `
    <div class="${depth > 0 ? 'ml-3.5 pl-3 border-l border-[var(--ng-border-strong)]' : ''} mt-2">
      <div class="rounded-[5px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] px-3 py-2">
        <div class="flex items-start justify-between gap-2">
          <div class="min-w-0">
            <div class="text-[12.5px] font-semibold text-[var(--ng-navy)] leading-snug">${escapeHtml(node.label)}</div>
            ${
              node.summary
                ? `<p class="mt-0.5 text-[12px] text-[var(--ng-text-muted)] leading-snug">${escapeHtml(node.summary)}</p>`
                : ''
            }
          </div>
          ${
            hasChildren
              ? `
                <button
                  type="button"
                  data-mm-toggle="${escapeHtml(nodeKey)}"
                  aria-expanded="${collapsed ? 'false' : 'true'}"
                  class="px-1.5 py-0.5 rounded-[4px] text-[11px] font-mono-tabular text-[var(--ng-royal)] hover:bg-[var(--ng-primary-soft)] shrink-0"
                >
                  ${collapsed ? `+${node.children!.length}` : '−'}
                </button>
              `
              : ''
          }
        </div>
      </div>
      ${
        hasChildren && !collapsed
          ? `<div>${node.children!.map((child) => renderMindMapTree(child, cardId, depth + 1)).join('')}</div>`
          : ''
      }
    </div>
  `;
}

function renderCardBody(card: StudioCard): string {
  if (card.kind === 'flashcards' && card.flashcards && card.flashcards.length > 0) {
    const st = flashcardState.get(card.id) ?? { index: 0, flipped: false };
    const safeIdx = Math.max(0, Math.min(st.index, card.flashcards.length - 1));
    const current = card.flashcards[safeIdx];

    return `
      <div class="space-y-2.5">
        <div class="perspective-1000">
          <button
            type="button"
            data-fc-flip="${escapeHtml(card.id)}"
            aria-label="${st.flipped ? 'Show front of flashcard' : 'Flip flashcard to reveal answer'}"
            class="w-full text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ng-royal)] rounded-[6px]"
          >
            <div class="flip-card-inner relative min-h-[150px] ${st.flipped ? 'is-flipped' : ''}">
              <div class="flip-card-face rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] p-3.5 flex flex-col justify-between min-h-[150px]">
                <div class="flex items-center justify-between text-[11px] font-semibold text-[var(--ng-royal)] pb-2 border-b border-[var(--ng-border)]/75">
                  <span>Prompt</span>
                  <span class="font-normal text-[11px] text-[var(--ng-text-subtle)]">Click to flip</span>
                </div>
                <p class="my-2.5 font-serif-editorial text-[14.5px] font-medium text-[var(--ng-navy)] leading-relaxed">${escapeHtml(current.front)}</p>
                <div class="text-[11px] text-[var(--ng-text-subtle)] truncate">${escapeHtml(current.sourceTitle || '')}</div>
              </div>
              <div class="flip-card-face flip-card-back absolute inset-0 rounded-[6px] border border-[var(--ng-gold)]/70 bg-[var(--ng-bg)] p-3.5 flex flex-col justify-between min-h-[150px]">
                <div class="flex items-center justify-between text-[11px] font-semibold text-[var(--ng-gold-text)] pb-2 border-b border-[var(--ng-gold)]/35">
                  <span>Answer</span>
                  <span class="font-normal text-[11px] text-[var(--ng-text-subtle)]">Click to flip back</span>
                </div>
                <p class="my-2.5 text-[13px] text-[var(--ng-text)] leading-relaxed">${escapeHtml(current.back)}</p>
                <div class="text-[11px] text-[var(--ng-text-muted)] truncate">${escapeHtml(current.sourceTitle || '')}</div>
              </div>
            </div>
          </button>
        </div>

        <div class="flex items-center justify-between gap-2">
          <button
            type="button"
            data-fc-nav="${escapeHtml(card.id)}:-1"
            class="h-7 px-2.5 rounded-[5px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors"
          >
            Previous
          </button>
          <span class="text-[12px] font-mono-tabular text-[var(--ng-text-muted)]">${safeIdx + 1} / ${card.flashcards.length}</span>
          <button
            type="button"
            data-fc-nav="${escapeHtml(card.id)}:1"
            class="h-7 px-2.5 rounded-[5px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors"
          >
            Next
          </button>
        </div>
      </div>
    `;
  }

  if (card.kind === 'quiz' && card.quiz && card.quiz.length > 0) {
    const chosen = quizAnswers.get(card.id) ?? {};
    const answeredCount = Object.keys(chosen).length;
    const correctCount = card.quiz.reduce((acc, q, i) => acc + (chosen[i] === q.correctIndex ? 1 : 0), 0);

    return `
      <div class="space-y-3">
        <div class="flex items-center justify-between text-[12px] text-[var(--ng-text-muted)]">
          <span>Interactive Quiz</span>
          <span class="font-mono-tabular text-[var(--ng-royal)]">${correctCount}/${card.quiz.length} correct${answeredCount < card.quiz.length ? ` (${answeredCount} answered)` : ''}</span>
        </div>
        ${card.quiz
          .map((q, qi) => {
            const picked = chosen[qi];
            const isAnswered = picked !== undefined;
            return `
              <div class="p-3 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] space-y-2">
                <p class="text-[13px] font-medium text-[var(--ng-navy)] leading-snug">${qi + 1}. ${escapeHtml(q.question)}</p>
                <div class="space-y-1.5">
                  ${q.options
                    .map((opt, oi) => {
                      let stateCls =
                        'border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:border-[var(--ng-royal)]/60';
                      let badge = '';
                      if (isAnswered) {
                        if (oi === q.correctIndex) {
                          stateCls = 'border-[var(--ng-success)] bg-[var(--ng-success)]/12 text-[var(--ng-text)]';
                          badge = `<span class="text-[11px] font-semibold text-[var(--ng-success)] inline-flex items-center gap-1">${iconSvg('check', 12)}Correct</span>`;
                        } else if (oi === picked) {
                          stateCls = 'border-[var(--ng-danger)] bg-[var(--ng-danger)]/12 text-[var(--ng-text)]';
                          badge = `<span class="text-[11px] font-semibold text-[var(--ng-danger)] inline-flex items-center gap-1">${iconSvg('x', 12)}Your pick</span>`;
                        }
                      }
                      return `
                        <button
                          type="button"
                          data-quiz-pick="${escapeHtml(card.id)}:${qi}:${oi}"
                          class="w-full text-left px-2.5 py-2 rounded-[5px] border text-[12px] flex items-center justify-between gap-2 transition-colors ${stateCls}"
                        >
                          <span>${escapeHtml(opt)}</span>
                          ${badge}
                        </button>
                      `;
                    })
                    .join('')}
                </div>
                ${
                  isAnswered
                    ? `<p class="text-[12px] text-[var(--ng-text-muted)] pt-1.5 border-t border-[var(--ng-border)] leading-relaxed">${escapeHtml(q.explanation)}</p>`
                    : ''
                }
              </div>
            `;
          })
          .join('')}
      </div>
    `;
  }

  if (card.kind === 'mind-map' && card.mindMap) {
    return `<div class="max-h-80 overflow-y-auto pr-1">${renderMindMapTree(card.mindMap, card.id)}</div>`;
  }

  if (card.kind === 'audio-overview') {
    return `
      <div class="space-y-2.5">
        ${
          card.audioDataUrl
            ? `<audio controls src="${escapeHtml(card.audioDataUrl)}" class="w-full h-10"></audio>`
            : `<p class="text-[12px] text-[var(--ng-text-subtle)]">Audio clip was omitted from browser storage after reload. Regenerate to listen again.</p>`
        }
        ${
          card.markdown
            ? `<details class="text-[12px] text-[var(--ng-text-muted)]"><summary class="cursor-pointer font-medium text-[var(--ng-royal)] hover:underline">Show podcast script</summary><div class="mt-2 whitespace-pre-wrap leading-relaxed max-h-48 overflow-y-auto">${escapeHtml(card.markdown)}</div></details>`
            : ''
        }
      </div>
    `;
  }

  if (card.kind === 'image' && card.imageDataUrl) {
    return `
      <div class="space-y-2">
        <img src="${escapeHtml(card.imageDataUrl)}" alt="${escapeHtml(card.title)}" referrerpolicy="no-referrer" class="w-full rounded-[6px] border border-[var(--ng-border)] object-cover" />
        ${card.markdown ? `<p class="text-[12px] text-[var(--ng-text-muted)] italic">${escapeHtml(card.markdown)}</p>` : ''}
      </div>
    `;
  }

  if (card.kind === 'video' && card.videoDataUrl) {
    return `
      <div class="space-y-2">
        <video controls playsinline src="${escapeHtml(card.videoDataUrl)}" class="w-full rounded-[6px] border border-[var(--ng-border)] bg-black"></video>
        ${card.markdown ? `<p class="text-[12px] text-[var(--ng-text-muted)] italic">${escapeHtml(card.markdown)}</p>` : ''}
      </div>
    `;
  }

  return `<div class="prose-notegem text-[13px] text-[var(--ng-text)] max-h-72 overflow-y-auto pr-1">${renderMarkdownWithCitations(card.markdown, [])}</div>`;
}

function downloadMarkdown(card: StudioCard): void {
  const md = formatStudioCardMarkdown(card);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${card.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'notegem-studio'}.md`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function renderStudioPane(container: HTMLElement, state: AppState): void {
  const { session, studioLoadingKind, studioError } = state;
  const selectedCount = session.sources.filter((s) => s.selected).length;
  const topCardKind = session.studioCards[0]?.kind ?? null;

  container.innerHTML = `
    <aside aria-label="Studio" class="h-full flex flex-col bg-[var(--ng-surface)] border-l border-[var(--ng-border)]">
      <!-- Header -->
      <div class="min-h-[50px] px-3.5 py-2 bg-[var(--ng-surface)] border-b border-[var(--ng-border)] flex items-center justify-between gap-2 shrink-0">
        <div class="flex items-center gap-2">
          <span class="text-[var(--ng-navy-secondary)]">${iconSvg('layers', 15)}</span>
          <h2 class="font-serif-editorial text-[16.5px] font-semibold text-[var(--ng-navy)] tracking-[-0.01em]">Studio</h2>
        </div>
        <span class="text-[11px] font-mono-tabular text-[var(--ng-text-subtle)]">${session.studioCards.length} saved</span>
      </div>

      <!-- One-Click Generators Grid -->
      <div class="p-3.5 bg-[var(--ng-surface)] border-b border-[var(--ng-border)] shrink-0">
        <div class="grid grid-cols-2 gap-1.5">
          ${STUDIO_GENERATORS.map((gen) => {
            const isBusy = studioLoadingKind === gen.kind;
            const isHighlighted = !isBusy && topCardKind === gen.kind;
            return `
              <button
                type="button"
                data-studio-gen="${gen.kind}"
                ${studioLoadingKind !== null || selectedCount === 0 ? 'disabled' : ''}
                class="flex items-center gap-2 px-2.5 py-2 rounded-[6px] border text-left text-[12px] font-medium transition-colors ${
                  isBusy
                    ? 'border-[var(--ng-gold)] bg-[var(--ng-gold-soft)] text-[var(--ng-navy)]'
                    : isHighlighted
                      ? 'border-[var(--ng-royal)]/40 bg-[var(--ng-primary-soft)]/70 text-[var(--ng-navy)] hover:bg-[var(--ng-primary-soft)]'
                      : 'border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/45 hover:border-[var(--ng-royal)]/50 text-[var(--ng-navy)] disabled:opacity-45 disabled:cursor-not-allowed'
                }"
              >
                <span class="text-[var(--ng-royal)] shrink-0">${iconSvg(gen.icon, 13)}</span>
                <span class="truncate">${isBusy ? 'Creating…' : gen.label}</span>
              </button>
            `;
          }).join('')}
        </div>

        ${
          selectedCount === 0
            ? `<p class="mt-2.5 text-[12px] text-[var(--ng-text-subtle)]">Select at least one source to unlock Studio generators.</p>`
            : ''
        }
      </div>

      <!-- Saved Studio Cards -->
      <div class="flex-1 overflow-y-auto p-3.5 space-y-3 bg-[var(--ng-bg)]/55">
        ${
          studioLoadingKind
            ? `
              <div class="p-3.5 rounded-[6px] border border-[var(--ng-royal)]/45 bg-[var(--ng-surface-white)] text-[12.5px] text-[var(--ng-text)] flex items-center gap-2.5 ng-card-shadow" role="status">
                <span class="w-4 h-4 rounded-full border-2 border-[var(--ng-royal)] border-t-transparent animate-spin shrink-0"></span>
                <span>Building ${escapeHtml(studioLoadingKind.replace('-', ' '))} from ${selectedCount} ${selectedCount === 1 ? 'source' : 'sources'}…</span>
              </div>
            `
            : ''
        }

        ${
          studioError
            ? `
              <div class="p-3 rounded-[6px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)] flex items-start gap-2" role="alert">
                ${iconSvg('alert', 15, 'mt-0.5')}
                <span>${escapeHtml(studioError)}</span>
              </div>
            `
            : ''
        }

        ${
          session.studioCards.length === 0
            ? `
              <div class="mt-4 p-5 rounded-[6px] border border-dashed border-[var(--ng-border-strong)] bg-[var(--ng-surface-white)] text-center space-y-2.5 ng-card-shadow">
                <div class="w-9 h-9 mx-auto rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] flex items-center justify-center text-[var(--ng-royal)]">
                  ${iconSvg('layers', 17)}
                </div>
                <h3 class="font-serif-editorial text-[15.5px] font-semibold text-[var(--ng-navy)]">No Studio artifacts yet</h3>
                <p class="text-[12px] text-[var(--ng-text-muted)] leading-relaxed">
                  Choose Summary, Study Guide, FAQ, Timeline, Quiz, Flashcards, Mind Map, or Audio Overview to distill your sources into reference cards.
                </p>
              </div>
            `
            : session.studioCards
                .map(
                  (card) => `
                    <article class="rounded-[8px] border border-[var(--ng-border)] bg-[var(--ng-surface)] p-3.5 space-y-3 ng-card-shadow">
                      <div class="flex items-start justify-between gap-2 pb-2 border-b border-[var(--ng-border)]/80">
                        <div class="min-w-0">
                          <span class="block text-[10.5px] font-semibold capitalize text-[var(--ng-gold-text)]">${escapeHtml(card.kind.replace('-', ' '))}</span>
                          <h3 class="mt-0.5 font-serif-editorial text-[15.5px] font-semibold text-[var(--ng-navy)] leading-snug line-clamp-2">${escapeHtml(card.title)}</h3>
                        </div>
                        <div class="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            data-card-copy="${escapeHtml(card.id)}"
                            aria-label="Copy ${escapeHtml(card.title)} as Markdown"
                            title="Copy Markdown"
                            class="p-1.5 rounded-[5px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-royal)] hover:bg-[var(--ng-primary-soft)]/60 transition-colors"
                          >
                            ${iconSvg('copy', 13)}
                          </button>
                          <button
                            type="button"
                            data-card-download="${escapeHtml(card.id)}"
                            aria-label="Download ${escapeHtml(card.title)} as Markdown"
                            title="Download .md"
                            class="p-1.5 rounded-[5px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-royal)] hover:bg-[var(--ng-primary-soft)]/60 transition-colors"
                          >
                            ${iconSvg('download', 13)}
                          </button>
                          <button
                            type="button"
                            data-card-email="${escapeHtml(card.id)}"
                            aria-label="Email ${escapeHtml(card.title)} via Gmail"
                            title="Share via Gmail"
                            class="p-1.5 rounded-[5px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-royal)] hover:bg-[var(--ng-primary-soft)]/60 transition-colors"
                          >
                            ${iconSvg('mail', 13)}
                          </button>
                          <button
                            type="button"
                            data-card-delete="${escapeHtml(card.id)}"
                            aria-label="Delete ${escapeHtml(card.title)}"
                            title="Delete card"
                            class="p-1.5 rounded-[5px] text-[var(--ng-text-subtle)] hover:text-[var(--ng-danger)] hover:bg-[var(--ng-danger)]/10 transition-colors"
                          >
                            ${iconSvg('trash', 13)}
                          </button>
                        </div>
                      </div>

                      ${renderCardBody(card)}
                    </article>
                  `,
                )
                .join('')
        }
      </div>
    </aside>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-studio-gen]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.studioGen as StudioKind;
      if (kind) void store.generateStudioCard(kind);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-fc-flip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cardId = btn.dataset.fcFlip!;
      const cur = flashcardState.get(cardId) ?? { index: 0, flipped: false };
      flashcardState.set(cardId, { ...cur, flipped: !cur.flipped });
      renderStudioPane(container, store.getState());
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-fc-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [cardId, deltaStr] = (btn.dataset.fcNav || '').split(':');
      const card = state.session.studioCards.find((c) => c.id === cardId);
      const count = card?.flashcards?.length ?? 0;
      if (!count) return;
      const cur = flashcardState.get(cardId) ?? { index: 0, flipped: false };
      const nextIndex = (cur.index + Number(deltaStr) + count) % count;
      flashcardState.set(cardId, { index: nextIndex, flipped: false });
      renderStudioPane(container, store.getState());
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-quiz-pick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [cardId, qiStr, oiStr] = (btn.dataset.quizPick || '').split(':');
      const map = { ...(quizAnswers.get(cardId) ?? {}) };
      map[Number(qiStr)] = Number(oiStr);
      quizAnswers.set(cardId, map);
      renderStudioPane(container, store.getState());
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-mm-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.mmToggle!;
      if (collapsedMindNodes.has(key)) collapsedMindNodes.delete(key);
      else collapsedMindNodes.add(key);
      renderStudioPane(container, store.getState());
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-card-copy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = state.session.studioCards.find((c) => c.id === btn.dataset.cardCopy);
      if (!card) return;
      void navigator.clipboard
        .writeText(formatStudioCardMarkdown(card))
        .then(() => store.showToast('Copied Markdown to clipboard.', 'success'));
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-card-download]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = state.session.studioCards.find((c) => c.id === btn.dataset.cardDownload);
      if (card) downloadMarkdown(card);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-card-email]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = state.session.studioCards.find((c) => c.id === btn.dataset.cardEmail);
      if (!card) return;
      store.openModal({
        type: 'gmail-send',
        subject: `NoteGem Studio: ${card.title}`,
        body: formatStudioCardMarkdown(card),
      });
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-card-delete]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.cardDelete) store.deleteStudioCard(btn.dataset.cardDelete);
    });
  });
}
