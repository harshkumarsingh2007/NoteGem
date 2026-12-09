import type {
  ChatMode,
  Citation,
  FlashcardItem,
  MindMapNode,
  QuizQuestion,
  SemanticMatch,
  SourceItem,
  StudioKind,
  WebGroundingLink,
} from '../types.ts';

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    if (!res.ok) throw new Error(text.slice(0, 200) || `Request failed (${res.status})`);
  }
  if (!res.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data && typeof (data as { error: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `Request failed (HTTP ${res.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export async function parseUploadedFile(file: File): Promise<{ title: string; content: string; kind: 'pdf' | 'docx' | 'txt' | 'md' }> {
  const lower = file.name.toLowerCase();
  const kind: 'pdf' | 'docx' | 'txt' | 'md' = lower.endsWith('.pdf')
    ? 'pdf'
    : lower.endsWith('.docx')
      ? 'docx'
      : lower.endsWith('.md')
        ? 'md'
        : 'txt';

  if (kind === 'txt' || kind === 'md') {
    const content = (await file.text()).trim();
    if (!content) throw new Error('The uploaded file is empty.');
    return {
      title: file.name.replace(/\.(txt|md)$/i, '') || file.name,
      content: content.slice(0, 80000),
      kind,
    };
  }

  const base64 = await fileToBase64(file);
  const res = await fetch('/api/sources/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, filename: file.name, base64 }),
  });
  const parsed = await parseJsonOrThrow<{ title: string; content: string }>(res);
  return { ...parsed, kind };
}

export async function parseUrlSource(url: string): Promise<{ title: string; content: string }> {
  const res = await fetch('/api/sources/parse', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind: 'url', url }),
  });
  return parseJsonOrThrow<{ title: string; content: string }>(res);
}

export interface StreamChatCallbacks {
  onDelta: (text: string) => void;
  onCitations: (citations: Citation[]) => void;
  onWebLinks: (links: WebGroundingLink[]) => void;
  onError: (message: string) => void;
}

export async function streamChat(
  params: {
    mode: ChatMode;
    modelId: string;
    webSearchEnabled: boolean;
    sources: SourceItem[];
    history: Array<{ role: 'user' | 'assistant'; content: string }>;
    prompt: string;
    signal?: AbortSignal;
  },
  callbacks: StreamChatCallbacks,
): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: params.mode,
      modelId: params.modelId,
      webSearchEnabled: params.webSearchEnabled,
      sources: params.sources,
      history: params.history,
      prompt: params.prompt,
    }),
    signal: params.signal,
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(err || `Chat request failed (${res.status})`);
  }

  const reader = res.body?.getReader();
  if (!reader) throw new Error('Streaming response body unavailable.');

  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf('\n\n');
    while (sepIdx !== -1) {
      const rawEvent = buffer.slice(0, sepIdx).trim();
      buffer = buffer.slice(sepIdx + 2);
      if (rawEvent.startsWith('data:')) {
        const jsonStr = rawEvent.slice(5).trim();
        try {
          const evt = JSON.parse(jsonStr) as {
            type: string;
            text?: string;
            citations?: Citation[];
            webLinks?: WebGroundingLink[];
            error?: string;
          };
          if (evt.type === 'delta' && typeof evt.text === 'string') {
            callbacks.onDelta(evt.text);
          } else if (evt.type === 'citations' && Array.isArray(evt.citations)) {
            callbacks.onCitations(evt.citations);
          } else if (evt.type === 'webLinks' && Array.isArray(evt.webLinks)) {
            callbacks.onWebLinks(evt.webLinks);
          } else if (evt.type === 'error' && typeof evt.error === 'string') {
            callbacks.onError(evt.error);
          }
        } catch {
          // ignore malformed SSE chunk
        }
      }
      sepIdx = buffer.indexOf('\n\n');
    }
  }
}

export interface StudioGenerateResponse {
  title?: string;
  markdown?: string;
  quiz?: QuizQuestion[];
  flashcards?: FlashcardItem[];
  mindMap?: MindMapNode;
  questions?: string[];
}

export async function generateStudio(
  kind: StudioKind | 'suggested-questions',
  sources: SourceItem[],
  modelId: string,
): Promise<StudioGenerateResponse> {
  const res = await fetch('/api/studio/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ kind, sources, modelId }),
  });
  return parseJsonOrThrow<StudioGenerateResponse>(res);
}

export async function semanticSearchSources(query: string, sources: SourceItem[]): Promise<SemanticMatch[]> {
  const res = await fetch('/api/search/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, sources }),
  });
  const data = await parseJsonOrThrow<{ matches: SemanticMatch[] }>(res);
  return data.matches ?? [];
}

export async function requestTts(params: {
  mode: 'single' | 'podcast';
  text?: string;
  voiceName?: string;
  sources?: SourceItem[];
}): Promise<{ audioDataUrl: string; script?: string }> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<{ audioDataUrl: string; script?: string }>(res);
}

export async function requestImage(params: {
  prompt: string;
  aspectRatio?: string;
  imageSize?: string;
  referenceImageBase64?: string;
  referenceMimeType?: string;
}): Promise<{ imageDataUrl: string; caption?: string }> {
  const res = await fetch('/api/media/image', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<{ imageDataUrl: string; caption?: string }>(res);
}

export async function requestVideo(params: {
  imageBase64: string;
  mimeType: string;
  prompt: string;
  aspectRatio: '16:9' | '9:16';
}): Promise<{ videoDataUrl: string }> {
  const res = await fetch('/api/media/video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  return parseJsonOrThrow<{ videoDataUrl: string }>(res);
}

export async function startResearch(topic: string, contextSummary?: string): Promise<{ id: string; status: string }> {
  const res = await fetch('/api/research/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, contextSummary }),
  });
  return parseJsonOrThrow<{ id: string; status: string }>(res);
}

export async function pollResearch(id: string): Promise<{
  id: string;
  status: string;
  report?: string;
  thoughts?: string[];
  error?: string;
}> {
  const res = await fetch(`/api/research/${encodeURIComponent(id)}`);
  return parseJsonOrThrow(res);
}

export async function runArxivResearch(
  topic: string,
): Promise<import('../utils/researchLanding.ts').LiteratureResearchResult> {
  const res = await fetch('/api/research/arxiv', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic }),
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    // ignore malformed json
  }

  if (!res.ok) {
    const { formatResearchError } = await import('../utils/researchLanding.ts');
    const serverMsg = typeof data.error === 'string' ? data.error : undefined;
    throw new Error(formatResearchError(res.status, serverMsg));
  }

  return data as unknown as import('../utils/researchLanding.ts').LiteratureResearchResult;
}

export { fileToBase64 };
