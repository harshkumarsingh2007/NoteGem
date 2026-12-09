export const WEBSITE_NAME = 'ResearchPilot';

export interface ArxivPaper {
  id: string;
  title: string;
  authors: string[];
  published: string;
  summary: string;
  absUrl: string;
  pdfUrl: string;
  categories: string[];
  relevanceScore?: number;
  keyTakeaway?: string;
}

export interface LiteratureResearchResult {
  topic: string;
  overview: string;
  weakResults?: boolean;
  notice?: string;
  papers: ArxivPaper[];
  gaps: Array<{ title: string; detail: string }>;
  comparisons: Array<{ dimension: string; summary: string }>;
  projectIdeas: Array<{ title: string; description: string; difficulty: string }>;
}

/**
 * Splits a two-word brand name (either space-separated or CamelCase like "ResearchPilot")
 * into [firstPart, secondPart] for two-tone wordmark styling.
 */
export function splitWebsiteName(name: string): [string, string] {
  const trimmed = name.trim();
  if (!trimmed) return ['Research', 'Pilot'];

  const spaceParts = trimmed.split(/\s+/);
  if (spaceParts.length >= 2) {
    return [`${spaceParts[0]} `, spaceParts.slice(1).join(' ')];
  }

  const camelMatch = trimmed.match(/^([A-Z][a-z0-9]+)([A-Z].*)$/);
  if (camelMatch) {
    return [camelMatch[1], camelMatch[2]];
  }

  return [trimmed, ''];
}

export function validateResearchTopic(topic: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = topic.trim().replace(/\s+/g, ' ');
  if (!normalized) {
    return {
      valid: false,
      normalized,
      error: 'Please enter a research topic to explore (for example, "RAG vs. long-context LLMs").',
    };
  }
  if (normalized.length < 3) {
    return {
      valid: false,
      normalized,
      error: 'Please enter at least 3 characters so the agent can search relevant academic papers.',
    };
  }
  if (normalized.length > 240) {
    return {
      valid: false,
      normalized: normalized.slice(0, 240),
      error: 'Please keep your research topic under 240 characters.',
    };
  }
  return { valid: true, normalized };
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Pure parser for official arXiv Atom API XML responses.
 */
export function parseArxivAtomXml(xml: string): ArxivPaper[] {
  const papers: ArxivPaper[] = [];
  const entryRegex = /<entry>([\s\S]*?)<\/entry>/gi;
  let match: RegExpExecArray | null;

  while ((match = entryRegex.exec(xml)) !== null) {
    const block = match[1];
    const idMatch = block.match(/<id>([\s\S]*?)<\/id>/i);
    const titleMatch = block.match(/<title>([\s\S]*?)<\/title>/i);
    const summaryMatch = block.match(/<summary>([\s\S]*?)<\/summary>/i);
    const publishedMatch = block.match(/<published>([\s\S]*?)<\/published>/i);

    const rawId = idMatch ? decodeXmlEntities(idMatch[1]) : '';
    const title = titleMatch ? decodeXmlEntities(titleMatch[1]) : '';
    const summary = summaryMatch ? decodeXmlEntities(summaryMatch[1]) : '';
    const publishedRaw = publishedMatch ? decodeXmlEntities(publishedMatch[1]) : '';
    const published = publishedRaw ? publishedRaw.slice(0, 10) : '';

    if (!title || !rawId) continue;

    const authors: string[] = [];
    const authorRegex = /<author>[\s\S]*?<name>([\s\S]*?)<\/name>[\s\S]*?<\/author>/gi;
    let aMatch: RegExpExecArray | null;
    while ((aMatch = authorRegex.exec(block)) !== null) {
      const name = decodeXmlEntities(aMatch[1]);
      if (name) authors.push(name);
    }

    const categories: string[] = [];
    const catRegex = /<category[^>]*term="([^"]+)"/gi;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = catRegex.exec(block)) !== null) {
      if (cMatch[1]) categories.push(cMatch[1]);
    }

    const absUrl = rawId.replace(/^http:\/\//i, 'https://');
    const shortId = absUrl.split('/abs/')[1] || absUrl;
    const pdfUrl = absUrl.includes('/abs/') ? absUrl.replace('/abs/', '/pdf/') : absUrl;

    papers.push({
      id: shortId,
      title,
      authors,
      published,
      summary,
      absUrl,
      pdfUrl,
      categories,
    });
  }

  return papers;
}

export function formatResearchError(status: number, serverMessage?: string): string {
  if (status === 429) {
    return (
      serverMessage ||
      'Rate limit reached (HTTP 429). Please wait a moment before starting another literature search.'
    );
  }
  if (status === 400 || status === 422) {
    return serverMessage || 'Please refine your research topic and try again.';
  }
  if (status === 503) {
    return serverMessage || 'The research service is temporarily unavailable. Please verify your server configuration.';
  }
  return serverMessage || 'Something went wrong while running the research agent. Please try again.';
}
