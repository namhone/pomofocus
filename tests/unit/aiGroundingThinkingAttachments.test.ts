import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  buildCandidateModels,
  buildThinkingConfig,
  extractGroundingSources,
  normalizeThinkingMode,
  resetCompanionRateLimitForTests,
} from '../../api/ai/companion';
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  classifyAttachmentKind,
  extractDocxTextFromBuffer,
  extractTextFromDocxXml,
  inferAttachmentMime,
  truncateExtractedText,
} from '../../src/utils/aiAttachmentUtils';
import { useAiStore } from '../../src/stores/useAiStore';

function createMockRes() {
  const res: any = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as any,
    chunks: [] as string[],
    setHeader(name: string, value: string) {
      this.headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: any) {
      this.body = payload;
      return this;
    },
    write(chunk: string) {
      this.chunks.push(chunk);
      return true;
    },
    end() {
      return this;
    },
  };
  return res;
}

/**
 * Builds a minimal valid stored-method (compression=0) ZIP ArrayBuffer
 * containing a single entry at `entryName` with UTF-8 content `content`.
 */
function buildStoredZipBuffer(entryName: string, content: string, includeEocd = true): ArrayBuffer {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode(entryName);
  const dataBytes = encoder.encode(content);

  const localHeaderLen = 30 + nameBytes.length;
  const cdHeaderLen = includeEocd ? 46 + nameBytes.length : 0;
  const eocdLen = includeEocd ? 22 : 0;
  const totalLen = localHeaderLen + dataBytes.length + cdHeaderLen + eocdLen;

  const buffer = new ArrayBuffer(totalLen);
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  // Local file header
  view.setUint32(0, 0x04034b50, true);
  view.setUint16(4, 20, true); // version needed
  view.setUint16(6, 0, true); // flags
  view.setUint16(8, 0, true); // method = stored (0)
  view.setUint32(18, dataBytes.length, true); // compressed size
  view.setUint32(22, dataBytes.length, true); // uncompressed size
  view.setUint16(26, nameBytes.length, true);
  view.setUint16(28, 0, true); // extra len
  bytes.set(nameBytes, 30);
  bytes.set(dataBytes, localHeaderLen);

  if (includeEocd) {
    const cdStart = localHeaderLen + dataBytes.length;
    // Central directory header
    view.setUint32(cdStart, 0x02014b50, true);
    view.setUint16(cdStart + 4, 20, true);
    view.setUint16(cdStart + 6, 20, true);
    view.setUint16(cdStart + 10, 0, true); // method = stored
    view.setUint32(cdStart + 20, dataBytes.length, true);
    view.setUint32(cdStart + 24, dataBytes.length, true);
    view.setUint16(cdStart + 28, nameBytes.length, true);
    view.setUint16(cdStart + 30, 0, true);
    view.setUint16(cdStart + 32, 0, true);
    view.setUint32(cdStart + 42, 0, true); // local header offset
    bytes.set(nameBytes, cdStart + 46);

    const eocdStart = cdStart + cdHeaderLen;
    view.setUint32(eocdStart, 0x06054b50, true);
    view.setUint16(eocdStart + 8, 1, true);
    view.setUint16(eocdStart + 10, 1, true);
    view.setUint32(eocdStart + 12, cdHeaderLen, true);
    view.setUint32(eocdStart + 16, cdStart, true);
    view.setUint16(eocdStart + 20, 0, true);
  }

  return buffer;
}

