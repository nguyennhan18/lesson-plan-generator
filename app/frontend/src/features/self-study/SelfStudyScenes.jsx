import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import {
  createConfirmation, createTask, estimate, findLessonTask, getResult, listTasks, refreshTask, rejectedItemsOf, rejectionAdvice, revokeConfirmation, scenesTarget, sendReceipt,
  taskAction, verifyAssessment, verifyConfirmations,
} from '../../shared/api/selfStudyApi.js';
import {
  activeVersion, applyGeneratedScenes, approveQuestion, hasBlockedQuestion, revokeQuestionApproval, moveScene, removeScene, revokeSceneConfirmation, reviewState, sceneReplacementImpact, updateQuestion, updateScene, WITHDRAWAL_TEXT,
} from '../../shared/storage/selfStudy.js';
import { appliedResult, resendReceipts, scenesStepDrift } from '../../shared/storage/selfStudyResults.js';
import { SourceFigure } from './SelfStudySources.jsx';
import { basisOf, createMachineChecker, evidenceKey, legendOf } from './machineEvidence.js';
import { LEGACY_IMAGE_LABEL } from '../../shared/storage/userImage.js';
import { flagFigureForReview } from '../../shared/storage/sourceFigures.js';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';
import { ACTIVE, POLL_MS, STATE_TEXT, STEP_TEXT, messageOf } from './SelfStudyTasks.jsx';
import { notRecorded, pauseText } from './pauseText.js';
import { DEMO_REPLAY, DEMO_SCENE_TITLES } from '../../shared/demo.js';
import MathText from '../../shared/math/MathText.jsx';
import { mathifyGateText } from '../../shared/math/machineExpr.js';

const STAGE_TEXT = { visual: 'Trực quan', definition: 'Định nghĩa / công thức', example: 'Ví dụ có hướng dẫn', practice: 'Luyện cơ bản', application: 'Vận dụng', advanced: 'Nâng cao (tùy chọn)' };
const STATUS_TEXT = { ready: 'Sẵn sàng', needs_review: 'Cần xem lại', blocked: 'Bị chặn' };

function BlockView({ block, onFlag }) {
  if (block.kind === 'formula') return <p className="ss-note">Công thức: <code>{block.latex}</code>{block.conditions?.length ? ` (điều kiện: ${block.conditions.join('; ')})` : ''}</p>;
  if (block.kind === 'worked_example') return <p className="ss-note">Ví dụ: {block.problem} ({block.steps.length} bước)</p>;
  if (block.kind === 'table') return <p className="ss-note">Bảng {block.rows.length} dòng</p>;
  if (block.kind === 'visual') return <p className="ss-note">Hình toán: {block.visual.kind}</p>;
  if (block.kind === 'user_image') return <p className="ss-note">{`${LEGACY_IMAGE_LABEL}: ${block.image.alt || 'không có mô tả'} (${block.image.width}×${block.image.height})`}</p>;
  if (block.kind === 'source_figure') {
    return (
      <div>
        <SourceFigure block={block} />
        <p className="ss-note">{block.status === 'resolved' ? 'Hình nguồn đã đối chiếu.' : 'Hình nguồn chờ đối chiếu lại: phần phụ thuộc đang chờ, phần độc lập vẫn học được.'}</p>
        {block.status === 'resolved' && <button type="button" className="wb-btn wb-btn--quiet" onClick={onFlag}>Đánh dấu hình cần đối chiếu lại</button>}
      </div>
    );
  }
  return null;
}

const at = value => new Date(value).toLocaleString('vi-VN');

/** The stored confirmation is only a claim: what counts is the server's check against the owner's key list and revocations (#71). */
function reviewLine(scene, check) {
  const review = reviewState(scene);
  if (review.state === 'revoked') {
    return review.reason === 'revoked_by_teacher'
      ? { alert: true, text: `Giáo viên đã thu hồi xác nhận chuyên môn (duyệt lúc ${at(review.confirmedAt)}) lúc ${at(review.at)}. Cần duyệt lại.` }
      : { alert: true, text: `Đã thu hồi xác nhận chuyên môn (duyệt lúc ${at(review.confirmedAt)}) lúc ${at(review.at)} vì nội dung đã đổi. Cần duyệt lại.` };
  }
  if (review.state !== 'confirmed') return { text: 'Chưa có giáo viên duyệt bản này.' };
  const approved = `Giáo viên đã duyệt bản này lúc ${at(review.at)}.`;
  if (!check) return { text: `${approved} Đang kiểm chữ ký với danh sách khóa giáo viên…` };
  if (check.status === 'valid') return { text: `${approved} Chữ ký khớp danh sách khóa giáo viên.` };
  if (check.status === 'unchecked') return { text: `${approved} Chưa kiểm lại được chữ ký với máy chủ, chưa coi là đã duyệt.` };
  if (check.status === 'revoked') return { alert: true, stale: true, text: `Giáo viên đã thu hồi xác nhận chuyên môn (duyệt lúc ${at(review.at)}) lúc ${at(check.revoked_at)}. Cần duyệt lại.` };
  if (check.status === 'key_not_listed') return { alert: true, stale: true, text: `Xác nhận duyệt lúc ${at(review.at)} được ký bằng khóa không còn trong danh sách khóa giáo viên của máy này; coi là chưa duyệt.` };
  return { alert: true, stale: true, text: `Xác nhận duyệt lúc ${at(review.at)} không còn hiệu lực, coi là chưa duyệt. ${check.reason ?? ''}` };
}

