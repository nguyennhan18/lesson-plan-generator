// The list of saved Bài học is read when the screen opens and again after an import or a change, so reads can overlap.
// Only the newest read may update the screen (#97), and a failed read has its own message: it never takes the place of
// (or clears) the warning of an import, a download or an opened lesson.

/** `begin()` starts a read and returns `isCurrent()`: true until a newer read begins. */
export function latestRead() {
  let newest = 0;
  return {
    begin() {
      newest += 1;
      const mine = newest;
      return () => mine === newest;
    },
  };
}

export const readFailureMessage = failure => `Không đọc được các Bài học đã lưu: ${failure?.message || 'Có lỗi không xác định.'}`;
