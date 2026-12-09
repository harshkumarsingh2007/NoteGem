import { BLUEPRINT_LIMITS, createInitialSession } from '../constants.ts';
import type {
  AuthUserSummary,
  ChatMessage,
  ChatMode,
  HighlightedSnippet,
  MobileTab,
  NotebookSession,
  SemanticMatch,
  SourceItem,
  SourceKind,
  StudioCard,
  StudioKind,
  ThemeMode,
} from '../types.ts';
import { countWords } from '../utils/citations.ts';
import {
  loadSessionFromStorage,
  loadThemeFromStorage,
  saveSessionToStorage,
  saveThemeToStorage,
} from '../utils/storage.ts';
import {
  generateStudio,
  requestTts,
  semanticSearchSources,
  streamChat,
} from '../services/api.ts';
import { syncNotebookToFirestore } from '../services/firebase.ts';

export type ActiveModal =
  | null
  | { type: 'inspector'; sourceId: string; highlightQuote?: string; citationIndex?: number }
  | { type: 'export-summary' }
  | { type: 'add-source'; tab: 'upload' | 'paste' | 'url' | 'gmail' }
  | { type: 'live'; mode: 'voice' | 'translate' }
  | { type: 'research' }
  | { type: 'media' }
  | { type: 'gmail-send'; subject: string; body: string };

export interface AppState {
  session: NotebookSession;
  theme: ThemeMode;
  mobileTab: MobileTab;
  activeModal: ActiveModal;
  spatialViewOpen: boolean;
  user: AuthUserSummary | null;
  authReady: boolean;
  toast: { message: string; tone: 'info' | 'error' | 'success' } | null;
  chatStreaming: boolean;
  chatError: string | null;
  studioLoadingKind: StudioKind | null;
  studioError: string | null;
  sourcesLoading: boolean;
  sourcesError: string | null;
  searchQuery: string;
  searchLoading: boolean;
  searchError: string | null;
  searchResults: SemanticMatch[] | null;
  activeAudioUrl: string | null;
  ttsLoadingId: string | null;
}

type Listener = (state: AppState) => void;

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

class NoteGemStore {
  private state: AppState;
  private listeners = new Set<Listener>();
  private chatAbort: AbortController | null = null;
  private toastTimer: number | null = null;
  private syncTimer: number | null = null;

  constructor() {
    const restored = loadSessionFromStorage();
    const theme = loadThemeFromStorage();
    this.state = {
      session: restored ?? createInitialSession(),
      theme,
      mobileTab: 'chat',
      activeModal: null,
      spatialViewOpen: false,
      user: null,
      authReady: false,
      toast: null,
      chatStreaming: false,
      chatError: null,
      studioLoadingKind: null,
      studioError: null,
      sourcesLoading: false,
      sourcesError: null,
      searchQuery: '',
      searchLoading: false,
      searchError: null,
      searchResults: null,
      activeAudioUrl: null,
      ttsLoadingId: null,
    };
    this.applyThemeClass(theme);
  }

