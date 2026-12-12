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
  const [versioningId, setVersioningId] = useState<string | null>(null);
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
      setResponse(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
    }
  }

  async function uploadVersion(d: Doc, f: File) {
    setError(null);
    setVersioningId(d.id);
    try {
      const form = new FormData();
      form.append('file', f);
      await api(`/documents/${d.id}/versions`, { method: 'POST', body: form });
      // Clear any answer that may cite the old version.
      setResponse(null);
      await loadDocs();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Version upload failed');
    } finally {
      setVersioningId(null);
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

  const spinner = (
    <svg className="h-4 w-4 animate-spin" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" className="opacity-25" />
      <path d="M4 12a8 8 0 018-8" stroke="currentColor" strokeWidth="4" strokeLinecap="round" className="opacity-75" />
    </svg>
  );

  return (
    <main className="min-h-screen bg-gradient-to-b from-gray-50 to-gray-100">
      <header className="sticky top-0 z-10 border-b border-gray-200 bg-white/80 backdrop-blur">
        <div className="max-w-3xl mx-auto flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gray-900 text-white text-sm">💬</span>
            <h1 className="text-lg font-semibold text-gray-900">Chat with your documents</h1>
          </div>
          <button
            onClick={async () => { await api('/auth/logout', { method: 'POST' }); router.push('/'); }}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm text-gray-700 hover:bg-gray-100 transition"
          >
            Log out
          </button>
        </div>
      </header>

      <div className="max-w-3xl mx-auto space-y-6 p-4 pt-6">
        {/* Step 1: Upload */}
        <section className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
          <div>
            <h2 className="font-semibold text-gray-900">1. Upload a PDF</h2>
            <p className="text-sm text-gray-500">Add a document, then ask questions about it below.</p>
          </div>

          <form onSubmit={upload} className="space-y-3">
            <label
              className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed px-4 py-6 text-center transition ${
                file ? 'border-gray-900 bg-gray-50' : 'border-gray-300 hover:border-gray-400 hover:bg-gray-50'
              }`}
            >
              <span className="text-2xl">{file ? '📄' : '⬆️'}</span>
              <span className="text-sm font-medium text-gray-900">
                {file ? file.name : 'Click to choose a PDF'}
              </span>
              <span className="text-xs text-gray-500">
                {file ? `${(file.size / 1024 / 1024).toFixed(2)} MB` : 'PDF files only'}
              </span>
              <input
                type="file"
                accept="application/pdf"
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                className="hidden"
              />
            </label>

            <div className="flex flex-wrap items-center gap-3">
              <input
                type="text"
                placeholder="Title (optional)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="flex-1 min-w-[180px] border border-gray-300 rounded-lg px-3 py-2 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
              <button
                type="submit"
                disabled={!file || uploading}
                className="inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-medium rounded-lg px-5 py-2 hover:bg-gray-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {uploading && spinner}
                {uploading ? 'Uploading…' : 'Upload'}
              </button>
            </div>
          </form>

          <div className="border-t border-gray-100 pt-4">
            <h3 className="text-sm font-medium text-gray-700 mb-2">
              Your documents {docs.length > 0 && <span className="text-gray-400">({docs.length})</span>}
            </h3>
            {docs.length === 0 ? (
              <p className="rounded-lg bg-gray-50 px-3 py-4 text-center text-sm text-gray-500">
                No documents yet. Upload a PDF to get started.
              </p>
            ) : (
              <ul className="space-y-2">
                {docs.map((d) => (
                  <li
                    key={d.id}
                    className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm text-gray-800"
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <span>📄</span>
                      <span className="truncate">{d.title}</span>
                    </span>
                    <div className="flex shrink-0 items-center gap-1">
                      <label className="cursor-pointer rounded-md px-2 py-1 text-xs font-medium text-blue-600 hover:bg-blue-50 transition">
                        {versioningId === d.id ? 'Uploading…' : 'New version'}
                        <input
                          type="file"
                          accept="application/pdf"
                          className="hidden"
                          disabled={versioningId === d.id}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) uploadVersion(d, f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => removeDoc(d)}
                        disabled={deletingId === d.id}
                        className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-50 transition disabled:opacity-50"
                      >
                        {deletingId === d.id ? 'Deleting…' : 'Delete'}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Step 2: Ask */}
        <section className="bg-white rounded-2xl border border-gray-200 shadow-sm p-5 space-y-4">
          <div>
            <h2 className="font-semibold text-gray-900">2. Ask a question</h2>
            <p className="text-sm text-gray-500">Answers come with sources from your documents.</p>
          </div>

          <form onSubmit={ask} className="flex gap-3">
            <input
              type="text"
              placeholder="e.g. What is this document about?"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              className="flex-1 border border-gray-300 rounded-lg px-3 py-2.5 text-sm text-gray-900 placeholder-gray-400 focus:outline-none focus:ring-2 focus:ring-gray-900"
            />
            <button
              type="submit"
              disabled={asking || !question.trim()}
              className="inline-flex items-center gap-2 bg-gray-900 text-white text-sm font-medium rounded-lg px-5 py-2.5 hover:bg-gray-800 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {asking && spinner}
              {asking ? 'Thinking…' : 'Ask'}
            </button>
          </form>

          {asking && (
            <div className="space-y-2 animate-pulse" aria-live="polite">
              <div className="h-3 w-full rounded bg-gray-200" />
              <div className="h-3 w-11/12 rounded bg-gray-200" />
              <div className="h-3 w-2/3 rounded bg-gray-200" />
            </div>
          )}

          {response && (
            <div className="space-y-4">
              <div className="rounded-xl bg-gray-50 border border-gray-200 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Answer</h3>
                <p className="text-gray-900 leading-relaxed whitespace-pre-wrap">{response.answer}</p>
              </div>

              {response.citations.length > 0 && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-2">Sources</h3>
                  <ul className="space-y-2">
                    {response.citations.map((c, i) => (
                      <li
                        key={c.chunkId}
                        className="rounded-lg border border-gray-200 bg-white p-3 text-xs text-gray-600"
                      >
                        <div className="mb-1 flex items-center gap-2">
                          <span className="rounded bg-gray-900 px-1.5 py-0.5 font-medium text-white">
                            Source {i + 1}
                          </span>
                          <span className="text-gray-500">Page {c.pageNumber ?? '?'}</span>
                        </div>
                        <p className="italic">“{c.snippet}…”</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>

        {error && (
          <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}
      </div>
    </main>
  );
}