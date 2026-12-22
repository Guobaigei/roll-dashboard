import "server-only";

import type { NextRequest } from "next/server";

import { AppError } from "@/lib/http/errors";

type Bucket = {
  count: number;
  resetAt: number;
};

const MAX_BUCKETS = 4096;
const buckets = new Map<string, Bucket>();

function pruneBuckets(now: number) {
  if (buckets.size <= MAX_BUCKETS) {
    return;
  }

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) {
      buckets.delete(key);
    }
  }
}

export function getClientIp(request: NextRequest): string {
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) {
    return realIp;
  }

  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) {
    return forwarded;
  }

  return "unknown";
}

export function enforceRateLimit(options: {
  key: string;
  limit: number;
  windowMs: number;
  message?: string;
}) {
  const now = Date.now();
  pruneBuckets(now);

  const existing = buckets.get(options.key);
  if (!existing || existing.resetAt <= now) {
    buckets.set(options.key, { count: 1, resetAt: now + options.windowMs });
    return;
  }

  if (existing.count >= options.limit) {
    throw new AppError(429, "RATE_LIMITED", options.message ?? "请求过于频繁，请稍后再试");
  }

  existing.count += 1;
}

export function resetRateLimitBucketsForTests() {
  buckets.clear();
}
