import heroArtworkUrl from '../assets/images/hero_academic_books_1796812814996.jpg';

export function renderHeroBanner(container: HTMLElement): void {
  if (container.dataset.mounted === 'true') return;
  container.dataset.mounted = 'true';

  container.innerHTML = `
    <section
      aria-label="NoteGem Research Companion"
      class="ng-hero-banner relative w-full border-b border-[var(--ng-border)] overflow-hidden shrink-0"
    >
      <!-- Delicate Antique-Gold Scientific Network Background -->
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 200"
        preserveAspectRatio="none"
        class="hidden sm:block pointer-events-none absolute inset-0 w-full h-full opacity-35 dark:opacity-25"
      >
        <g stroke="#C49A52" stroke-width="0.9" fill="none">
          <path d="M520 26 L612 68 L694 34 L778 86 L868 42 L935 98" />
          <path d="M612 68 L658 134 L778 86 L836 146 L935 98" />
          <path d="M520 26 L560 112 L658 134" />
          <path d="M694 34 L658 134" />
          <path d="M778 86 L868 42" />
          <path d="M120 148 L195 162 L268 142" opacity="0.45" />
        </g>
        <g fill="#C49A52">
          <circle cx="520" cy="26" r="2.6" />
          <circle cx="612" cy="68" r="3" />
          <circle cx="694" cy="34" r="2.5" />
          <circle cx="778" cy="86" r="3.2" />
          <circle cx="868" cy="42" r="2.5" />
          <circle cx="935" cy="98" r="2.8" />
          <circle cx="658" cy="134" r="2.5" />
          <circle cx="836" cy="146" r="2.4" />
          <circle cx="560" cy="112" r="2.2" />
        </g>
      </svg>

      <!-- Flowing Navy & Cream Lower Edge Waves -->
      <svg
        aria-hidden="true"
        viewBox="0 0 1440 44"
        preserveAspectRatio="none"
        class="pointer-events-none absolute bottom-0 left-0 w-full h-[24px] lg:h-[30px]"
      >
        <path
          d="M0 32 C 260 6, 520 42, 840 24 C 1120 8, 1290 22, 1440 12 L 1440 44 L 0 44 Z"
          class="fill-[#EFE5D4]/85 dark:fill-[#1B2D4A]/80"
        />
        <path
          d="M0 38 C 310 20, 620 44, 960 30 C 1190 20, 1340 26, 1440 20 L 1440 44 L 0 44 Z"
          class="fill-[#102442]/92 dark:fill-[#0B1321]/95"
        />
        <path
          d="M0 35 C 310 17, 620 41, 960 27 C 1190 17, 1340 23, 1440 17"
          fill="none"
          stroke="#C49A52"
          stroke-width="1.2"
          opacity="0.72"
        />
      </svg>

      <!-- Main Hero Composition -->
      <div class="relative z-10 max-w-[1440px] mx-auto px-5 sm:px-7 lg:px-9 py-3.5 sm:py-4 lg:py-0 lg:h-[182px] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
        <!-- Left Typography Column -->
        <div class="flex items-stretch gap-3.5 sm:gap-4 max-w-2xl pb-1 lg:pb-2.5">
          <div class="w-[2.5px] rounded-full bg-[var(--ng-gold)] my-1 shrink-0" aria-hidden="true"></div>
          <div class="min-w-0">
            <h1 class="font-serif-editorial text-[25px] sm:text-[31px] lg:text-[38px] font-semibold tracking-[-0.02em] leading-[1.14] text-[var(--ng-navy)] [text-wrap:balance]">
              Explore. Research. Innovate.
            </h1>
            <p class="mt-1.5 sm:mt-2 text-[13px] sm:text-[14.5px] lg:text-[15.5px] text-[var(--ng-text-subtle)] leading-relaxed max-w-xl">
              Your AI Research Companion for deeper insights and brighter ideas.
            </p>
            <div class="mt-2.5 sm:mt-3 w-36 sm:w-44 h-[1.5px] bg-gradient-to-r from-[var(--ng-gold)] via-[var(--ng-gold)]/70 to-transparent" aria-hidden="true"></div>
          </div>
        </div>

        <!-- Right Academic Illustration (Stacked Books, Graduation Cap & Globe) -->
        <div class="relative shrink-0 self-end sm:self-center flex items-center justify-end pr-0 sm:pr-1 lg:pr-2 pb-1.5 lg:pb-2.5">
          <div class="ng-artwork-frame overflow-hidden">
            <img
              id="ng-hero-artwork"
              src="${heroArtworkUrl}"
              alt="Academic stack of navy and ivory books topped with a graduation cap with gold tassel beside a vintage beige globe"
              referrerpolicy="no-referrer"
              class="ng-ivory-artwork h-[92px] sm:h-[124px] lg:h-[146px] w-[164px] sm:w-[214px] lg:w-[248px] object-cover object-[86%_56%] rounded-[5px] select-none"
            />
          </div>
          <div id="ng-hero-artwork-fallback" class="hidden h-[120px] lg:h-[156px] w-[220px] lg:w-[280px] items-center justify-center">
            <svg viewBox="0 0 260 150" class="w-full h-full" aria-hidden="true">
              <g fill="none" stroke="#C49A52" stroke-width="1" opacity="0.6">
                <line x1="25" y1="40" x2="88" y2="22" />
                <line x1="88" y1="22" x2="185" y2="30" />
                <line x1="185" y1="30" x2="236" y2="55" />
                <circle cx="25" cy="40" r="2.5" fill="#C49A52" />
                <circle cx="88" cy="22" r="2.5" fill="#C49A52" />
                <circle cx="236" cy="55" r="2.5" fill="#C49A52" />
              </g>
              <rect x="44" y="114" width="132" height="22" rx="4" fill="#102442" />
              <rect x="52" y="92" width="124" height="21" rx="4" fill="#1E3A5F" />
              <rect x="60" y="71" width="114" height="20" rx="4" fill="#FFFCF7" stroke="#102442" stroke-width="1.5" />
              <polygon points="116,24 166,42 116,60 66,42" fill="#102442" />
              <path d="M88,50 v18 c14,7 42,7 56,0 v-18" fill="#1E3A5F" />
              <path d="M116,42 L152,55 L152,82" stroke="#C49A52" stroke-width="2" fill="none" />
              <circle cx="204" cy="96" r="28" fill="#EFE4D2" stroke="#C49A52" stroke-width="1.8" />
              <path d="M196 128 h16 M204 124 v4" stroke="#C49A52" stroke-width="2" />
            </svg>
          </div>
        </div>
      </div>
    </section>
  `;

  const img = container.querySelector<HTMLImageElement>('#ng-hero-artwork');
  const fallback = container.querySelector<HTMLElement>('#ng-hero-artwork-fallback');
  img?.addEventListener('error', () => {
    img.classList.add('hidden');
    if (fallback) {
      fallback.classList.remove('hidden');
      fallback.classList.add('flex');
    }
  });
}
