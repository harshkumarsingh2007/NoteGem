import type {
  ChatMessage,
  HighlightedSnippet,
  NotebookSession,
  SourceItem,
  StudioCard,
} from './types.ts';

export const DEFAULT_MODEL_ID = 'gemini-4-hydrogen';

export const CONFIGURABLE_MODELS: ReadonlyArray<{ id: string; label: string; note: string }> = [
  { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', note: 'Fast & stable default' },
  { id: 'gemini-4-neon', label: 'Gemini 4 Neon', note: 'Complex reasoning (paid key)' },
  { id: 'gemini-4-carbon', label: 'Gemini 4 Carbon', note: 'Deep analysis (paid key)' },
  { id: 'gemini-3.1-flash-lite', label: 'Gemini 3.1 Flash Lite', note: 'Ultra-low latency' },
];

export const GROUNDED_SYSTEM_PROMPT =
  'Answer only from the provided sources. Cite every claim as [n]. If the sources do not contain the answer, say so.';

export const STORAGE_KEY = 'notegem_session_v1';
export const THEME_STORAGE_KEY = 'notegem_theme_v1';

// Blueprint maxLength constraints synchronized verbatim with firebase-blueprint.json
export const BLUEPRINT_LIMITS = {
  NOTEBOOK_TITLE_MAX: 160,
  SOURCE_TITLE_MAX: 200,
  SOURCE_CONTENT_MAX: 80000,
  MESSAGE_CONTENT_MAX: 24000,
  STUDIO_TITLE_MAX: 200,
  STUDIO_MARKDOWN_MAX: 32000,
  MAX_SOURCES_PER_NOTEBOOK: 30,
  MAX_STUDIO_CARDS: 40,
} as const;

export const LIVE_TRANSLATE_LANGUAGES: ReadonlyArray<{ code: string; label: string }> = [
  { code: 'es', label: 'Spanish' },
  { code: 'fr', label: 'French' },
  { code: 'de', label: 'German' },
  { code: 'ja', label: 'Japanese' },
  { code: 'ko', label: 'Korean' },
  { code: 'zh', label: 'Mandarin Chinese' },
  { code: 'pt', label: 'Portuguese' },
  { code: 'it', label: 'Italian' },
  { code: 'hi', label: 'Hindi' },
  { code: 'ar', label: 'Arabic' },
  { code: 'en', label: 'English' },
];

export const LIVE_PRESET_VOICES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'Zephyr', label: 'Zephyr (Balanced)' },
  { id: 'Kore', label: 'Kore (Clear)' },
  { id: 'Puck', label: 'Puck (Warm)' },
  { id: 'Charon', label: 'Charon (Deep)' },
  { id: 'Fenrir', label: 'Fenrir (Crisp)' },
];

export const SEED_SOURCES: SourceItem[] = [
  {
    id: 'src-deep-sea-hydrothermal',
    title: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
    kind: 'md',
    selected: true,
    createdAt: '2026-12-01T09:00:00.000Z',
    wordCount: 186,
    content: `# Hydrothermal Vents & Chemosynthesis

In 1977, oceanographers aboard the submersible Alvin discovered thriving ecosystems along the Galapagos Rift at depths exceeding 2,500 meters where sunlight never penetrates. Rather than relying on photosynthesis, these communities are powered by chemosynthesis.

Specialized vent bacteria oxidize hydrogen sulfide (H2S) emerging from superheated mineral chimneys—commonly called black smokers—to convert dissolved carbon dioxide into organic sugars. Water exiting black smokers can reach 380 degrees Celsius, yet remains liquid due to crushing abyssal hydrostatic pressure exceeding 250 atmospheres.

Giant tube worms (Riftia pachyptila) lack both a mouth and a digestive tract. Instead, they house billions of symbiotic sulfide-oxidizing bacteria inside a specialized organ called the trophosome. Their bright red plumes contain extracellular hemoglobin capable of binding both oxygen and hydrogen sulfide simultaneously without suffering sulfide poisoning.

Researchers studying alkaline white smokers such as the Lost City hydrothermal field have proposed that proton gradients across porous iron-sulfur mineral walls may have provided the earliest geochemical template for cellular ATP synthesis on prebiotic Earth.`,
  },
  {
    id: 'src-memory-consolidation',
    title: 'Sleep Spindles & Memory Consolidation Review',
    kind: 'txt',
    selected: true,
    createdAt: '2026-12-03T14:30:00.000Z',
    wordCount: 168,
    content: `Systems Memory Consolidation During Slow-Wave Sleep

Declarative memories initially depend on fast-learning circuits in the hippocampus before gradually integrating into distributed neocortical networks. This transfer is orchestrated during non-REM slow-wave sleep through the triple coupling of three distinct electrophysiological rhythms.

First, neocortical slow oscillations (0.5 to 1.2 Hz) create alternating up-states of widespread neuronal excitability and down-states of silence. Second, thalamocortical sleep spindles (11 to 16 Hz bursts lasting 0.5 to 2 seconds) nest precisely within the excitable up-state troughs of slow oscillations. Third, hippocampal sharp-wave ripples (80 to 140 Hz in humans) replay compressed waking neural sequences during individual spindle cycles.

Controlled acoustic closed-loop stimulation studies show that delivering soft pink-noise pulses phase-locked to slow-oscillation up-states enhances spindle density and improves next-day word-pair recall by 18 to 26 percent compared with sham stimulation. Conversely, chronic fragmentation of slow-wave sleep impairs hippocampal clearance of metabolic byproducts and weakens long-term retention.`,
  },
];

