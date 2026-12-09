import { clearAccessToken, getAccessToken } from './firebase.ts';

export interface GmailMessagePreview {
  id: string;
  subject: string;
  from: string;
  date: string;
  snippet: string;
  body: string;
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

interface GmailPayloadPart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailPayloadPart[];
  headers?: Array<{ name?: string; value?: string }>;
}

function extractBodyText(payload?: GmailPayloadPart): string {
  if (!payload) return '';
  if (payload.mimeType === 'text/plain' && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }
  if (payload.parts) {
    for (const part of payload.parts) {
      if (part.mimeType === 'text/plain' && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractBodyText(part);
      if (nested) return nested;
    }
  }
  if (payload.body?.data) {
    const raw = decodeBase64Url(payload.body.data);
    return raw.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

async function gmailFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const token = await getAccessToken(true);
  if (!token) {
    throw new Error('Sign in with Google to access Gmail.');
  }

  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });

  if (res.status === 401) {
    clearAccessToken();
    throw new Error('Gmail session expired. Please sign in with Google again.');
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Gmail API error (${res.status}): ${text.slice(0, 180)}`);
  }
  return (await res.json()) as T;
}

export async function listGmailMessages(queryStr = ''): Promise<GmailMessagePreview[]> {
  const params = new URLSearchParams({ maxResults: '10' });
  if (queryStr.trim()) params.set('q', queryStr.trim());
  const list = await gmailFetch<{ messages?: Array<{ id: string }> }>(
    `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
  );

  const ids = list.messages ?? [];
  const details = await Promise.all(
    ids.slice(0, 10).map(async (item) => {
      const msg = await gmailFetch<{
        id: string;
        snippet?: string;
        payload?: GmailPayloadPart;
      }>(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(item.id)}?format=full`);

      const headers = msg.payload?.headers ?? [];
      const header = (name: string) =>
        headers.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value || '';

      return {
        id: msg.id,
        subject: header('Subject') || '(No Subject)',
        from: header('From') || 'Unknown sender',
        date: header('Date') || '',
        snippet: msg.snippet || '',
        body: extractBodyText(msg.payload) || msg.snippet || '',
      };
    }),
  );

  return details;
}

export async function sendGmailMessage(to: string, subject: string, bodyText: string): Promise<void> {
  const mime = [
    `To: ${to.trim()}`,
    `Subject: ${subject.trim()}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'MIME-Version: 1.0',
    '',
    bodyText,
  ].join('\r\n');

  await gmailFetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ raw: encodeBase64Url(mime) }),
  });
}
