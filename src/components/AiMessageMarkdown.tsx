import React, { useState } from 'react';
import { Copy, Check } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import { copyToClipboard } from '../utils/clipboard';

/**
 * Code block with uppercase language badge and isolated clipboard copy button.
 */
export const AiCodeBlock: React.FC<{ language?: string; codeString: string }> = ({
  language,
  codeString
}) => {
  const [copied, setCopied] = useState(false);

  const handleCopyCode = async (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const ok = await copyToClipboard(codeString);
      if (ok) {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch (err) {
      console.warn('Lỗi chép code:', err);
    }
  };

  return (
    <div className="relative my-3 rounded-xl overflow-hidden border border-white/[0.08] bg-black/40">
      <div className="flex items-center justify-between px-3 py-1.5 bg-white/[0.03] border-b border-white/[0.06] text-[10.5px] text-zinc-400 font-mono">
        <span className="normal-case text-[10.5px] font-medium text-zinc-300 tracking-wide">
          {language || 'code'}
        </span>
        <button
          type="button"
          data-testid="ai-copy-code-btn"
          onClick={handleCopyCode}
          className="flex items-center gap-1 px-2 py-0.5 rounded-md hover:bg-white/[0.08] text-zinc-400 hover:text-zinc-100 text-[10.5px] transition cursor-pointer select-none"
          title="Sao chép đoạn mã này"
        >
          {copied ? (
            <>
              <Check size={11} className="text-zinc-200" />
              <span className="text-zinc-200 font-sans">Đã chép</span>
            </>
          ) : (
            <>
              <Copy size={11} />
              <span className="font-sans">Sao chép code</span>
            </>
          )}
        </button>
      </div>
      <pre className="p-3 overflow-x-auto text-[12px] font-mono text-zinc-200 leading-relaxed scrollbar-thin">
        <code>{codeString}</code>
      </pre>
    </div>
  );
};

/**
 * Markdown + KaTeX renderer shared by desktop and mobile AI Companion views.
 */
export const FormattedAiMessage: React.FC<{ content: string }> = ({ content }) => {
  return (
    <div className="prose prose-invert max-w-none text-[13px] leading-[1.65] select-text font-sans break-words">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[rehypeKatex]}
        components={{
          p: ({ children }) => <p className="mb-2.5 last:mb-0 leading-[1.65] text-zinc-200">{children}</p>,
          strong: ({ children }) => <strong className="font-semibold text-white">{children}</strong>,
          ul: ({ children }) => <ul className="list-disc pl-5 mb-2.5 space-y-1 text-zinc-200">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-5 mb-2.5 space-y-1 text-zinc-200">{children}</ol>,
          li: ({ children }) => <li className="leading-[1.6]">{children}</li>,
          h1: ({ children }) => <h3 className="text-[14px] font-semibold text-white mt-3.5 mb-1.5 tracking-tight">{children}</h3>,
          h2: ({ children }) => <h3 className="text-[13.5px] font-semibold text-white mt-3 mb-1.5 tracking-tight">{children}</h3>,
          h3: ({ children }) => <h3 className="text-[13px] font-semibold text-zinc-100 mt-3 mb-1 tracking-tight">{children}</h3>,
          h4: ({ children }) => <h4 className="text-[12.5px] font-semibold text-zinc-200 mt-2 mb-1">{children}</h4>,
          hr: () => <hr className="border-white/[0.08] my-3" />,
          a: ({ href, children, ...props }: any) => (
            <a
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              className="text-zinc-100 underline decoration-white/30 underline-offset-2 hover:decoration-white/80 font-medium break-all"
              {...props}
            >
              {children}
            </a>
          ),
          code: ({ className, children, ...props }: any) => {
            const isBlock = Boolean(className) || String(children).includes('\n');
            const match = /language-(\w+)/.exec(className || '');
            const lang = match ? match[1] : undefined;
            return isBlock ? (
              <AiCodeBlock language={lang} codeString={String(children).replace(/\n$/, '')} />
            ) : (
              <code className="bg-white/[0.07] px-1.5 py-0.5 rounded-md text-[11.5px] font-mono text-zinc-300" {...props}>
                {children}
              </code>
            );
          },
          span: ({ className, children, ...props }: any) => {
            if (className?.includes('katex-display')) {
              return (
                <div data-testid="ai-latex-block" className="my-2.5 px-3 py-2.5 rounded-xl bg-white/[0.03] overflow-x-auto text-center select-all">
                  <span className={className} {...props}>{children}</span>
                </div>
              );
            }
            if (className?.includes('katex')) {
              return (
                <span data-testid="ai-latex-inline" className={`${className} select-all`} {...props}>
                  {children}
                </span>
              );
            }
            return <span className={className} {...props}>{children}</span>;
          }
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export default FormattedAiMessage;
