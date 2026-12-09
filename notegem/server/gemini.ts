import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import type { LiveServerMessage } from '@google/genai';
import { DEFAULT_MODEL_ID, GROUNDED_SYSTEM_PROMPT } from '../src/constants.ts';
import type { SourceItem, StudioKind } from '../src/types.ts';
import { verifyCitations } from '../src/utils/citations.ts';
import { chunkSourceText, rankMatches } from '../src/utils/embeddings.ts';
import {
  parseArxivAtomXml,
  type ArxivPaper,
  type LiteratureResearchResult,
} from '../src/utils/researchLanding.ts';

const SHARED_HEADERS = { 'User-Agent': 'aistudio-build' };

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets.',
    );
  }
  return key;
}

let _ai: GoogleGenAI | null = null;
let _ttsAi: GoogleGenAI | null = null;
let _liveAi: GoogleGenAI | null = null;

export function getAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!_ai) {
    _ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: SHARED_HEADERS },
    });
  }
  return _ai;
}

// speechMetadata and speechConfig require v1beta on @google/genai >= 3.0.0
export function getTtsAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!_ttsAi) {
    _ttsAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: SHARED_HEADERS },
    });
  }
  return _ttsAi;
}

// Live API (BidiGenerateContent) requires v1beta on @google/genai >= 3.0.0
export function getLiveAiClient(): GoogleGenAI {
  const apiKey = getApiKey();
  if (!_liveAi) {
    _liveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: SHARED_HEADERS },
    });
  }
  return _liveAi;
}

const ALLOWED_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-4-argon',
  'gemini-3.1-flash-lite',
]);

export function resolveModelId(requested?: string): string {
  if (requested && ALLOWED_MODELS.has(requested)) {
    return requested;
  }
  return DEFAULT_MODEL_ID;
}

export function formatApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('GEMINI_API_KEY')) {
    return { status: 503, message: raw };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'API quota exceeded or this model requires a billing-enabled API key. Check Settings > Secrets or switch to Gemini 4 Hydrogen.',
    };
  }
  if (raw.includes('PERMISSION_DENIED') || raw.includes('403') || raw.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API key permission error. Please verify your Gemini API key in Settings > Secrets.',
    };
  }
  if (raw.includes('UNAVAILABLE') || raw.includes('503') || raw.includes('high demand')) {
    return {
      status: 503,
      message: 'The AI model is temporarily experiencing high demand. Please retry in a few seconds.',
    };
  }
  return { status: 500, message: raw || 'Gemini request failed.' };
}

export function buildSourcesContext(sources: SourceItem[]): string {
  return sources
    .map(
      (s, i) =>
        `=== SOURCE ${i + 1} ===\nSOURCE_ID: ${s.id}\nTITLE: ${s.title}\nCONTENT:\n${s.content.slice(0, 24000)}\n=== END SOURCE ${i + 1} ===`,
    )
    .join('\n\n');
}

export const CITATION_DELIMITER = '<<<CITATIONS_JSON>>>';

export async function streamChatResponse(params: {
  mode: 'grounded' | 'general';
  modelId?: string;
  webSearchEnabled?: boolean;
  sources: SourceItem[];
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  prompt: string;
  onDelta: (text: string) => void;
  onCitations: (citations: ReturnType<typeof verifyCitations>) => void;
  onWebLinks: (links: Array<{ title: string; uri: string }>) => void;
  signal?: AbortSignal;
}): Promise<void> {
  const ai = getAiClient();
  const model = params.webSearchEnabled && params.mode === 'general'
    ? 'gemini-4-hydrogen'
    : resolveModelId(params.modelId);

  const historyLines = params.history
    .slice(-8)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content.slice(0, 2000)}`)
    .join('\n\n');

  if (params.mode === 'grounded') {
    if (params.sources.length === 0) {
      params.onDelta(
        'No sources are currently selected. Enable at least one source in the Sources pane or switch to General mode.',
      );
      params.onCitations([]);
      return;
    }

    const systemInstruction = `${GROUNDED_SYSTEM_PROMPT}

