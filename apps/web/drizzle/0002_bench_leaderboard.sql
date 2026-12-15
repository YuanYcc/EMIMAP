-- 保留 0.3 的成绩和表结构，按负载、成绩、提交时间及 UUID 稳定读取。
CREATE INDEX IF NOT EXISTS "benchmark_runs_leaderboard_idx"
  ON "benchmark_runs" ("execution_mode", "suite_version", "cpu_single_score" DESC, "created_at", "id");
