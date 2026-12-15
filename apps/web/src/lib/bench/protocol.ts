import { z } from "zod";

export const metricSchema = z.enum([
  "cpu",
  "cpuMulti",
  "memory",
  "graphics",
  "storage",
]);
export type Metric = z.infer<typeof metricSchema>;
export const environmentSchema = z.object({
  os: z.string().max(80),
  browser: z.string().max(100),
  cores: z.number().int().min(0).max(4096),
  memory: z.number().finite().positive().optional(),
  renderer: z.string().max(512),
});
export type BenchmarkEnvironment = z.infer<typeof environmentSchema>;
export const resultSchema = z.object({
  id: z.string().min(1).max(80),
  metric: metricSchema,
  value: z.number().positive().finite(),
  durationMs: z.number().positive().finite(),
  at: z.string().datetime(),
  environment: environmentSchema.optional(),
});
export type BenchmarkResult = z.infer<typeof resultSchema>;
export const challengeSchema = z.object({
  id: z.string().uuid(),
  seed: z.number().int().min(1).max(0x7fffffff),
  expiresAt: z.string().datetime().optional(),
});
export const submissionSchema = z
  .object({
    id: z.string().uuid(),
    durationMs: z.number().finite().min(1).max(30_000),
    proof: z.number().int().min(0).max(0xffff_ffff),
    logicalCores: z.number().int().min(1).max(1024),
  })
  .strict();
export const rowsSchema = z
  .array(
    z.object({
      id: z.string().uuid(),
      cpuSingleScore: z.number().int().positive(),
      logicalCores: z.number().int().min(1).max(1024),
      osInfo: z.string().max(120),
      createdAt: z.string().datetime(),
    }),
  )
  .max(20);
export const savedSchema = z.object({
  id: z.string().uuid(),
  position: z.number().int().positive().optional(),
});
export type BenchChallenge = z.infer<typeof challengeSchema>;
export type BenchRank = z.infer<typeof rowsSchema>[number];
export type Submission = z.infer<typeof submissionSchema>;
export type LatencyNode = { name: string; url: string };

export function osFamily(ua: string) {
  return /Windows/i.test(ua)
    ? "Windows"
    : /Android/i.test(ua)
      ? "Android"
      : /iPhone|iPad|iPod/i.test(ua)
        ? "iOS / iPadOS"
        : /Macintosh/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "未识别";
}
