import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  GripHorizontal,
  MessageSquare,
  RotateCcw,
  Send,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import type { NavSection } from '../types/career';

interface FloatingAiChatProps {
  activeSection: NavSection;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isError?: boolean;
}

interface BoxRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const MIN_WIDTH = 320;
const MIN_HEIGHT = 360;
const DEFAULT_WIDTH = 400;
const DEFAULT_HEIGHT = 540;
const VIEWPORT_MARGIN = 12;
const DEFAULT_EDGE_OFFSET = 20;

const SECTION_PROMPTS: Record<NavSection, string[]> = {
  resume: [
    '現在の自己PRをエンジニア採用目線でブラッシュアップして',
    '学歴・職歴からキャリアの一貫性をアピールするポイントを整理して',
  ],
  work: [
    '参画プロジェクトの成果をSTAR法でより説得力ある文章にして',
    '職務要約を300文字程度で簡潔にまとめ直して',
  ],
  certifications: [
    '現在の保有資格とスキルから、次に狙うべきおすすめ資格を提案して',
    '保有資格を職務経歴書で効果的にアピールする書き方を教えて',
  ],
  skills: [
    '現在のスキル構成の強みと、今後伸ばすと市場価値が上がる領域を分析して',
    '技術スタックをもとに想定されるポジションや年収帯の方向性を相談したい',
  ],
  data: [
    'キャリア棚卸しを定期的に更新するおすすめの運用ルールを教えて',
    '全体の棚卸しデータを見て、不足している情報があれば指摘して',
  ],
};

function getDefaultRect(): BoxRect {
  if (typeof window === 'undefined') {
    return { left: 800, top: 200, width: DEFAULT_WIDTH, height: DEFAULT_HEIGHT };
  }
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.max(MIN_WIDTH, Math.min(DEFAULT_WIDTH, vw - VIEWPORT_MARGIN * 2));
  const height = Math.max(MIN_HEIGHT, Math.min(DEFAULT_HEIGHT, vh - VIEWPORT_MARGIN * 2));
  return {
    width,
    height,
    left: Math.max(VIEWPORT_MARGIN, vw - width - DEFAULT_EDGE_OFFSET),
    top: Math.max(VIEWPORT_MARGIN, vh - height - DEFAULT_EDGE_OFFSET),
  };
}

