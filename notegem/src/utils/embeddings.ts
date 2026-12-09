import type { SemanticMatch, SourceItem } from '../types.ts';

export interface TextChunk {
  sourceId: string;
  sourceTitle: string;
  excerpt: string;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0) return 0;
  return dot / denom;
}

export function chunkSourceText(sources: SourceItem[], maxChunkChars = 650): TextChunk[] {
  const chunks: TextChunk[] = [];
  for (const src of sources) {
    const paragraphs = src.content
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter((p) => p.length > 20);

    if (paragraphs.length === 0 && src.content.trim().length > 0) {
      chunks.push({
        sourceId: src.id,
        sourceTitle: src.title,
        excerpt: src.content.trim().slice(0, maxChunkChars),
      });
      continue;
    }

    let buffer = '';
    for (const para of paragraphs) {
      if (buffer.length + para.length + 2 <= maxChunkChars) {
        buffer = buffer ? `${buffer}\n\n${para}` : para;
      } else {
        if (buffer) {
          chunks.push({
            sourceId: src.id,
            sourceTitle: src.title,
            excerpt: buffer,
          });
        }
        buffer = para.slice(0, maxChunkChars);
      }
    }
    if (buffer) {
      chunks.push({
        sourceId: src.id,
        sourceTitle: src.title,
        excerpt: buffer,
      });
    }
  }
  return chunks.slice(0, 40);
}

export function rankMatches(
  queryVector: number[],
  chunks: TextChunk[],
  chunkVectors: number[][],
  topK = 5,
): SemanticMatch[] {
  const scored: SemanticMatch[] = [];
  const count = Math.min(chunks.length, chunkVectors.length);
  for (let i = 0; i < count; i++) {
    const score = cosineSimilarity(queryVector, chunkVectors[i]);
    scored.push({
      sourceId: chunks[i].sourceId,
      sourceTitle: chunks[i].sourceTitle,
      excerpt: chunks[i].excerpt,
      score,
    });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
