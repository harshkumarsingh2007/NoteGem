import { CONFIGURABLE_MODELS } from '../constants.ts';
import { store, type AppState } from '../state/store.ts';
import { escapeHtml, renderMarkdownWithCitations } from '../utils/citations.ts';
import { collectResearchExcerpts } from '../utils/researchExport.ts';
import { iconSvg } from './icons.ts';

let draftPrompt = '';
let showCustomModelInput = false;
let lastRenderedMessageCount = -1;

export function renderChatPane(container: HTMLElement, state: AppState): void {
  const { session, chatStreaming, chatError, ttsLoadingId } = state;
  const selectedSources = session.sources.filter((s) => s.selected);
  const isGrounded = session.chatMode === 'grounded';
  const isPresetModel = CONFIGURABLE_MODELS.some((m) => m.id === session.modelId);
  const excerpts = collectResearchExcerpts(session);

  const prevScroll = container.querySelector<HTMLElement>('#ng-chat-scroll');
  const isFirstRender = lastRenderedMessageCount === -1;
  const messagesAdded = session.messages.length > lastRenderedMessageCount;
  const shouldStickBottom =
    !isFirstRender &&
    (chatStreaming ||
      messagesAdded ||
      (prevScroll != null && prevScroll.scrollHeight - prevScroll.scrollTop - prevScroll.clientHeight < 120));
  const savedScrollTop = prevScroll?.scrollTop ?? 0;
  lastRenderedMessageCount = session.messages.length;

  container.innerHTML = `
    <section aria-label="Chat" class="h-full flex flex-col bg-[var(--ng-bg)] min-w-0">
      <!-- Chat Mode & Model Header -->
      <div class="min-h-[50px] px-4 lg:px-5 py-2 border-b border-[var(--ng-border)] bg-[var(--ng-surface)] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <!-- Grounded vs General Segmented Control -->
        <div class="inline-flex p-0.5 rounded-[6px] bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]" role="group" aria-label="Chat answer mode">
          <button
            type="button"
            data-chat-mode="grounded"
            aria-pressed="${isGrounded ? 'true' : 'false'}"
            class="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-[5px] text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              isGrounded
                ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)] border border-[var(--ng-royal)]/30'
                : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] border border-transparent'
            }"
          >
            ${iconSvg('shield', 13)}
            <span>Grounded</span>
          </button>
          <button
            type="button"
            data-chat-mode="general"
            aria-pressed="${!isGrounded ? 'true' : 'false'}"
            class="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-[5px] text-[12.5px] font-semibold transition-colors whitespace-nowrap ${
              !isGrounded
                ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)] border border-[var(--ng-royal)]/30'
                : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] border border-transparent'
            }"
          >
            ${iconSvg('sparkles', 13)}
            <span>General</span>
          </button>
        </div>

        <!-- Model selector + Web Search + Export .md + Translate + Clear -->
        <div class="flex items-center gap-1.5 flex-wrap">
          ${
            !isGrounded
              ? `
                <button
                  type="button"
                  id="ng-web-search-toggle"
                  aria-pressed="${session.webSearchEnabled ? 'true' : 'false'}"
                  class="inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-[6px] border text-[12px] font-medium transition-colors whitespace-nowrap ${
                    session.webSearchEnabled
                      ? 'border-[var(--ng-royal)]/45 bg-[var(--ng-primary-soft)] text-[var(--ng-royal)]'
                      : 'border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)]'
                  }"
                  title="Ground General responses with Google Search"
                >
                  ${iconSvg('globe', 13)}
                  <span>Web Search</span>
                </button>
              `
              : ''
          }

          <div class="flex items-center gap-1">
            <label for="ng-model-select" class="sr-only">Gemini model</label>
            <select
              id="ng-model-select"
              aria-label="Gemini model"
              class="h-7.5 px-2.5 rounded-[6px] bg-[var(--ng-surface-white)] border border-[var(--ng-border)] text-[12px] font-medium text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
            >
              ${CONFIGURABLE_MODELS.map(
                (m) =>
                  `<option value="${escapeHtml(m.id)}" ${session.modelId === m.id && !showCustomModelInput ? 'selected' : ''}>${escapeHtml(m.label)}</option>`,
              ).join('')}
              <option value="__custom__" ${!isPresetModel || showCustomModelInput ? 'selected' : ''}>Custom model ID…</option>
            </select>
            ${
              !isPresetModel || showCustomModelInput
                ? `
                  <input
                    id="ng-custom-model-input"
                    type="text"
                    value="${escapeHtml(session.modelId)}"
                    placeholder="gemini-4-hydrogen"
                    aria-label="Custom Gemini model ID"
                    class="h-7.5 w-36 px-2 rounded-[6px] bg-[var(--ng-surface-white)] border border-[var(--ng-royal)] text-[12px] font-mono-tabular text-[var(--ng-text)] focus:outline-none"
                  />
                `
                : ''
            }
          </div>

          <button
            type="button"
            id="ng-export-summary-btn"
            class="inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] font-medium text-[var(--ng-text)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 transition-colors whitespace-nowrap"
            title="Export cited passages (${excerpts.citedPassages.length}), user highlights (${excerpts.highlightedSnippets.length}), and structured source references (${excerpts.structuredReferences.length}) as Markdown"
          >
            <span class="text-[var(--ng-royal)]">${iconSvg('download', 13)}</span>
            <span class="hidden sm:inline">Export .md</span>
            ${
              excerpts.totalCount > 0
                ? `<span class="font-mono-tabular text-[11px] font-semibold text-[var(--ng-gold-text)]">${excerpts.totalCount}</span>`
                : ''
            }
          </button>

          <button
            type="button"
            id="ng-open-translate"
            class="inline-flex items-center gap-1.5 h-7.5 px-2.5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors whitespace-nowrap"
            title="Live Speech Translation"
          >
            <span class="text-[var(--ng-royal)]">${iconSvg('languages', 13)}</span>
            <span class="hidden xl:inline">Translate</span>
          </button>

          ${
            session.messages.length > 0
              ? `
                <button
                  type="button"
                  id="ng-clear-chat"
                  class="inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-danger)] hover:border-[var(--ng-danger)]/50 transition-colors whitespace-nowrap"
                  title="Clear conversation"
                >
                  ${iconSvg('trash', 13)}
                  <span class="hidden xl:inline">Clear</span>
                </button>
              `
              : ''
          }
        </div>
      </div>

      <!-- Mode Context Strip -->
      <div class="px-4 lg:px-5 py-1.5 border-b border-[var(--ng-border)] bg-[var(--ng-surface-alt)]/70 flex items-center justify-between gap-2 text-[12px] text-[var(--ng-text-muted)] shrink-0">
        <div class="flex items-center gap-2 min-w-0">
          ${
            isGrounded
              ? `${iconSvg('shield', 13, 'text-[var(--ng-success)]')}<span class="truncate">Grounded mode — strictly answers from <strong class="text-[var(--ng-navy)] font-semibold">${selectedSources.length} selected ${selectedSources.length === 1 ? 'source' : 'sources'}</strong> with verifiable [n] citations.</span>`
              : `${iconSvg('sparkles', 13, 'text-[var(--ng-gold-text)]')}<span class="truncate">General mode — standard Gemini conversation${session.webSearchEnabled ? ' with Google Search grounding' : ''}.</span>`
          }
        </div>
        <span class="font-mono-tabular text-[11px] text-[var(--ng-text-subtle)] shrink-0 hidden sm:inline">${escapeHtml(session.modelId)}</span>
      </div>

      <!-- Conversation Feed -->
      <div id="ng-chat-scroll" class="flex-1 overflow-y-auto px-4 md:px-6 py-3.5 space-y-3">
        ${
          session.messages.length === 0
            ? `
              <div class="max-w-lg mx-auto mt-10 text-center space-y-3.5">
                <div class="w-11 h-11 mx-auto rounded-[6px] bg-[var(--ng-surface-white)] border border-[var(--ng-border)] flex items-center justify-center text-[var(--ng-royal)] ng-card-shadow">
                  ${iconSvg('book-open', 20)}
                </div>
                <div class="w-10 h-[1.5px] bg-[var(--ng-gold)] mx-auto" aria-hidden="true"></div>
                <div class="space-y-2">
                  <h2 class="font-serif-editorial text-[24px] font-semibold tracking-[-0.015em] text-[var(--ng-navy)]">
                    ${isGrounded ? 'Ask your research sources' : 'Ask Gemini anything'}
                  </h2>
                  <p class="text-[13.5px] text-[var(--ng-text-muted)] leading-relaxed">
                    ${
                      isGrounded
                        ? 'Every claim is grounded in your checked sources with clickable inline citations. If the sources do not cover a question, NoteGem will state so clearly.'
                        : 'Explore broader concepts, structure literature outlines, or enable Web Search for live web-grounded answers.'
                    }
                  </p>
                </div>
              </div>
            `
            : session.messages
                .map((msg, idx) => {
                  const isLast = idx === session.messages.length - 1;
                  if (msg.role === 'user') {
                    return `
                      <article class="max-w-3xl mx-auto flex justify-end">
                        <div class="max-w-[82%] rounded-[10px] rounded-tr-[3px] px-3.5 py-2 bg-[var(--ng-primary-soft)] border border-[var(--ng-royal)]/22 text-[13.5px] font-medium text-[var(--ng-navy)] leading-snug whitespace-pre-wrap">${escapeHtml(msg.content)}</div>
                      </article>
                    `;
                  }

                  const verifiedCitations = (msg.citations ?? []).filter((c) => c.verified);
                  const htmlBody = msg.content
                    ? renderMarkdownWithCitations(msg.content, verifiedCitations)
                    : msg.streaming
                      ? `<div class="flex items-center gap-2 text-[13px] text-[var(--ng-text-muted)]"><span class="w-3.5 h-3.5 rounded-full border-2 border-[var(--ng-royal)] border-t-transparent animate-spin"></span><span>${isGrounded ? 'Reading selected sources and verifying citations…' : 'Composing response…'}</span></div>`
                      : '';

                  return `
                    <article class="max-w-3xl mx-auto" data-message-id="${escapeHtml(msg.id)}">
                      <div class="rounded-[8px] border border-[var(--ng-border)] bg-[var(--ng-surface)] p-4 space-y-3 ng-card-shadow">
                        <div class="flex items-center justify-between gap-2 pb-2 border-b border-[var(--ng-border)]/80">
                          <div class="flex items-center gap-2">
                            <span class="${msg.mode === 'grounded' ? 'text-[var(--ng-success)]' : 'text-[var(--ng-gold-text)]'}">${iconSvg(msg.mode === 'grounded' ? 'shield' : 'sparkles', 14)}</span>
                            <span class="font-serif-editorial text-[14.5px] font-semibold text-[var(--ng-navy)]">NoteGem</span>
                            <span class="text-[var(--ng-border-strong)]" aria-hidden="true">·</span>
                            <span class="text-[11px] font-semibold text-[var(--ng-gold-text)]">${msg.mode === 'grounded' ? 'Grounded' : 'General'}</span>
                          </div>
                          ${
                            msg.streaming
                              ? `<span class="text-[11px] font-mono-tabular text-[var(--ng-royal)]">Streaming…</span>`
                              : ''
                          }
                        </div>

                        <div class="prose-notegem text-[14.5px] text-[var(--ng-text)]">${htmlBody}</div>

                        ${
                          msg.error
                            ? `
                              <div class="p-3 rounded-[6px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[13px] text-[var(--ng-danger)] flex items-start gap-2" role="alert">
                                ${iconSvg('alert', 15, 'mt-0.5')}
                                <span>${escapeHtml(msg.error)}</span>
                              </div>
                            `
                            : ''
                        }

                        ${
                          verifiedCitations.length > 0
                            ? `
                              <div class="pt-3 border-t border-[var(--ng-border)] space-y-2">
                                <div class="text-[11px] font-semibold text-[var(--ng-text-subtle)]">Verified Sources</div>
                                <div class="flex flex-wrap gap-1.5">
                                  ${verifiedCitations
                                    .map(
                                      (c) => `
                                        <button
                                          type="button"
                                          data-open-citation="${escapeHtml(msg.id)}:${c.index}"
                                          class="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-[5px] bg-[var(--ng-surface-white)] border border-[var(--ng-border)] hover:border-[var(--ng-royal)]/60 hover:bg-[var(--ng-primary-soft)]/50 text-[12px] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] transition-colors"
                                        >
                                          <span class="font-mono-tabular text-[11px] font-semibold text-[var(--ng-royal)]">[${c.index}]</span>
                                          <span class="truncate max-w-[235px]">${escapeHtml(c.sourceTitle)}</span>
                                        </button>
                                      `,
                                    )
                                    .join('')}
                                </div>
                              </div>
                            `
                            : ''
                        }

                        ${
                          msg.webLinks && msg.webLinks.length > 0
                            ? `
                              <div class="pt-3 border-t border-[var(--ng-border)] space-y-2">
                                <div class="text-[11px] font-semibold text-[var(--ng-text-subtle)]">Web Sources</div>
                                <div class="flex flex-wrap gap-1.5">
                                  ${msg.webLinks
                                    .map(
                                      (link) => `
                                        <a
                                          href="${escapeHtml(link.uri)}"
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[5px] bg-[var(--ng-surface-white)] border border-[var(--ng-border)] hover:border-[var(--ng-royal)] text-[12px] text-[var(--ng-royal)]"
                                        >
                                          ${iconSvg('external', 12)}
                                          <span class="truncate max-w-[235px]">${escapeHtml(link.title)}</span>
                                        </a>
                                      `,
                                    )
                                    .join('')}
                                </div>
                              </div>
                            `
                            : ''
                        }

                        ${
                          !msg.streaming
                            ? `
                              <div class="pt-2 border-t border-[var(--ng-border)]/70 flex items-center gap-1.5 flex-wrap">
                                ${
                                  msg.content
                                    ? `
                                      <button
                                        type="button"
                                        data-msg-tts="${escapeHtml(msg.id)}"
                                        ${ttsLoadingId === msg.id ? 'disabled' : ''}
                                        class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors"
                                      >
                                        ${iconSvg('volume', 13)}
                                        <span>${ttsLoadingId === msg.id ? 'Synthesizing…' : 'Read aloud'}</span>
                                      </button>
                                      <button
                                        type="button"
                                        data-msg-copy="${escapeHtml(msg.id)}"
                                        class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors"
                                      >
                                        ${iconSvg('copy', 13)}
                                        <span>Copy</span>
                                      </button>
                                    `
                                    : ''
                                }
                                ${
                                  isLast
                                    ? `
                                      <button
                                        type="button"
                                        id="ng-regenerate-btn"
                                        class="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-[5px] text-[12px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] transition-colors"
                                      >
                                        ${iconSvg('refresh', 13)}
                                        <span>Regenerate</span>
                                      </button>
                                    `
                                    : ''
                                }
                              </div>
                            `
                            : ''
                        }
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </div>

      <!-- Suggested Questions & Composer -->
      <div class="px-4 md:px-6 pb-3.5 pt-2.5 border-t border-[var(--ng-border)] bg-[var(--ng-surface)] shrink-0">
        <div class="max-w-3xl mx-auto space-y-2">
          ${
            session.suggestedQuestions.length > 0 && !chatStreaming
              ? `
                <div class="flex sm:grid sm:grid-cols-3 items-center gap-2 overflow-x-auto sm:overflow-visible pb-0.5" aria-label="Suggested questions">
                  ${session.suggestedQuestions
                    .slice(0, 3)
                    .map(
                      (q, idx) => `
                        <button
                          type="button"
                          data-suggested-q="${idx}"
                          class="shrink-0 sm:shrink max-w-[260px] sm:max-w-none w-auto sm:w-full text-left truncate px-3 py-1.5 rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-primary-soft)]/50 hover:border-[var(--ng-royal)]/50 text-[12px] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] transition-colors"
                          title="${escapeHtml(q)}"
                        >
                          ${escapeHtml(q)}
                        </button>
                      `,
                    )
                    .join('')}
                </div>
              `
              : ''
          }

          ${
            chatError && !session.messages.some((m) => m.error === chatError)
              ? `<div class="text-[12px] text-[var(--ng-danger)] flex items-center gap-1.5" role="alert">${iconSvg('alert', 14)}<span>${escapeHtml(chatError)}</span></div>`
              : ''
          }

          <form id="ng-chat-form" class="flex items-center gap-2 rounded-[8px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface-white)] px-2.5 py-1.5 focus-within:border-[var(--ng-royal)] transition-colors ng-card-shadow">
            <span class="pl-0.5 text-[var(--ng-gold)] shrink-0" aria-hidden="true">${iconSvg('sparkles', 16)}</span>
            <textarea
              id="ng-chat-input"
              rows="1"
              placeholder="${
                isGrounded
                  ? 'Ask a question grounded in your selected sources…'
                  : 'Ask Gemini anything…'
              }"
              aria-label="Message NoteGem"
              class="flex-1 resize-none bg-transparent px-1.5 py-1.5 text-[13.5px] text-[var(--ng-text)] placeholder:text-[var(--ng-text-subtle)] focus:outline-none max-h-28 leading-snug"
            >${escapeHtml(draftPrompt)}</textarea>
            ${
              chatStreaming
                ? `
                  <button
                    type="button"
                    id="ng-stop-stream"
                    class="inline-flex items-center gap-1.5 h-8.5 px-3.5 rounded-[6px] bg-[var(--ng-danger)] hover:opacity-90 text-white text-[13px] font-semibold shrink-0 transition-opacity"
                  >
                    ${iconSvg('stop', 13)}
                    <span>Stop</span>
                  </button>
                `
                : `
                  <button
                    type="submit"
                    id="ng-send-chat"
                    class="inline-flex items-center gap-1.5 h-8.5 px-4 rounded-[6px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-white text-[13px] font-semibold shrink-0 transition-colors"
                  >
                    ${iconSvg('send', 14)}
                    <span>Send</span>
                  </button>
                `
            }
          </form>
        </div>
      </div>
    </section>
  `;

  const scrollEl = container.querySelector<HTMLElement>('#ng-chat-scroll');
  if (scrollEl) {
    scrollEl.scrollTop = isFirstRender ? 0 : shouldStickBottom ? scrollEl.scrollHeight : savedScrollTop;
  }

  container.querySelectorAll<HTMLButtonElement>('[data-chat-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.chatMode as 'grounded' | 'general';
      store.setChatMode(mode);
    });
  });

  container.querySelector('#ng-web-search-toggle')?.addEventListener('click', () => {
    store.setWebSearchEnabled(!state.session.webSearchEnabled);
  });

  const modelSelect = container.querySelector<HTMLSelectElement>('#ng-model-select');
  modelSelect?.addEventListener('change', () => {
    if (modelSelect.value === '__custom__') {
      showCustomModelInput = true;
      renderChatPane(container, store.getState());
      container.querySelector<HTMLInputElement>('#ng-custom-model-input')?.focus();
    } else {
      showCustomModelInput = false;
      store.setModelId(modelSelect.value);
    }
  });

  const customModelInput = container.querySelector<HTMLInputElement>('#ng-custom-model-input');
  customModelInput?.addEventListener('change', () => {
    if (customModelInput.value.trim()) {
      store.setModelId(customModelInput.value.trim());
    }
  });

  container.querySelector('#ng-export-summary-btn')?.addEventListener('click', () => {
    store.openModal({ type: 'export-summary' });
  });

  container.querySelector('#ng-open-translate')?.addEventListener('click', () => {
    store.openModal({ type: 'live', mode: 'translate' });
  });

  container.querySelector('#ng-clear-chat')?.addEventListener('click', () => {
    store.clearChat();
  });

  // Inline citation buttons [n] inside markdown prose
  container.querySelectorAll<HTMLButtonElement>('.citation-btn[data-citation-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const article = btn.closest<HTMLElement>('[data-message-id]');
      const msgId = article?.dataset.messageId;
      const idx = Number(btn.dataset.citationIndex);
      const msg = state.session.messages.find((m) => m.id === msgId);
      const cit = msg?.citations?.find((c) => c.index === idx);
      if (cit) {
        store.inspectSource(cit.sourceId, cit.quote, cit.index);
      } else {
        store.showToast('Citation reference could not be verified in the active sources.', 'error');
      }
    });
  });

  // Verified citation buttons in footer list
  container.querySelectorAll<HTMLButtonElement>('[data-open-citation]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [msgId, idxStr] = (btn.dataset.openCitation || '').split(':');
      const idx = Number(idxStr);
      const msg = state.session.messages.find((m) => m.id === msgId);
      const cit = msg?.citations?.find((c) => c.index === idx);
      if (cit) {
        store.inspectSource(cit.sourceId, cit.quote, cit.index);
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-msg-tts]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const msg = state.session.messages.find((m) => m.id === btn.dataset.msgTts);
      if (msg?.content) void store.readMessageAloud(msg.id, msg.content);
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-msg-copy]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const msg = state.session.messages.find((m) => m.id === btn.dataset.msgCopy);
      if (msg?.content) {
        void navigator.clipboard.writeText(msg.content).then(() => store.showToast('Answer copied.', 'success'));
      }
    });
  });

  container.querySelector('#ng-regenerate-btn')?.addEventListener('click', () => {
    void store.regenerateLast();
  });

  container.querySelectorAll<HTMLButtonElement>('[data-suggested-q]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = state.session.suggestedQuestions[Number(btn.dataset.suggestedQ)];
      if (q) {
        draftPrompt = '';
        void store.sendMessage(q);
      }
    });
  });

  const inputEl = container.querySelector<HTMLTextAreaElement>('#ng-chat-input');
  inputEl?.addEventListener('input', () => {
    draftPrompt = inputEl.value;
  });
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const val = inputEl.value.trim();
      if (val && !store.getState().chatStreaming) {
        draftPrompt = '';
        void store.sendMessage(val);
      }
    }
  });

  container.querySelector<HTMLFormElement>('#ng-chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = (inputEl?.value ?? '').trim();
    if (!val || store.getState().chatStreaming) return;
    draftPrompt = '';
    void store.sendMessage(val);
  });

  container.querySelector('#ng-stop-stream')?.addEventListener('click', () => {
    store.stopStreaming();
  });
}
