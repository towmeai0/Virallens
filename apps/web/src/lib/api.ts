


export async function api<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body && !(options.body instanceof FormData)
        ? { 'Content-Type': 'application/json' }
        : {}),
      ...options.headers,
    },
  });

  const text = await res.text();
  const data = text ? JSON.parse(text) : null;

  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg));
  }
  return data as T;
}

export interface Doc {
  id: string;
  title: string;
  createdAt: string;
  currentVersionId: string | null;
}

export interface Citation {
  chunkId: string;
  documentId: string;
  versionId: string;
  pageNumber: number | null;
  snippet: string;
}

export interface ChatResponse {
  answer: string;
  citations: Citation[];
  matches: { chunkId: string; documentId: string; pageNumber: number | null; similarity: number }[];
}