Formatting rules for citations:
1. Write a clear, scholarly answer in Markdown using inline numbered citations like [1], [2] immediately after each factual claim.
2. Only use information explicitly present in the provided sources. If the provided sources do not contain the answer, clearly state that the selected sources do not contain that information and output an empty citations array.
3. Never invent, paraphrase, or fabricate quotes. Every quote MUST be an exact, verbatim substring copied directly from one of the provided sources.
4. At the very end of your response, output the exact delimiter ${CITATION_DELIMITER} on its own line, followed ONLY by a valid JSON array of objects:
[{"index": 1, "sourceId": "<exact SOURCE_ID>", "quote": "<exact verbatim substring from that source>"}]`;

    const fullPrompt = `${buildSourcesContext(params.sources)}\n\n${
      historyLines ? `Recent Conversation:\n${historyLines}\n\n` : ''
    }User Question: ${params.prompt}`;

    const stream = await ai.models.generateContentStream({
      model,
      contents: fullPrompt,
      config: { systemInstruction },
    });

    let fullText = '';
    let sentLength = 0;
    let delimiterFound = false;

    for await (const chunk of stream) {
      if (params.signal?.aborted) break;
      const piece = chunk.text ?? '';
      if (!piece) continue;
      fullText += piece;

      if (!delimiterFound) {
        const delimIdx = fullText.indexOf(CITATION_DELIMITER);
        if (delimIdx !== -1) {
          delimiterFound = true;
          const remainingProse = fullText.slice(sentLength, delimIdx);
          if (remainingProse) {
            params.onDelta(remainingProse);
            sentLength = delimIdx;
          }
        } else {
          // Hold back tail equal to delimiter length so partial delimiter never leaks into UI
          const safeEnd = Math.max(sentLength, fullText.length - CITATION_DELIMITER.length);
          if (safeEnd > sentLength) {
            params.onDelta(fullText.slice(sentLength, safeEnd));
            sentLength = safeEnd;
          }
        }
      }
    }

    if (!delimiterFound && fullText.length > sentLength) {
      params.onDelta(fullText.slice(sentLength));
    }

    // Parse and strictly verify citations against real source text
    const delimIdx = fullText.indexOf(CITATION_DELIMITER);
    if (delimIdx !== -1) {
      const jsonRaw = fullText
        .slice(delimIdx + CITATION_DELIMITER.length)
        .replace(/^```json\s*/i, '')
        .replace(/```\s*$/i, '')
        .trim();
      try {
        const parsed = JSON.parse(jsonRaw) as Array<{
          index?: number;
          sourceId?: string;
          quote?: string;
        }>;
        if (Array.isArray(parsed)) {
          params.onCitations(verifyCitations(parsed, params.sources));
          return;
        }
      } catch {
        // Fallback if malformed JSON block
      }
    }
    params.onCitations([]);
    return;
  }

  // General mode (with optional Google Search grounding via gemini-4-hydrogen)
  const generalPrompt = `${
    historyLines ? `Conversation so far:\n${historyLines}\n\n` : ''
  }User: ${params.prompt}`;

  const config: Record<string, unknown> = {
    systemInstruction:
      'You are NoteGem, a calm, scholarly research assistant powered by Gemini. Respond clearly using well-structured Markdown.',
  };
  if (params.webSearchEnabled) {
    config.tools = [{ googleSearch: {} }];
  }

  const stream = await ai.models.generateContentStream({
    model,
    contents: generalPrompt,
    config,
  });

  const webLinksMap = new Map<string, string>();
  for await (const chunk of stream) {
    if (params.signal?.aborted) break;
    if (chunk.text) {
      params.onDelta(chunk.text);
    }
    const groundingChunks = chunk.candidates?.[0]?.groundingMetadata?.groundingChunks;
    if (Array.isArray(groundingChunks)) {
      for (const gc of groundingChunks) {
        const web = (gc as { web?: { uri?: string; title?: string } }).web;
        if (web?.uri) {
          webLinksMap.set(web.uri, web.title || web.uri);
        }
      }
    }
  }

  if (webLinksMap.size > 0) {
    params.onWebLinks(Array.from(webLinksMap.entries()).map(([uri, title]) => ({ uri, title })));
  }
}

export async function generateStudioArtifact(params: {
  kind: StudioKind | 'suggested-questions';
  sources: SourceItem[];
  modelId?: string;
}): Promise<Record<string, unknown>> {
  const ai = getAiClient();
  const model = resolveModelId(params.modelId);
  const context = buildSourcesContext(params.sources);

  if (params.kind === 'suggested-questions') {
    const response = await ai.models.generateContent({
      model,
      contents: `Based strictly on the following sources, generate 4 concise, insightful research questions a scholar would ask.\n\n${context}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            questions: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
          },
          required: ['questions'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{"questions":[]}').trim()) as {
      questions?: string[];
    };
    return { questions: (parsed.questions ?? []).slice(0, 4) };
  }

  if (params.kind === 'quiz') {
    const response = await ai.models.generateContent({
      model,
      contents: `Create a 5-question multiple-choice quiz grounded strictly in these sources. Each question must have 4 options, a correctIndex (0-3), a concise explanation, and a short verbatim citationQuote from the source.\n\n${context}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            questions: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  question: { type: Type.STRING },
                  options: { type: Type.ARRAY, items: { type: Type.STRING } },
                  correctIndex: { type: Type.INTEGER },
                  explanation: { type: Type.STRING },
                  citationQuote: { type: Type.STRING },
                  sourceId: { type: Type.STRING },
                },
                required: ['question', 'options', 'correctIndex', 'explanation'],
              },
            },
          },
          required: ['title', 'questions'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title?: string;
      questions?: Array<{
        question: string;
        options: string[];
        correctIndex: number;
        explanation: string;
        citationQuote?: string;
        sourceId?: string;
      }>;
    };
    const questions = parsed.questions ?? [];
    const markdown = questions
      .map(
        (q, i) =>
          `### ${i + 1}. ${q.question}\n` +
          q.options.map((o, idx) => `- ${idx === q.correctIndex ? '**(Correct)** ' : ''}${o}`).join('\n') +
          `\n\n_${q.explanation}_`,
      )
      .join('\n\n');
    return {
      title: parsed.title || 'Interactive Quiz',
      markdown,
      quiz: questions,
    };
  }

  if (params.kind === 'flashcards') {
    const response = await ai.models.generateContent({
      model,
      contents: `Create 6 high-yield study flashcards grounded strictly in these sources. Keep front prompts concise and backs accurate and memorable.\n\n${context}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            cards: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  front: { type: Type.STRING },
                  back: { type: Type.STRING },
                  sourceTitle: { type: Type.STRING },
                },
                required: ['front', 'back'],
              },
            },
          },
          required: ['title', 'cards'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title?: string;
      cards?: Array<{ front: string; back: string; sourceTitle?: string }>;
    };
    const cards = parsed.cards ?? [];
    const markdown = cards
      .map((c, i) => `### Card ${i + 1}\n- **Prompt:** ${c.front}\n- **Answer:** ${c.back}`)
      .join('\n\n');
    return {
      title: parsed.title || 'Study Flashcards',
      markdown,
      flashcards: cards,
    };
  }

  if (params.kind === 'mind-map') {
    const response = await ai.models.generateContent({
      model,
      contents: `Build a hierarchical mind map (root topic -> 3 to 5 branches -> 2 to 3 child concepts each) strictly grounded in these sources.\n\n${context}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            root: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                label: { type: Type.STRING },
                summary: { type: Type.STRING },
                children: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      label: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      children: {
                        type: Type.ARRAY,
                        items: {
                          type: Type.OBJECT,
                          properties: {
                            id: { type: Type.STRING },
                            label: { type: Type.STRING },
                            summary: { type: Type.STRING },
                          },
                          required: ['id', 'label'],
                        },
                      },
                    },
                    required: ['id', 'label'],
                  },
                },
              },
              required: ['id', 'label', 'children'],
            },
          },
          required: ['title', 'root'],
        },
      },
    });
    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      title?: string;
      root?: {
        id: string;
        label: string;
        summary?: string;
        children?: Array<{
          id: string;
          label: string;
          summary?: string;
          children?: Array<{ id: string; label: string; summary?: string }>;
        }>;
      };
    };
    const root = parsed.root ?? { id: 'root', label: 'Knowledge Map', children: [] };
    const lines: string[] = [`# ${root.label}`];
    for (const branch of root.children ?? []) {
      lines.push(`\n## ${branch.label}${branch.summary ? ` — ${branch.summary}` : ''}`);
      for (const leaf of branch.children ?? []) {
        lines.push(`- **${leaf.label}**${leaf.summary ? `: ${leaf.summary}` : ''}`);
      }
    }
    return {
      title: parsed.title || 'Concept Mind Map',
      markdown: lines.join('\n'),
      mindMap: root,
    };
  }

  const promptsByKind: Record<string, { title: string; instruction: string }> = {
    summary: {
      title: 'Executive Summary',
      instruction:
        'Write a crisp, scholarly executive summary with Key Themes, Core Evidence, and Cross-Source Connections in Markdown. Base every claim strictly on the provided sources.',
    },
    'study-guide': {
      title: 'Structured Study Guide',
      instruction:
        'Create a comprehensive Study Guide in Markdown with Learning Objectives, Key Vocabulary (glossary), Conceptual Deep Dive, and Self-Check Prompts grounded strictly in the provided sources.',
    },
    faq: {
      title: 'Frequently Asked Questions',
      instruction:
        'Generate 6 clear, direct FAQ pairs (Q & A) in Markdown grounded strictly in the provided sources.',
    },
    timeline: {
      title: 'Chronological & Process Timeline',
      instruction:
        'Extract a structured Timeline (chronological milestones, historical dates, or sequential biological/technical stages) in Markdown grounded strictly in the provided sources.',
    },
  };

  const cfg = promptsByKind[params.kind] ?? promptsByKind.summary;
  const response = await ai.models.generateContent({
    model,
    contents: `${cfg.instruction}\n\n${context}`,
    config: {
      systemInstruction:
        'You are NoteGem Studio. Produce clean, well-organized scholarly Markdown grounded strictly in the supplied sources.',
    },
  });

  return {
    title: cfg.title,
    markdown: (response.text ?? '').trim(),
  };
}

export async function runSemanticSearch(query: string, sources: SourceItem[]) {
  const ai = getAiClient();
  const chunks = chunkSourceText(sources, 600);
  if (chunks.length === 0) return [];

  const contents = [query, ...chunks.map((c) => c.excerpt)];
  const result = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    contents,
  });

  const embeddings = result.embeddings ?? [];
  if (embeddings.length < 2) return [];

  const queryVec = embeddings[0].values ?? [];
  const chunkVecs = embeddings.slice(1).map((e) => e.values ?? []);
  return rankMatches(queryVec, chunks, chunkVecs, 6);
}

export async function generateSpeechAudio(params: {
  mode: 'single' | 'podcast';
  text?: string;
  voiceName?: string;
  sources?: SourceItem[];
}): Promise<{ audioDataUrl: string; script?: string }> {
  const ttsAi = getTtsAiClient();

  if (params.mode === 'podcast') {
    const ai = getAiClient();
    const context = buildSourcesContext(params.sources ?? []);
    const scriptResp = await ai.models.generateContent({
      model: DEFAULT_MODEL_ID,
      contents: `Write a lively, accurate 4-turn two-host scholarly podcast excerpt (hosts: Alex and Sam) discussing the core findings of these sources. Keep total length under 110 words so it synthesizes crisply.\n\n${context}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            turns: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  speaker: { type: Type.STRING },
                  line: { type: Type.STRING },
                  style: { type: Type.STRING },
                },
                required: ['speaker', 'line'],
              },
            },
          },
          required: ['turns'],
        },
      },
    });

    const parsed = JSON.parse((scriptResp.text ?? '{"turns":[]}').trim()) as {
      turns?: Array<{ speaker: string; line: string; style?: string }>;
    };
    const turns = (parsed.turns ?? []).slice(0, 6);
    const parts = turns.map((t, idx) => {
      const speaker = idx % 2 === 0 ? 'Alex' : 'Sam';
      return {
        text: `${speaker}: ${t.line}`,
        speechMetadata: {
          speaker,
          style: t.style || (speaker === 'Alex' ? 'Warm, articulate host' : 'Curious, insightful co-host'),
        },
      };
    });

    const response = await ttsAi.models.generateContent({
      model: 'gemini-3.8-flash-tts',
      contents: [{ role: 'user', parts }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: {
          multiSpeakerVoiceConfig: {
            speakerVoiceConfigs: [
              { speaker: 'Alex', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
              { speaker: 'Sam', voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } } },
            ],
          },
        },
      },
    });

    const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('TTS model returned no audio data.');
    }
    const script = turns.map((t, idx) => `**${idx % 2 === 0 ? 'Alex' : 'Sam'}:** ${t.line}`).join('\n\n');
    return {
      audioDataUrl: `data:audio/wav;base64,${base64Audio}`,
      script,
    };
  }

  // Single speaker fast narration with gemini-3.8-flash-lite-tts
  const cleanText = (params.text ?? '').replace(/[#*_`[\]]/g, '').slice(0, 1500);
  const response = await ttsAi.models.generateContent({
    model: 'gemini-3.8-flash-lite-tts',
    contents: [
      {
        role: 'user',
        parts: [
          {
            text: cleanText,
            speechMetadata: { style: 'Calm, scholarly narrator' },
          },
        ],
      },
    ],
    config: {
      responseModalities: ['AUDIO'],
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: params.voiceName || 'Kore' },
        },
      },
    },
  });

  const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!base64Audio) {
    throw new Error('TTS model returned no audio data.');
  }
  return { audioDataUrl: `data:audio/wav;base64,${base64Audio}` };
}

