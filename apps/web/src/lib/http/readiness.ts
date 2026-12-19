/** Share only in-flight work. A stalled dependency should cost at most one
 * connection per runtime, even when several monitors probe simultaneously.
 * After the response deadline, report degraded until that work has settled.
 * The drivers keep their own connection, statement and query timeouts. */
export function readinessProbe(
  check: () => Promise<boolean>,
  budgetMs: number,
) {
  let pending: Promise<boolean> | undefined;
  return function ready(): Promise<boolean> {
    if (pending) return pending;
    const task = Promise.resolve()
      .then(check)
      .catch(() => false);
    pending = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), budgetMs);
      void task.then((result) => {
        clearTimeout(timer);
        pending = undefined;
        resolve(result);
      });
    });
    return pending;
  };
}
