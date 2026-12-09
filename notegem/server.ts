import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { WebSocketServer } from 'ws';
import mammoth from 'mammoth';
import { extractText } from 'unpdf';
import {
  animateImageToVideo,
  createOrEditImage,
  formatApiError,
  generateSpeechAudio,
  generateStudioArtifact,
  openLiveSession,
  pollDeepResearch,
  runArxivLiteratureResearch,
  runSemanticSearch,
  startDeepResearch,
  streamChatResponse,
} from './server/gemini.ts';
import type { SourceItem, StudioKind } from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|section|article)>/gi, '\n\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function isSafeExternalUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host.startsWith('169.254.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

async function createApp() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  // Health probe
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
  });

  // Parse uploaded PDF / DOCX / TXT / MD or fetch URL
  app.post('/api/sources/parse', async (req, res) => {
    try {
      const { kind, filename, base64, url } = req.body as {
        kind: string;
        filename?: string;
        base64?: string;
        url?: string;
      };

      if (kind === 'url') {
        const parsedUrl = isSafeExternalUrl(url ?? '');
        if (!parsedUrl) {
          res.status(400).json({ error: 'Please enter a valid public http(s) URL.' });
          return;
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 12000);
        try {
          const response = await fetch(parsedUrl.toString(), {
            signal: controller.signal,
            headers: { 'User-Agent': 'NoteGemResearchReader/1.0' },
          });
          if (!response.ok) {
            res.status(400).json({ error: `Could not fetch URL (HTTP ${response.status}).` });
            return;
          }
          const rawText = await response.text();
          const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
          const extractedTitle = titleMatch
            ? titleMatch[1].replace(/\s+/g, ' ').trim()
            : parsedUrl.hostname + parsedUrl.pathname;
          const content = stripHtmlToText(rawText).slice(0, 80000);
          if (!content) {
            res.status(422).json({ error: 'No readable text could be extracted from that URL.' });
            return;
          }
          res.json({ title: extractedTitle.slice(0, 180), content });
        } finally {
          clearTimeout(timer);
        }
        return;
      }

      if (!base64) {
        res.status(400).json({ error: 'Missing file payload.' });
        return;
      }

      const buffer = Buffer.from(base64, 'base64');
      if (kind === 'pdf') {
        const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
        const content = (Array.isArray(text) ? text.join('\n\n') : String(text ?? '')).trim();
        if (!content) {
          res.status(422).json({ error: 'PDF contained no extractable text layer.' });
          return;
        }
        res.json({ title: (filename || 'Uploaded PDF').replace(/\.pdf$/i, ''), content: content.slice(0, 80000) });
        return;
      }

      if (kind === 'docx') {
        const result = await mammoth.extractRawText({ buffer });
        const content = (result.value || '').trim();
        if (!content) {
          res.status(422).json({ error: 'DOCX contained no readable text.' });
          return;
        }
        res.json({
          title: (filename || 'Uploaded Document').replace(/\.docx$/i, ''),
          content: content.slice(0, 80000),
        });
        return;
      }

      // txt / md fallback
      const content = buffer.toString('utf8').trim();
      res.json({
        title: (filename || 'Uploaded Note').replace(/\.(txt|md)$/i, ''),
        content: content.slice(0, 80000),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse source.';
      res.status(500).json({ error: msg });
    }
  });

  // SSE Streaming Chat (Grounded + General + Search Grounding)
  app.post('/api/chat/stream', async (req, res) => {
    const { mode, modelId, webSearchEnabled, sources, history, prompt } = req.body as {
      mode: 'grounded' | 'general';
      modelId?: string;
      webSearchEnabled?: boolean;
      sources?: SourceItem[];
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
      prompt?: string;
    };

    if (!prompt || !prompt.trim()) {
      res.status(400).json({ error: 'Prompt cannot be empty.' });
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const abortController = new AbortController();
    req.on('close', () => abortController.abort());

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      await streamChatResponse({
        mode: mode === 'general' ? 'general' : 'grounded',
        modelId,
        webSearchEnabled: Boolean(webSearchEnabled),
        sources: Array.isArray(sources) ? sources : [],
        history: Array.isArray(history) ? history : [],
        prompt: prompt.trim(),
        signal: abortController.signal,
        onDelta: (text) => sendEvent({ type: 'delta', text }),
        onCitations: (citations) => sendEvent({ type: 'citations', citations }),
        onWebLinks: (webLinks) => sendEvent({ type: 'webLinks', webLinks }),
      });
      sendEvent({ type: 'done' });
    } catch (err) {
      const { message } = formatApiError(err);
      sendEvent({ type: 'error', error: message });
    } finally {
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Studio generators + Suggested questions
  app.post('/api/studio/generate', async (req, res) => {
    try {
      const { kind, sources, modelId } = req.body as {
        kind: StudioKind | 'suggested-questions';
        sources?: SourceItem[];
        modelId?: string;
      };
      if (!Array.isArray(sources) || sources.length === 0) {
        res.status(400).json({ error: 'Select at least one source before generating.' });
        return;
      }
      const data = await generateStudioArtifact({ kind, sources, modelId });
      res.json(data);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Semantic search via gemini-embedding-2
  app.post('/api/search/embed', async (req, res) => {
    try {
      const { query, sources } = req.body as { query?: string; sources?: SourceItem[] };
      if (!query?.trim()) {
        res.status(400).json({ error: 'Enter a search query.' });
        return;
      }
      if (!Array.isArray(sources) || sources.length === 0) {
        res.status(400).json({ error: 'Add at least one source to search.' });
        return;
      }
      const matches = await runSemanticSearch(query.trim(), sources);
      res.json({ matches });
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Text-to-Speech (gemini-3.8-flash-lite-tts & gemini-3.8-flash-tts)
  app.post('/api/tts', async (req, res) => {
    try {
      const { mode, text, voiceName, sources } = req.body as {
        mode?: 'single' | 'podcast';
        text?: string;
        voiceName?: string;
        sources?: SourceItem[];
      };
      const result = await generateSpeechAudio({
        mode: mode === 'podcast' ? 'podcast' : 'single',
        text,
        voiceName,
        sources,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Create & Edit Images (gemini-nano-banana-3)
  app.post('/api/media/image', async (req, res) => {
    try {
      const { prompt, aspectRatio, imageSize, referenceImageBase64, referenceMimeType } = req.body as {
        prompt?: string;
        aspectRatio?: string;
        imageSize?: string;
        referenceImageBase64?: string;
        referenceMimeType?: string;
      };
      if (!prompt?.trim()) {
        res.status(400).json({ error: 'Enter an image prompt.' });
        return;
      }
      const result = await createOrEditImage({
        prompt: prompt.trim(),
        aspectRatio,
        imageSize,
        referenceImageBase64,
        referenceMimeType,
      });
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Animate Image into Video (gemini-omni-1.2-flash via Interactions API)
  app.post('/api/media/video', async (req, res) => {
    try {
      const { imageBase64, mimeType, prompt, aspectRatio } = req.body as {
        imageBase64?: string;
        mimeType?: string;
        prompt?: string;
        aspectRatio?: '16:9' | '9:16';
      };
      if (!imageBase64 || !prompt?.trim()) {
        res.status(400).json({ error: 'Upload an image and provide a motion prompt.' });
        return;
      }
      const result = await animateImageToVideo({
        imageBase64,
        mimeType: mimeType || 'image/png',
        prompt: prompt.trim(),
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
      });
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // arXiv Literature Discovery + Gemini Synthesis
  app.post('/api/research/arxiv', async (req, res) => {
    try {
      const { topic, modelId } = req.body as { topic?: string; modelId?: string };
      const trimmed = (topic ?? '').trim();
      if (trimmed.length < 3) {
        res.status(400).json({ error: 'Please enter a research topic with at least 3 characters.' });
        return;
      }
      const result = await runArxivLiteratureResearch(trimmed.slice(0, 240), modelId);
      res.json(result);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : String(err);
      if (rawMsg.startsWith('ARXIV_RATE_LIMIT:')) {
        res.status(429).json({ error: rawMsg.replace('ARXIV_RATE_LIMIT:', '').trim() });
        return;
      }
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Autonomous Deep Research (deep-research-preview-04-2026 via Interactions API)
  app.post('/api/research/start', async (req, res) => {
    try {
      const { topic, contextSummary } = req.body as { topic?: string; contextSummary?: string };
      if (!topic?.trim()) {
        res.status(400).json({ error: 'Enter a research topic.' });
        return;
      }
      const result = await startDeepResearch(topic.trim(), contextSummary);
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  app.get('/api/research/:id', async (req, res) => {
    try {
      const interactionId = req.params.id;
      if (!interactionId) {
        res.status(400).json({ error: 'Missing interaction ID.' });
        return;
      }
      const result = await pollDeepResearch(interactionId);
      res.json(result);
    } catch (err) {
      const { status, message } = formatApiError(err);
      res.status(status).json({ error: message });
    }
  });

  // Serve Vite dev middleware or production static build
  const distDir = path.resolve(process.cwd(), 'dist');
  if (IS_PROD && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const server = http.createServer(app);

  // WebSocket bridge for Gemini Live API (voice conversation + real-time speech translation)
  const wss = new WebSocketServer({ server, path: '/ws/live' });
  wss.on('connection', (clientWs) => {
    let session: Awaited<ReturnType<typeof openLiveSession>> | null = null;
    let isClosing = false;

    const safeSend = (payload: Record<string, unknown>) => {
      if (clientWs.readyState === clientWs.OPEN) {
        clientWs.send(JSON.stringify(payload));
      }
    };

    clientWs.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type?: string;
          mode?: 'voice' | 'translate';
          voiceName?: string;
          targetLanguageCode?: string;
          sourceContext?: string;
          audio?: string;
        };

        if (msg.type === 'start') {
          if (session) {
            try {
              session.close();
            } catch {
              // ignore
            }
          }
          session = await openLiveSession({
            mode: msg.mode === 'translate' ? 'translate' : 'voice',
            voiceName: msg.voiceName,
            targetLanguageCode: msg.targetLanguageCode,
            sourceContext: msg.sourceContext,
            onAudio: (audio) => safeSend({ type: 'audio', audio }),
            onInputTranscript: (text) => safeSend({ type: 'inputTranscript', text }),
            onOutputTranscript: (text) => safeSend({ type: 'outputTranscript', text }),
            onInterrupted: () => safeSend({ type: 'interrupted' }),
            onError: (error) => safeSend({ type: 'error', error }),
            onClose: () => {
              if (!isClosing) safeSend({ type: 'closed' });
            },
          });
          safeSend({ type: 'ready' });
          return;
        }

        if (msg.type === 'audio' && msg.audio && session) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
          return;
        }

        if (msg.type === 'stop' && session) {
          session.close();
          session = null;
          safeSend({ type: 'closed' });
        }
      } catch (err) {
        const { message } = formatApiError(err);
        safeSend({ type: 'error', error: message });
      }
    });

    clientWs.on('close', () => {
      isClosing = true;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`NoteGem server running at http://0.0.0.0:${PORT}`);
  });
}

void createApp();