export async function createOrEditImage(params: {
  prompt: string;
  aspectRatio?: string;
  imageSize?: string;
  referenceImageBase64?: string;
  referenceMimeType?: string;
}): Promise<{ imageDataUrl: string; caption?: string }> {
  const ai = getAiClient();
  const parts: Array<Record<string, unknown>> = [];
  if (params.referenceImageBase64) {
    parts.push({
      inlineData: {
        data: params.referenceImageBase64,
        mimeType: params.referenceMimeType || 'image/png',
      },
    });
  }
  parts.push({ text: params.prompt });

  const response = await ai.models.generateContent({
    model: 'gemini-nano-banana-3',
    contents: { parts },
    config: {
      imageConfig: {
        aspectRatio: params.aspectRatio || '16:9',
        imageSize: params.imageSize === '2K' || params.imageSize === '4K' ? params.imageSize : '1K',
      },
    },
  });

  let imageDataUrl = '';
  let caption = '';
  for (const part of response.candidates?.[0]?.content?.parts ?? []) {
    if ((part as { thought?: boolean }).thought) continue;
    if (part.inlineData?.data) {
      const mime = part.inlineData.mimeType ?? 'image/png';
      imageDataUrl = `data:${mime};base64,${part.inlineData.data}`;
    } else if (part.text) {
      caption += part.text;
    }
  }

  if (!imageDataUrl) {
    throw new Error('Image model returned no image output.');
  }
  return { imageDataUrl, caption: caption.trim() || undefined };
}

