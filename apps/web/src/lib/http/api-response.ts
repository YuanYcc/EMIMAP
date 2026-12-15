import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { ApiErrorCode, ApiFailure, ApiSuccess } from "@omnikit/shared";

/**
 * 统一构造服务端 JSON API 响应，附带 requestId、时间戳与处理耗时
 */

export function apiOk<T>(
  data: T,
  options?: { status?: number; startedAt?: number; headers?: HeadersInit }
): NextResponse<ApiSuccess<T>> {
  const durationMs = options?.startedAt
    ? Math.max(0, Date.now() - options.startedAt)
    : undefined;

  return NextResponse.json(
    {
      ok: true,
      data,
      meta: {
        requestId: randomUUID(),
        timestamp: new Date().toISOString(),
        ...(durationMs !== undefined ? { durationMs } : {}),
      },
    },
    {
      status: options?.status ?? 200,
      headers: privateHeaders(options?.headers),
    }
  );
}

export function apiError(
  code: ApiErrorCode,
  message: string,
  options?: {
    status?: number;
    details?: unknown;
    startedAt?: number;
    headers?: HeadersInit;
  }
): NextResponse<ApiFailure> {
  const durationMs = options?.startedAt
    ? Math.max(0, Date.now() - options.startedAt)
    : undefined;

  return NextResponse.json(
    {
      ok: false,
      error: {
        code,
        message,
        ...(options?.details !== undefined ? { details: options.details } : {}),
      },
      meta: {
        requestId: randomUUID(),
        timestamp: new Date().toISOString(),
        ...(durationMs !== undefined ? { durationMs } : {}),
      },
    },
    {
      status: options?.status ?? 400,
      headers: privateHeaders(options?.headers),
    }
  );
}

export function handleUnexpectedApiError(
  err: unknown,
  startedAt: number
): NextResponse<ApiFailure> {
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    return apiError(
      "VALIDATION_ERROR",
      firstIssue?.message || "请求参数校验未通过",
      {
        status: 400,
        details: err.flatten(),
        startedAt,
      }
    );
  }

  if (err instanceof RequestBodyError) {
    return apiError("VALIDATION_ERROR", err.message, { status: err.status, startedAt });
  }
  // SQL 参数、上游响应、URL 和密钥均可能出现在异常对象中。
  const response = apiError("INTERNAL_ERROR", "服务暂时不可用，请稍后重试", {
    status: 503, startedAt,
  });
  console.error("[EMIMAP] 请求处理失败", err instanceof Error ? err.name : "UnknownError");
  return response;
}

function privateHeaders(initial?: HeadersInit) {
  const headers = new Headers(initial);
  headers.set("Cache-Control", "private, no-store");
  return headers;
}

export class RequestBodyError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

export async function readJsonBody(req: Request, limit = 64 * 1024): Promise<unknown> {
  if (req.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !== "application/json") {
    throw new RequestBodyError("请求必须使用 application/json", 415);
  }
  if (Number(req.headers.get("content-length")) > limit) {
    throw new RequestBodyError("请求体超出大小限制", 413);
  }
  const reader = req.body?.getReader();
  if (!reader) throw new RequestBodyError("缺少 JSON 请求体");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel().catch(() => {});
        throw new RequestBodyError("请求体超出大小限制", 413);
      }
      chunks.push(value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError("无法解析 JSON 请求体");
  } finally {
    reader.releaseLock();
  }
}
