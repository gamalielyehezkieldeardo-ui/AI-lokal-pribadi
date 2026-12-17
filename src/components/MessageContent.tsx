import { Brain, Check, ChevronDown, ChevronRight, Copy, Loader2 } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';

interface MessageContentProps {
  content: string;
  isStreaming?: boolean;
  copyLabel?: string;
  copiedLabel?: string;
  codeFallbackLabel?: string;
}

function renderInlineFormatting(text: string): React.ReactNode[] {
  // Split by **bold** and `inline code`
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-slate-950 dark:text-white">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-slate-200/80 px-1.5 py-0.5 font-mono text-[0.85em] text-slate-900 dark:bg-slate-800 dark:text-slate-100"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

const CodeBlock: React.FC<{
  code: string;
  lang?: string;
  copyLabel: string;
  copiedLabel: string;
  codeFallbackLabel: string;
}> = ({ code, lang, copyLabel, copiedLabel, codeFallbackLabel }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-200 bg-slate-900 text-slate-100 dark:border-slate-700">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5 text-xs text-slate-400">
        <span className="font-mono">{lang || codeFallbackLabel}</span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          <span>{copied ? copiedLabel : copyLabel}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-3 font-mono text-xs leading-relaxed">
        <code>{code}</code>
      </pre>
    </div>
  );
};

interface ThinkingSectionProps {
  thinkingContent: string;
  isThinkingPhase: boolean;
  thinkingInProgressLabel: string;
  thinkingDoneLabel: string;
  thinkingStreamHint: string;
  showLabel: string;
  hideLabel: string;
}

export const ThinkingSection: React.FC<ThinkingSectionProps> = ({
  thinkingContent,
  isThinkingPhase,
  thinkingInProgressLabel,
  thinkingDoneLabel,
  thinkingStreamHint,
  showLabel,
  hideLabel,
}) => {
  const [expanded, setExpanded] = useState(isThinkingPhase);
  const userToggledRef = useRef(false);
  const prevThinkingRef = useRef(isThinkingPhase);

  useEffect(() => {
    const wasThinking = prevThinkingRef.current;
    prevThinkingRef.current = isThinkingPhase;

    if (!userToggledRef.current) {
      if (isThinkingPhase) {
        setExpanded(true);
      } else if (wasThinking && !isThinkingPhase) {
        // Auto-collapse once </think> finishes so the final answer stays clean and readable
        setExpanded(false);
      }
    }
  }, [isThinkingPhase]);

  const handleToggle = () => {
    userToggledRef.current = true;
    setExpanded((prev) => !prev);
  };

  return (
    <div className="mb-2.5 overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/80 dark:border-slate-700/80 dark:bg-[#0D1117]/70">
      <button
        type="button"
        onClick={handleToggle}
        aria-expanded={expanded}
        aria-label={expanded ? hideLabel : showLabel}
        className="flex w-full min-h-[38px] items-center justify-between gap-2 px-3 py-2 text-left text-xs font-medium text-slate-700 transition-colors hover:text-slate-950 dark:text-slate-300 dark:hover:text-white"
      >
        <span className="inline-flex min-w-0 items-center gap-1.5">
          {isThinkingPhase ? (
            <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#2B4ACB] dark:text-[#5C7CFA]" />
          ) : (
            <Brain className="h-3.5 w-3.5 shrink-0 text-[#2B4ACB] dark:text-[#5C7CFA]" />
          )}
          <span className="truncate">
            {isThinkingPhase ? thinkingInProgressLabel : thinkingDoneLabel}
          </span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-[11px] text-slate-400 dark:text-slate-500">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" />
          )}
        </span>
      </button>

      {expanded && (
        <div className="max-h-64 overflow-y-auto border-t border-slate-200/80 px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap break-words text-slate-600 dark:border-slate-800 dark:text-slate-400">
          {thinkingContent ? (
            <>
              {thinkingContent}
              {isThinkingPhase && (
                <span
                  aria-hidden="true"
                  className="ml-0.5 inline-block h-3.5 w-1.5 translate-y-0.5 animate-pulse rounded-xs bg-[#2B4ACB] dark:bg-[#5C7CFA]"
                />
              )}
            </>
          ) : (
            <span className="italic text-slate-400 dark:text-slate-500">
              {thinkingStreamHint}
            </span>
          )}
        </div>
      )}
    </div>
  );
};

export const MessageContent: React.FC<MessageContentProps> = ({
  content,
  isStreaming = false,
  copyLabel = 'Copy',
  copiedLabel = 'Copied',
  codeFallbackLabel = 'code',
}) => {
  const blocks = content.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2 text-[15px] leading-relaxed break-words">
      {blocks.map((block, blockIdx) => {
        const isLastBlock = blockIdx === blocks.length - 1;

        if (block.startsWith('```') && block.endsWith('```')) {
          const inner = block.slice(3, -3);
          const firstNewline = inner.indexOf('\n');
          const lang = firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : '';
          const code = firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner;
          return (
            <CodeBlock
              key={blockIdx}
              code={code.trimEnd()}
              lang={lang}
              copyLabel={copyLabel}
              copiedLabel={copiedLabel}
              codeFallbackLabel={codeFallbackLabel}
            />
          );
        }

        const lines = block.split('\n');
        return (
          <div key={blockIdx} className="space-y-1.5">
            {lines.map((line, lineIdx) => {
              const isLastLine = isLastBlock && lineIdx === lines.length - 1;
              const trimmed = line.trim();
              if (!trimmed) {
                return <div key={lineIdx} className="h-1" />;
              }
              const cursorNode =
                isStreaming && isLastLine ? (
                  <span
                    aria-hidden="true"
                    className="ml-1 inline-block h-4 w-1.5 translate-y-0.5 animate-pulse rounded-xs bg-[#2B4ACB] dark:bg-[#5C7CFA]"
                  />
                ) : null;

              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={lineIdx} className="flex gap-2 pl-1">
                    <span className="select-none text-slate-400 dark:text-slate-500">•</span>
                    <span className="flex-1">
                      {renderInlineFormatting(trimmed.replace(/^[-*]\s+/, ''))}
                      {cursorNode}
                    </span>
                  </div>
                );
              }
              const orderedMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
              if (orderedMatch) {
                return (
                  <div key={lineIdx} className="flex gap-2 pl-1">
                    <span className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400 pt-1">
                      {orderedMatch[1]}
                    </span>
                    <span className="flex-1">
                      {renderInlineFormatting(orderedMatch[2])}
                      {cursorNode}
                    </span>
                  </div>
                );
              }
              return (
                <p key={lineIdx}>
                  {renderInlineFormatting(line)}
                  {cursorNode}
                </p>
              );
            })}
          </div>
        );
      })}
    </div>
  );
};