export async function animateImageToVideo(params: {
  imageBase64: string;
  mimeType: string;
  prompt: string;
  aspectRatio: '16:9' | '9:16';
}): Promise<{ videoDataUrl: string }> {
  const ai = getAiClient();
  const interaction = await ai.interactions.create(
    {
      model: 'gemini-omni-1.2-flash',
      input: [
        {
          type: 'image',
          mime_type: params.mimeType || 'image/png',
          data: params.imageBase64,
        },
        {
          type: 'text',
          text: params.prompt,
        },
      ],
      background: false,
      store: false,
      stream: false,
      response_format: {
        type: 'video',
        aspect_ratio: params.aspectRatio === '9:16' ? '9:16' : '16:9',
        duration: '5s',
      },
    } as Parameters<typeof ai.interactions.create>[0],
    { timeout: 300000 },
  );

  const videoPart = (interaction as { output_video?: { data?: string; mime_type?: string } }).output_video;
  if (!videoPart?.data) {
    throw new Error('Video generation returned no video payload.');
  }
  const mime = videoPart.mime_type || 'video/mp4';
  return { videoDataUrl: `data:${mime};base64,${videoPart.data}` };
}

export async function startDeepResearch(topic: string, contextSummary?: string) {
  const ai = getAiClient();
  const prompt = contextSummary
    ? `${topic}\n\nAdditional context from user's notebook:\n${contextSummary.slice(0, 4000)}`
    : topic;

  const interaction = await ai.interactions.create({
    agent: 'deep-research-preview-04-2026',
    input: prompt,
    agent_config: {
      type: 'deep-research',
      thinking_summaries: 'auto',
    },
    background: true,
  } as Parameters<typeof ai.interactions.create>[0]);

  return {
    interactionId: (interaction as { id?: string }).id ?? '',
    status: (interaction as { status?: string }).status ?? 'in_progress',
  };
}

