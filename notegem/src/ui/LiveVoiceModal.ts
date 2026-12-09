import { LIVE_PRESET_VOICES, LIVE_TRANSLATE_LANGUAGES } from '../constants.ts';
import { store, type AppState } from '../state/store.ts';
import { float32ToPcm16Base64, pcm16Base64ToFloat32 } from '../utils/audioPcm.ts';
import { escapeHtml } from '../utils/citations.ts';
import { iconSvg } from './icons.ts';

class LiveVoiceController {
  mode: 'voice' | 'translate' = 'voice';
  voiceName = 'Zephyr';
  targetLanguageCode = 'es';
  status: 'idle' | 'connecting' | 'live' | 'error' = 'idle';
  errorMessage = '';
  transcripts: Array<{ speaker: 'You' | 'Gemini'; text: string }> = [];

  private ws: WebSocket | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private nextStartTime = 0;
  private onUpdate: (() => void) | null = null;

  bind(onUpdate: () => void, initialMode: 'voice' | 'translate'): void {
    this.onUpdate = onUpdate;
    if (this.status === 'idle') {
      this.mode = initialMode;
    }
  }

  private notify(): void {
    this.onUpdate?.();
  }

  async start(sourceContext: string): Promise<void> {
    if (this.status === 'connecting' || this.status === 'live') return;
    this.status = 'connecting';
    this.errorMessage = '';
    this.transcripts = [];
    this.notify();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      this.mediaStream = stream;

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
      this.ws = ws;

      const outCtx = new AudioContext({ sampleRate: 24000 });
      this.outputCtx = outCtx;
      this.nextStartTime = outCtx.currentTime;

      ws.addEventListener('open', () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            mode: this.mode,
            voiceName: this.voiceName,
            targetLanguageCode: this.targetLanguageCode,
            sourceContext,
          }),
        );
      });

      ws.addEventListener('message', (evt) => {
        try {
          const msg = JSON.parse(String(evt.data)) as {
            type: string;
            audio?: string;
            text?: string;
            error?: string;
          };
          if (msg.type === 'ready') {
            this.status = 'live';
            this.startMicCapture(stream);
            this.notify();
          } else if (msg.type === 'audio' && msg.audio) {
            this.scheduleAudioChunk(msg.audio);
          } else if (msg.type === 'inputTranscript' && msg.text) {
            this.appendTranscript('You', msg.text);
          } else if (msg.type === 'outputTranscript' && msg.text) {
            this.appendTranscript('Gemini', msg.text);
          } else if (msg.type === 'interrupted') {
            this.stopQueuedPlayback();
          } else if (msg.type === 'error') {
            this.status = 'error';
            this.errorMessage = msg.error || 'Live session encountered an error.';
            this.cleanupMedia();
            this.notify();
          } else if (msg.type === 'closed') {
            if (this.status === 'live') {
              this.status = 'idle';
              this.cleanupMedia();
              this.notify();
            }
          }
        } catch {
          // ignore malformed WS frames
        }
      });

      ws.addEventListener('error', () => {
        this.status = 'error';
        this.errorMessage = 'Could not connect to Live Voice WebSocket.';
        this.cleanupMedia();
        this.notify();
      });

      ws.addEventListener('close', () => {
        if (this.status === 'live' || this.status === 'connecting') {
          this.status = 'idle';
          this.cleanupMedia();
          this.notify();
        }
      });
    } catch (err) {
      this.status = 'error';
      this.errorMessage = err instanceof Error ? err.message : 'Microphone permission denied.';
      this.cleanupMedia();
      this.notify();
    }
  }

  private startMicCapture(stream: MediaStream): void {
    const inCtx = new AudioContext({ sampleRate: 16000 });
    this.inputCtx = inCtx;
    const source = inCtx.createMediaStreamSource(stream);
    const processor = inCtx.createScriptProcessor(4096, 1, 1);
    this.processor = processor;

    processor.onaudioprocess = (event) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN || this.status !== 'live') return;
      const samples = event.inputBuffer.getChannelData(0);
      const base64 = float32ToPcm16Base64(samples);
      this.ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
    };

    source.connect(processor);
    processor.connect(inCtx.destination);
  }

  private scheduleAudioChunk(base64Pcm: string): void {
    if (!this.outputCtx) return;
    const floats = pcm16Base64ToFloat32(base64Pcm);
    if (floats.length === 0) return;

    const buffer = this.outputCtx.createBuffer(1, floats.length, 24000);
    buffer.copyToChannel(floats as Float32Array<ArrayBuffer>, 0);

    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.outputCtx.destination);

    const startAt = Math.max(this.outputCtx.currentTime, this.nextStartTime);
    source.start(startAt);
    this.nextStartTime = startAt + buffer.duration;

    this.activeSources.add(source);
    source.onended = () => this.activeSources.delete(source);
  }

  private stopQueuedPlayback(): void {
    for (const src of this.activeSources) {
      try {
        src.stop();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
    if (this.outputCtx) {
      this.nextStartTime = this.outputCtx.currentTime;
    }
  }

  private appendTranscript(speaker: 'You' | 'Gemini', text: string): void {
    const last = this.transcripts[this.transcripts.length - 1];
    if (last && last.speaker === speaker) {
      last.text += text;
    } else {
      this.transcripts.push({ speaker, text });
    }
    this.notify();
  }

  private cleanupMedia(): void {
    this.stopQueuedPlayback();
    if (this.processor) {
      this.processor.disconnect();
      this.processor = null;
    }
    if (this.mediaStream) {
      this.mediaStream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
    }
    if (this.inputCtx) {
      void this.inputCtx.close();
      this.inputCtx = null;
    }
    if (this.outputCtx) {
      void this.outputCtx.close();
      this.outputCtx = null;
    }
  }

  stop(): void {
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'stop' }));
        }
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.cleanupMedia();
    this.status = 'idle';
    this.notify();
  }
}