describe('AI model chain, thinkingConfig, and grounding sources', () => {
  it('never includes retired gemini-1.5-flash and prioritizes gemini-2.5-pro for deep mode', () => {
    const fast = buildCandidateModels('fast');
    const balanced = buildCandidateModels('balanced');
    const deep = buildCandidateModels('deep');

    for (const chain of [fast, balanced, deep]) {
      expect(chain.some((m) => m.includes('1.5-flash'))).toBe(false);
    }
    expect(fast[0]).toBe('models/gemini-2.5-flash');
    expect(balanced[0]).toBe('models/gemini-2.5-flash');
    expect(deep[0]).toBe('models/gemini-2.5-pro');

    const tuned = buildCandidateModels('balanced', 'my-tutor-v1');
    expect(tuned[0]).toBe('tunedModels/my-tutor-v1');
  });

  it('normalizes thinking modes and builds appropriate thinkingConfig per model', () => {
    expect(normalizeThinkingMode('deep')).toBe('deep');
    expect(normalizeThinkingMode('fast')).toBe('fast');
    expect(normalizeThinkingMode('unknown')).toBe('balanced');

    expect(buildThinkingConfig('models/gemini-2.5-flash', 'fast')).toEqual({ thinkingBudget: 0 });
    expect(buildThinkingConfig('models/gemini-2.5-pro', 'fast')).toEqual({ thinkingBudget: 256 });
    expect(buildThinkingConfig('models/gemini-2.5-flash', 'balanced')).toEqual({
      thinkingBudget: 1024,
      includeThoughts: true,
    });
    expect(buildThinkingConfig('models/gemini-2.5-pro', 'deep')).toEqual({
      thinkingBudget: 4096,
      includeThoughts: true,
    });
    expect(buildThinkingConfig('models/gemini-2.0-flash', 'deep')).toBeUndefined();
  });

  it('extracts up to 6 unique http(s) grounding sources and ignores unsafe schemes', () => {
    const candidate = {
      groundingMetadata: {
        groundingChunks: [
          { web: { uri: 'https://www.wikipedia.org/wiki/Pomodoro', title: 'Wikipedia' } },
          { web: { uri: 'https://www.wikipedia.org/wiki/Pomodoro', title: 'Duplicate' } },
          { web: { uri: 'javascript:alert(1)', title: 'Bad Scheme' } },
          { web: { uri: 'http://example.com/a' } },
          { web: { uri: 'https://example.org/b', title: 'B' } },
          { web: { uri: 'https://example.org/c', title: 'C' } },
          { web: { uri: 'https://example.org/d', title: 'D' } },
          { web: { uri: 'https://example.org/e', title: 'E' } },
          { web: { uri: 'https://example.org/f', title: 'F' } },
        ],
      },
    };
    const sources = extractGroundingSources(candidate);
    expect(sources).toHaveLength(6);
    expect(sources[0]).toEqual({ title: 'Wikipedia', url: 'https://www.wikipedia.org/wiki/Pomodoro' });
    expect(sources[1]).toEqual({ title: 'example.com', url: 'http://example.com/a' });
    expect(sources.some((s) => s.url.startsWith('javascript:'))).toBe(false);
  });
});

describe('aiAttachmentUtils', () => {
  it('infers MIME types when browser reports empty or octet-stream', () => {
    expect(inferAttachmentMime('notes.md', '')).toBe('text/markdown');
    expect(inferAttachmentMime('data.csv', 'application/octet-stream')).toBe('text/csv');
    expect(inferAttachmentMime('bai-tap.docx', '')).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
    expect(inferAttachmentMime('app.ts', '')).toBe('text/plain');
    expect(inferAttachmentMime('scan.png', '')).toBe('image/png');
    expect(inferAttachmentMime('de-cuong.pdf', '')).toBe('application/pdf');
  });

  it('classifies supported attachment kinds and rejects legacy .doc / binaries', () => {
    expect(classifyAttachmentKind('photo.webp', '')).toBe('image');
    expect(classifyAttachmentKind('slides.pdf', '')).toBe('pdf');
    expect(classifyAttachmentKind('essay.docx', '')).toBe('docx');
    expect(classifyAttachmentKind('script.py', '')).toBe('text');
    expect(classifyAttachmentKind('old.doc', 'application/msword')).toBeNull();
    expect(classifyAttachmentKind('malware.exe', 'application/octet-stream')).toBeNull();
    expect(MAX_ATTACHMENTS_PER_MESSAGE).toBe(3);
  });

  it('truncates extracted text over limit with clear Vietnamese notice', () => {
    const shortRes = truncateExtractedText('  Xin chào\r\nPomodoro  ', 50);
    expect(shortRes.truncated).toBe(false);
    expect(shortRes.text).toBe('Xin chào\nPomodoro');

    const longRes = truncateExtractedText('A'.repeat(120), 50);
    expect(longRes.truncated).toBe(true);
    expect(longRes.originalLength).toBe(120);
    expect(longRes.text).toContain('Đã rút gọn phần còn lại');
  });

  it('extracts paragraphs, tables, tabs, and XML entities from DOCX XML', () => {
    const xml = `<w:document><w:body>
      <w:p><w:r><w:t>Tiêu đề &amp; &quot;Mục tiêu&quot;</w:t></w:r></w:p>
      <w:p><w:r><w:t>Dòng 1</w:t><w:br/><w:t>Dòng 2</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Cột A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cột B</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    </w:body></w:document>`;
    const extracted = extractTextFromDocxXml(xml);
    expect(extracted).toContain('Tiêu đề & "Mục tiêu"');
    expect(extracted).toContain('Dòng 1\nDòng 2');
    expect(extracted).toContain('Cột A');
    expect(extracted).toContain('Cột B');
  });

  it('extracts word/document.xml from stored-method ZIP with EOCD and local-header fallback', async () => {
    const sampleXml = '<w:document><w:body><w:p><w:r><w:t>Nội dung đề cương Vật lý 12</w:t></w:r></w:p></w:body></w:document>';
    const withEocd = buildStoredZipBuffer('word/document.xml', sampleXml, true);
    expect(await extractDocxTextFromBuffer(withEocd)).toBe('Nội dung đề cương Vật lý 12');

    const localOnly = buildStoredZipBuffer('word/document.xml', sampleXml, false);
    expect(await extractDocxTextFromBuffer(localOnly)).toBe('Nội dung đề cương Vật lý 12');

    const wrongEntry = buildStoredZipBuffer('other/file.txt', 'hello', true);
    await expect(extractDocxTextFromBuffer(wrongEntry)).rejects.toThrow(/\.docx/i);
  });
});

