/**
 * Chạy tác vụ định kỳ có chống chồng lấn (single-flight per job):
 * nếu lượt trước chưa kết thúc thì bỏ qua lượt mới để tránh cạn kết nối Pool.
 */
export function createGuardedRunner(
  task: () => Promise<void>,
  onError: (err: unknown) => void,
): () => Promise<boolean> {
  let running = false;
  return async () => {
    if (running) return false;
    running = true;
    try {
      await task();
      return true;
    } catch (err) {
      onError(err);
      return false;
    } finally {
      running = false;
    }
  };
}