export const liveVoiceController = new LiveVoiceController();

export function renderLiveVoiceModalContent(container: HTMLElement, state: AppState, initialMode: 'voice' | 'translate'): void {
  liveVoiceController.bind(() => renderLiveVoiceModalContent(container, store.getState(), initialMode), initialMode);

  const isRunning = liveVoiceController.status === 'live' || liveVoiceController.status === 'connecting';
  const selectedSources = state.session.sources.filter((s) => s.selected);
  const sourceContext = selectedSources
    .map((s) => `[${s.title}]\n${s.content.slice(0, 1200)}`)
    .join('\n\n')
    .slice(0, 4500);

  container.innerHTML = `
    <div class="space-y-4">
      <!-- Mode Switch -->
      <div class="inline-flex p-0.5 rounded-[4px] bg-[var(--ng-surface-alt)] border border-[var(--ng-border)]">
        <button
          type="button"
          data-live-mode="voice"
          ${isRunning ? 'disabled' : ''}
          class="inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[13px] font-medium transition-colors ${
            liveVoiceController.mode === 'voice'
              ? 'bg-[var(--ng-primary)] text-[#FAF9F6]'
              : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]'
          }"
        >
          ${iconSvg('mic', 14)}
          <span>Voice Tutor</span>
        </button>
        <button
          type="button"
          data-live-mode="translate"
          ${isRunning ? 'disabled' : ''}
          class="inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[13px] font-medium transition-colors ${
            liveVoiceController.mode === 'translate'
              ? 'bg-[var(--ng-primary)] text-[#FAF9F6]'
              : 'text-[var(--ng-text-muted)] hover:text-[var(--ng-text)]'
          }"
        >
          ${iconSvg('languages', 14)}
          <span>Live Speech Translate</span>
        </button>
      </div>

      <!-- Configuration Row -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label for="ng-live-voice-select" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Voice</label>
          <select
            id="ng-live-voice-select"
            ${isRunning ? 'disabled' : ''}
            class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
          >
            ${LIVE_PRESET_VOICES.map(
              (v) =>
                `<option value="${v.id}" ${liveVoiceController.voiceName === v.id ? 'selected' : ''}>${escapeHtml(v.label)}</option>`,
            ).join('')}
          </select>
        </div>

        ${
          liveVoiceController.mode === 'translate'
            ? `
              <div>
                <label for="ng-live-lang-select" class="block text-[12px] font-medium text-[var(--ng-text-muted)] mb-1">Target language</label>
                <select
                  id="ng-live-lang-select"
                  ${isRunning ? 'disabled' : ''}
                  class="w-full h-9 px-3 rounded-[4px] bg-[var(--ng-bg)] border border-[var(--ng-border-strong)] text-[13px] text-[var(--ng-text)] focus:outline-none focus:border-[var(--ng-royal)]"
                >
                  ${LIVE_TRANSLATE_LANGUAGES.map(
                    (l) =>
                      `<option value="${l.code}" ${liveVoiceController.targetLanguageCode === l.code ? 'selected' : ''}>${escapeHtml(l.label)}</option>`,
                  ).join('')}
                </select>
              </div>
            `
            : `
              <div class="flex items-end">
                <p class="text-[12.5px] text-[var(--ng-text-muted)] leading-snug pb-1">
                  Grounded in ${selectedSources.length} active ${selectedSources.length === 1 ? 'source' : 'sources'}. Speak naturally or interrupt anytime.
                </p>
              </div>
            `
        }
      </div>

      ${
        liveVoiceController.errorMessage
          ? `
            <div class="p-3 rounded-[4px] border border-[var(--ng-danger)]/40 bg-[var(--ng-danger)]/10 text-[12px] text-[var(--ng-danger)] flex items-start gap-2" role="alert">
              ${iconSvg('alert', 15, 'mt-0.5')}
              <span>${escapeHtml(liveVoiceController.errorMessage)}</span>
            </div>
          `
          : ''
      }

      <!-- Live Transcript Feed -->
      <div class="h-56 overflow-y-auto rounded-[6px] border border-[var(--ng-border)] bg-[var(--ng-bg)] p-4 space-y-2.5">
        ${
          liveVoiceController.transcripts.length === 0
            ? `
              <div class="h-full flex flex-col items-center justify-center text-center gap-2 text-[var(--ng-text-subtle)]">
                <span class="text-[var(--ng-royal)]">${iconSvg(liveVoiceController.mode === 'translate' ? 'languages' : 'mic', 22)}</span>
                <p class="text-[13px] max-w-sm">
                  ${
                    liveVoiceController.status === 'live'
                      ? 'Listening… speak into your microphone.'
                      : liveVoiceController.status === 'connecting'
                        ? 'Connecting to Gemini Live session…'
                        : 'Press Start Session to begin a live bidirectional voice conversation.'
                  }
                </p>
              </div>
            `
            : liveVoiceController.transcripts
                .map(
                  (t) => `
                    <div class="text-[13.5px] leading-relaxed">
                      <span class="font-semibold ${t.speaker === 'You' ? 'text-[var(--ng-royal)]' : 'text-[var(--ng-text)]'}">${t.speaker}:</span>
                      <span class="text-[var(--ng-text-muted)]"> ${escapeHtml(t.text)}</span>
                    </div>
                  `,
                )
                .join('')
        }
      </div>

      <!-- Start / Stop Controls -->
      <div class="flex items-center justify-between gap-3">
        <span class="text-[12px] text-[var(--ng-text-muted)]">
          ${
            liveVoiceController.status === 'live'
              ? 'Live audio active (16 kHz mic · 24 kHz playback)'
              : liveVoiceController.status === 'connecting'
                ? 'Connecting…'
                : 'Ready'
          }
        </span>
        ${
          isRunning
            ? `
              <button
                type="button"
                id="ng-live-stop"
                class="inline-flex items-center gap-2 h-9 px-4 rounded-[4px] bg-[var(--ng-danger)] text-[#FAF9F6] text-[13px] font-medium"
              >
                ${iconSvg('stop', 14)}
                <span>End Session</span>
              </button>
            `
            : `
              <button
                type="button"
                id="ng-live-start"
                class="inline-flex items-center gap-2 h-9 px-4 rounded-[4px] bg-[var(--ng-primary)] hover:bg-[var(--ng-primary-hover)] text-[#FAF9F6] text-[13px] font-medium transition-colors"
              >
                ${iconSvg('mic', 15)}
                <span>Start Session</span>
              </button>
            `
        }
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-live-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      liveVoiceController.mode = btn.dataset.liveMode === 'translate' ? 'translate' : 'voice';
      renderLiveVoiceModalContent(container, store.getState(), liveVoiceController.mode);
    });
  });

  container.querySelector<HTMLSelectElement>('#ng-live-voice-select')?.addEventListener('change', (e) => {
    liveVoiceController.voiceName = (e.target as HTMLSelectElement).value;
  });

  container.querySelector<HTMLSelectElement>('#ng-live-lang-select')?.addEventListener('change', (e) => {
    liveVoiceController.targetLanguageCode = (e.target as HTMLSelectElement).value;
  });

  container.querySelector('#ng-live-start')?.addEventListener('click', () => {
    void liveVoiceController.start(sourceContext);
  });

  container.querySelector('#ng-live-stop')?.addEventListener('click', () => {
    liveVoiceController.stop();
  });
}