describe('api/ai/companion handler upgrades', () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetCompanionRateLimitForTests();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GEMINI_API_KEY;
    delete process.env.GEMINI_TUNED_MODEL_ID;
    delete process.env.VITE_GEMINI_TUNED_MODEL_ID;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('returns 503 with creditsDeducted=0 when GEMINI_API_KEY is missing', async () => {
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.1' },
      body: { prompt: 'Giải thích định luật Newton 2', currentCredits: 50, stream: false },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(503);
    expect(res.body.error).toBe('AI_NOT_CONFIGURED');
    expect(res.body.creditsDeducted).toBe(0);
  });

  it('returns 502 with creditsDeducted=0 instead of fake canned boilerplate when upstream fails', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('Upstream down', { status: 503 }));

    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.2' },
      body: { prompt: 'Phân tích nguyên nhân lạm phát cầu kéo', currentCredits: 50, stream: false },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(502);
    expect(res.body.error).toBe('AI_UPSTREAM_FAILED');
    expect(res.body.creditsDeducted).toBe(0);
    expect(String(res.body.message)).not.toContain('Mình đã tiếp nhận câu hỏi');
  });

  it('returns thoughts, grounding sources, modelUsed and sends API key only via header', async () => {
    process.env.GEMINI_API_KEY = 'header-only-secret';
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { text: 'Xét công thức F = m * a...', thought: true },
                  { text: 'Theo định luật II Newton, gia tốc tỉ lệ thuận với lực.' },
                ],
              },
              groundingMetadata: {
                groundingChunks: [
                  { web: { uri: 'https://openstax.org/books/physics', title: 'OpenStax Physics' } },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    globalThis.fetch = fetchMock;

    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.3' },
      body: {
        prompt: 'Phát biểu định luật II Newton và cho nguồn tham khảo',
        thinkingMode: 'deep',
        useGrounding: true,
        currentCredits: 50,
        stream: false,
      },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.modelUsed).toBe('gemini-2.5-pro');
    expect(res.body.thinkingMode).toBe('deep');
    expect(res.body.thoughts).toBe('Xét công thức F = m * a...');
    expect(res.body.grounded).toBe(true);
    expect(res.body.sources).toEqual([
      { title: 'OpenStax Physics', url: 'https://openstax.org/books/physics' },
    ]);

    const [calledUrl, calledOpts] = fetchMock.mock.calls[0];
    expect(String(calledUrl)).not.toContain('key=');
    expect(calledOpts.headers['x-goog-api-key']).toBe('header-only-secret');
    const sentPayload = JSON.parse(calledOpts.body);
    expect(sentPayload.tools).toEqual([{ google_search: {} }]);
    expect(sentPayload.generationConfig.thinkingConfig).toEqual({
      thinkingBudget: 4096,
      includeThoughts: true,
    });
  });

  it('retries stripping grounding/thinking on HTTP 400 and injects extractedText as attached_document', async () => {
    process.env.GEMINI_API_KEY = 'test-key';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('Bad request tool unsupported', { status: 400 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: { parts: [{ text: 'Tài liệu đề cập đến chương Quang học.' }] },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );
    globalThis.fetch = fetchMock;

    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.4' },
      body: {
        prompt: 'Tóm tắt tài liệu này',
        thinkingMode: 'balanced',
        useGrounding: true,
        currentCredits: 50,
        stream: false,
        attachments: [
          {
            fileName: 'de-cuong.docx',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            extractedText: 'Chương 1: Quang học sóng và giao thoa Young.',
          },
        ],
      },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const firstPayload = JSON.parse(fetchMock.mock.calls[0][1].body);
    const secondPayload = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(firstPayload.tools).toEqual([{ google_search: {} }]);
    expect(secondPayload.tools).toBeUndefined();
    const userParts = secondPayload.contents[0].parts;
    expect(userParts.some((p: any) => typeof p.text === 'string' && p.text.includes('<attached_document name="de-cuong.docx">'))).toBe(true);
  });

  it('rejects more than 3 attachments with HTTP 400 TOO_MANY_ATTACHMENTS', async () => {
    const req = {
      method: 'POST',
      headers: { 'x-forwarded-for': '10.0.0.5' },
      body: {
        prompt: 'Xem giúp',
        currentCredits: 50,
        attachments: [
          { fileName: '1.txt', mimeType: 'text/plain', extractedText: 'a' },
          { fileName: '2.txt', mimeType: 'text/plain', extractedText: 'b' },
          { fileName: '3.txt', mimeType: 'text/plain', extractedText: 'c' },
          { fileName: '4.txt', mimeType: 'text/plain', extractedText: 'd' },
        ],
      },
    };
    const res = createMockRes();
    await handler(req, res);

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toBe('TOO_MANY_ATTACHMENTS');
  });
});

