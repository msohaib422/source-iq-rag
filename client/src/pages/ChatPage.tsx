import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api, ApiError, streamChat } from '../api/client';
import type { ChatMessage, Citation } from '../api/types';
import { Alert } from '../components/Alert';
import { CitationList } from '../components/CitationList';
import { SendIcon, StopIcon } from '../components/icons';
import { Spinner } from '../components/Spinner';
import { useAuth } from '../context/AuthContext';
import { useAsync } from '../hooks';

/**
 * The clean response formatting rule, for the display layer of answers that
 * were generated (or streamed) before the server applied it itself:
 *
 *   - no bracketed citation markers in any style ([1], [1][2], [1, 2], 【1】);
 *   - no trailing "Sources:" / "References:" style section;
 *   - no glue artifacts left behind where markers were removed.
 *
 * Contract with the server: the pipeline already does this for answers it
 * returns or streams, this only guards older or non-API answers.
 */
const CITATION_MARKER =
  /(?:[\[［【]\s*\d{1,2}\s*[\]］】])+|[\[［【]\s*\d{1,2}(?:\s*[,;]\s*\d{1,2})+\s*[\]］】]|[\[［【]\s*\d{1,2}\s*[-–—]\s*\d{1,2}\s*[\]］】]/g;

/** A standalone section heading: "Sources:", "## References", "- Further reading". */
const SOURCE_HEADING_LINE =
  /^[^\S\n]*(?:[#>*•\-]+[^\S\n]*|\d{1,2}\.[^\S\n]*)*(?:\*\*|__|\*|_)?(?:sources?|references?|reference list|bibliography|works? cited|further reading|citations?|cited sources)(?:\*\*|__|\*|_)?[:,#*_\-—>\s]*$/i;

function stripTrailingSourceSection(text: string): string {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = (lines[i] ?? '').trim();
    if (!line) continue;
    if (SOURCE_HEADING_LINE.test(line)) return lines.slice(0, i).join('\n');
    const bare = line.replace(CITATION_MARKER, '').trim();
    if (bare && bare !== line && SOURCE_HEADING_LINE.test(bare)) return lines.slice(0, i).join('\n');
  }
  return text;
}

/** Clean a full answer (streaming previews included) for display. */
function cleanAnswerForDisplay(answer: string): string {
  let cleaned = stripTrailingSourceSection(answer).replace(CITATION_MARKER, '');
  cleaned = cleaned
    .replace(/\(\s*[,;.]?\s*\)/g, '')
    .replace(/([,;:.!?])(?:\s*\1)+/g, '$1')
    .replace(/[^\S\n]+([,.;:!?])/g, '$1')
    .replace(/([^\s()[\]])\s+\)/g, '$1)')
    .replace(/[^\S\n]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return cleaned || answer.trim();
}

/** Render the answer as markdown (the source markers are shown as citations instead). */
function AnswerBody({ content }: { content: string }) {
  return (
    <div className="msg-content">
      <ReactMarkdown>{cleanAnswerForDisplay(content)}</ReactMarkdown>
    </div>
  );
}

const STARTERS = [
  'What does the library cover?',
  'Summarise the main findings.',
  'Which sources support the answer?',
];

export function ChatPage() {
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  // The admin uses the same chat to test the RAG system, and additionally gets
  // the library scope picker, source links and retrieval diagnostics. Anonymous
  // visitors see the question-and-answer experience only.
  const isAdmin = Boolean(user);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [question, setQuestion] = useState('');
  const [streamingAnswer, setStreamingAnswer] = useState('');
  const [streamingCitations, setStreamingCitations] = useState<Citation[]>([]);
  const [sending, setSending] = useState(false);
  /**
   * True until the answer has been committed to `messages` (or the stream
   * failed). `sending` stays true a little longer than this: after the `done`
   * frame the server may still be finishing bookkeeping - on an unanswered
   * question it records the query before closing the stream - so the response
   * is still open while the answer is already on screen. The streaming bubble
   * must disappear when the answer lands, not when the socket closes.
   */
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedDocumentIds, setSelectedDocumentIds] = useState<string[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  // The document library is administrative context: only the admin loads it.
  const documents = useAsync(
    () => (isAdmin ? api.listDocuments({ status: 'ready' }) : Promise.resolve({ documents: [] })),
    [isAdmin],
  );

  // Scope the chat to documents passed via ?documents=<id>
  useEffect(() => {
    const param = searchParams.get('documents');
    setSelectedDocumentIds(param ? param.split(',').filter(Boolean) : []);
  }, [searchParams]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, streamingAnswer]);

  const send = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      setError(null);
      setSending(true);
      setStreaming(true);
      setStreamingAnswer('');
      setStreamingCitations([]);

      const localUserMessage: ChatMessage = {
        id: `local-${Date.now()}`,
        role: 'user',
        content: trimmed,
        citations: [],
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, localUserMessage]);
      setQuestion('');

      const controller = new AbortController();
      abortRef.current = controller;

      let accumulated = '';

      try {
        await streamChat(
          {
            question: trimmed,
            ...(selectedDocumentIds.length ? { documentIds: selectedDocumentIds } : {}),
          },
          {
            onCitations: (data) => setStreamingCitations(data.citations),
            onDelta: (delta) => {
              accumulated += delta;
              setStreamingAnswer(accumulated);
            },
            onDone: (data) => {
              setMessages((prev) => [
                ...prev,
                {
                  id: `assistant-${Date.now()}`,
                  role: 'assistant',
                  content: accumulated,
                  citations: data.citations ?? [],
                  createdAt: new Date().toISOString(),
                },
              ]);
              setStreamingAnswer('');
              setStreamingCitations([]);
              // The answer is in `messages`: stop showing the streaming bubble
              // now, rather than waiting for the response to close.
              setStreaming(false);
            },
            onError: (payload) => {
              setStreaming(false);
              setError(payload.message);
            },
          },
          controller.signal,
        );
      } catch (err) {
        if ((err as Error)?.name !== 'AbortError') {
          setError(err instanceof ApiError ? err.message : 'The request failed.');
        }
      } finally {
        // Covers the aborted case, where no done frame ever arrives.
        setStreaming(false);
        setSending(false);
        abortRef.current = null;
      }
    },
    [selectedDocumentIds, sending],
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void send(question);
  }

  function toggleDocument(id: string) {
    setSelectedDocumentIds((prev) => (prev.includes(id) ? prev.filter((d) => d !== id) : [...prev, id]));
  }

  const readyDocs = documents.data?.documents ?? [];
  const sourceCount = selectedDocumentIds.length;
  const empty = messages.length === 0 && !sending;

  return (
    <div className={`chat-field page-chat ${isAdmin ? 'chat-admin' : 'chat-public'}`}>
      <div className="chat-column">
        <h1 className="sr-only">Chat with the SourceIQ library</h1>
        <header className="chat-coord">
          <span className="coord">
            {isAdmin ? '06 / Reading room' : '06 / Open reading room'}
          </span>
          <span className="chat-coord-note">Each session starts fresh</span>
        </header>

        {error ? (
          <div className="chat-alert">
            <Alert tone="error" title="Chat error" onDismiss={() => setError(null)}>
              {error}
            </Alert>
          </div>
        ) : null}

        <div className="chat-messages" data-testid="chat-messages">
          {empty ? (
            <div className="chat-invitation">
              <span className="chat-watermark" aria-hidden="true">
                00
              </span>
              <p className="chat-overline">Source intelligence / cited answers</p>
              <h2 className="chat-title">
                Ask <em>the source.</em>
              </h2>
              <p className="chat-hint">
                Answers are assembled from the indexed library and trace back to the passages they cite.
              </p>
              <div className="chat-starters" role="group" aria-label="Example questions">
                {STARTERS.map((starter, i) => (
                  <button
                    key={starter}
                    type="button"
                    className="chat-starter"
                    onClick={() => setQuestion(starter)}
                  >
                    <span className="chat-starter-no" aria-hidden="true">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div className="chat-thread">
            {messages.map((message, index) => (
              <article
                key={message.id}
                className={`turn turn-${message.role}`}
                data-testid={`message-${message.role}`}
              >
                <div className="turn-side">
                  <span className="turn-no" aria-hidden="true">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="turn-kind">{message.role === 'user' ? 'Query' : 'Answer'}</span>
                </div>
                <div className="turn-body">
                  {message.role === 'user' ? (
                    <p className="turn-query">{message.content}</p>
                  ) : (
                    <>
                      <AnswerBody content={message.content} />
                      <CitationList
                        citations={message.citations}
                        showDiagnostics={isAdmin}
                        {...(isAdmin
                          ? {
                              onOpenDocument: (documentId: string, chunkId: string) =>
                                navigate(`/admin/documents/${documentId}?chunk=${chunkId}`),
                            }
                          : {})}
                      />
                    </>
                  )}
                </div>
              </article>
            ))}

            {streaming ? (
              <article className="turn turn-assistant turn-live" data-testid="message-streaming" aria-live="polite">
                <div className="turn-side">
                  <span className="turn-no" aria-hidden="true">
                    {String(messages.length + 1).padStart(2, '0')}
                  </span>
                  <span className="turn-kind">Answer</span>
                </div>
                <div className="turn-body">
                  {streamingAnswer ? (
                    <>
                      <AnswerBody content={streamingAnswer} />
                      {streamingCitations.length ? (
                        <div className="stream-sources">
                          <span className="stream-sources-label">Sources retrieved</span>
                          <span className="stream-sources-count">{streamingCitations.length}</span>
                        </div>
                      ) : null}
                    </>
                  ) : (
                    <div className="turn-pending">
                      <Spinner label="Searching the library and drafting an answer…" />
                    </div>
                  )}
                </div>
              </article>
            ) : null}

            <div ref={endRef} />
          </div>
        </div>

        {isAdmin ? (
          <section className="scope" aria-label="Retrieval scope">
            <div className="scope-head">
              <h2 className="scope-title">Scope</h2>
              <span className="scope-count">
                {sourceCount} / {readyDocs.length}
              </span>
              <span className="scope-note">Restrict retrieval to specific sources.</span>
              {sourceCount > 0 ? (
                <button type="button" className="scope-clear" onClick={() => setSelectedDocumentIds([])}>
                  Clear scope
                </button>
              ) : null}
            </div>
            {documents.loading ? (
              <div className="scope-loading">
                <Spinner />
              </div>
            ) : readyDocs.length === 0 ? (
              <p className="scope-empty">No indexed documents yet. Upload a PDF first.</p>
            ) : (
              <div className="scope-chips">
                {readyDocs.map((doc) => (
                  <label key={doc.id} className="scope-chip">
                    <input
                      type="checkbox"
                      checked={selectedDocumentIds.includes(doc.id)}
                      onChange={() => toggleDocument(doc.id)}
                      aria-label={doc.title}
                    />
                    <span className="scope-kind" aria-hidden="true">
                      {doc.sourceType === 'website' ? 'WEB' : 'PDF'}
                    </span>
                    <span className="scope-doc truncate" title={doc.title}>
                      {doc.title}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </section>
        ) : null}

        <form className="ask" onSubmit={onSubmit}>
          <div className="ask-frame">
            <label className="ask-label" htmlFor="chat-question">
              Query
            </label>
            <textarea
              id="chat-question"
              className="ask-input"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void send(question);
                }
              }}
              placeholder="Ask a question about the library…"
              aria-label="Your question"
              data-testid="chat-input"
              rows={1}
              disabled={sending}
            />
            {sending ? (
              <button
                type="button"
                className="ask-send ask-stop"
                onClick={() => abortRef.current?.abort()}
                aria-label="Stop"
                title="Stop"
              >
                <StopIcon />
              </button>
            ) : (
              <button
                type="submit"
                className="ask-send"
                disabled={question.trim().length === 0}
                aria-label="Send"
                title="Send"
              >
                <SendIcon />
              </button>
            )}
          </div>
          <div className="ask-meta">
            <span>
              <kbd>Enter</kbd> send
            </span>
            <span>
              <kbd>Shift</kbd> + <kbd>Enter</kbd> new line
            </span>
            <span className="ask-scope-note">
              {sourceCount > 0 ? `${sourceCount} sources in scope` : 'Whole library in scope'}
            </span>
          </div>
        </form>
      </div>
    </div>
  );
}
