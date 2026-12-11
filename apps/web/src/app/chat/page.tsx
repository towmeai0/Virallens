'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, type Doc, type ChatResponse } from '@/lib/api';

export default function ChatPage() {
  const router = useRouter();
  const [docs, setDocs] = useState<Doc[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [response, setResponse] = useState<ChatResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function loadDocs() {
    try {
      const res = await api<{ documents: Doc[] }>('/chat/documents');
      setDocs(res.documents);
    } catch (err) {
      if (err instanceof Error && err.message.includes('401')) router.push('/');
    }
  }

  useEffect(() => { loadDocs(); }, []);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('title', title || file.name);
      await api('/documents', { method: 'POST', body: form });
      setFile(null);
      setTitle('');
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  }

  async function removeDoc(d: Doc) {
    if (!confirm(`Delete "${d.title}"? This cannot be undone.`)) return;
    setError(null);
    setDeletingId(d.id);
    try {
      await api(`/documents/${d.id}`, { method: 'DELETE' });
      // Clear any answer that may cite the deleted document.
      setResponse(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
    }
  }

  async function ask(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setError(null);
    setAsking(true);
    setResponse(null);
    try {
      const res = await api<ChatResponse>('/chat', {
        method: 'POST',
        body: JSON.stringify({ question }),
      });
      setResponse(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Question failed');
    } finally {
      setAsking(false);
    }
  }

  return (
    <main className="min-h-screen bg-gray-50 p-4">
      <div className="max-w-3xl mx-auto space-y-6">
        <header className="flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-gray-900">Chat with your documents</h1>
          <button
            onClick={async () => { await api('/auth/logout', { method: 'POST' }); router.push('/'); }}
            className="text-sm text-gray-600 underline"
          >
            Log out
          </button>
        </header>

        <section className="bg-white rounded-xl shadow p-4 space-y-3">
          <h2 className="font-medium text-gray-900">Upload a PDF</h2>
          <form onSubmit={upload} className="flex flex-wrap items-center gap-3">
            <input
              type="file"
              accept="application/pdf"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="text-sm"
            />
            <input
              type="text"
              placeholder="Title (optional)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="border rounded-lg px-3 py-1.5 text-sm text-gray-900"
            />
            <button
              type="submit"
              disabled={!file || uploading}
              className="bg-gray-900 text-white text-sm rounded-lg px-4 py-1.5 disabled:opacity-50"
            >
              {uploading ? 'Uploading…' : 'Upload'}
            </button>
          </form>
          {docs.length > 0 && (
            <ul className="text-sm text-gray-700 space-y-1">
              {docs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <span>📄 {d.title}</span>
                  <button
                    type="button"
                    onClick={() => removeDoc(d)}
                    disabled={deletingId === d.id}
                    className="text-xs text-red-600 hover:underline disabled:opacity-50"
                  >
                    {deletingId === d.id ? 'Deleting…' : 'Delete'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="bg-white rounded-xl shadow p-4 space-y-3">
          <h2 className="font-medium text-gray-900">Ask a question</h2>
          <form onSubmit={ask} className="flex gap-3">
            <input
              type="text"
              placeholder="e.g. What is this document about?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 border rounded-lg px-3 py-2 text-sm text-gray-900"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="bg-gray-900 text-white text-sm rounded-lg px-4 py-2 disabled:opacity-50"
            >
              {asking ? 'Thinking…' : 'Ask'}
            </button>
          </form>

          {response && (
            <div className="space-y-3">
              <p className="text-gray-900 whitespace-pre-wrap">{response.answer}</p>
              {response.citations.length > 0 && (
                <div className="border-t pt-3">
                  <h3 className="text-sm font-medium text-gray-700 mb-1">Sources</h3>
                  <ul className="text-xs text-gray-600 space-y-1">
                    {response.citations.map((c, i) => (
                      <li key={c.chunkId}>
                        <span className="font-medium">[Source {i + 1}]</span> page {c.pageNumber ?? '?'} — “{c.snippet}…”
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {error && <p className="text-sm text-red-600">{error}</p>}
      </div>
    </main>
  );
}