describe('useAiStore offline/error/abort/retry state machine', () => {
  const originalFetch = globalThis.fetch;
  const originalOnLine = Object.getOwnPropertyDescriptor(navigator, 'onLine');

  beforeEach(() => {
    useAiStore.setState({
      aiCreditsBalance: 50,
      freeCredits: 50,
      purchasedCredits: 0,
      aiPlan: 'free',
      error: null,
      isLoading: false,
      isStreaming: false,
      statusPhase: 'idle',
      activeAbortController: null,
      messages: [
        {
          id: 'welcome-1',
          role: 'assistant',
          content: 'Chào bạn. Tôi có thể giúp gì cho buổi học hôm nay?',
          timestamp: Date.now(),
        },
      ],
      sessions: [],
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalOnLine) {
      Object.defineProperty(navigator, 'onLine', originalOnLine);
    }
    vi.restoreAllMocks();
  });

  it('returns an honest offline error card with 0 credit deduction instead of fake summarize/quiz slop', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false });

    await useAiStore.getState().sendMessage('Tóm tắt chương Nhiệt động lực học', 'summarize');

    const state = useAiStore.getState();
    const last = state.messages[state.messages.length - 1];
    expect(last.errorKind).toBe('offline');
    expect(last.creditsUsed).toBe(0);
    expect(last.retryPayload?.prompt).toBe('Tóm tắt chương Nhiệt động lực học');
    expect(last.content).not.toContain('\\Delta S');
    expect(state.aiCreditsBalance).toBe(50);
    expect(state.error).toBeNull();
  });

  it('handles SSE finishReason=ERROR mid-stream without charging credits and allows clean retry without duplicating user bubble', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });

    const errorStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ text: 'Kết nối dịch vụ Gemini đang gián đoạn.', finishReason: 'ERROR', creditsDeducted: 0 })}\n\ndata: [DONE]\n\n`
          )
        );
        controller.close();
      },
    });
    const okStream = new ReadableStream({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            `data: ${JSON.stringify({ text: 'Câu trả lời đã khôi phục thành công.', modelUsed: 'gemini-2.5-flash' })}\n\ndata: [DONE]\n\n`
          )
        );
        controller.close();
      },
    });

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(errorStream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      )
      .mockResolvedValueOnce(
        new Response(okStream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } })
      );

    await useAiStore.getState().sendMessage('Giải thích hiệu ứng Doppler', 'chat');

    let state = useAiStore.getState();
    const failedMsg = state.messages[state.messages.length - 1];
    expect(failedMsg.errorKind).toBe('server');
    expect(failedMsg.creditsUsed).toBe(0);
    expect(state.aiCreditsBalance).toBe(50);

    await useAiStore.getState().retryMessage(failedMsg.id);
    state = useAiStore.getState();
    const userMsgs = state.messages.filter((m) => m.role === 'user');
    const lastAfterRetry = state.messages[state.messages.length - 1];
    expect(userMsgs).toHaveLength(1);
    expect(lastAfterRetry.errorKind).toBeUndefined();
    expect(lastAfterRetry.content).toContain('khôi phục thành công');
    expect(state.aiCreditsBalance).toBe(49);
  });

  it('distinguishes manual Stop abort from timeout and never labels it as timeout', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => true });

    globalThis.fetch = vi.fn((_url, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const sendPromise = useAiStore.getState().sendMessage('Phân tích đề dài', 'chat');
    // Wait a tick for fetch to start and register AbortController
    await new Promise((r) => setTimeout(r, 15));
    useAiStore.getState().abortActiveStream();
    await sendPromise;

    const last = useAiStore.getState().messages[useAiStore.getState().messages.length - 1];
    expect(last.isStopped).toBe(true);
    expect(last.errorKind).toBeUndefined();
    expect(last.statusNote).toContain('Đã dừng');
    expect(last.creditsUsed).toBe(0);
    expect(useAiStore.getState().aiCreditsBalance).toBe(50);
  });
});
