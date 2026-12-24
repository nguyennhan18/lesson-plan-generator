import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  createTask, estimate, factsFromImport, fetchSourceAsset, findLessonTask, importSource, listTasks, getResult, outlineTarget, refreshTask, sendReceipt, taskAction, withinFactLimits,
} from '../../shared/api/selfStudyApi.js';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';
import { setOutlineItems } from '../../shared/storage/selfStudy.js';
import { cacheSourceFromServer } from '../../shared/storage/selfStudySources.js';
import { appliedResult, mergeOutlineItems, outlineDrift, resendReceipts } from '../../shared/storage/selfStudyResults.js';
import { DEMO_REPLAY, DEMO_REQUEST, sameLines } from '../../shared/demo.js';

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
  source_changed: 'Dữ kiện nguồn lưu trong tác vụ không còn khớp nguồn trên máy chủ (mã lỗi ở từng bước), nên bước đó chưa chạy và chưa tốn lượt gọi. Nếu chữ nguồn đã đổi: Hủy tác vụ, cập nhật dữ kiện của Mục rồi tạo yêu cầu mới. Nếu chỉ cần đối chiếu lại hình hoặc nhập lại tệp nguồn: làm việc đó rồi bấm Retry.',
};
export const ACTIVE = ['queued', 'running', 'reconciling'];
export const messageOf = error => error?.message || 'Có lỗi không xác định.';
const where = locator => (locator ? `${locator.kind === 'slide' ? 'Slide' : 'Trang'} ${locator.index}` : 'toàn tài liệu');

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
  const [task, setTask] = useState(null);
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [typedGoals, setGoals] = useState(null); // null: follow the lesson's goals/title until the person types here
  const goals = typedGoals ?? (record.lesson.goals.join('\n') || record.lesson.title);
  // Demo build: a lesson made from the sample request starts with the rest of that request filled in.
  const demoLesson = DEMO_REPLAY && sameLines(record.lesson.goals, DEMO_REQUEST.goals);
  const [assumptions, setAssumptions] = useState(demoLesson ? DEMO_REQUEST.learnerContext : assumptionLines(record.lesson));
  const [foundation, setFoundation] = useState(demoLesson);
  const [plan, setPlan] = useState(null); // { estimated, suggested_cap, max_cap }
  const [cap, setCap] = useState('');
  const [grant, setGrant] = useState('5');
  const [reviewing, setReviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [documents, setDocuments] = useState([]); // [{ source, facts, pending }] imported for this outline (#82)
  const [picked, setPicked] = useState({}); // fact_id -> chosen
  const requestId = useRef(crypto.randomUUID());
  const recordRef = useRef(record);
  recordRef.current = record;

  const sourceFacts = documents.flatMap(entry => entry.facts).filter(fact => picked[fact.fact_id]);
  const factLimit = withinFactLimits(sourceFacts);
  const target = () => outlineTarget({
    lessonId, goals: goals.split('\n').map(line => line.trim()).filter(Boolean), learnerContext: assumptions, foundationCheck: foundation, sourceFacts,
  });

  const { session, connect } = useOwnerSession(setError);

  // Find this lesson's newest task instead of creating another one (a closed tab never stopped it).
  const findTask = useCallback(async () => {
    const { items } = await listTasks(10);
    const mine = findLessonTask(items, 'outline', lessonId);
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
      const next = await refreshTask(id, () => connect());
      if (next.task) setTask(next.task);
      setOffline(next.offline);
    } catch (failure) {
      setError(messageOf(failure));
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
    setDocuments([]);
    setPicked({});
  });

  // A document gives the AI only what is already reliable: clear text and figures the person resolved. The rest waits for the person.
  const addDocument = file => file && guard(async () => {
    const imported = await importSource(file);
    const { facts, pending } = factsFromImport(imported);
    cacheSourceFromServer({ source: imported.source }, fetchSourceAsset).catch(() => {}); // best effort: the backup reports a source that was not kept
    setDocuments(current => [...current.filter(entry => entry.source.source_id !== imported.source.source_id), { source: imported.source, facts, pending }]);
    setPicked(current => {
      const next = { ...current };
      const chosen = [...documents.filter(entry => entry.source.source_id !== imported.source.source_id).flatMap(entry => entry.facts).filter(fact => current[fact.fact_id])];
      for (const fact of facts) {
        if (withinFactLimits([...chosen, fact]).ok) { next[fact.fact_id] = true; chosen.push(fact); } else next[fact.fact_id] = false;
      }
      return next;
    });
    setPlan(null);
  });

  const act = (action, extra = {}) => guard(async () => {
    setTask(await taskAction(task.task_id, { request_id: crypto.randomUUID(), expected_revision: task.revision, action, ...extra }));
  });

  // mode 'replace': the AI Mục replace the draft's; 'merge': keep every Mục already there, add only the new ones.
  const apply = mode => guard(async () => {
    const step = task.steps.find(entry => entry.state === 'completed' && entry.result_id);
    await onDeliver(task, step, (items, current) => (mode === 'merge' ? mergeOutlineItems(current, items) : setOutlineItems(current, items)), 'outline');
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
      <OwnerSessionNotice session={session} error={error} connect={connect} />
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
          {DEMO_REPLAY && (
            <div className="ss-actions">
              <button type="button" className="wb-btn" onClick={() => {
                setGoals(DEMO_REQUEST.goals.join('\n')); setAssumptions(DEMO_REQUEST.learnerContext); setFoundation(DEMO_REQUEST.foundationCheck); setPlan(null);
              }}>Điền yêu cầu mẫu đã ghi</button>
              <span className="ss-note">Đúng yêu cầu đã gửi cho LLM ngày 03/12/2026.</span>
            </div>
          )}
          <label className="ss-field">Chủ đề / nhu cầu học (mỗi dòng một mục tiêu)
            <textarea rows={3} value={goals} onChange={event => { setGoals(event.target.value); setPlan(null); }} />
          </label>
          <label className="ss-field">Giả định về người học (sửa được trước khi gửi)
            <textarea rows={3} value={assumptions} onChange={event => { setAssumptions(event.target.value); setPlan(null); }} />
          </label>
          <fieldset className="ss-field" aria-label="Tài liệu nguồn cho Dàn ý">
            <legend>Tài liệu nguồn (không bắt buộc)</legend>
            <p className="ss-note">Dàn ý nháp chỉ dựa vào dữ kiện đã đối chiếu: đoạn chữ và bảng đọc rõ, và hình bạn đã đối chiếu ở mục Nguồn tài liệu. Phần chưa rõ chờ bạn đối chiếu và không được gửi cho AI. Không dùng OCR.</p>
            <label className="ss-field">Chọn tài liệu nguồn cho Dàn ý
              <input type="file" accept=".docx,.pptx,.pdf" disabled={busy} onChange={event => { addDocument(event.target.files?.[0]); event.target.value = ''; }} />
            </label>
            {documents.map(({ source, facts, pending }) => (
              <div key={source.source_id} aria-label={`Dữ kiện từ ${source.display_name}`}>
                <p><strong>{source.display_name}</strong>: {facts.length} dữ kiện dùng được; {pending.text} đoạn chưa rõ và {pending.figures} hình chưa đối chiếu không được dùng.</p>
                <ul className="ss-items">
                  {facts.map(fact => (
                    <li key={fact.fact_id}>
                      <label><input type="checkbox" checked={Boolean(picked[fact.fact_id])} onChange={event => { setPicked({ ...picked, [fact.fact_id]: event.target.checked }); setPlan(null); }} />
                        {` ${where(fact.locator)} · ${fact.kind === 'figure' ? 'Hình' : fact.kind === 'table' ? 'Bảng' : 'Đoạn'}: ${fact.text.slice(0, 80) || '(hình đã đối chiếu)'}`}</label>
                    </li>
                  ))}
                </ul>
                {facts.length === 0 && <p className="ss-note">Tài liệu này chưa có dữ kiện nào dùng được. Mở mục Nguồn tài liệu để đối chiếu phần chưa rõ.</p>}
              </div>
            ))}
            {!factLimit.ok && <p className="ss-error" role="alert">{factLimit.reason} Bỏ bớt dữ kiện trước khi tạo.</p>}
          </fieldset>
          {record.lesson.prerequisite_notes.length === 0 && <p className="ss-note">Bạn chưa nhập kiến thức đầu vào. Có thể thêm một Mục kiểm tra nền tảng ngắn; không bắt buộc.</p>}
          <label><input type="checkbox" checked={foundation} onChange={event => { setFoundation(event.target.checked); setPlan(null); }} /> Thêm Mục kiểm tra nền tảng ngắn</label>
          {!plan && <button type="button" className="wb-btn" disabled={busy || !goals.trim() || !factLimit.ok} onClick={preview}>Xem số lượt dự kiến</button>}
          {plan && (
            <div className="ss-form">
              <p>Dự kiến {plan.estimated} lượt gọi AI. Hạn mức đề xuất: {plan.suggested_cap} lượt (tối đa {plan.max_cap}). Lượt thử lại và dự phòng cũng được tính; lượt bị nhà cung cấp từ chối vì quá giới hạn tốc độ thì không.</p>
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
