import './index.css';
import { initAuth } from './services/firebase.ts';
import { mountSpatialAtlas, type MountedSpatialAtlas } from './spatial/NoteGemSpatialScene.ts';
import { store, type AppState } from './state/store.ts';
import { escapeHtml } from './utils/citations.ts';
import { renderChatPane } from './ui/ChatPane.ts';
import { renderHeroBanner } from './ui/HeroBanner.ts';
import { renderModalLayer } from './ui/Modals.ts';
import { renderSourcesPane } from './ui/SourcesPane.ts';
import { renderStudioPane } from './ui/StudioPane.ts';
import { renderTopBar } from './ui/TopBar.ts';

function bootstrapNoteGem(): void {
  const root = document.getElementById('root');
  if (!root) return;

  root.innerHTML = `
    <div id="ng-shell" class="min-h-screen lg:h-screen w-screen lg:overflow-hidden flex flex-col bg-[var(--ng-bg)] text-[var(--ng-text)]">
      <div id="ng-topbar" class="shrink-0"></div>
      <div id="ng-hero" class="shrink-0"></div>
      <main id="ng-workspace" class="flex-1 min-h-[580px] lg:min-h-0 w-full grid grid-cols-1 lg:grid-cols-[24%_minmax(0,51%)_25%] xl:grid-cols-[21%_minmax(0,56%)_23%]">
        <div id="ng-pane-sources" class="min-h-0 lg:h-full lg:overflow-hidden"></div>
        <div id="ng-pane-chat" class="min-h-0 lg:h-full lg:overflow-hidden"></div>
        <div id="ng-pane-studio" class="min-h-0 lg:h-full lg:overflow-hidden"></div>
      </main>
      <div id="ng-spatial-root"></div>
      <div id="ng-modal-root"></div>
      <div id="ng-toast-root" class="fixed bottom-4 right-4 z-[60] pointer-events-none" aria-live="polite"></div>
    </div>
  `;

  const topbarEl = document.getElementById('ng-topbar')!;
  const heroEl = document.getElementById('ng-hero')!;
  const sourcesEl = document.getElementById('ng-pane-sources')!;
  const chatEl = document.getElementById('ng-pane-chat')!;
  const studioEl = document.getElementById('ng-pane-studio')!;
  const spatialEl = document.getElementById('ng-spatial-root')!;
  const modalEl = document.getElementById('ng-modal-root')!;
  const toastEl = document.getElementById('ng-toast-root')!;

  renderHeroBanner(heroEl);

  let spatialInstance: MountedSpatialAtlas | null = null;
  let lastModalRef: AppState['activeModal'] = null;
  let lastSpatialOpen = false;

  const renderToast = (state: AppState) => {
    if (!state.toast) {
      toastEl.innerHTML = '';
      return;
    }
    const borderCls =
      state.toast.tone === 'error'
        ? 'border-[var(--ng-danger)]/60 text-[var(--ng-danger)]'
        : state.toast.tone === 'success'
          ? 'border-[var(--ng-success)]/60 text-[var(--ng-success)]'
          : 'border-[var(--ng-gold)]/75 text-[var(--ng-text)]';

    toastEl.innerHTML = `
      <div class="pointer-events-auto px-4 py-2.5 rounded-[6px] bg-[var(--ng-surface)] border ${borderCls} ng-dialog-shadow text-[13px] font-medium max-w-sm">
        ${escapeHtml(state.toast.message)}
      </div>
    `;
  };

  const applyMobilePaneVisibility = (state: AppState) => {
    sourcesEl.className = `${state.mobileTab === 'sources' ? 'block' : 'hidden'} lg:block min-h-0 lg:h-full lg:overflow-hidden`;
    chatEl.className = `${state.mobileTab === 'chat' ? 'block' : 'hidden'} lg:block min-h-0 lg:h-full lg:overflow-hidden`;
    studioEl.className = `${state.mobileTab === 'studio' ? 'block' : 'hidden'} lg:block min-h-0 lg:h-full lg:overflow-hidden`;
  };

  const renderAll = (state: AppState) => {
    renderTopBar(topbarEl, state);
    applyMobilePaneVisibility(state);
    renderSourcesPane(sourcesEl, state);
    renderChatPane(chatEl, state);
    renderStudioPane(studioEl, state);
    renderToast(state);

    if (state.activeModal !== lastModalRef) {
      lastModalRef = state.activeModal;
      renderModalLayer(modalEl, state);
    }

    if (state.spatialViewOpen !== lastSpatialOpen) {
      lastSpatialOpen = state.spatialViewOpen;
      if (state.spatialViewOpen) {
        spatialInstance?.dispose();
        spatialInstance = mountSpatialAtlas(spatialEl);
      } else {
        spatialInstance?.dispose();
        spatialInstance = null;
      }
    }
  };

  store.subscribe(renderAll);
  renderAll(store.getState());

  // Initialize Firebase auth state observer
  initAuth((user, ready) => {
    store.setAuthUser(user, ready);
  });

  // Keyboard accessibility: Escape closes active modal or 3D spatial view
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const st = store.getState();
    if (st.activeModal) {
      store.closeModal();
    } else if (st.spatialViewOpen) {
      store.setSpatialViewOpen(false);
    }
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapNoteGem);
} else {
  bootstrapNoteGem();
}
