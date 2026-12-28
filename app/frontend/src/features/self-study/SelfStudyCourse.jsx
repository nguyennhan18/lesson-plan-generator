import React, { useCallback, useEffect, useState } from 'react';
import {
  createTask, estimate, getResult, listTasks, refreshTask, taskAction,
} from '../../shared/api/selfStudyApi.js';
import { applyCourseStep, courseCandidates, courseProgress, courseScope, courseTargets } from '../../shared/storage/selfStudyCourse.js';
import { activeVersion } from '../../shared/storage/selfStudy.js';
import { appliedResult, resendReceipts, StaleResultError } from '../../shared/storage/selfStudyResults.js';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';
import { ACTIVE, POLL_MS, STATE_TEXT, messageOf } from './SelfStudyTasks.jsx';
import { notRecorded, pauseText } from './pauseText.js';

/** One generation run over several Bài học: one task, one shared cap, finished lessons applied one by one into their own records. */
export default function SelfStudyCourse({ records, courses = [], onApplied }) {
  const candidates = courseCandidates(records);
  const [scopeId, setScopeId] = useState(''); // '' = every Bài học; else one Khóa học (#74)
  const course = courses.find(entry => entry.course_id === scopeId) ?? null;
  const scope = course ? courseScope(course, records) : null;
  const ready = scope ? scope.lessons.filter(entry => entry.ready) : candidates.filter(entry => entry.ready);
  const [chosen, setChosen] = useState([]);
  const [task, setTask] = useState(null);
  const [request, setRequest] = useState(null);
  const [grant, setGrant] = useState('5');
  const [applied, setApplied] = useState([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const { session, connect } = useOwnerSession(setError);

  const titles = Object.fromEntries(candidates.map(entry => [entry.lessonId, {
    title: entry.title, items: Object.fromEntries(activeVersion(entry.record).items.map(item => [item.item_id, item.title || 'Mục'])),
  }]));

  const findTask = useCallback(async () => {
    const { items } = await listTasks(10);
    const mine = items.find(candidate => candidate.targets.length > 1 && candidate.targets.every(entry => entry.kind === 'scenes'));
    const done = [];
    for (const step of mine?.steps ?? []) {
      if (step.state !== 'completed' || !step.result_id) continue;
      try {
        await getResult(mine.task_id, step.result_id);
        // written to that lesson before the receipt was lost: send only the receipt (#78)
        const record = records.find(entry => entry.lesson.lesson_id === step.lesson_id);
        if (record && appliedResult(record, step.result_id)) done.push(...await resendReceipts({ ...mine, steps: [step] }, record));
      } catch (failure) {
        if (failure.code === 'result_payload_removed') done.push(step.step_id);
      }
    }
    setApplied(done);
    setTask(mine ?? null);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- read once on open, like the task list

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
    } catch (failure) { setError(messageOf(failure)); }
  }, [connect]);
  useEffect(() => {
    if (!task || !ACTIVE.includes(task.state)) return undefined;
    const timer = setInterval(() => refresh(task.task_id), POLL_MS);
    return () => clearInterval(timer);
  }, [task?.task_id, task?.state, refresh]);

  const guard = async work => {
    setBusy(true); setError('');
    try { await work(); } catch (failure) { setError(messageOf(failure)); } finally { setBusy(false); }
  };
  // inside a Khóa học the run follows the course's order and never reaches a lesson the course does not hold
  const selected = course ? courseScope(course, records, chosen).selected : ready.filter(entry => chosen.includes(entry.lessonId));
  const ask = () => guard(async () => {
    const targets = courseTargets(selected.map(entry => entry.record));
    const plan = await estimate(targets);
    setRequest({ targets, plan, cap: String(plan.suggested_cap) });
  });
  const create = () => guard(async () => {
    const created = await createTask({ targets: request.targets, initial_cap: Number(request.cap), request_id: crypto.randomUUID() });
    setTask(created); setApplied([]); setRequest(null); setMessage('');
  });
  const act = (action, extra = {}) => guard(async () => {
    setTask(await taskAction(task.task_id, { request_id: crypto.randomUUID(), expected_revision: task.revision, action, ...extra }));
  });

  const doneSteps = task ? task.steps.filter(step => step.state === 'completed' && step.result_id && !applied.includes(step.step_id)) : [];
  const applyAll = () => guard(async () => {
    let count = 0;
    const skipped = [];
    const review = [];
    for (const step of doneSteps) {
      try { await getResult(task.task_id, step.result_id); } catch (failure) {
        if (failure.code === 'result_payload_removed') continue;
        throw failure;
      }
      try {
        await applyCourseStep(task, step); // one lesson at a time: a failure here leaves the other lessons' results untouched
        count += 1;
        setApplied(previous => [...previous, step.step_id]);
      } catch (failure) {
        const where = `${titles[step.lesson_id]?.title ?? 'Bài học'} — ${titles[step.lesson_id]?.items?.[step.item_id] ?? 'Mục'}`;
        if (failure instanceof StaleResultError) review.push(`${where}: ${failure.reasons.join(' ')}`);
        else skipped.push(`${where}: ${messageOf(failure)}`);
      }
    }
    setMessage([
      `Đã áp dụng ${count} kết quả Cảnh do AI tạo (bản nháp, cần đọc và sửa).`,
      review.length ? `Cần xem lại (chưa áp dụng, kết quả vẫn còn trên máy chủ): ${review.join(' | ')}` : '',
      skipped.length ? `Chưa áp dụng: ${skipped.join(' | ')}` : '',
    ].filter(Boolean).join(' '));
    if (count) await onApplied?.();
    await refresh(task.task_id);
  });

  if (candidates.every(entry => !entry.ready)) return null;
  const progress = task ? courseProgress(task, titles) : [];
  const missing = task ? progress.filter(entry => entry.pending.length) : [];
  return (
    <section className="ss-form ss-ai" aria-label="Tạo Cảnh nhiều Bài học">
      <h2>Tạo Cảnh nhiều Bài học</h2>
      <p className="ss-note">Chọn một bài, một nhóm bài hoặc tất cả. Cả lượt dùng chung một hạn mức lượt gọi AI và một điểm lưu; Bài học chưa xác nhận Dàn ý không có trong danh sách.</p>
      <OwnerSessionNotice session={session} error={error} connect={connect} />
      {session === 'ready' && error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      {message && <p className="ss-note" role="status">{message}</p>}
      {session === 'ready' && !request && (
        <div className="ss-form">
          {courses.length > 0 && (
            <label className="ss-field">Phạm vi
              <select value={scopeId} disabled={Boolean(task && ACTIVE.includes(task.state))} onChange={event => { setScopeId(event.target.value); setChosen([]); }}>
                <option value="">Tất cả Bài học</option>
                {courses.map(entry => <option key={entry.course_id} value={entry.course_id}>{`Khóa học: ${entry.title || 'chưa đặt tên'}`}</option>)}
              </select>
            </label>
          )}
          <fieldset className="ss-field"><legend>{course ? `Bài học của Khóa học ${course.title || ''}, theo thứ tự khóa` : 'Bài học cần dựng Cảnh'}</legend>
            <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setChosen(chosen.length === ready.length ? [] : ready.map(entry => entry.lessonId))}>{chosen.length === ready.length ? 'Bỏ chọn tất cả' : course ? 'Chọn toàn Khóa học' : 'Chọn tất cả'}</button>
            {ready.map(entry => (
              <label key={entry.lessonId}><input type="checkbox" checked={chosen.includes(entry.lessonId)}
                onChange={event => setChosen(event.target.checked ? [...chosen, entry.lessonId] : chosen.filter(id => id !== entry.lessonId))} /> {entry.title}</label>
            ))}
            {scope?.lessons.filter(entry => !entry.ready).map(entry => <p key={entry.lessonId} className="ss-note">{`Chưa dựng được: ${entry.title} (${entry.reason}).`}</p>)}
          </fieldset>
          <button type="button" className="wb-btn" disabled={busy || selected.length === 0 || Boolean(task && ACTIVE.includes(task.state))} onClick={ask}>Xem số lượt dự kiến cho các Bài học đã chọn</button>
        </div>
      )}
      {request && (
        <div className="ss-form">
          <p>{`Dự kiến ${request.plan.estimated} lượt gọi AI cho ${request.targets.length} Bài học. Hạn mức đề xuất: ${request.plan.suggested_cap} lượt (tối đa ${request.plan.max_cap}). Lượt thử lại và dự phòng cũng được tính chung; lượt bị nhà cung cấp từ chối vì quá giới hạn tốc độ thì không.`}</p>
          <label className="ss-field">Hạn mức lượt gọi cả lượt
            <input inputMode="numeric" value={request.cap} onChange={event => setRequest({ ...request, cap: event.target.value })} />
          </label>
          <button type="button" className="wb-btn wb-btn--primary" disabled={busy || !(Number(request.cap) >= 1 && Number(request.cap) <= request.plan.max_cap)} onClick={create}>Xác nhận và tạo Cảnh cho các Bài học</button>
          <button type="button" className="wb-btn" onClick={() => setRequest(null)}>Không tạo</button>
        </div>
      )}
      {task && (
        <div className="ss-task" aria-label="Tác vụ nhiều Bài học">
          <p><strong>{STATE_TEXT[task.state]}</strong>{task.pause_reason ? ` — ${pauseText(task)}` : ''}</p>
          <p className="ss-note">{`Cả lượt: đã dùng ${task.budget.used} / ${task.budget.cap} lượt gọi (dự kiến ${task.budget.estimated}).`}</p>
          <ul className="ss-steps">
            {progress.map(entry => <li key={entry.lessonId}>{`${entry.title}: ${entry.done}/${entry.total} Mục xong`}</li>)}
          </ul>
          {task.state === 'paused' && missing.length > 0 && (
            <p className="ss-note" role="status">{`Chưa tạo: ${missing.map(entry => `${entry.title} (${entry.pending.map(item => item.title).join(', ')})`).join('; ')}.`}</p>
          )}
          <div className="ss-actions">
            {ACTIVE.includes(task.state) && <button type="button" className="wb-btn" disabled={busy} onClick={() => act('pause')}>Tạm dừng</button>}
            {(ACTIVE.includes(task.state) || task.state === 'paused') && <button type="button" className="wb-btn" disabled={busy} onClick={() => act('cancel')}>Hủy tác vụ</button>}
            {task.state === 'paused' && !notRecorded(task) && <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={() => act('retry')}>Retry</button>}
          </div>
          {task.state === 'paused' && task.pause_reason === 'cap_reached' && (
            <div className="ss-actions">
              <label className="ss-field">Số lượt cấp thêm cho cả lượt
                <input inputMode="numeric" value={grant} onChange={event => setGrant(event.target.value)} />
              </label>
              <button type="button" className="wb-btn" disabled={busy || !(Number(grant) >= 1)} onClick={() => act('grant_calls', { additional_calls: Number(grant) })}>Cấp thêm lượt</button>
            </div>
          )}
          {doneSteps.length > 0 && ACTIVE.includes(task.state) && <p className="ss-note" role="status">Đã xong {doneSteps.length} bước. Nút «Áp dụng Cảnh AI cho các Bài học» hiện khi tác vụ hoàn tất, hoặc khi bạn bấm Tạm dừng.</p>}
          {doneSteps.length > 0 && !ACTIVE.includes(task.state) && <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={applyAll}>Áp dụng Cảnh AI cho các Bài học</button>}
        </div>
      )}
    </section>
  );
}
