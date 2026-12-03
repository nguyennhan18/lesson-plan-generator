import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createTask, estimate, listTasks, getResult, getTask, outlineTarget, sendReceipt, connectOnce, taskAction,
} from '../../shared/api/selfStudyApi.js';
import { setOutlineItems } from '../../shared/storage/selfStudy.js';
import { appliedResult, mergeOutlineItems, outlineDrift, resendReceipts } from '../../shared/storage/selfStudyResults.js';

export const POLL_MS = 1500;
export const STEP_TEXT = { pending: 'Chưa tạo', in_flight: 'Đang chạy', completed: 'Xong', failed: 'Lỗi', unknown: 'Chưa rõ kết quả', cancelled: 'Đã hủy' };
export const STATE_TEXT = { queued: 'Đang chờ', running: 'Đang chạy', reconciling: 'Đang đối chiếu sau gián đoạn', paused: 'Đã tạm dừng', completed: 'Hoàn tất', cancelled: 'Đã hủy' };
export const PAUSE_TEXT = {
  user: 'Bạn đã tạm dừng.',
  cap_reached: 'Đã hết lượt gọi AI trong hạn mức. Cấp thêm lượt rồi bấm Retry.',
  provider_error: 'Nhà cung cấp AI đang lỗi hoặc quá tải. Chưa có nội dung nào bị thay đổi.',
  invalid_output: 'AI trả kết quả sai cấu trúc. Chưa có nội dung nào bị thay đổi.',
  recovery_exhausted: 'Một lần gọi bị mất dấu. Lượt đó vẫn được tính. Bấm Retry để thử lại.',
  configuration_error: 'Thiếu hoặc sai cấu hình AI (khóa API, model). Kiểm tra rồi bấm Retry.',
};
export const ACTIVE = ['queued', 'running', 'reconciling'];
export const messageOf = error => error?.message || 'Có lỗi không xác định.';

/** Assumptions the AI will be given, composed from what the teacher already entered; every line is editable. */
export function assumptionLines(lesson) {
  const lines = [];
  if (lesson.prerequisite_notes.length) lines.push(`Kiến thức đầu vào: ${lesson.prerequisite_notes.join('; ')}`);
  if (lesson.language) lines.push(`Ngôn ngữ: ${lesson.language}`);
  if (lesson.duration_minutes) lines.push(`Thời lượng mong muốn: ${lesson.duration_minutes} phút`);
  return lines.join('\n');
}

