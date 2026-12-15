export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NEWS_AUTO_REFRESH === "1") {
    const { startNewsUpdates } = await import("./lib/news/snapshots");
    startNewsUpdates();
  }
}