function ReviewLine({ scene, line }) {
  const past = scene.confirmation_history ?? [];
  return (
    <>
      {line.alert ? <p className="ss-error" role="status">{line.text}</p> : <p className="ss-note">{line.text}</p>}
      {past.length > 0 && (
        <details className="ss-note">
          <summary>{`Lịch sử duyệt (${past.length})`}</summary>
          <ol>{past.map((entry, n) => <li key={n}>{`Duyệt lúc ${at(entry.confirmed_at)} · thu hồi lúc ${at(entry.revoked_at)} vì ${WITHDRAWAL_TEXT[entry.reason] ?? 'nội dung đã đổi'}`}</li>)}</ol>
        </details>
      )}
    </>
  );
}

/**
 * The summary line is always exactly two lines tall (C1), whatever the server answers and whenever it answers: a reason that arrives late (it can be
 * long: the math gate quotes the statement) must not move the buttons under it between the teacher's mouse-down and mouse-up. What the two lines cut
 * off stays reachable through a toggle (mouse, keyboard, touch) that sits inside that fixed box, so it adds no height either. Opened on purpose, the
 * line grows to its full text.
 */
function BasisLine({ text, label }) {
  const id = useId();
  const line = useRef(null);
  const [cut, setCut] = useState(false);
  const [full, setFull] = useState(false);

  useLayoutEffect(() => {
    const node = line.current;
    if (!node || full) return undefined;
    const measure = () => setCut(node.scrollHeight > node.clientHeight + 1);
    measure();
    // The box never changes height, so a resize only shows as a new width; a webfont swap re-wraps the text without resizing anything at all.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(node);
    document.fonts?.addEventListener?.('loadingdone', measure);
    return () => {
      observer?.disconnect();
      document.fonts?.removeEventListener?.('loadingdone', measure);
    };
  }, [text, full]);

  return (
    <div className={full ? 'ss-basis-box ss-basis-box--full' : 'ss-basis-box'}>
      <p ref={line} id={id} className="ss-basis">{text}</p>
      {(cut || full) && (
        <button type="button" className="wb-link ss-basis-toggle" aria-expanded={full} aria-controls={id} aria-label={`${full ? 'Thu gọn' : 'Xem đầy đủ'} căn cứ: ${label}`} onClick={() => setFull(open => !open)}>
          {full ? 'Thu gọn' : 'Xem đầy đủ'}
        </button>
      )}
    </div>
  );
}

/** Who vouches for the answer key, kept apart: the math gate's proof or a teacher's signed approval (#70). */
function AnswerBasis({ question, basis, canConfirm, onApprove, onRevoke }) {
  if (question.blocked || question.kind !== 'single_choice') return null;
  const teacher = (question.evidence ?? []).find(entry => entry.kind === 'teacher_confirmation');
  const last = (question.approval_history ?? []).at(-1);
  return (
    <div className="ss-note" aria-label="Căn cứ đáp án">
      <BasisLine label={question.prompt} text={`Căn cứ đáp án: ${basis.text} · ${teacher ? `giáo viên duyệt lúc ${at(teacher.issued_at)} (Learn kiểm lại chữ ký)` : 'chưa có giáo viên duyệt'}`} />
      {!teacher && last && <p>{`Duyệt đáp án lúc ${at(last.confirmed_at)} đã thu hồi lúc ${at(last.revoked_at)} vì ${WITHDRAWAL_TEXT[last.reason] ?? 'nội dung đã đổi'}.`}</p>}
      {teacher
        ? <button type="button" className="wb-btn wb-btn--quiet" disabled={!canConfirm} aria-label={`Thu hồi duyệt đáp án: ${question.prompt}`} onClick={() => onRevoke(teacher)}>Thu hồi duyệt đáp án</button>
        : <button type="button" className="wb-btn" disabled={!canConfirm} title={canConfirm ? undefined : 'Lưu Bài học trước khi duyệt'} aria-label={`Giáo viên duyệt đáp án: ${question.prompt}`} onClick={onApprove}>Giáo viên duyệt đáp án</button>}
    </div>
  );
}