export const SEED_MESSAGES: ChatMessage[] = [
  {
    id: 'msg-seed-1',
    role: 'user',
    mode: 'grounded',
    createdAt: '2026-12-08T10:00:00.000Z',
    content: 'How do giant tube worms survive near black smokers without a digestive tract?',
  },
  {
    id: 'msg-seed-2',
    role: 'assistant',
    mode: 'grounded',
    createdAt: '2026-12-08T10:00:04.000Z',
    content:
      'Giant tube worms (*Riftia pachyptila*) survive without a mouth or digestive tract by relying on billions of symbiotic sulfide-oxidizing bacteria housed inside a specialized organ called the trophosome [1]. To supply these bacteria, their bright red plumes contain extracellular hemoglobin that binds both oxygen and hydrogen sulfide at the same time without experiencing sulfide poisoning [2]. The bacteria then oxidize hydrogen sulfide from the black smokers to convert dissolved carbon dioxide into organic sugars via chemosynthesis [3].',
    citations: [
      {
        index: 1,
        sourceId: 'src-deep-sea-hydrothermal',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
        quote:
          'Giant tube worms (Riftia pachyptila) lack both a mouth and a digestive tract. Instead, they house billions of symbiotic sulfide-oxidizing bacteria inside a specialized organ called the trophosome.',
        verified: true,
      },
      {
        index: 2,
        sourceId: 'src-deep-sea-hydrothermal',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
        quote:
          'Their bright red plumes contain extracellular hemoglobin capable of binding both oxygen and hydrogen sulfide simultaneously without suffering sulfide poisoning.',
        verified: true,
      },
      {
        index: 3,
        sourceId: 'src-deep-sea-hydrothermal',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
        quote:
          'Specialized vent bacteria oxidize hydrogen sulfide (H2S) emerging from superheated mineral chimneys—commonly called black smokers—to convert dissolved carbon dioxide into organic sugars.',
        verified: true,
      },
    ],
  },
];

export const SEED_STUDIO_CARDS: StudioCard[] = [
  {
    id: 'studio-seed-flashcards',
    kind: 'flashcards',
    title: 'Core Concepts Flashcards',
    createdAt: '2026-12-08T10:05:00.000Z',
    sourceIds: ['src-deep-sea-hydrothermal', 'src-memory-consolidation'],
    markdown:
      '## Core Concepts Flashcards\n\n- **Trophosome**: Specialized organ inside *Riftia pachyptila* housing symbiotic sulfide-oxidizing bacteria.\n- **Triple Coupling**: Coordination of slow oscillations (0.5–1.2 Hz), sleep spindles (11–16 Hz), and hippocampal sharp-wave ripples (80–140 Hz) during non-REM sleep.\n- **Closed-Loop Acoustic Stimulation**: Phase-locked pink-noise pulses during slow-oscillation up-states that boost next-day recall by 18–26%.',
    flashcards: [
      {
        front: 'What is the trophosome in Riftia pachyptila?',
        back: 'A specialized internal organ housing billions of symbiotic sulfide-oxidizing bacteria that produce organic sugars via chemosynthesis.',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
      },
      {
        front: 'Which three brain rhythms coordinate systems memory consolidation?',
        back: 'Neocortical slow oscillations (0.5–1.2 Hz), thalamocortical sleep spindles (11–16 Hz), and hippocampal sharp-wave ripples (80–140 Hz).',
        sourceTitle: 'Sleep Spindles & Memory Consolidation Review',
      },
      {
        front: 'Why does 380°C water stay liquid at black smokers?',
        back: 'Abyssal hydrostatic pressure exceeding 250 atmospheres prevents boiling even at 380°C.',
        sourceTitle: 'Hydrothermal Vents & Chemosynthesis (Field Notes)',
      },
    ],
  },
];

export const SEED_HIGHLIGHTS: HighlightedSnippet[] = [
  {
    id: 'hl-seed-1',
    sourceId: 'src-memory-consolidation',
    sourceTitle: 'Sleep Spindles & Memory Consolidation Review',
    text: 'Controlled acoustic closed-loop stimulation studies show that delivering soft pink-noise pulses phase-locked to slow-oscillation up-states enhances spindle density and improves next-day word-pair recall by 18 to 26 percent compared with sham stimulation.',
    note: 'Key quantitative evidence linking slow-oscillation phase locking to declarative recall gains.',
    createdAt: '2026-12-08T10:12:00.000Z',
  },
];

export function createInitialSession(): NotebookSession {
  return {
    id: 'notebook-primary',
    title: 'Research Notebook',
    sources: SEED_SOURCES.map((s) => ({ ...s })),
    messages: SEED_MESSAGES.map((m) => ({
      ...m,
      citations: m.citations ? m.citations.map((c) => ({ ...c })) : undefined,
    })),
    studioCards: SEED_STUDIO_CARDS.map((c) => ({ ...c })),
    highlights: SEED_HIGHLIGHTS.map((h) => ({ ...h })),
    suggestedQuestions: [
      'What three electrophysiological rhythms drive memory consolidation during slow-wave sleep?',
      'How much did phase-locked pink noise improve next-day word-pair recall?',
      'Why do researchers link alkaline white smokers like Lost City to prebiotic ATP synthesis?',
    ],
    chatMode: 'grounded',
    webSearchEnabled: false,
    modelId: DEFAULT_MODEL_ID,
    updatedAt: new Date().toISOString(),
  };
}
