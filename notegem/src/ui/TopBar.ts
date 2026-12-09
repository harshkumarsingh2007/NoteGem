import { googleSignIn, logout } from '../services/firebase.ts';
import { store, type AppState } from '../state/store.ts';
import type { MobileTab } from '../types.ts';
import { escapeHtml } from '../utils/citations.ts';
import { googleGIcon, iconSvg } from './icons.ts';

let focusedWidthMode = false;

export function renderTopBar(container: HTMLElement, state: AppState): void {
  const { session, theme, user, mobileTab, spatialViewOpen } = state;
  const selectedCount = session.sources.filter((s) => s.selected).length;
  const isFullscreen = Boolean(document.fullscreenElement);

  container.innerHTML = `
    <header class="w-full border-b border-b-[var(--ng-border)] bg-[var(--ng-surface)] shrink-0">
      <div class="h-13 lg:h-14 px-4 lg:px-6 flex items-center justify-between gap-3">
        <!-- Zone 1: Brand Mark + Notebook Label -->
        <div class="flex items-center gap-2 min-w-0 shrink-0">
          <div class="w-7 h-7 rounded-[6px] bg-[var(--ng-navy)]/6 dark:bg-[var(--ng-surface-alt)] border border-[var(--ng-border-strong)] flex items-center justify-center text-[var(--ng-navy)] shrink-0">
            ${iconSvg('book-open', 16)}
          </div>
          <div class="flex items-center gap-2 min-w-0">
            <span class="font-serif-editorial font-semibold text-[18px] lg:text-[19px] tracking-[-0.015em] text-[var(--ng-navy)] whitespace-nowrap shrink-0">NoteGem</span>
            <span class="hidden lg:block h-4 w-px bg-[var(--ng-border-strong)] shrink-0" aria-hidden="true"></span>
            <input
              id="ng-notebook-title"
              type="text"
              value="${escapeHtml(session.title)}"
              aria-label="Notebook title"
              maxlength="160"
              class="hidden lg:block bg-transparent text-[13.5px] font-medium text-[var(--ng-text-subtle)] hover:text-[var(--ng-text)] focus:text-[var(--ng-text)] focus:outline-none border border-transparent hover:border-[var(--ng-border)] focus:border-[var(--ng-primary)] rounded-[5px] px-2 py-0.5 w-36 xl:w-48 truncate transition-colors"
            />
          </div>
        </div>

        <!-- Zone 2: Center Research Navigation -->
        <nav aria-label="Workspace tools" class="flex items-center gap-1 xl:gap-3 min-w-0">
          <button
            type="button"
            data-top-action="research"
            class="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[5px] text-[12.5px] lg:text-[13px] font-semibold text-[var(--ng-navy)] bg-[var(--ng-gold-soft)]/55 hover:bg-[var(--ng-gold-soft)] border border-[var(--ng-gold)]/45 transition-colors whitespace-nowrap shrink-0"
            title="Autonomous Deep Research"
          >
            <span class="text-[var(--ng-gold-text)]">${iconSvg('compass', 14)}</span>
            <span class="hidden md:inline">Deep Research</span>
          </button>
          <button
            type="button"
            data-top-action="media"
            class="inline-flex items-center gap-1.5 h-8 px-2 lg:px-2.5 rounded-[5px] text-[12.5px] lg:text-[13px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] border border-transparent hover:border-[var(--ng-border)] transition-colors whitespace-nowrap shrink-0"
            title="Image & Video Media Lab"
          >
            <span class="text-[var(--ng-navy-secondary)]">${iconSvg('image', 14)}</span>
            <span class="hidden md:inline">Media Lab</span>
          </button>
          <button
            type="button"
            data-top-action="live"
            class="inline-flex items-center gap-1.5 h-8 px-2 lg:px-2.5 rounded-[5px] text-[12.5px] lg:text-[13px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] border border-transparent hover:border-[var(--ng-border)] transition-colors whitespace-nowrap shrink-0"
            title="Live Voice & Speech Translation"
          >
            <span class="text-[var(--ng-navy-secondary)]">${iconSvg('mic', 14)}</span>
            <span class="hidden md:inline">Live Voice</span>
          </button>
          <button
            type="button"
            data-top-action="spatial"
            aria-pressed="${spatialViewOpen ? 'true' : 'false'}"
            class="inline-flex items-center gap-1.5 h-8 px-2 lg:px-2.5 rounded-[5px] text-[12.5px] lg:text-[13px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
              spatialViewOpen
                ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)] border-[var(--ng-royal)]/40'
                : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] hover:bg-[var(--ng-surface-alt)] border-transparent hover:border-[var(--ng-border)]'
            }"
            title="Open 3D Spatial Knowledge Atlas (XR Blocks)"
          >
            <span class="${spatialViewOpen ? 'text-[var(--ng-royal)]' : 'text-[var(--ng-navy-secondary)]'}">${iconSvg('cube', 14)}</span>
            <span class="hidden md:inline">3D Atlas</span>
          </button>
        </nav>

        <!-- Zone 3: Compact Utility & Account Controls -->
        <div class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-top-action="theme"
            aria-label="Switch to ${theme === 'dark' ? 'light' : 'dark'} theme"
            title="Switch to ${theme === 'dark' ? 'light' : 'dark'} theme"
            class="inline-flex items-center justify-center gap-1.5 h-8 px-2 lg:px-2.5 rounded-[6px] text-[12.5px] font-medium text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] transition-colors whitespace-nowrap shrink-0"
          >
            ${iconSvg(theme === 'dark' ? 'sun' : 'moon', 14)}
            <span class="hidden xl:inline">${theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>

          <button
            type="button"
            data-top-action="remix"
            aria-label="Synthesize fresh Summary in Studio"
            title="Remix sources into a fresh Studio Summary"
            class="hidden xl:inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] transition-colors shrink-0"
          >
            ${iconSvg('remix', 14)}
          </button>

          <button
            type="button"
            data-top-action="device"
            aria-pressed="${focusedWidthMode ? 'true' : 'false'}"
            aria-label="Toggle comfortable reading width"
            title="${focusedWidthMode ? 'Switch to full-width workspace' : 'Switch to centered reading frame'}"
            class="hidden xl:inline-flex items-center justify-center w-8 h-8 rounded-[6px] border transition-colors shrink-0 ${
              focusedWidthMode
                ? 'bg-[var(--ng-primary-soft)] text-[var(--ng-royal)] border-[var(--ng-royal)]/40'
                : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] border-[var(--ng-border)]'
            }"
          >
            ${iconSvg('monitor', 14)}
          </button>

          <button
            type="button"
            data-top-action="export-md"
            aria-label="Export Markdown research summary"
            title="Export cited passages, highlights & structured references (.md)"
            class="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[var(--ng-text-muted)] hover:text-[var(--ng-royal)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] transition-colors shrink-0"
          >
            ${iconSvg('code', 14)}
          </button>

          <button
            type="button"
            data-top-action="fullscreen"
            aria-pressed="${isFullscreen ? 'true' : 'false'}"
            aria-label="${isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}"
            title="${isFullscreen ? 'Exit fullscreen' : 'Toggle fullscreen'}"
            class="hidden lg:inline-flex items-center justify-center w-8 h-8 rounded-[6px] text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)] bg-[var(--ng-surface-white)] hover:bg-[var(--ng-surface-alt)] border border-[var(--ng-border)] transition-colors shrink-0"
          >
            ${iconSvg(isFullscreen ? 'minimize' : 'maximize', 14)}
          </button>

          <span class="hidden lg:block h-4 w-px bg-[var(--ng-border)] mx-0.5 shrink-0" aria-hidden="true"></span>

          ${
            user
              ? `
                <div class="flex items-center gap-1.5 pl-1.5 pr-1 h-8 rounded-[6px] border border-[var(--ng-border-strong)] bg-[var(--ng-surface-alt)]">
                  ${
                    user.photoURL
                      ? `<img src="${escapeHtml(user.photoURL)}" alt="${escapeHtml(user.displayName)}" referrerpolicy="no-referrer" class="w-5 h-5 rounded-[4px] object-cover" />`
                      : `<span class="w-5 h-5 rounded-[4px] bg-[var(--ng-primary)] text-white text-[11px] font-semibold flex items-center justify-center">${escapeHtml(user.displayName.charAt(0).toUpperCase())}</span>`
                  }
                  <span class="hidden xl:inline text-[12px] font-medium text-[var(--ng-text)] max-w-[96px] truncate">${escapeHtml(user.displayName)}</span>
                  <button
                    type="button"
                    data-top-action="signout"
                    aria-label="Sign out"
                    title="Sign out"
                    class="p-1 text-[var(--ng-text-muted)] hover:text-[var(--ng-text)] rounded-[4px]"
                  >
                    ${iconSvg('logout', 13)}
                  </button>
                </div>
              `
              : `
                <button
                  type="button"
                  data-top-action="signin"
                  class="gsi-material-button"
                  aria-label="Sign in with Google"
                >
                  ${googleGIcon()}
                  <span class="hidden sm:inline">Sign in</span>
                </button>
              `
          }
        </div>
      </div>

      <!-- Mobile & Tablet Pane Switcher (visible below lg) -->
      <div class="lg:hidden grid grid-cols-3 border-t border-[var(--ng-border)] bg-[var(--ng-surface)]" role="tablist" aria-label="Notebook panes">
        ${(['sources', 'chat', 'studio'] as MobileTab[])
          .map((tab) => {
            const active = mobileTab === tab;
            const icon = tab === 'sources' ? 'book' : tab === 'chat' ? 'message' : 'layers';
            const label =
              tab === 'sources'
                ? `Sources (${selectedCount})`
                : tab === 'chat'
                  ? 'Chat'
                  : `Studio (${session.studioCards.length})`;
            return `
              <button
                type="button"
                role="tab"
                aria-selected="${active ? 'true' : 'false'}"
                data-mobile-tab="${tab}"
                class="flex items-center justify-center gap-1.5 h-10 text-[13px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--ng-primary)] text-[var(--ng-royal)] bg-[var(--ng-primary-soft)]/70'
                    : 'border-transparent text-[var(--ng-text-muted)] hover:text-[var(--ng-navy)]'
                }"
              >
                <span class="${active ? 'text-[var(--ng-royal)]' : ''}">${iconSvg(icon, 14)}</span>
                <span>${label}</span>
              </button>
            `;
          })
          .join('')}
      </div>
    </header>
  `;

  const titleInput = container.querySelector<HTMLInputElement>('#ng-notebook-title');
  if (titleInput) {
    titleInput.addEventListener('blur', () => store.setNotebookTitle(titleInput.value));
    titleInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        titleInput.blur();
      }
    });
  }

  container.querySelectorAll<HTMLButtonElement>('[data-top-action]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.topAction;
      if (action === 'theme') {
        store.toggleTheme();
      } else if (action === 'research') {
        store.openModal({ type: 'research' });
      } else if (action === 'media') {
        store.openModal({ type: 'media' });
      } else if (action === 'live') {
        store.openModal({ type: 'live', mode: 'voice' });
      } else if (action === 'spatial') {
        store.setSpatialViewOpen(!store.getState().spatialViewOpen);
      } else if (action === 'remix') {
        const selectedSources = store.getState().session.sources.filter((s) => s.selected);
        if (selectedSources.length === 0) {
          store.showToast('Select at least one source to generate a fresh summary.', 'info');
          return;
        }
        store.setMobileTab('studio');
        void store.generateStudioCard('summary');
      } else if (action === 'device') {
        focusedWidthMode = !focusedWidthMode;
        const workspace = document.getElementById('ng-workspace');
        if (workspace) {
          workspace.classList.toggle('max-w-[1440px]', focusedWidthMode);
          workspace.classList.toggle('mx-auto', focusedWidthMode);
          workspace.classList.toggle('w-full', true);
          workspace.classList.toggle('border-x', focusedWidthMode);
          workspace.classList.toggle('border-[var(--ng-border)]', focusedWidthMode);
        }
        renderTopBar(container, store.getState());
        store.showToast(
          focusedWidthMode ? 'Switched to centered reading frame.' : 'Switched to full-width workspace.',
          'info',
        );
      } else if (action === 'export-md') {
        store.openModal({ type: 'export-summary' });
      } else if (action === 'fullscreen') {
        if (!document.fullscreenElement) {
          void document.documentElement
            .requestFullscreen?.()
            .then(() => renderTopBar(container, store.getState()))
            .catch(() => store.showToast('Fullscreen is restricted in this browser frame.', 'info'));
        } else {
          void document
            .exitFullscreen?.()
            .then(() => renderTopBar(container, store.getState()))
            .catch(() => {});
        }
      } else if (action === 'signin') {
        void googleSignIn(true)
          .then((u) => store.showToast(`Signed in as ${u.displayName}`, 'success'))
          .catch((err) => store.showToast(err instanceof Error ? err.message : 'Sign-in cancelled.', 'error'));
      } else if (action === 'signout') {
        void logout()
          .then(() => store.showToast('Signed out.', 'info'))
          .catch((err) => store.showToast(err instanceof Error ? err.message : 'Sign-out failed.', 'error'));
      }
    });
  });

  container.querySelectorAll<HTMLButtonElement>('[data-mobile-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tab = btn.dataset.mobileTab as MobileTab;
      if (tab) store.setMobileTab(tab);
    });
  });
}
