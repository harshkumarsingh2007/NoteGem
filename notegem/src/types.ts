export type SourceKind = 'pdf' | 'txt' | 'md' | 'docx' | 'paste' | 'url' | 'gmail' | 'research';

export interface SourceItem {
  id: string;
  title: string;
  kind: SourceKind;
  content: string;
  selected: boolean;
  wordCount: number;
  createdAt: string;
  url?: string;
}

export interface Citation {
  index: number;
  sourceId: string;
  sourceTitle: string;
  quote: string;
  verified: boolean;
}

export interface WebGroundingLink {
  title: string;
  uri: string;
}

export type ChatMode = 'grounded' | 'general';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  mode: ChatMode;
  citations?: Citation[];
  webLinks?: WebGroundingLink[];
  createdAt: string;
  error?: string;
  streaming?: boolean;
}

export type StudioKind =
  | 'summary'
  | 'study-guide'
  | 'faq'
  | 'timeline'
  | 'quiz'
  | 'flashcards'
  | 'mind-map'
  | 'audio-overview'
  | 'image'
  | 'video';

export interface QuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
  citationQuote?: string;
  sourceId?: string;
}

export interface FlashcardItem {
  front: string;
  back: string;
  sourceTitle?: string;
}

export interface MindMapNode {
  id: string;
  label: string;
  summary?: string;
  children?: MindMapNode[];
}

export interface StudioCard {
  id: string;
  kind: StudioKind;
  title: string;
  markdown: string;
  createdAt: string;
  sourceIds: string[];
  quiz?: QuizQuestion[];
  flashcards?: FlashcardItem[];
  mindMap?: MindMapNode;
  audioDataUrl?: string;
  imageDataUrl?: string;
  videoDataUrl?: string;
}

export interface SemanticMatch {
  sourceId: string;
  sourceTitle: string;
  excerpt: string;
  score: number;
}

export interface HighlightedSnippet {
  id: string;
  sourceId: string;
  sourceTitle: string;
  text: string;
  note?: string;
  createdAt: string;
}

export type ThemeMode = 'dark' | 'light';
export type MobileTab = 'sources' | 'chat' | 'studio';

export interface NotebookSession {
  id: string;
  title: string;
  sources: SourceItem[];
  messages: ChatMessage[];
  studioCards: StudioCard[];
  highlights: HighlightedSnippet[];
  suggestedQuestions: string[];
  chatMode: ChatMode;
  webSearchEnabled: boolean;
  modelId: string;
  updatedAt: string;
}

export interface AuthUserSummary {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
}
