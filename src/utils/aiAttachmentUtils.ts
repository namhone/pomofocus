export type AttachmentKind = 'image' | 'pdf' | 'docx' | 'text';

export interface ProcessedTextResult {
  kind: 'docx' | 'text';
  text: string;
  truncated: boolean;
  originalLength: number;
}

export const MAX_EXTRACTED_TEXT_CHARS = 30_000;
export const MAX_ATTACHMENTS_PER_MESSAGE = 3;

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml',
  'html', 'htm', 'css', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
  'py', 'java', 'c', 'cpp', 'h', 'cs', 'go', 'rs', 'sql', 'sh', 'log',
]);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

export function getFileExtension(fileName: string): string {
  const clean = (fileName || '').split('?')[0].split('#')[0];
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx + 1).toLowerCase() : '';
}

export function inferAttachmentMime(fileName: string, rawMime = ''): string {
  const mime = rawMime.trim().toLowerCase();
  const ext = getFileExtension(fileName);

  if (mime && mime !== 'application/octet-stream') {
    return mime;
  }
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'gif') return 'image/gif';
  if (ext === 'pdf') return 'application/pdf';
  if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  if (ext === 'md' || ext === 'markdown') return 'text/markdown';
  if (ext === 'csv') return 'text/csv';
  if (ext === 'json') return 'application/json';
  if (ext === 'html' || ext === 'htm') return 'text/html';
  if (ext === 'xml') return 'text/xml';
  if (TEXT_EXTENSIONS.has(ext)) return 'text/plain';
  return mime || 'application/octet-stream';
}

export function classifyAttachmentKind(fileName: string, rawMime = ''): AttachmentKind | null {
  const mime = inferAttachmentMime(fileName, rawMime);
  const ext = getFileExtension(fileName);

  if (mime.startsWith('image/') || IMAGE_EXTENSIONS.has(ext)) return 'image';
  if (mime === 'application/pdf' || ext === 'pdf') return 'pdf';
  if (
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    ext === 'docx'
  ) {
    return 'docx';
  }
  if (mime.startsWith('text/') || mime === 'application/json' || TEXT_EXTENSIONS.has(ext)) {
    return 'text';
  }
  return null;
}

export function truncateExtractedText(raw: string, maxChars = MAX_EXTRACTED_TEXT_CHARS): {
  text: string;
  truncated: boolean;
  originalLength: number;
} {
  const normalized = raw.replace(/\r\n/g, '\n').replace(/\u0000/g, '').trim();
  const originalLength = normalized.length;
  if (originalLength <= maxChars) {
    return { text: normalized, truncated: false, originalLength };
  }
  return {
    text: `${normalized.slice(0, maxChars)}\n\n[... Đã rút gọn phần còn lại (${(originalLength - maxChars).toLocaleString('vi-VN')} ký tự) để tối ưu phân tích ...]`,
    truncated: true,
    originalLength,
  };
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

export function extractTextFromDocxXml(xml: string): string {
  const withBreaks = xml
    .replace(/<w:tab\b[^>]*\/?>/gi, '\t')
    .replace(/<w:br\b[^>]*\/?>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<\/w:tc>/gi, ' | ');
  const stripped = withBreaks.replace(/<[^>]+>/g, '');
  return decodeXmlEntities(stripped)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function inflateRawBytes(data: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Trình duyệt hiện tại chưa hỗ trợ giải nén .docx trực tiếp. Vui lòng lưu sang .pdf hoặc .txt rồi gửi lại.');
  }
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

/**
 * Pure-TS zero-dependency .docx text extractor.
 * Scans ZIP local headers for `word/document.xml` (supports stored=0 & deflate-raw=8).
 */
export async function extractDocxTextFromBuffer(arrayBuffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(arrayBuffer);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');

  let offset = 0;
  let foundXml: string | null = null;

  // Prefer End of Central Directory (more reliable when data descriptors are used)
  let eocdOffset = -1;
  for (let i = Math.max(0, bytes.length - 65_557); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  const readEntry = async (
    localHeaderOffset: number,
    method: number,
    compressedSize: number,
    name: string
  ): Promise<string | null> => {
    if (localHeaderOffset + 30 > bytes.length) return null;
    if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) return null;
    const fnLen = view.getUint16(localHeaderOffset + 26, true);
    const exLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + fnLen + exLen;
    const dataEnd = dataStart + compressedSize;
    if (name !== 'word/document.xml' || dataEnd > bytes.length) return null;
    const slice = bytes.subarray(dataStart, dataEnd);
    const rawXmlBytes = method === 0 ? slice : method === 8 ? await inflateRawBytes(slice) : null;
    if (!rawXmlBytes) return null;
    return decoder.decode(rawXmlBytes);
  };

  if (eocdOffset >= 0) {
    const cdSize = view.getUint32(eocdOffset + 12, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    let cdPos = cdOffset;
    const cdEnd = Math.min(bytes.length, cdOffset + cdSize);
    while (cdPos + 46 <= cdEnd && view.getUint32(cdPos, true) === 0x02014b50) {
      const method = view.getUint16(cdPos + 10, true);
      const compSize = view.getUint32(cdPos + 20, true);
      const nameLen = view.getUint16(cdPos + 28, true);
      const extraLen = view.getUint16(cdPos + 30, true);
      const commentLen = view.getUint16(cdPos + 32, true);
      const localOffset = view.getUint32(cdPos + 42, true);
      const name = decoder.decode(bytes.subarray(cdPos + 46, cdPos + 46 + nameLen));
      if (name === 'word/document.xml') {
        foundXml = await readEntry(localOffset, method, compSize, name);
        break;
      }
      cdPos += 46 + nameLen + extraLen + commentLen;
    }
  } else {
    while (offset + 30 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
      const method = view.getUint16(offset + 8, true);
      const compSize = view.getUint32(offset + 18, true);
      const nameLen = view.getUint16(offset + 26, true);
      const extraLen = view.getUint16(offset + 28, true);
      const name = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
      if (name === 'word/document.xml' && compSize > 0) {
        foundXml = await readEntry(offset, method, compSize, name);
        break;
      }
      offset += 30 + nameLen + extraLen + compSize;
    }
  }

  if (!foundXml) {
    throw new Error('Không đọc được nội dung file .docx (có thể file bị lỗi hoặc đặt mật khẩu).');
  }

  const text = extractTextFromDocxXml(foundXml);
  if (!text) {
    throw new Error('File .docx không có văn bản để phân tích.');
  }
  return text;
}
