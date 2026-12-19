import { sha256 } from "./protection";

export const MAX_FILE = 16 * 1024 * 1024;
export const CHUNK = 16 * 1024;
export const TEXT_LIMIT = 8 * 1024 * 1024;
export const TEXT_ACCEPT = [".json", ".geojson", ".txt", ".md", ".ics"];
export const ACCEPT = [
  ".json",
  ".geojson",
  ".txt",
  ".csv",
  ".md",
  ".ics",
  ".gpx",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".heic",
];
export type FileMeta = { name: string; size: number; digest: string };
export type FileOffer = { meta: FileMeta; bytes: ArrayBuffer };

export class TransferError extends Error {}
export function sizeLabel(n: number) {
  if (n < 1024) return n + " B";
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + " KiB";
  return (n / 1024 / 1024).toFixed(2) + " MiB";
}
export function validateFile(name: string, size: number) {
  if (!Number.isInteger(size) || size < 1 || size > MAX_FILE)
    throw new TransferError("请选择非空文件，单个文件最大 16 MiB。");
  if (
    typeof name !== "string" ||
    name !== name.trim() ||
    name.startsWith(".") ||
    /[<>:"/\\|?*\p{Cc}\p{Cf}\p{Cs}]/u.test(name) ||
    new TextEncoder().encode(name).length > 200 ||
    /^(?:con|aux|prn|nul|com\d|lpt\d)(?:\s*\.|$)/i.test(name)
  )
    throw new TransferError("文件名过长或含有不适用的字符，请重命名后重试。");
  if (!ACCEPT.some((ext) => name.toLowerCase().endsWith(ext)))
    throw new TransferError(
      "暂不支持此文件格式。可发送 JSON、常见文本、日历、PDF 和图片。",
    );
}

export function checkTextFile(meta: { name: string; size: number }) {
  if (
    meta.size > TEXT_LIMIT ||
    !TEXT_ACCEPT.some((ext) => meta.name.toLowerCase().endsWith(ext))
  )
    throw new TransferError(
      "Android 工作台接收时，仅支持 8 MiB 以内的 UTF-8 文本。请用系统浏览器收取其他文件。",
    );
}
export function decodeTextFile(bytes: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    throw new TransferError(
      "文件不是有效的 UTF-8 文本，请改用系统浏览器传输。",
    );
  }
}

export async function prepareFile(
  file: File,
  textOnly = false,
): Promise<FileOffer> {
  validateFile(file.name, file.size);
  if (textOnly) checkTextFile(file);
  const bytes = await file.arrayBuffer();
  if (bytes.byteLength !== file.size)
    throw new TransferError("读取的文件大小发生变化，请重新选择。");
  if (textOnly) decodeTextFile(bytes);
  return {
    meta: { name: file.name, size: file.size, digest: await sha256(bytes) },
    bytes,
  };
}

export function readMeta(input: unknown): FileMeta {
  if (input === null || typeof input !== "object")
    throw new TransferError("无法识别文件信息。");
  const { name, size, digest } = input as FileMeta;
  validateFile(name, size);
  if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest))
    throw new TransferError("缺少文件校验值。");
  return { name, size, digest };
}

export class Receiver {
  private readonly data: Uint8Array<ArrayBuffer>;
  private written = 0;
  constructor(private readonly meta: FileMeta) {
    readMeta(meta);
    this.data = new Uint8Array(meta.size);
  }
  append(chunk: ArrayBuffer) {
    const left = this.data.length - this.written;
    if (
      !(chunk instanceof ArrayBuffer) ||
      left <= 0 ||
      chunk.byteLength !== Math.min(CHUNK, left)
    )
      throw new TransferError("文件分块大小异常，已丢弃本次传输。");
    this.data.set(new Uint8Array(chunk), this.written);
    this.written += chunk.byteLength;
    return this.written;
  }
  async finish(textOnly = false) {
    if (
      this.written !== this.data.length ||
      (await sha256(this.data.buffer)) !== this.meta.digest
    )
      throw new TransferError("文件不完整或校验失败，已丢弃本次传输。");
    if (textOnly) decodeTextFile(this.data.buffer);
    return new Blob([this.data], { type: "application/octet-stream" });
  }
}
