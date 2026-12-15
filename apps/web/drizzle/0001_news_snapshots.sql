-- 每个来源只保留上次成功的一批公开索引。失败只更新状态和重试时间。
CREATE TABLE IF NOT EXISTS "news_snapshots" (
  "id" varchar(80) PRIMARY KEY,
  "source" varchar(120) NOT NULL,
  "source_url" text NOT NULL,
  "entries" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "fetched_at" timestamp with time zone,
  "checked_at" timestamp with time zone NOT NULL DEFAULT now(),
  "last_issue" varchar(40)
);