function SceneCard({ scene, check, basisFor, onOpen, index, count, disabled, canConfirm, onConfirm, onRevoke, onApproveQuestion, onRevokeQuestion, onEdit, onEditQuestion, onFlag, onMove, onRemove, onRegenerate }) {
  const line = reviewLine(scene, check);
  const texts = scene.blocks.filter(block => block.kind === 'text').map(block => block.text);
  return (
    <li className="ss-item" aria-label={`Cảnh ${scene.title}`} onFocusCapture={onOpen} onClickCapture={onOpen}>
      <div className="ss-item-head">
        <strong>{STAGE_TEXT[scene.stage] ?? 'Cảnh'}</strong>
        <span className="ss-status">{STATUS_TEXT[scene.status]}</span>
        <span className="ss-status">{scene.origin === 'manual' ? 'Đã sửa tay' : 'Nguồn: AI tạo'}</span>
        {scene.source_refs?.some(ref => ref?.display_name) && (
          <span className="ss-status" aria-label="Tài liệu nguồn của Cảnh">{`Dựa trên tài liệu: ${scene.source_refs.filter(ref => ref?.display_name).map(ref => `${ref.display_name} (${ref.locator ? `${ref.locator.kind === 'slide' ? 'Slide' : 'Trang'} ${ref.locator.index}` : 'toàn tài liệu'})`).join('; ')}`}</span>
        )}
        <button type="button" className="wb-btn wb-btn--quiet" disabled={index === 0} aria-label={`Đưa Cảnh ${scene.title} lên`} onClick={() => onMove(-1)}>Lên</button>
        <button type="button" className="wb-btn wb-btn--quiet" disabled={index === count - 1} aria-label={`Đưa Cảnh ${scene.title} xuống`} onClick={() => onMove(1)}>Xuống</button>
        <button type="button" className="wb-btn wb-btn--quiet" disabled={disabled} aria-label={`Tạo lại Cảnh ${scene.title}`} onClick={onRegenerate}>Tạo lại</button>
        <button type="button" className="wb-btn wb-btn--quiet" aria-label={`Xóa Cảnh ${scene.title}`} onClick={onRemove}>Xóa</button>
      </div>
      <ReviewLine scene={scene} line={line} />
      {scene.status === 'blocked' && <p className="ss-error" role="alert">Cảnh này bị chặn vì lỗi đã phát hiện; các Cảnh khác vẫn dùng được. <MathText text={mathifyGateText(scene.problems.join(' '))} /></p>}
      {scene.status === 'needs_review' && scene.problems?.length > 0 && <p className="ss-note"><MathText text={mathifyGateText(scene.problems.join(' '))} /></p>}
      {scene.status === 'needs_review' && hasBlockedQuestion(scene) && <p className="ss-error" role="alert">Cảnh còn câu bị chặn vì lỗi Toán; sửa tay không gỡ chặn và không thể xác nhận chuyên môn. Hãy bấm «Tạo lại» ở Cảnh này để Cổng toán kiểm lại.</p>}
      {scene.status !== 'blocked' && !hasBlockedQuestion(scene) && (!scene.confirmation || line.stale) && (
        <button type="button" className="wb-btn" disabled={!canConfirm} title={canConfirm ? undefined : 'Lưu Bài học trước khi xác nhận chuyên môn'} aria-label={`Xác nhận chuyên môn Cảnh ${scene.title}`} onClick={onConfirm}>Xác nhận chuyên môn</button>
      )}
      {scene.confirmation && !line.stale && (
        <button type="button" className="wb-btn wb-btn--quiet" disabled={!canConfirm} aria-label={`Thu hồi xác nhận chuyên môn Cảnh ${scene.title}`} onClick={onRevoke}>Thu hồi xác nhận</button>
      )}
      <label className="ss-field">Tên Cảnh
        <input value={scene.title} onChange={event => onEdit({ title: event.target.value })} />
      </label>
      {scene.blocks.map((block, at) => (typeof block.narration === 'string' && (
        <label className="ss-field" key={`narration-${at}`}>{`Lời giảng cho nội dung ${at + 1} của Cảnh ${scene.title}`}
          <textarea rows={2} value={block.narration} onChange={event => onEdit({ narrations: scene.blocks.map((entry, i) => (i === at ? event.target.value : entry.narration)) })} />
        </label>
      )))}
      {texts.map((text, at) => (
        <label className="ss-field" key={at}>{`Nội dung ${at + 1} của Cảnh ${scene.title}`}
          <textarea rows={3} value={text} onChange={event => onEdit({ texts: texts.map((old, i) => (i === at ? event.target.value : old)) })} />
        </label>
      ))}
      {scene.blocks.map((block, at) => (block.kind === 'question'
        ? (
          <fieldset className="ss-field" key={at}><legend>{block.question.blocked ? <>Câu bị chặn vì lỗi Toán, không dùng trong Learn (sửa tay không gỡ chặn; dùng «Tạo lại» Cảnh này): <MathText text={mathifyGateText((block.question.problems ?? []).join(' '))} /></> : block.question.kind === 'single_choice' ? legendOf(block.question, basisFor(block.question)) : 'Câu tự luận'}</legend>
            <AnswerBasis question={block.question} basis={basisFor(block.question)} canConfirm={canConfirm} onApprove={() => onApproveQuestion(block.question)} onRevoke={approval => onRevokeQuestion(block.question, approval)} />
            <label className="ss-field">Đề câu hỏi
              <textarea rows={2} value={block.question.prompt} onChange={event => onEditQuestion(block.question.question_id, { prompt: event.target.value })} />
            </label>
            {block.question.kind === 'single_choice' && (
              <label className="ss-field">Đáp án đúng
                <select value={block.question.answer_option_id} onChange={event => onEditQuestion(block.question.question_id, { answer_option_id: event.target.value })}>
                  {block.question.options.map((option, n) => <option key={option.option_id} value={option.option_id}>{`${'ABCD'[n]}. ${option.text}`}</option>)}
                </select>
              </label>
            )}
            <p className="ss-note">Sửa đề hoặc đáp án sẽ thu hồi bằng chứng đã kiểm; câu phải được kiểm chứng lại.</p>
          </fieldset>
        )
        : <BlockView key={at} block={block} onFlag={() => onFlag(block.block_id)} />))}
    </li>
  );
}