  getState(): AppState {
    return this.state;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private updateSession(updater: (session: NotebookSession) => NotebookSession, syncCloud = true): void {
    const next = updater(this.state.session);
    next.updatedAt = new Date().toISOString();
    this.state = { ...this.state, session: next };
    saveSessionToStorage(next);
    if (syncCloud) {
      this.scheduleCloudSync();
    }
    this.emit();
  }

  private scheduleCloudSync(): void {
    if (!this.state.authReady || !this.state.user) return;
    if (this.syncTimer !== null) {
      window.clearTimeout(this.syncTimer);
    }
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null;
      void syncNotebookToFirestore(this.state.session).catch((err) => {
        console.warn('Firestore notebook sync skipped:', err);
      });
    }, 1500);
  }

  showToast(message: string, tone: 'info' | 'error' | 'success' = 'info'): void {
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.state = { ...this.state, toast: { message, tone } };
    this.emit();
    this.toastTimer = window.setTimeout(() => {
      this.toastTimer = null;
      this.state = { ...this.state, toast: null };
      this.emit();
    }, 3600);
  }

  setAuthUser(user: AuthUserSummary | null, ready: boolean): void {
    this.state = { ...this.state, user, authReady: ready };
    this.emit();
    if (user && ready) {
      this.scheduleCloudSync();
    }
  }

  private applyThemeClass(theme: ThemeMode): void {
    if (typeof document === 'undefined') return;
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }

  setTheme(theme: ThemeMode): void {
    this.applyThemeClass(theme);
    saveThemeToStorage(theme);
    this.state = { ...this.state, theme };
    this.emit();
  }

  toggleTheme(): void {
    this.setTheme(this.state.theme === 'dark' ? 'light' : 'dark');
  }

  setMobileTab(tab: MobileTab): void {
    this.state = { ...this.state, mobileTab: tab };
    this.emit();
  }

  openModal(modal: ActiveModal): void {
    this.state = { ...this.state, activeModal: modal };
    this.emit();
  }

  closeModal(): void {
    this.state = { ...this.state, activeModal: null };
    this.emit();
  }

  setSpatialViewOpen(open: boolean): void {
    this.state = { ...this.state, spatialViewOpen: open };
    this.emit();
  }

  setNotebookTitle(title: string): void {
    const clean = title.trim().slice(0, BLUEPRINT_LIMITS.NOTEBOOK_TITLE_MAX) || 'Research Notebook';
    this.updateSession((s) => ({ ...s, title: clean }));
  }

  setSourcesLoading(loading: boolean, error: string | null = null): void {
    this.state = { ...this.state, sourcesLoading: loading, sourcesError: error };
    this.emit();
  }

  addSource(
    input: { title: string; kind: SourceKind; content: string; url?: string },
    options?: { skipSuggestions?: boolean; silentToast?: boolean },
  ): SourceItem | null {
    const content = input.content.trim().slice(0, BLUEPRINT_LIMITS.SOURCE_CONTENT_MAX);
    if (!content) {
      this.state = { ...this.state, sourcesError: 'Source content cannot be empty.' };
      this.emit();
      return null;
    }
    if (this.state.session.sources.length >= BLUEPRINT_LIMITS.MAX_SOURCES_PER_NOTEBOOK) {
      this.showToast(`Maximum of ${BLUEPRINT_LIMITS.MAX_SOURCES_PER_NOTEBOOK} sources reached.`, 'error');
      return null;
    }

    const item: SourceItem = {
      id: makeId('src'),
      title: (input.title.trim() || 'Untitled Source').slice(0, BLUEPRINT_LIMITS.SOURCE_TITLE_MAX),
      kind: input.kind,
      content,
      selected: true,
      wordCount: countWords(content),
      createdAt: new Date().toISOString(),
      url: input.url,
    };

    this.state = { ...this.state, sourcesError: null };
    this.updateSession((s) => ({
      ...s,
      sources: [item, ...s.sources],
    }));
    if (!options?.silentToast) {
      this.showToast(`Added "${item.title}"`, 'success');
    }
    if (!options?.skipSuggestions) {
      void this.refreshSuggestedQuestions();
    }
    return item;
  }

  toggleSource(id: string): void {
    this.updateSession((s) => ({
      ...s,
      sources: s.sources.map((src) => (src.id === id ? { ...src, selected: !src.selected } : src)),
    }));
  }

  toggleAllSources(selected: boolean): void {
    this.updateSession((s) => ({
      ...s,
      sources: s.sources.map((src) => ({ ...src, selected })),
    }));
  }

  deleteSource(id: string): void {
    this.updateSession((s) => ({
      ...s,
      sources: s.sources.filter((src) => src.id !== id),
      highlights: (s.highlights ?? []).filter((h) => h.sourceId !== id),
    }));
    this.showToast('Source removed.', 'info');
  }

  addHighlight(sourceId: string, rawText: string, rawNote?: string): HighlightedSnippet | null {
    const text = rawText.replace(/\s+/g, ' ').trim().slice(0, 2000);
    if (text.length < 3) {
      this.showToast('Select at least a few characters of text to highlight.', 'error');
      return null;
    }
    const source = this.state.session.sources.find((s) => s.id === sourceId);
    if (!source) return null;

    const note = rawNote ? rawNote.replace(/\s+/g, ' ').trim().slice(0, 500) : undefined;

    const existing = (this.state.session.highlights ?? []).find(
      (h) => h.sourceId === sourceId && h.text.toLowerCase() === text.toLowerCase(),
    );
    if (existing) {
      if (note && note !== existing.note) {
        const updated: HighlightedSnippet = { ...existing, note };
        this.updateSession((s) => ({
          ...s,
          highlights: (s.highlights ?? []).map((h) => (h.id === existing.id ? updated : h)),
        }));
        this.showToast('Updated note on existing highlight.', 'success');
        return updated;
      }
      this.showToast('That passage is already highlighted.', 'info');
      return existing;
    }

    const snippet: HighlightedSnippet = {
      id: makeId('hl'),
      sourceId: source.id,
      sourceTitle: source.title,
      text,
      ...(note ? { note } : {}),
      createdAt: new Date().toISOString(),
    };
    this.updateSession((s) => ({
      ...s,
      highlights: [...(s.highlights ?? []), snippet],
    }));
    this.showToast('Highlighted snippet saved for Markdown export.', 'success');
    return snippet;
  }

  removeHighlight(highlightId: string): void {
    this.updateSession((s) => ({
      ...s,
      highlights: (s.highlights ?? []).filter((h) => h.id !== highlightId),
    }));
    this.showToast('Highlight removed.', 'info');
  }

  inspectSource(sourceId: string, highlightQuote?: string, citationIndex?: number): void {
    const exists = this.state.session.sources.some((s) => s.id === sourceId);
    if (!exists) {
      this.showToast('The cited source is no longer in this notebook.', 'error');
      return;
    }
    this.openModal({ type: 'inspector', sourceId, highlightQuote, citationIndex });
  }

  setChatMode(mode: ChatMode): void {
    this.updateSession((s) => ({ ...s, chatMode: mode }));
  }

  setWebSearchEnabled(enabled: boolean): void {
    this.updateSession((s) => ({ ...s, webSearchEnabled: enabled }));
  }

  setModelId(modelId: string): void {
    const clean = modelId.trim().slice(0, 64);
    if (!clean) return;
    this.updateSession((s) => ({ ...s, modelId: clean }));
  }

  clearChat(): void {
    this.stopStreaming();
    this.state = { ...this.state, chatError: null };
    this.updateSession((s) => ({ ...s, messages: [] }));
  }

  stopStreaming(): void {
    if (this.chatAbort) {
      this.chatAbort.abort();
      this.chatAbort = null;
    }
    if (this.state.chatStreaming) {
      this.state = { ...this.state, chatStreaming: false };
      this.updateSession(
        (s) => ({
          ...s,
          messages: s.messages.map((m) => (m.streaming ? { ...m, streaming: false } : m)),
        }),
        false,
      );
    }
  }

  async sendMessage(promptText: string): Promise<void> {
    const trimmed = promptText.trim();
    if (!trimmed || this.state.chatStreaming) return;

    const { chatMode, modelId, webSearchEnabled, sources, messages } = this.state.session;
    const selectedSources = sources.filter((s) => s.selected);

    const userMsg: ChatMessage = {
      id: makeId('msg'),
      role: 'user',
      content: trimmed.slice(0, BLUEPRINT_LIMITS.MESSAGE_CONTENT_MAX),
      mode: chatMode,
      createdAt: new Date().toISOString(),
    };

    const assistantId = makeId('msg');
    const assistantMsg: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      mode: chatMode,
      createdAt: new Date().toISOString(),
      streaming: true,
    };

    const history = messages
      .filter((m) => !m.error && m.content.trim().length > 0)
      .slice(-10)
      .map((m) => ({ role: m.role, content: m.content }));

    this.state = { ...this.state, chatStreaming: true, chatError: null };
    this.updateSession((s) => ({ ...s, messages: [...s.messages, userMsg, assistantMsg] }), false);

    if (chatMode === 'grounded' && selectedSources.length === 0) {
      this.state = { ...this.state, chatStreaming: false };
      this.updateSession((s) => ({
        ...s,
        messages: s.messages.map((m) =>
          m.id === assistantId
            ? {
                ...m,
                streaming: false,
                content:
                  'No sources are currently selected. Select at least one source in the Sources pane so I can answer strictly from your materials, or switch to General mode.',
              }
            : m,
        ),
      }));
      return;
    }

    const controller = new AbortController();
    this.chatAbort = controller;

    let accumulated = '';
    try {
      await streamChat(
        {
          mode: chatMode,
          modelId,
          webSearchEnabled: chatMode === 'general' && webSearchEnabled,
          sources: selectedSources,
          history,
          prompt: trimmed,
          signal: controller.signal,
        },
        {
          onDelta: (delta) => {
            accumulated += delta;
            this.state = {
              ...this.state,
              session: {
                ...this.state.session,
                messages: this.state.session.messages.map((m) =>
                  m.id === assistantId ? { ...m, content: accumulated } : m,
                ),
              },
            };
            this.emit();
          },
          onCitations: (citations) => {
            this.state = {
              ...this.state,
              session: {
                ...this.state.session,
                messages: this.state.session.messages.map((m) =>
                  m.id === assistantId ? { ...m, citations } : m,
                ),
              },
            };
            this.emit();
          },
          onWebLinks: (webLinks) => {
            this.state = {
              ...this.state,
              session: {
                ...this.state.session,
                messages: this.state.session.messages.map((m) =>
                  m.id === assistantId ? { ...m, webLinks } : m,
                ),
              },
            };
            this.emit();
          },
          onError: (errMsg) => {
            this.state = { ...this.state, chatError: errMsg };
            this.updateSession(
              (s) => ({
                ...s,
                messages: s.messages.map((m) =>
                  m.id === assistantId ? { ...m, streaming: false, error: errMsg } : m,
                ),
              }),
              false,
            );
          },
        },
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const message = err instanceof Error ? err.message : 'Unable to reach Gemini right now.';
        this.state = { ...this.state, chatError: message };
        this.updateSession(
          (s) => ({
            ...s,
            messages: s.messages.map((m) =>
              m.id === assistantId ? { ...m, streaming: false, error: message } : m,
            ),
          }),
          false,
        );
      }
    } finally {
      this.chatAbort = null;
      this.state = { ...this.state, chatStreaming: false };
      this.updateSession((s) => ({
        ...s,
        messages: s.messages.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)),
      }));
    }
  }

  async regenerateLast(): Promise<void> {
    if (this.state.chatStreaming) return;
    const msgs = [...this.state.session.messages];
    let lastUserIdx = -1;
    for (let i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user') {
        lastUserIdx = i;
        break;
      }
    }
    if (lastUserIdx === -1) return;
    const prompt = msgs[lastUserIdx].content;
    this.updateSession((s) => ({ ...s, messages: msgs.slice(0, lastUserIdx) }), false);
    await this.sendMessage(prompt);
  }

  async refreshSuggestedQuestions(): Promise<void> {
    const selected = this.state.session.sources.filter((s) => s.selected);
    if (selected.length === 0) return;
    try {
      const result = await generateStudio('suggested-questions', selected, this.state.session.modelId);
      if (Array.isArray(result.questions) && result.questions.length > 0) {
        this.updateSession((s) => ({ ...s, suggestedQuestions: result.questions!.slice(0, 4) }), false);
      }
    } catch {
      // Keep previous suggested questions if generation fails silently
    }
  }

  async generateStudioCard(kind: StudioKind): Promise<void> {
    if (this.state.studioLoadingKind) return;
    const selected = this.state.session.sources.filter((s) => s.selected);
    if (selected.length === 0) {
      this.state = { ...this.state, studioError: 'Select at least one source before generating.' };
      this.emit();
      return;
    }

    this.state = { ...this.state, studioLoadingKind: kind, studioError: null };
    this.emit();

    try {
      if (kind === 'audio-overview') {
        const res = await requestTts({ mode: 'podcast', sources: selected });
        const card: StudioCard = {
          id: makeId('studio'),
          kind: 'audio-overview',
          title: 'Two-Speaker Audio Overview',
          markdown: res.script || 'Two-speaker spoken overview generated from your selected sources.',
          audioDataUrl: res.audioDataUrl,
          createdAt: new Date().toISOString(),
          sourceIds: selected.map((s) => s.id),
        };
        this.addCustomStudioCard(card);
        return;
      }

      const res = await generateStudio(kind, selected, this.state.session.modelId);
      const card: StudioCard = {
        id: makeId('studio'),
        kind,
        title: (res.title || `${kind.replace('-', ' ')}`).slice(0, BLUEPRINT_LIMITS.STUDIO_TITLE_MAX),
        markdown: (res.markdown || '').slice(0, BLUEPRINT_LIMITS.STUDIO_MARKDOWN_MAX),
        quiz: res.quiz,
        flashcards: res.flashcards,
        mindMap: res.mindMap,
        createdAt: new Date().toISOString(),
        sourceIds: selected.map((s) => s.id),
      };
      this.addCustomStudioCard(card);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Studio generation failed.';
      this.state = { ...this.state, studioError: msg };
      this.showToast(msg, 'error');
    } finally {
      this.state = { ...this.state, studioLoadingKind: null };
      this.emit();
    }
  }

  addCustomStudioCard(card: StudioCard): void {
    this.state = { ...this.state, studioError: null };
    this.updateSession((s) => ({
      ...s,
      studioCards: [card, ...s.studioCards].slice(0, BLUEPRINT_LIMITS.MAX_STUDIO_CARDS),
    }));
    this.showToast(`Saved "${card.title}" to Studio`, 'success');
  }

  deleteStudioCard(id: string): void {
    this.updateSession((s) => ({
      ...s,
      studioCards: s.studioCards.filter((c) => c.id !== id),
    }));
  }

  async readMessageAloud(messageId: string, text: string): Promise<void> {
    if (this.state.ttsLoadingId) return;
    this.state = { ...this.state, ttsLoadingId: messageId };
    this.emit();
    try {
      const { audioDataUrl } = await requestTts({ mode: 'single', text, voiceName: 'Kore' });
      const audio = new Audio(audioDataUrl);
      void audio.play();
      this.state = { ...this.state, activeAudioUrl: audioDataUrl };
      this.showToast('Playing spoken answer…', 'info');
    } catch (err) {
      this.showToast(err instanceof Error ? err.message : 'Unable to synthesize speech.', 'error');
    } finally {
      this.state = { ...this.state, ttsLoadingId: null };
      this.emit();
    }
  }

  async runSemanticSearch(queryStr: string): Promise<void> {
    const trimmed = queryStr.trim();
    this.state = { ...this.state, searchQuery: queryStr };
    if (!trimmed) {
      this.state = { ...this.state, searchResults: null, searchError: null, searchLoading: false };
      this.emit();
      return;
    }
    const sources = this.state.session.sources;
    if (sources.length === 0) {
      this.state = { ...this.state, searchError: 'Add at least one source to search.' };
      this.emit();
      return;
    }
    this.state = { ...this.state, searchLoading: true, searchError: null };
    this.emit();
    try {
      const matches = await semanticSearchSources(trimmed, sources);
      this.state = { ...this.state, searchResults: matches, searchLoading: false };
    } catch (err) {
      this.state = {
        ...this.state,
        searchLoading: false,
        searchError: err instanceof Error ? err.message : 'Semantic search failed.',
      };
    }
    this.emit();
  }

  clearSemanticSearch(): void {
    this.state = {
      ...this.state,
      searchQuery: '',
      searchResults: null,
      searchError: null,
      searchLoading: false,
    };
    this.emit();
  }
}

export const store = new NoteGemStore();