export default function SelfStudyTasks({ record, locked, onDeliver }) {
  const lessonId = record.lesson.lesson_id;
  const [session, setSession] = useState('starting'); // starting | ready | lost | error
  const [task, setTask] = useState(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [typedGoals, setGoals] = useState(null); // null: follow the lesson's goals/title until the person types here
  const goals = typedGoals ?? (record.lesson.goals.join('\n') || record.lesson.title);
  const [assumptions, setAssumptions] = useState(assumptionLines(record.lesson));
  const [foundation, setFoundation] = useState(false);
  const [plan, setPlan] = useState(null); // { estimated, suggested_cap, max_cap }
  const [cap, setCap] = useState('');
  const [grant, setGrant] = useState('5');
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const requestId = useRef(crypto.randomUUID());
  const recordRef = useRef(record);
  recordRef.current = record;

  const target = () => outlineTarget({
    lessonId, goals: goals.split('\n').map(line => line.trim()).filter(Boolean), learnerContext: assumptions, foundationCheck: foundation,
  });

  const connect = useCallback(async options => {
    try {
      await connectOnce(options);
      setSession('ready');
      setError('');
      return true;
    } catch (failure) {
      setSession(failure.code === 'recovery_unavailable' ? 'lost' : 'error');
      setError(messageOf(failure));
      return false;
    }
  }, []);

  // Find this lesson's newest task instead of creating another one (a closed tab never stopped it).
  const findTask = useCallback(async () => {
    const { items } = await listTasks(10);
    const mine = items.find(candidate => candidate.targets.some(entry => entry.lesson_id === lessonId));
    if (!mine) return setTask(null);
    if (mine.state === 'completed' && mine.steps[0]?.result_id) {
      try { await getResult(mine.task_id, mine.steps[0].result_id); } catch (failure) {
        if (failure.code === 'result_payload_removed') return setTask(null); // already applied or discarded
      }
      // written to this browser but the receipt was lost: send only the receipt, never apply twice (#78)
      if (appliedResult(recordRef.current, mine.steps[0].result_id) && (await resendReceipts(mine, recordRef.current)).length) return setTask(null);
    }
    setTask(mine);
  }, [lessonId]);

  useEffect(() => {
    let alive = true;
    (async () => {
      if (!(await connect()) || !alive) return;
      try { await findTask(); } catch (failure) { if (alive) setError(messageOf(failure)); }
    })();
    return () => { alive = false; };
  }, [connect, findTask]);

  const refresh = useCallback(async id => {
    try {
      setTask(await getTask(id));
      setOffline(false);
    } catch (failure) {
      if (failure.code === 'network_error') setOffline(true);
      else if (failure.code === 'session_expired') await connect();
      else setError(messageOf(failure));
    }
  }, [connect]);

  useEffect(() => {
    if (!task || !ACTIVE.includes(task.state)) return undefined;
    const timer = setInterval(() => refresh(task.task_id), POLL_MS);
    return () => clearInterval(timer);
  }, [task?.task_id, task?.state, refresh]);

  const guard = async work => {
    setBusy(true);
    setError('');
    try { await work(); } catch (failure) {
      setError(messageOf(failure));
      if (failure.code === 'task_conflict' && task) await refresh(task.task_id);
    } finally { setBusy(false); }
  };

  const preview = () => guard(async () => {
    const result = await estimate([target()]);
    setPlan(result);
    setCap(String(result.suggested_cap));
  });

  const create = () => guard(async () => {
    const created = await createTask({ targets: [target()], initial_cap: Number(cap), request_id: requestId.current });
    requestId.current = crypto.randomUUID();
    setTask(created);
    setPlan(null);
    setMessage('');
  });

  const act = (action, extra = {}) => guard(async () => {
    setTask(await taskAction(task.task_id, { request_id: crypto.randomUUID(), expected_revision: task.revision, action, ...extra }));
  });

  // mode 'replace': the AI Mục replace the draft's; 'merge': keep every Mục already there, add only the new ones.
  const apply = mode => guard(async () => {
    const step = task.steps.find(entry => entry.state === 'completed' && entry.result_id);
    await onDeliver(task, step, (items, current) => (mode === 'merge' ? mergeOutlineItems(current, items) : setOutlineItems(current, items)));
    setTask(null);
    setReviewing(false);
    setMessage('Đã áp dụng Dàn ý do AI tạo. Đây là bản nháp: hãy đọc, sửa rồi bấm Xác nhận Dàn ý.');
  });

  const discard = () => guard(async () => {
    const step = task.steps.find(entry => entry.state === 'completed' && entry.result_id);
    await sendReceipt(task.task_id, step.result_id, 'discarded', step.input_fingerprint);
    setTask(null);
  });

  const drift = locked ? [] : outlineDrift(record);
  const finished = task?.state === 'completed' && task.steps.some(step => step.result_id);
  const showForm = !task || task.state === 'cancelled' || (task.state === 'completed' && !finished);

  return (
    <section className="ss-form ss-ai" aria-label="Tạo Dàn ý bằng AI">
      <h2>Tạo Dàn ý bằng AI</h2>
      {session === 'starting' && <p className="ss-note">Đang kết nối…</p>}
      {session === 'lost' && (
        <div className="ss-error" role="alert">
          <p>{error} Bắt đầu mới sẽ tạo quyền khôi phục mới cho trình duyệt này; các tác vụ cũ sẽ không mở lại được.</p>
          <button type="button" className="wb-btn" onClick={() => connect({ startNew: true })}>Bắt đầu mới</button>
        </div>
      )}
      {session === 'error' && <div className="ss-error" role="alert"><p>{error}</p><button type="button" className="wb-btn" onClick={() => connect()}>Thử lại</button></div>}
      {session === 'ready' && error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      {message && <p className="ss-note" role="status">{message}</p>}
      {locked && <p className="ss-note">Dàn ý đã xác nhận. Bấm "Sửa tiếp" để tạo bản nháp trước khi nhờ AI.</p>}

      {session === 'ready' && task && (
        <div className="ss-task" aria-label="Tác vụ tạo Dàn ý">
          <p><strong>{STATE_TEXT[task.state]}</strong>{task.pause_reason ? ` — ${PAUSE_TEXT[task.pause_reason]}` : ''}</p>
          {offline && <p className="ss-note" role="status">Mất kết nối. Tác vụ vẫn chạy trên máy chủ; đang thử kết nối lại.</p>}
          <p className="ss-note">Đã dùng {task.budget.used} / {task.budget.cap} lượt gọi (dự kiến {task.budget.estimated}). Chi phí: chưa xác định.</p>
          <ul className="ss-steps">{task.steps.map(step => <li key={step.step_id}>Dàn ý: {STEP_TEXT[step.state]}{step.error_code ? ` (${step.error_code})` : ''}</li>)}</ul>
          <div className="ss-actions">
            {ACTIVE.includes(task.state) && <button type="button" className="wb-btn" disabled={busy} onClick={() => act('pause')}>Tạm dừng</button>}
            {ACTIVE.includes(task.state) || task.state === 'paused' ? <button type="button" className="wb-btn" disabled={busy} onClick={() => act('cancel')}>Hủy tác vụ</button> : null}
            {task.state === 'paused' && <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={() => act('retry')}>Retry</button>}
          </div>
          {task.state === 'paused' && task.pause_reason === 'cap_reached' && (
            <div className="ss-actions">
              <label className="ss-field">Số lượt cấp thêm
                <input inputMode="numeric" value={grant} onChange={event => setGrant(event.target.value)} />
              </label>
              <button type="button" className="wb-btn" disabled={busy || !(Number(grant) >= 1)} onClick={() => act('grant_calls', { additional_calls: Number(grant) })}>Cấp thêm lượt</button>
            </div>
          )}
          {finished && !locked && (
            <div className="ss-actions">
              {drift.length && reviewing
                ? <div role="group" aria-label="Kết quả Dàn ý cần xem lại">
                    <p><strong>Cần xem lại:</strong> {drift.join(' ')} Chọn cách áp dụng; Mục đã sửa tay chỉ mất khi bạn chọn thay toàn bộ.</p>
                    <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={() => apply('merge')}>Giữ Mục hiện có, thêm Mục AI chưa có</button>
                    <button type="button" className="wb-btn" disabled={busy} onClick={() => apply('replace')}>Thay toàn bộ bằng kết quả AI</button>
                    <button type="button" className="wb-btn" onClick={() => setReviewing(false)}>Giữ nguyên</button>
                  </div>
                : <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={drift.length ? () => setReviewing(true) : () => apply('replace')}>Áp dụng Dàn ý AI</button>}
              <button type="button" className="wb-btn" disabled={busy} onClick={discard}>Bỏ kết quả</button>
            </div>
          )}
          {finished && locked && <p className="ss-note">Có kết quả AI chưa áp dụng. Bấm "Sửa tiếp" rồi áp dụng.</p>}
        </div>
      )}

      {session === 'ready' && showForm && !locked && (
        <div className="ss-form">
          <label className="ss-field">Chủ đề / nhu cầu học (mỗi dòng một mục tiêu)
            <textarea rows={3} value={goals} onChange={event => { setGoals(event.target.value); setPlan(null); }} />
          </label>
          <label className="ss-field">Giả định về người học (sửa được trước khi gửi)
            <textarea rows={3} value={assumptions} onChange={event => { setAssumptions(event.target.value); setPlan(null); }} />
          </label>
          {record.lesson.prerequisite_notes.length === 0 && <p className="ss-note">Bạn chưa nhập kiến thức đầu vào. Có thể thêm một Mục kiểm tra nền tảng ngắn; không bắt buộc.</p>}
          <label><input type="checkbox" checked={foundation} onChange={event => { setFoundation(event.target.checked); setPlan(null); }} /> Thêm Mục kiểm tra nền tảng ngắn</label>
          {!plan && <button type="button" className="wb-btn" disabled={busy || !goals.trim()} onClick={preview}>Xem số lượt dự kiến</button>}
          {plan && (
            <div className="ss-form">
              <p>Dự kiến {plan.estimated} lượt gọi AI. Hạn mức đề xuất: {plan.suggested_cap} lượt (gấp đôi, tối đa {plan.max_cap}). Lượt thử lại và dự phòng cũng được tính.</p>
              <label className="ss-field">Hạn mức lượt gọi
                <input inputMode="numeric" value={cap} onChange={event => setCap(event.target.value)} />
              </label>
              <button type="button" className="wb-btn wb-btn--primary" disabled={busy || !(Number(cap) >= 1 && Number(cap) <= plan.max_cap)} onClick={create}>Xác nhận và tạo Dàn ý</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