/**
 * The Workspace never claims a machine check from what is stored: for the Cảnh the teacher has opened (clicked or focused) it asks the server again,
 * one question at a time, and only a `valid` answer earns the label (#98). Answers live as long as this screen; nothing is written to the lesson.
 */
function useMachineChecks(scenes) {
  const [, redraw] = useState(0);
  const [checker, setChecker] = useState(null);
  const listed = scenes.map(scene => ({ sceneId: scene.scene_id, questions: scene.blocks.filter(block => block.kind === 'question' && !block.question.blocked && block.question.kind === 'single_choice').map(block => block.question) }));
  const listedRef = useRef(listed);
  listedRef.current = listed;
  // An open must never be lost to the gap between a commit and the checker being in state: refs are read by the handler at once.
  const openedRef = useRef(new Set()); // opened before the checker exists (replayed into it)
  const checkerRef = useRef(null); // the live checker, visible to handlers before React has re-rendered with it
  useEffect(() => {
    const made = createMachineChecker({ verify: verifyAssessment, onChange: () => redraw(count => count + 1) });
    for (const sceneId of openedRef.current) made.open(sceneId);
    checkerRef.current = made;
    setChecker(made);
    return () => { checkerRef.current = null; made.dispose(); };
  }, []);
  const signature = listed.map(scene => `${scene.sceneId}:${scene.questions.map(evidenceKey).join(',')}`).join('|');
  useEffect(() => { checker?.sync(listedRef.current); }, [checker, signature]);
  return {
    read: (sceneId, question) => (checker ? checker.read(sceneId, question) : { state: question.evidence?.some(entry => entry.kind === 'machine_proof') ? 'unopened' : 'none' }),
    open: sceneId => { openedRef.current.add(sceneId); const live = checkerRef.current; if (live) { live.open(sceneId); live.sync(listedRef.current); } },
  };
}