function clampRectToViewport(rect: BoxRect): BoxRect {
  if (typeof window === 'undefined') return rect;
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxW = Math.max(MIN_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const maxH = Math.max(MIN_HEIGHT, vh - VIEWPORT_MARGIN * 2);
  const width = Math.min(Math.max(MIN_WIDTH, rect.width), maxW);
  const height = Math.min(Math.max(MIN_HEIGHT, rect.height), maxH);
  const left = Math.min(Math.max(VIEWPORT_MARGIN, rect.left), vw - width - VIEWPORT_MARGIN);
  const top = Math.min(Math.max(VIEWPORT_MARGIN, rect.top), vh - height - VIEWPORT_MARGIN);
  return { left, top, width, height };
}

export function FloatingAiChat({ activeSection }: FloatingAiChatProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [rect, setRect] = useState<BoxRect>(() => getDefaultRect());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [includeContext, setIncludeContext] = useState(true);
  const [isStreaming, setIsStreaming] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const rectRef = useRef<BoxRect>(rect);
  rectRef.current = rect;

  // Keep window inside viewport when browser resizes
  useEffect(() => {
    const handleResize = () => {
      setRect((prev) => clampRectToViewport(prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Auto-scroll to latest message
  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, isStreaming, isOpen]);

  // Focus input when opened
  useEffect(() => {
    if (isOpen) {
      setRect((prev) => clampRectToViewport(prev));
      window.setTimeout(() => textareaRef.current?.focus(), 50);
    }
  }, [isOpen]);

  // Drag handler on header
  const handleStartDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input, label')) {
      return;
    }
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const startRect = rectRef.current;

    const handleMove = (moveEvent: PointerEvent) => {
      const dx = moveEvent.clientX - startX;
      const dy = moveEvent.clientY - startY;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const nextLeft = Math.min(
        Math.max(VIEWPORT_MARGIN, startRect.left + dx),
        vw - startRect.width - VIEWPORT_MARGIN,
      );
      const nextTop = Math.min(
        Math.max(VIEWPORT_MARGIN, startRect.top + dy),
        vh - startRect.height - VIEWPORT_MARGIN,
      );
      setRect({
        ...startRect,
        left: nextLeft,
        top: nextTop,
      });
    };

    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      document.body.style.userSelect = '';
    };

    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  }, []);

  // 8-direction resize handler
  const handleStartResize = useCallback(
    (dir: ResizeDirection) => (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();

      const startX = e.clientX;
      const startY = e.clientY;
      const startRect = rectRef.current;
      const rightEdge = startRect.left + startRect.width;
      const bottomEdge = startRect.top + startRect.height;

      const handleMove = (moveEvent: PointerEvent) => {
        const dx = moveEvent.clientX - startX;
        const dy = moveEvent.clientY - startY;
        const vw = window.innerWidth;
        const vh = window.innerHeight;

        let nextLeft = startRect.left;
        let nextTop = startRect.top;
        let nextWidth = startRect.width;
        let nextHeight = startRect.height;

        if (dir.includes('e')) {
          const maxW = vw - VIEWPORT_MARGIN - startRect.left;
          nextWidth = Math.min(maxW, Math.max(MIN_WIDTH, startRect.width + dx));
        }
        if (dir.includes('s')) {
          const maxH = vh - VIEWPORT_MARGIN - startRect.top;
          nextHeight = Math.min(maxH, Math.max(MIN_HEIGHT, startRect.height + dy));
        }
        if (dir.includes('w')) {
          const maxLeft = rightEdge - MIN_WIDTH;
          nextLeft = Math.min(maxLeft, Math.max(VIEWPORT_MARGIN, startRect.left + dx));
          nextWidth = rightEdge - nextLeft;
        }
        if (dir.includes('n')) {
          const maxTop = bottomEdge - MIN_HEIGHT;
          nextTop = Math.min(maxTop, Math.max(VIEWPORT_MARGIN, startRect.top + dy));
          nextHeight = bottomEdge - nextTop;
        }

        setRect({
          left: nextLeft,
          top: nextTop,
          width: nextWidth,
          height: nextHeight,
        });
      };

      const handleUp = () => {
        window.removeEventListener('pointermove', handleMove);
        window.removeEventListener('pointerup', handleUp);
        document.body.style.userSelect = '';
      };

      document.body.style.userSelect = 'none';
      window.addEventListener('pointermove', handleMove);
      window.addEventListener('pointerup', handleUp);
    },
    [],
  );

  const handleStopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const sendMessage = async (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed || isStreaming) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
    };
    const assistantId = `m-${Date.now() + 1}`;
    const assistantPlaceholder: ChatMessage = {
      id: assistantId,
      role: 'model',
      text: '',
    };

    const historyForApi = [
      ...messages.filter((m) => !m.isError && m.text.trim().length > 0),
      userMsg,
    ].map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg, assistantPlaceholder]);
    setInput('');
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: historyForApi,
          includeContext,
          activeSection,
        }),
        signal: controller.signal,
      });

      if (!res.ok) {
        let errorMsg = `AIとの通信に失敗しました（HTTP ${res.status}）`;
        try {
          const body = await res.json();
          if (body && typeof body.error === 'string') {
            errorMsg = body.error;
          }
        } catch {
          // keep fallback error message
        }
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, text: errorMsg, isError: true } : m,
          ),
        );
        return;
      }

      const reader = res.body?.getReader();
      if (!reader) {
        throw new Error('レスポンスストリームを読み取れませんでした。');
      }

      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const eventBlock of events) {
          const line = eventBlock
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;

          try {
            const payload = JSON.parse(line.slice(6)) as {
              type?: string;
              text?: string;
              error?: string;
            };
            if (payload.type === 'chunk' && typeof payload.text === 'string') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId ? { ...m, text: m.text + payload.text } : m,
                ),
              );
            } else if (payload.type === 'error') {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        text: payload.error || '回答の生成中にエラーが発生しました。',
                        isError: true,
                      }
                    : m,
                ),
              );
            }
          } catch {
            // ignore partial/malformed SSE lines
          }
        }
      }
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId && !m.text
              ? { ...m, text: '生成を中断しました。' }
              : m,
          ),
        );
      } else {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  text:
                    err instanceof Error
                      ? err.message
                      : 'AIとの通信中にエラーが発生しました。',
                  isError: true,
                }
              : m,
          ),
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  if (!isOpen) {
    return (
      <button
        type="button"
        onClick={() => setIsOpen(true)}
        className="no-print fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 whitespace-nowrap rounded-lg bg-blue-700 px-4 py-3 text-sm font-medium text-white shadow-lg transition-colors hover:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2"
      >
        <MessageSquare className="h-4 w-4 shrink-0" />
        AIに相談
      </button>
    );
  }

  const starterPrompts = SECTION_PROMPTS[activeSection] ?? SECTION_PROMPTS.resume;

  return (
    <section
      aria-label="AIキャリア相談チャット"
      style={{
        left: `${rect.left}px`,
        top: `${rect.top}px`,
        width: `${rect.width}px`,
        height: `${rect.height}px`,
      }}
      className="no-print fixed z-50 flex flex-col rounded-lg border border-slate-300 bg-white shadow-2xl"
    >
      {/* 8-direction resize handles */}
      <div
        onPointerDown={handleStartResize('n')}
        className="absolute -top-1 left-2 right-2 h-2 cursor-ns-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('s')}
        className="absolute -bottom-1 left-2 right-2 h-2 cursor-ns-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('w')}
        className="absolute -left-1 top-2 bottom-2 w-2 cursor-ew-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('e')}
        className="absolute -right-1 top-2 bottom-2 w-2 cursor-ew-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('nw')}
        title="ドラッグしてサイズ変更"
        className="absolute -left-1 -top-1 z-20 h-3.5 w-3.5 cursor-nwse-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('ne')}
        className="absolute -right-1 -top-1 z-20 h-3.5 w-3.5 cursor-nesw-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('sw')}
        className="absolute -bottom-1 -left-1 z-20 h-3.5 w-3.5 cursor-nesw-resize"
        aria-hidden="true"
      />
      <div
        onPointerDown={handleStartResize('se')}
        title="ドラッグしてサイズ変更"
        className="absolute -bottom-1 -right-1 z-20 h-3.5 w-3.5 cursor-nwse-resize"
        aria-hidden="true"
      />

      {/* Draggable Header */}
      <div
        onPointerDown={handleStartDrag}
        onDoubleClick={() => setRect(getDefaultRect())}
        title="ドラッグして移動・ダブルクリックで初期位置に戻す"
        className="flex cursor-grab items-center justify-between gap-2 rounded-t-lg border-b border-slate-200 bg-slate-50 px-3.5 py-2.5 active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="h-4 w-4 shrink-0 text-slate-400" />
          <span className="truncate text-sm font-semibold text-slate-900">AIキャリア相談</span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setRect(getDefaultRect())}
            title="位置とサイズを初期化"
            aria-label="位置とサイズを初期化"
            className="rounded p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              handleStopStreaming();
              setMessages([]);
            }}
            disabled={messages.length === 0}
            title="会話履歴をクリア"
            aria-label="会話履歴をクリア"
            className="rounded p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 disabled:opacity-35"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setIsOpen(false)}
            title="閉じる"
            aria-label="チャットを閉じる"
            className="rounded p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Context Option Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-3.5 py-2 text-xs text-slate-600">
        <label className="inline-flex cursor-pointer items-center gap-2 select-none">
          <input
            type="checkbox"
            checked={includeContext}
            onChange={(e) => setIncludeContext(e.target.checked)}
            className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
          />
          <span>現在の棚卸しデータを参照する</span>
        </label>
        <span className="font-mono text-[11px] tabular-nums text-slate-400">
          {Math.round(rect.width)}×{Math.round(rect.height)}
        </span>
      </div>

      {/* Messages Area */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-white">
        {messages.length === 0 ? (
          <div className="space-y-4">
            <div className="text-xs leading-relaxed text-slate-600">
              履歴書や職務経歴書の文章添削、定量的な成果の書き出し、スキルや資格の方向性などを相談できます。ヘッダーのドラッグで移動、四辺・四隅のドラッグでサイズ変更が可能です。
            </div>
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-slate-400">よくある相談例</div>
              {starterPrompts.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void sendMessage(prompt)}
                  className="block w-full rounded-md border border-slate-200 bg-slate-50/70 px-3 py-2 text-left text-xs leading-relaxed text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50/50 hover:text-slate-900"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
            >
              <div
                className={`max-w-[90%] rounded-lg px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                  msg.role === 'user'
                    ? 'bg-blue-700 text-white'
                    : msg.isError
                      ? 'border border-red-200 bg-red-50 text-red-800'
                      : 'border border-slate-200 bg-slate-50 text-slate-900'
                }`}
              >
                {msg.text || (isStreaming ? '回答を生成しています...' : '')}
              </div>

              {msg.role === 'model' && !msg.isError && msg.text && !isStreaming && (
                <button
                  type="button"
                  onClick={() => void handleCopy(msg.id, msg.text)}
                  className="mt-1 inline-flex items-center gap-1 px-1 text-[11px] text-slate-400 hover:text-slate-700"
                >
                  {copiedId === msg.id ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" />
                      <span className="text-emerald-700">コピーしました</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>コピー</span>
                    </>
                  )}
                </button>
              )}
            </div>
          ))
        )}
      </div>

      {/* Input Footer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendMessage(input);
        }}
        className="relative border-t border-slate-200 bg-slate-50/60 p-3 rounded-b-lg"
      >
        <div className="flex items-end gap-2">
          <textarea
            ref={textareaRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="相談内容を入力（Enterで送信・Shift+Enterで改行）"
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
          {isStreaming ? (
            <button
              type="button"
              onClick={handleStopStreaming}
              aria-label="生成を停止"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Square className="h-3.5 w-3.5" />
              停止
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              aria-label="送信"
              className="inline-flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md bg-blue-700 px-3.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
              送信
            </button>
          )}
        </div>

        {/* Subtle visual corner grip at bottom-right */}
        <svg
          width="10"
          height="10"
          viewBox="0 0 10 10"
          aria-hidden="true"
          className="pointer-events-none absolute bottom-1 right-1 text-slate-300"
        >
          <path
            d="M9 1L1 9M9 5L5 9"
            stroke="currentColor"
            strokeWidth="1.25"
            strokeLinecap="round"
          />
        </svg>
      </form>
    </section>
  );
}