export async function pollDeepResearch(interactionId: string) {
  const ai = getAiClient();
  const result = (await ai.interactions.get(interactionId)) as {
    id?: string;
    status?: string;
    error?: unknown;
    steps?: Array<{
      type?: string;
      summary?: Array<{ type?: string; text?: string }>;
      content?: Array<{ type?: string; text?: string }>;
      query?: string;
      arguments?: unknown;
    }>;
  };

  let fullOutput = '';
  const progressSteps: Array<{ kind: string; text: string }> = [];

  for (const step of result.steps ?? []) {
    if (step.type === 'thought') {
      const thoughtText = step.summary?.map((c) => c.text ?? '').join('').trim();
      if (thoughtText) {
        progressSteps.push({ kind: 'thought', text: thoughtText });
      }
    } else if (step.type === 'google_search_call') {
      progressSteps.push({ kind: 'search', text: step.query || 'Searching web sources...' });
    } else if (step.type === 'url_context_call') {
      progressSteps.push({ kind: 'browse', text: 'Reading web page context...' });
    } else if (step.type === 'model_output') {
      for (const item of step.content ?? []) {
        if (item.type === 'text' && item.text) {
          fullOutput += item.text;
        }
      }
    }
  }

  return {
    interactionId: result.id ?? interactionId,
    status: result.status ?? 'in_progress',
    progressSteps: progressSteps.slice(-12),
    report: fullOutput.trim(),
    error: result.error ? String(result.error) : undefined,
  };
}