/** Scenes of the confirmed Dàn ý: generate per Mục as a recoverable task, apply each finished step on its own. */
export default function SelfStudyScenes({ record, saved, onEdit, onDeliver, onConfirmScene, onRejected, onReopen, fixedItems = {} }) {
  const version = activeVersion(record);
  const lessonId = record.lesson.lesson_id;
  const [task, setTask] = useState(null);
  // null: all Mục. Demo build: start with the Mục whose recorded scenes pass the gate (DEMO_SCENE_TITLES), when they are there.
  const [selected, setSelected] = useState(() => {
    const recorded = DEMO_REPLAY ? version.items.filter(item => DEMO_SCENE_TITLES.includes(item.title.trim())).map(item => item.item_id) : [];
    return recorded.length ? recorded : null;
  });
  const [request, setRequest] = useState(null); // { target, plan, cap } before the task exists
  const [grant, setGrant] = useState('5');
  const [confirmManual, setConfirmManual] = useState(false);
  const [applied, setApplied] = useState([]); // step ids whose result is already in this browser
  const [held, setHeld] = useState([]); // [{ step_id, reasons }]: stale results kept for review (#78)
  const recordRef = useRef(record);
  recordRef.current = record;
  const [offline, setOffline] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [checks, setChecks] = useState({}); // scene_id -> the server's check of the stored confirmation (#71)
  const requestId = useRef(crypto.randomUUID());

  const chosen = version.items.filter(item => selected === null || selected.includes(item.item_id));
  const targetFor = (items, sceneId) => scenesTarget({ lessonId, outlineVersionId: version.version_id, items, sceneId });

  const { session, connect } = useOwnerSession(setError);
  const machine = useMachineChecks(version.scenes);

  const findTask = useCallback(async () => {
    const { items } = await listTasks(10);
    const mine = findLessonTask(items, 'scenes', lessonId);
    const done = [];
    const written = [];
    for (const step of (mine?.steps ?? []).filter(entry => entry.lesson_id === lessonId)) {
      if (step.state !== 'completed' || !step.result_id) continue;
      try {
        await getResult(mine.task_id, step.result_id);
        if (appliedResult(recordRef.current, step.result_id)) written.push(step);
      } catch (failure) {
        if (failure.code === 'result_payload_removed') done.push(step.step_id);
      }
    }
    // written to this browser before the receipt was lost: send only the receipt (#78)
    if (written.length) done.push(...await resendReceipts({ ...mine, steps: written }, recordRef.current));
    setApplied(done);
    setTask(mine ?? null);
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

  const ask = (target, label, impact = null) => guard(async () => {
    const plan = await estimate([target]);
    setRequest({ target, plan, cap: String(plan.suggested_cap), label, impact });
  });
  const create = () => guard(async () => {
    const created = await createTask({ targets: [request.target], initial_cap: Number(request.cap), request_id: requestId.current });
    requestId.current = crypto.randomUUID();
    setTask(created);
    setRequest(null);
    setMessage('');
  });
  const act = (action, extra = {}) => guard(async () => {
    setTask(await taskAction(task.task_id, { request_id: crypto.randomUUID(), expected_revision: task.revision, action, ...extra }));
  });

  // a task over several Bài học (T12) carries the others' steps too; this panel only ever applies and lists its own lesson's
  const mySteps = task ? task.steps.filter(step => step.lesson_id === lessonId) : [];
  const target = task?.targets.find(entry => entry.kind === 'scenes' && entry.lesson_id === lessonId);
  const doneSteps = mySteps.filter(step => step.state === 'completed' && step.result_id && !applied.includes(step.step_id) && !held.some(entry => entry.step_id === step.step_id));
  const replaceId = target?.items?.find(entry => entry.scene_id)?.scene_id ?? null;
  const replacing = replaceId ? version.scenes.find(scene => scene.scene_id === replaceId) : null;
  const needsConfirm = Boolean(replacing && replacing.origin === 'manual');

  // replace: the normal path; copy: a held regenerated scene the person chose to keep beside the current one (#78)
  const deliverOne = (step, mode) => onDeliver(task, step, (scenes, current) => applyGeneratedScenes(current, step.item_id, scenes,
    mode === 'replace' ? { replaceSceneId: replaceId, force: confirmManual } : { asCopy: mode === 'copy' }), 'scenes');

  // Steps whose Mục changed since the request are held as "Cần xem lại"; the others apply (#78).
  const applyAll = () => guard(async () => {
    let count = 0;
    const stale = [];
    for (const step of doneSteps) {
      try {
        await getResult(task.task_id, step.result_id);
      } catch (failure) {
        if (failure.code === 'result_payload_removed') continue; // already applied or discarded
        throw failure;
      }
      const reasons = appliedResult(recordRef.current, step.result_id) ? [] : scenesStepDrift(recordRef.current, target, step);
      if (reasons.length) { stale.push({ step_id: step.step_id, reasons }); continue; }
      await deliverOne(step, 'replace');
      count += 1;
      setApplied(previous => [...previous, step.step_id]);
    }
    setHeld(stale);
    setConfirmManual(false);
    setMessage(`Đã áp dụng ${count} kết quả Cảnh do AI tạo. Đây là bản nháp: hãy đọc, sửa rồi dùng.${stale.length ? ` ${stale.length} kết quả cần xem lại.` : ''}`);
    await refresh(task.task_id);
  });

  // A held result: the person decides. "Vẫn áp dụng" adds the scenes next to the edited Mục and never replaces a scene edited by hand.
  const settleHeld = (entry, disposition) => guard(async () => {
    const step = mySteps.find(candidate => candidate.step_id === entry.step_id);
    if (disposition === 'applied') await deliverOne(step, 'copy');
    else await sendReceipt(task.task_id, step.result_id, 'discarded', step.input_fingerprint);
    setHeld(previous => previous.filter(other => other.step_id !== entry.step_id));
    setApplied(previous => [...previous, step.step_id]);
  });

  // Re-check every stored confirmation whenever one changes: a removed key or a revocation (also from a backup) shows here.
  const confirmed = version.scenes.filter(scene => scene.confirmation);
  const confirmedKey = confirmed.map(scene => `${scene.scene_id}:${scene.confirmation.evidence_id}:${scene.content_fingerprint}`).join('|');
  useEffect(() => {
    if (!confirmed.length) return undefined;
    let alive = true;
    const tag = item => ({ ...item, evidence_id: confirmed.find(scene => scene.scene_id === item.subject_id)?.confirmation.evidence_id });
    verifyConfirmations(confirmed.map(scene => ({ token: scene.confirmation.token, scope: 'scene', subject_id: scene.scene_id, content_fingerprint: scene.content_fingerprint })))
      .then(({ items }) => alive && setChecks(Object.fromEntries(items.map(item => [item.subject_id, tag(item)]))),
        () => alive && setChecks(Object.fromEntries(confirmed.map(scene => [scene.scene_id, { status: 'unchecked', evidence_id: scene.confirmation.evidence_id }]))));
    return () => { alive = false; };
  }, [confirmedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const checkOf = scene => (checks[scene.scene_id]?.evidence_id === scene.confirmation?.evidence_id ? checks[scene.scene_id] : undefined);

  const revoke = scene => guard(async () => {
    const revoked = await revokeConfirmation(scene.confirmation, 'Giáo viên thu hồi trong trình soạn Bài học.');
    onEdit(current => revokeSceneConfirmation(current, scene.scene_id, revoked));
    setMessage('Đã thu hồi xác nhận trên máy chủ. Bấm "Lưu" để ghi thời điểm thu hồi vào lịch sử duyệt của Bài học.');
  });

  // Answer approval by a teacher key the owner listed (#70/#71); stored on the question, "Lưu" writes it.
  const approveAnswer = (scene, question) => guard(async () => {
    const signed = await createConfirmation({ scope: 'question', lessonId, versionId: version.version_id, subjectId: question.question_id, contentFingerprint: question.question_fingerprint });
    onEdit(current => approveQuestion(current, scene.scene_id, question.question_id, { ...signed, content_fingerprint: question.question_fingerprint }));
    setMessage('Giáo viên đã duyệt đáp án. Bấm "Lưu" để ghi vào Bài học.');
  });
  const revokeAnswer = (scene, question, approval) => guard(async () => {
    const revoked = await revokeConfirmation({ evidence_id: approval.evidence_id, token: approval.signature }, 'Giáo viên thu hồi duyệt đáp án trong trình soạn.');
    onEdit(current => revokeQuestionApproval(current, scene.scene_id, question.question_id, revoked));
    setMessage('Đã thu hồi duyệt đáp án trên máy chủ. Bấm "Lưu" để ghi vào Bài học.');
  });

  const confirm = scene => guard(async () => {
    const signed = await createConfirmation({ scope: 'scene', lessonId, versionId: version.version_id, subjectId: scene.scene_id, contentFingerprint: scene.content_fingerprint });
    if (!(await onConfirmScene(scene.scene_id, { ...signed, content_fingerprint: scene.content_fingerprint }))) throw new Error('Chưa lưu được xác nhận vào trình duyệt.');
  });

  const titleOf = itemId => version.items.find(item => item.item_id === itemId)?.title || 'Mục';
  // W9: Mục the server left out of the newest request because a source fact could not be verified. Said until a newer request replaces it.
  const rejected = rejectedItemsOf(task, lessonId);
  const rejectedKey = JSON.stringify([task?.task_id, rejected.map(entry => [entry.item_id, entry.code, entry.fact_id, entry.replacement_fact_id])]); // a newer request is a new statement, even when it names the same Mục
  // No task loaded yet says nothing: what the editor already knows stays.
  useEffect(() => { if (task) onRejected?.(rejected, task.task_id); }, [rejectedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const showRun = task && !(task.state === 'completed' && doneSteps.length === 0 && held.length === 0 && mySteps.every(step => step.state === 'completed'));

  return (
    <section className="ss-form ss-ai" aria-label="Cảnh học">
      <h2>Cảnh học</h2>
      {version.outline_status !== 'confirmed' ? <p className="ss-note">Xác nhận Dàn ý trước khi dựng Cảnh học.</p> : (
        <>
          <OwnerSessionNotice session={session} error={error} connect={connect} />
          {session === 'ready' && error && <div className="ss-error" role="alert"><p>{error}</p></div>}
          {message && <p className="ss-note" role="status">{message}</p>}

          {rejected.length > 0 && (
            <div className="ss-error" role="group" aria-label="Mục chưa dựng Cảnh vì dữ kiện nguồn">
              <p><strong>{`${rejected.length} Mục chưa dựng Cảnh vì máy chủ không nhận dữ kiện nguồn của Mục.`}</strong> Các Mục khác vẫn được dựng; Cảnh, lịch sử học và xác nhận chuyên môn đã có không bị đổi.</p>
              <ul>
                {rejected.map(entry => (
                  <li key={entry.item_id} aria-label={`Mục bị từ chối: ${version.items.some(item => item.item_id === entry.item_id) ? titleOf(entry.item_id) : 'Mục không còn trong Dàn ý'}`}>
                    <strong>{version.items.some(item => item.item_id === entry.item_id) ? titleOf(entry.item_id) : 'Mục không còn trong Dàn ý'}</strong>: {entry.message} <span className="ss-note">({entry.code})</span>
                    <p className="ss-note">{rejectionAdvice(entry.code)}</p>
                    {fixedItems[entry.item_id] && fixedItems[entry.item_id] === task?.task_id && <p className="ss-note">Nguồn của Mục này đã được cập nhật sau yêu cầu đó: tạo Cảnh lại cho Mục này.</p>}
                  </li>
                ))}
              </ul>
              <button type="button" className="wb-btn" onClick={onReopen}>Sửa tiếp để xử lý nguồn</button>
            </div>
          )}

          {session === 'ready' && showRun && (
            <div className="ss-task" aria-label="Tác vụ tạo Cảnh">
              <p><strong>{STATE_TEXT[task.state]}</strong>{task.pause_reason ? ` — ${pauseText(task)}` : ''}</p>
              {offline && <p className="ss-note" role="status">Mất kết nối. Tác vụ vẫn chạy trên máy chủ; đang thử kết nối lại.</p>}
              <p className="ss-note">Cảnh: đã dùng {task.budget.used} / {task.budget.cap} lượt gọi (dự kiến {task.budget.estimated}).</p>
              <ul className="ss-steps">{mySteps.map(step => <li key={step.step_id}>{titleOf(step.item_id)}: {STEP_TEXT[step.state]}{step.error_code ? ` (${step.error_code})` : ''}</li>)}</ul>
              <div className="ss-actions">
                {ACTIVE.includes(task.state) && <button type="button" className="wb-btn" disabled={busy} onClick={() => act('pause')}>Tạm dừng</button>}
                {(ACTIVE.includes(task.state) || task.state === 'paused') && <button type="button" className="wb-btn" disabled={busy} onClick={() => act('cancel')}>Hủy tác vụ</button>}
                {task.state === 'paused' && !notRecorded(task) && <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={() => act('retry')}>Retry</button>}
              </div>
              {task.state === 'paused' && task.pause_reason === 'cap_reached' && (
                <div className="ss-actions">
                  <label className="ss-field">Số lượt cấp thêm
                    <input inputMode="numeric" value={grant} onChange={event => setGrant(event.target.value)} />
                  </label>
                  <button type="button" className="wb-btn" disabled={busy || !(Number(grant) >= 1)} onClick={() => act('grant_calls', { additional_calls: Number(grant) })}>Cấp thêm lượt</button>
                </div>
              )}
              {held.map(entry => (
                <div key={entry.step_id} className="ss-error" role="group" aria-label={`Cần xem lại: ${titleOf(mySteps.find(step => step.step_id === entry.step_id)?.item_id)}`}>
                  <p><strong>Cần xem lại.</strong> {entry.reasons.join(' ')} Kết quả AI vẫn còn trên máy chủ; phần bạn đã sửa được giữ nguyên.</p>
                  <button type="button" className="wb-btn" disabled={busy} onClick={() => settleHeld(entry, 'applied')}>Vẫn thêm Cảnh AI vào Mục hiện tại</button>
                  <button type="button" className="wb-btn" disabled={busy} onClick={() => settleHeld(entry, 'discarded')}>Bỏ kết quả</button>
                </div>
              ))}
              {doneSteps.length > 0 && ACTIVE.includes(task.state) && (
                <p className="ss-note" role="status">Đã xong {mySteps.filter(step => step.state === 'completed').length}/{mySteps.length} Mục. Nút «Áp dụng Cảnh AI» hiện khi tác vụ hoàn tất, hoặc khi bạn bấm Tạm dừng.</p>
              )}
              {doneSteps.length > 0 && !ACTIVE.includes(task.state) && (
                <div className="ss-actions">
                  {needsConfirm && !confirmManual
                    ? <><span>Cảnh này đã được sửa tay. Thay bằng bản AI?</span>
                        <button type="button" className="wb-btn wb-btn--primary" onClick={() => setConfirmManual(true)}>Thay cả Cảnh đã sửa tay</button></>
                    : <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={applyAll}>Áp dụng Cảnh AI</button>}
                </div>
              )}
            </div>
          )}

          {session === 'ready' && !request && (
            <div className="ss-form">
              <fieldset className="ss-field"><legend>Mục cần dựng Cảnh</legend>
                {version.items.map(item => (
                  <label key={item.item_id}><input type="checkbox" checked={selected === null || selected.includes(item.item_id)}
                    onChange={event => {
                      const base = selected ?? version.items.map(entry => entry.item_id);
                      setSelected(event.target.checked ? [...base, item.item_id] : base.filter(id => id !== item.item_id));
                    }} /> {item.title}</label>
                ))}
              </fieldset>
              <button type="button" className="wb-btn" disabled={busy || chosen.length === 0 || (task && ACTIVE.includes(task.state))} onClick={() => ask(targetFor(chosen), 'Tạo Cảnh')}>Xem số lượt dự kiến cho Cảnh</button>
            </div>
          )}
          {request && (
            <div className="ss-form">
              <p>Dự kiến {request.plan.estimated} lượt gọi AI. Hạn mức đề xuất: {request.plan.suggested_cap} lượt (tối đa {request.plan.max_cap}). Lượt thử lại và dự phòng cũng được tính; lượt bị nhà cung cấp từ chối vì quá giới hạn tốc độ thì không.</p>
              <label className="ss-field">Hạn mức lượt gọi Cảnh
                <input inputMode="numeric" value={request.cap} onChange={event => setRequest({ ...request, cap: event.target.value })} />
              </label>
              {request.impact && (request.impact.confirmation || request.impact.approvedAnswers > 0) && (
                <p className="ss-error" role="alert">{`Cảnh này đang có ${request.impact.confirmation ? 'xác nhận chuyên môn' : ''}${request.impact.confirmation && request.impact.approvedAnswers ? ' và ' : ''}${request.impact.approvedAnswers ? `${request.impact.approvedAnswers} đáp án giáo viên đã duyệt` : ''}. Khi áp dụng bản tạo lại, Cảnh cũ bị thay và những xác nhận đó bị thu hồi (còn trong lịch sử duyệt); bạn cần duyệt lại.`}</p>
              )}
              <button type="button" className="wb-btn wb-btn--primary" disabled={busy || !(Number(request.cap) >= 1 && Number(request.cap) <= request.plan.max_cap)} onClick={create}>Xác nhận và tạo Cảnh</button>
              <button type="button" className="wb-btn" onClick={() => setRequest(null)}>Không tạo</button>
            </div>
          )}

          {version.items.map(item => {
            const scenes = version.scenes.filter(scene => scene.item_id === item.item_id);
            return (
              <div key={item.item_id} className="ss-scene-group" aria-label={`Cảnh của ${item.title}`}>
                <h3>{item.title}</h3>
                {scenes.length === 0 && <p className="ss-note">Chưa có Cảnh.</p>}
                <ol className="ss-items">
                  {scenes.map((scene, index) => (
                    <SceneCard key={scene.scene_id} scene={scene} check={checkOf(scene)} basisFor={question => basisOf(question, machine.read(scene.scene_id, question))} onOpen={() => machine.open(scene.scene_id)} index={index} count={scenes.length} disabled={busy || Boolean(task && ACTIVE.includes(task.state))} canConfirm={saved && session === 'ready' && !busy}
                      onConfirm={() => confirm(scene)} onRevoke={() => revoke(scene)}
                      onApproveQuestion={question => approveAnswer(scene, question)} onRevokeQuestion={(question, approval) => revokeAnswer(scene, question, approval)}
                      onEdit={changes => onEdit(current => updateScene(current, scene.scene_id, changes))}
                      onEditQuestion={(questionId, changes) => onEdit(current => updateQuestion(current, scene.scene_id, questionId, changes))}
                      onFlag={blockId => onEdit(current => flagFigureForReview(current, scene.scene_id, blockId))}
                      onMove={delta => onEdit(current => moveScene(current, scene.scene_id, delta))}
                      onRemove={() => onEdit(current => removeScene(current, scene.scene_id))}
                      onRegenerate={() => ask(targetFor([item], scene.scene_id), 'Tạo lại Cảnh', sceneReplacementImpact(scene))} />
                  ))}
                </ol>
              </div>
            );
          })}
        </>
      )}
    </section>
  );
}
