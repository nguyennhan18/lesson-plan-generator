/** Demo build (VITE_LESSONAI_DEMO=replay, `make demo`): the backend replays the real LLM answers recorded on 2026-12-03
 * instead of calling a model (services/self_study/replay.py). This file only describes that recording to the UI; the
 * server alone decides what is answered, and refuses (`replay_not_recorded`) anything the recording does not cover. */
export const DEMO_REPLAY = import.meta.env?.VITE_LESSONAI_DEMO === 'replay';

// The exact outline request the smoke test sent; replay.OUTLINE_REQUEST must say the same.
export const DEMO_REQUEST = {
  title: 'Đạo hàm và cực trị (bài mẫu)',
  goals: ['Đạo hàm của hàm số lũy thừa', 'Cực trị của hàm số bậc ba'],
  learnerContext: 'Học sinh lớp 12 ôn tập chương Ứng dụng đạo hàm',
  foundationCheck: true,
};

// Mục of the recorded outline whose recorded scenes pass the gate; preselected so the first run shows the happy path.
// "Cực trị của hàm số bậc ba" also has a recording, a schema-invalid one, which the server rejects when it is ticked.
export const DEMO_SCENE_TITLES = ['Kiểm tra nền tảng', 'Đạo hàm của hàm số lũy thừa'];

export const sameLines = (a, b) => a.length === b.length && a.every((line, index) => line.trim() === b[index].trim());