export async function openLiveSession(params: {
  mode: 'voice' | 'translate';
  voiceName?: string;
  targetLanguageCode?: string;
  sourceContext?: string;
  onAudio: (base64Pcm24k: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onInterrupted: () => void;
  onError: (msg: string) => void;
  onClose: () => void;
}) {
  const liveAi = getLiveAiClient();
  const callbacks = {
    onmessage: (message: LiveServerMessage) => {
      const content = message.serverContent;
      if (!content) return;
      if (content.inputTranscription?.text) {
        params.onInputTranscript(content.inputTranscription.text);
      }
      if (content.outputTranscription?.text) {
        params.onOutputTranscript(content.outputTranscription.text);
      }
      if (content.interrupted) {
        params.onInterrupted();
      }
      for (const part of content.modelTurn?.parts ?? []) {
        if (part.inlineData?.data) {
          params.onAudio(part.inlineData.data);
        }
      }
    },
    onerror: (event: unknown) => {
      const msg = event instanceof Error ? event.message : 'Live session error';
      params.onError(msg);
    },
    onclose: () => {
      params.onClose();
    },
  };

  if (params.mode === 'translate') {
    const config: Record<string, unknown> = {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      translationConfig: {
        targetLanguageCode: params.targetLanguageCode || 'es',
        echoTargetLanguage: false,
      },
    };
    if (params.voiceName && params.voiceName !== 'mirror') {
      config.speechConfig = {
        voiceConfig: { prebuiltVoiceConfig: { voiceName: params.voiceName } },
      };
    }
    return liveAi.live.connect({
      model: 'gemini-4-live-translate',
      config,
      callbacks,
    });
  }

  // Real-time conversational voice mode using gemini-4-live
  const systemInstruction = params.sourceContext
    ? `You are NoteGem Live, a calm, concise scholarly voice assistant. Ground your spoken answers in the user's selected notebook sources when relevant:\n\n${params.sourceContext.slice(0, 12000)}`
    : 'You are NoteGem Live, a calm, concise scholarly voice assistant.';

  return liveAi.live.connect({
    model: 'gemini-4-live',
    config: {
      responseModalities: [Modality.AUDIO],
      inputAudioTranscription: {},
      outputAudioTranscription: {},
      speechConfig: {
        voiceConfig: {
          prebuiltVoiceConfig: { voiceName: params.voiceName || 'Zephyr' },
        },
      },
      systemInstruction,
    },
    callbacks,
  });
}

const arxivCache = new Map<string, { ts: number; result: LiteratureResearchResult }>();
const ARXIV_CACHE_TTL_MS = 5 * 60 * 1000;

async function fetchArxivXmlWithRetry(url: string, attempt = 0): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'ResearchPilot/1.0 (https://arxiv.org/help/api)',
        Accept: 'application/atom+xml, application/xml, text/xml',
      },
    });
    if (res.status === 429) {
      if (attempt < 1) {
        await new Promise((r) => setTimeout(r, 2200));
        return fetchArxivXmlWithRetry(url, attempt + 1);
      }
      throw new Error(
        'ARXIV_RATE_LIMIT: arXiv API rate limit reached (HTTP 429). Please wait a few seconds and retry.',
      );
    }
    if (res.status >= 500 && attempt < 1) {
      await new Promise((r) => setTimeout(r, 900));
      return fetchArxivXmlWithRetry(url, attempt + 1);
    }
    if (!res.ok) {
      throw new Error(`arXiv API returned HTTP ${res.status}.`);
    }
    return await res.text();
  } catch (err) {
    const errName = (err as { name?: string })?.name;
    if (attempt < 1 && (errName === 'AbortError' || errName === 'TimeoutError')) {
      await new Promise((r) => setTimeout(r, 700));
      return fetchArxivXmlWithRetry(url, attempt + 1);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchArxivPapers(queryText: string, maxResults = 6): Promise<ArxivPaper[]> {
  const cleaned = queryText.replace(/["'<>]/g, ' ').replace(/\s+/g, ' ').trim();
  const terms = cleaned
    .split(' ')
    .filter((w) => w.length > 1)
    .slice(0, 8);
  const searchQuery =
    terms.length > 1
      ? terms.map((t) => `all:${encodeURIComponent(t)}`).join('+AND+')
      : `all:${encodeURIComponent(cleaned)}`;

  const url = `https://export.arxiv.org/api/query?search_query=${searchQuery}&start=0&max_results=${maxResults}&sortBy=relevance&sortOrder=descending`;
  const xml = await fetchArxivXmlWithRetry(url);
  return parseArxivAtomXml(xml);
}

export async function runArxivLiteratureResearch(
  topic: string,
  modelId?: string,
): Promise<LiteratureResearchResult> {
  const cacheKey = `${topic.toLowerCase()}::${modelId || ''}`;
  const cached = arxivCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < ARXIV_CACHE_TTL_MS) {
    return cached.result;
  }

  let papers = await fetchArxivPapers(topic, 6);

  // Broaden once with OR if strict AND returned nothing
  if (papers.length === 0) {
    const fallbackTerms = topic
      .replace(/[^a-zA-Z0-9\s-]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length > 2)
      .slice(0, 4);
    if (fallbackTerms.length > 1) {
      const orUrl = `https://export.arxiv.org/api/query?search_query=${fallbackTerms
        .map((t) => `all:${encodeURIComponent(t)}`)
        .join('+OR+')}&start=0&max_results=5&sortBy=relevance`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const res = await fetch(orUrl, {
          signal: controller.signal,
          headers: { 'User-Agent': 'ResearchPilot/1.0' },
        });
        if (res.ok) {
          papers = parseArxivAtomXml(await res.text());
        }
      } finally {
        clearTimeout(timer);
      }
    }
  }

  if (papers.length === 0) {
    return {
      topic,
      weakResults: true,
      notice:
        'No directly matching arXiv preprints were found for this exact phrasing. Try broader domain keywords or related terms.',
      overview:
        'arXiv returned zero matching preprints for this specific query, so no synthetic papers were invented.',
      papers: [],
      gaps: [],
      comparisons: [],
      projectIdeas: [],
    };
  }

  const ai = getAiClient();
  const model = resolveModelId(modelId);
  const paperDigest = papers
    .map(
      (p, idx) =>
        `[${idx + 1}] ID: ${p.id}\nTitle: ${p.title}\nPublished: ${p.published}\nAuthors: ${p.authors.slice(0, 4).join(', ')}\nAbstract: ${p.summary.slice(0, 1200)}`,
    )
    .join('\n\n');

  const synthesisPrompt = `You are ResearchPilot, an academic literature analysis agent. Analyze ONLY the real arXiv papers provided below for the research topic "${topic}".
Do not invent papers, metrics, or citations that are not grounded in the provided abstracts.

ARXIV PAPERS:
${paperDigest}

Return valid JSON matching the schema with:
- overview: 2-3 clear sentences synthesizing the current state of these papers.
- paperAnnotations: array matching each paper's exact id with relevanceScore (integer 0-100) and a crisp 1-sentence keyTakeaway.
- gaps: 3 concrete research gaps or open challenges visible across these papers.
- comparisons: 2-3 methodological trade-offs comparing approaches across the retrieved papers.
- projectIdeas: 3 actionable AI project ideas inspired by the gaps, with title, description (2 sentences), and difficulty ("Starter", "Intermediate", or "Advanced").`;

  const responseSchema = {
    type: Type.OBJECT,
    required: ['overview', 'paperAnnotations', 'gaps', 'comparisons', 'projectIdeas'],
    properties: {
      overview: { type: Type.STRING },
      paperAnnotations: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: ['id', 'relevanceScore', 'keyTakeaway'],
          properties: {
            id: { type: Type.STRING },
            relevanceScore: { type: Type.INTEGER },
            keyTakeaway: { type: Type.STRING },
          },
        },
      },
      gaps: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: ['title', 'detail'],
          properties: {
            title: { type: Type.STRING },
            detail: { type: Type.STRING },
          },
        },
      },
      comparisons: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: ['dimension', 'summary'],
          properties: {
            dimension: { type: Type.STRING },
            summary: { type: Type.STRING },
          },
        },
      },
      projectIdeas: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          required: ['title', 'description', 'difficulty'],
          properties: {
            title: { type: Type.STRING },
            description: { type: Type.STRING },
            difficulty: { type: Type.STRING },
          },
        },
      },
    },
  };

  let response;
  try {
    response = await ai.models.generateContent({
      model,
      contents: [{ role: 'user', parts: [{ text: synthesisPrompt }] }],
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
  } catch (err) {
    const errText = err instanceof Error ? err.message : String(err);
    const isTransient = errText.includes('503') || errText.includes('UNAVAILABLE') || errText.includes('high demand');
    if (!isTransient || model === 'gemini-3.1-flash-lite') {
      throw err;
    }
    response = await ai.models.generateContent({
      model: 'gemini-3.1-flash-lite',
      contents: [{ role: 'user', parts: [{ text: synthesisPrompt }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema,
      },
    });
  }

  const parsed = JSON.parse(response.text || '{}') as {
    overview?: string;
    paperAnnotations?: Array<{ id: string; relevanceScore: number; keyTakeaway: string }>;
    gaps?: Array<{ title: string; detail: string }>;
    comparisons?: Array<{ dimension: string; summary: string }>;
    projectIdeas?: Array<{ title: string; description: string; difficulty: string }>;
  };

  const annMap = new Map(
    (parsed.paperAnnotations ?? []).map((a) => [a.id, a]),
  );

  const enrichedPapers = papers
    .map((p) => {
      const ann = annMap.get(p.id);
      return {
        ...p,
        relevanceScore:
          typeof ann?.relevanceScore === 'number'
            ? Math.max(0, Math.min(100, Math.round(ann.relevanceScore)))
            : undefined,
        keyTakeaway: ann?.keyTakeaway,
      };
    })
    .sort((a, b) => (b.relevanceScore ?? 0) - (a.relevanceScore ?? 0));

  const weakResults =
    enrichedPapers.length < 2 ||
    (enrichedPapers[0]?.relevanceScore !== undefined && enrichedPapers[0].relevanceScore < 45);

  const finalResult: LiteratureResearchResult = {
    topic,
    overview: parsed.overview || 'Literature synthesis completed from retrieved arXiv preprints.',
    weakResults,
    notice: weakResults
      ? 'Retrieved papers had limited direct overlap with your query. Consider broadening or refining keywords.'
      : undefined,
    papers: enrichedPapers,
    gaps: (parsed.gaps ?? []).slice(0, 4),
    comparisons: (parsed.comparisons ?? []).slice(0, 3),
    projectIdeas: (parsed.projectIdeas ?? []).slice(0, 3),
  };

  if (arxivCache.size > 30) {
    const oldest = arxivCache.keys().next().value;
    if (oldest) arxivCache.delete(oldest);
  }
  arxivCache.set(cacheKey, { ts: Date.now(), result: finalResult });
  return finalResult;
}
