import React, { useEffect, useRef, useState } from 'react';
import { verifyAssessment, verifyClaim, verifyConfirmations } from '../../shared/api/selfStudyApi.js';
import { questionFingerprint, reviewState, sceneFingerprint } from '../../shared/storage/selfStudy.js';
import { checkLabel, checkState, CLAIM_KINDS, confirmProblem, problemFingerprint, recordCheck } from '../../shared/storage/machineCheck.js';
import { SourceFigure } from './SelfStudySources.jsx';
import SelfStudyVisual from './SelfStudyVisual.jsx';
import { displayableImage, LEGACY_IMAGE_LABEL } from '../../shared/storage/userImage.js';
import TypesetText from '../../shared/math/MathText.jsx';
import { machineExprToTex, mathifyGateText } from '../../shared/math/machineExpr.js';
import { speakableText } from '../../shared/math/speakMath.js';
import { wrapBareMath } from '../../shared/math/bareMath.js';
import {
  acceptedEvidence, assessmentSummary, confirmedVersionLabel, emptyHistory, historyWriter, leaveGuard, learnScenes, learnVersion, loadHistory, moveTo, needsLeaveWarning, openHint, openSolution, questionHistory, resolvePosition, saveNotice, submitAttempt, visibleBlocks,
} from '../../shared/storage/selfStudyHistory.js';
import '../workbench/workbench.css';
import './selfStudy.css';

/** A formula written outside `$...$` is typeset too; a `block` is already one whole formula. The stored text does not change. */
const MathText = ({ text, block = false }) => <TypesetText block={block} text={block ? text : wrapBareMath(text)} />;

const messageOf = error => error?.message || 'Có lỗi không xác định.';
/** The proven statement in words and typeset math; an expression the display cannot read is shown as written. */
function proofText(proof) {
  const { kind, function: fn, expression } = proof.statement;
  const label = (CLAIM_KINDS.find(entry => entry.kind === kind)?.label ?? kind).toLocaleLowerCase('vi');
  const variable = fn?.variable ?? 'x';
  const fnTex = machineExprToTex(fn?.expression);
  const claimTex = machineExprToTex(expression);
  const fnText = fnTex === null ? `f(${variable}) = ${fn?.expression}` : `$f(${variable}) = ${fnTex}$`;
  const claimText = claimTex === null ? String(expression) : `$${claimTex}$`;
  return `Máy chỉ chứng minh mệnh đề này: ${label} của ${fnText} là ${claimText}. Phạm vi: ${proof.scope}`;
}
const STAGE_TEXT = { visual: 'Trực quan', definition: 'Định nghĩa / công thức', example: 'Ví dụ có hướng dẫn', practice: 'Luyện cơ bản', application: 'Vận dụng', advanced: 'Nâng cao (tùy chọn)' };

/** A picture carried over from an old Bài giảng (#75). Shown only if it passes the validator; never presented as a checked source figure. */
function UserImage({ block }) {
  const [broken, setBroken] = useState(false);
  const src = React.useMemo(() => displayableImage(block), [block]);
  if (!src || broken) return <p className="ss-error" role="alert">Ảnh từ Bài giảng cũ không hợp lệ hoặc không đọc được nên không hiển thị. Ảnh vẫn nằm trong Bài giảng gốc.</p>;
  return (
    <figure className="ss-user-image">
      <img src={src} alt={block.image.alt || 'Ảnh từ Bài giảng cũ (không có mô tả)'} width={block.image.width} height={block.image.height} onError={() => setBroken(true)} />
      <figcaption className="ss-note">{LEGACY_IMAGE_LABEL}</figcaption>
    </figure>
  );
}

/** "Điều kiện: a; b". Each condition goes through the shared Math renderer like the rest of the step, so Toán written between `$…$` or with a TeX command is
 *  drawn, not printed as source (DR-H3). Text the renderer does not take for Toán stays plain text: nothing is guessed here. */
function Conditions({ items }) {
  if (!items?.length) return null;
  return <p className="ss-note">Điều kiện: {items.map((item, at) => <React.Fragment key={at}>{at > 0 && '; '}<MathText text={item} /></React.Fragment>)}</p>;
}

function Block({ block }) {
  if (block.kind === 'text') return <p><MathText text={block.text} /></p>;
  if (block.kind === 'formula') return <div><MathText block text={block.latex} /><Conditions items={block.conditions} /></div>;
  if (block.kind === 'worked_example') return <div><p><MathText text={block.problem} /></p><ol>{block.steps.map((text, at) => <li key={at}><MathText text={text} /></li>)}</ol></div>;
  if (block.kind === 'table') return <table><thead><tr>{block.header.map((cell, at) => <th key={at}><MathText text={cell} /></th>)}</tr></thead><tbody>{block.rows.map((row, r) => <tr key={r}>{row.map((cell, c) => <td key={c}><MathText text={cell} /></td>)}</tr>)}</tbody></table>;
  if (block.kind === 'source_figure') return block.status === 'resolved' ? <SourceFigure block={block} /> : <p className="ss-note" role="status">{`Hình nguồn (${block.display_name}) chờ đối chiếu nên chưa hiển thị.`}</p>;
  if (block.kind === 'blocked_question') {
    return (
      <section className="ss-error" role="status" aria-label="Câu hỏi bị chặn">
        <p><strong>Câu hỏi bị chặn vì lỗi Toán đã phát hiện.</strong> Câu này không làm và không tính điểm; các phần khác của Cảnh vẫn học được.</p>
        <p><MathText text={block.prompt} /></p>
        <ul>{block.problems.map((problem, at) => <li key={at}><MathText text={mathifyGateText(problem)} /></li>)}</ul>
      </section>
    );
  }
  if (block.kind === 'pending_source') return <p className="ss-note" role="status">{`Phần này chờ đối chiếu hình nguồn (${block.figure_name}) nên chưa hiển thị. Các phần khác vẫn học được.`}</p>;
  if (block.kind === 'user_image') return <UserImage block={block} />;
  return null;
}

function Question({ scene, question, history, verified, proof, verifying, onChange }) {
  const [choice, setChoice] = useState('');
  const [text, setText] = useState('');
  const [problem, setProblem] = useState('');
  const state = questionHistory(history, question);
  const run = operation => { try { setProblem(''); onChange(operation); } catch (error) { setProblem(messageOf(error)); } };
  const submit = () => run(current => {
    // the attempt keeps the basis it was graded on (#70/#71): if that approval or proof stops counting later, the score
    // shown now is recomputed while this record still says what it was graded against
    const next = submitAttempt(current, scene.scene_id, question, question.kind === 'single_choice' ? { option_id: choice } : { text }, { verified, evidenceIds: proof ? [proof.evidence_id] : undefined });
    setChoice('');
    setText('');
    return next;
  });
  const optionText = id => question.options?.find(option => option.option_id === id)?.text;
  return (
    <section className="ss-form" aria-label={question.equivalent_of ? 'Câu kiểm tra lại' : 'Câu hỏi'}>
      <h3>{question.equivalent_of ? 'Câu kiểm tra lại (tương đương)' : 'Câu hỏi'}</h3>
      <p><MathText text={question.prompt} /></p>
      <p className="ss-note" aria-label="Căn cứ đáp án">{question.kind !== 'single_choice' ? 'Luyện tập: tự đối chiếu với lời giải.'
        : !verified ? 'Luyện tập · Đáp án chưa xác minh'
          : proof?.kind === 'teacher_confirmation' ? 'Đánh giá: đáp án do giáo viên duyệt (chữ ký khớp danh sách khóa giáo viên), không phải Cổng toán kiểm chứng.'
            : 'Đánh giá: đáp án đã được Cổng toán kiểm chứng.'}</p>
      {/* the proven statement names the answer, so it appears only after a first try or the opened solution (#70) */}
      {verified && proof?.statement && (state.attempts.length > 0 || state.solutionOpened
        ? <p className="ss-note"><MathText text={proofText(proof)} /></p>
        : <p className="ss-note">Mệnh đề máy đã chứng minh sẽ hiện sau khi bạn nộp lượt trả lời hoặc mở lời giải.</p>)}
      <Conditions items={question.conditions} />
      {question.kind === 'single_choice'
        ? <fieldset className="ss-field"><legend>Chọn một phương án</legend>
            {question.options.map(option => (
              <label key={option.option_id}><input type="radio" name={question.question_id} checked={choice === option.option_id} onChange={() => setChoice(option.option_id)} /> <MathText text={option.text} /></label>
            ))}
          </fieldset>
        : <label className="ss-field">Câu trả lời của bạn<textarea rows={3} value={text} onChange={event => setText(event.target.value)} /></label>}
      <div className="ss-actions">
        <button type="button" className="wb-btn wb-btn--primary" disabled={verifying} onClick={submit}>Nộp câu trả lời</button>
        {state.hintsOpened < question.hints.length && <button type="button" className="wb-btn" onClick={() => run(current => openHint(current, scene.scene_id, question, state.hintsOpened))}>{`Mở gợi ý ${state.hintsOpened + 1}`}</button>}
        {!state.solutionOpened && question.solution_steps.length > 0 && <button type="button" className="wb-btn" onClick={() => run(current => openSolution(current, scene.scene_id, question))}>Xem lời giải</button>}
      </div>
      {problem && <p className="ss-error" role="alert">{problem}</p>}
      {question.hints.slice(0, state.hintsOpened).map((hint, at) => <p key={at} className="ss-note">{`Gợi ý ${at + 1}: `}<MathText text={hint} /></p>)}
      {state.solutionOpened && <div aria-label="Lời giải"><strong>Lời giải</strong><ol>{question.solution_steps.map((step, at) => <li key={at}><MathText text={step} /></li>)}</ol></div>}
      {state.attempts.length > 0 && (
        <div className="ss-learn-history" aria-label="Lịch sử trả lời">
          {!verified && <p className="ss-note">Đáp án chưa xác minh nên không chấm đúng/sai và không tính điểm; hãy đối chiếu với lời giải.</p>}
          <ul className="ss-steps">{state.attempts.map((attempt, at) => (
            <li key={attempt.attempt_id}>{`Lượt ${at + 1}: `}<MathText text={attempt.response.option_id ? optionText(attempt.response.option_id) : attempt.response.text} />{` — ${attempt.recheck_of ? 'kiểm tra lại' : attempt.solution_seen ? 'trả lời sau khi xem lời giải' : 'tự giải, chưa xem lời giải'}${attempt.assessment_at_submission === 'correct' ? ' · Đúng' : attempt.assessment_at_submission === 'incorrect' ? ' · Chưa đúng' : ''}`}</li>
          ))}</ul>
        </div>
      )}
      {state.earlierVersionEntries > 0 && <p className="ss-note">Có {state.earlierVersionEntries} mục lịch sử của phiên bản cũ của câu này; chúng được giữ riêng.</p>}
    </section>
  );
}

/** A function figure: the learner confirms the problem first; then the gate checks one claim. Two separate statuses. */
function MachineCheck({ scene, blockIndex, block, history, onChange }) {
  const data = block.visual.data ?? {};
  // reopening shows the problem the learner last confirmed (their own words), not the figure's defaults
  const [problem, setProblem] = useState(() => checkState(history, scene.scene_id, blockIndex, '').problem
    ?? { expression: String(data.expression ?? ''), domain: String(data.domain ?? ''), conditions: String(data.conditions ?? '') });
  const [fingerprint, setFingerprint] = useState('');
  const [kind, setKind] = useState('derivative');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { let alive = true; problemFingerprint(problem).then(value => { if (alive) setFingerprint(value); }); return () => { alive = false; }; }, [problem]);
  const state = checkState(history, scene.scene_id, blockIndex, fingerprint);
  const result = checkLabel(state);
  const edit = field => event => setProblem({ ...problem, [field]: event.target.value });
  const check = async () => {
    setBusy(true);
    setError('');
    try {
      const claim = await verifyClaim({ expression: problem.expression.trim(), kind, label: label.trim() });
      onChange(current => recordCheck(current, scene.scene_id, blockIndex, fingerprint, { kind, expression: label.trim() }, claim));
    } catch (failure) { setError(`${messageOf(failure)} Đề bài bạn đã xác nhận vẫn được giữ.`); } finally { setBusy(false); }
  };
  return (
    <section className="ss-form ss-machine-check" aria-label="Kiểm tra bằng máy">
      <header className="ss-machine-check-head">
        <div><span className="ss-machine-check-eyebrow">Khám phá đồ thị</span><h3>Đồ thị hàm số</h3></div>
        <p>Nhập đúng đề bài rồi kiểm tra một kết quả toán học.</p>
      </header>
      <div className="ss-machine-check-step">
        <div className="ss-machine-check-step-head"><span className="ss-machine-check-number">1</span><div><h4>Xác nhận đề bài</h4><p>Kiểm tra hàm số và phạm vi trước khi tiếp tục.</p></div></div>
        <div className="ss-machine-check-fields">
          <label className="ss-field ss-machine-check-expression">Hàm số f(x)<input value={problem.expression} onChange={edit('expression')} /></label>
          <label className="ss-field">Miền xét<input value={problem.domain} placeholder="ví dụ ℝ" onChange={edit('domain')} /></label>
          <label className="ss-field">Điều kiện (nếu có)<input value={problem.conditions} onChange={edit('conditions')} /></label>
        </div>
        <div className="ss-machine-check-action"><p className={`ss-machine-check-status${state.confirmed ? ' ss-machine-check-status--done' : ''}`} aria-label="Trạng thái đề bài">{state.confirmed ? 'Đã xác nhận đề bài (bởi bạn, không phải giáo viên duyệt).' : 'Chưa xác nhận đề bài.'}</p><button type="button" className="wb-btn" disabled={!fingerprint} onClick={() => { try { setError(''); onChange(current => confirmProblem(current, scene.scene_id, blockIndex, problem, fingerprint)); } catch (failure) { setError(messageOf(failure)); } }}>Xác nhận đề bài</button></div>
      </div>
      <div className={`ss-machine-check-step${state.confirmed ? '' : ' ss-machine-check-step--waiting'}`}>
        <div className="ss-machine-check-step-head"><span className="ss-machine-check-number">2</span><div><h4>Kiểm tra kết quả của bạn</h4><p>Chọn mệnh đề, nhập kết quả rồi nhờ máy đối chiếu.</p></div></div>
        <div className="ss-machine-check-fields">
          <label className="ss-field">Mệnh đề cần máy kiểm tra
            <select value={kind} disabled={!state.confirmed} onChange={event => setKind(event.target.value)}>{CLAIM_KINDS.map(entry => <option key={entry.kind} value={entry.kind}>{entry.label}</option>)}</select>
          </label>
          <label className="ss-field">Kết quả của bạn<input value={label} disabled={!state.confirmed} placeholder={CLAIM_KINDS.find(entry => entry.kind === kind)?.example} onChange={event => setLabel(event.target.value)} /></label>
        </div>
        <div className="ss-machine-check-action"><p className="ss-note" aria-label="Trạng thái kiểm chứng">{result.text}</p><button type="button" className="wb-btn wb-btn--primary" disabled={!state.confirmed || busy || !label.trim()} title={state.confirmed ? undefined : 'Xác nhận đề bài trước khi nhờ máy kiểm tra'} onClick={check}>Kiểm tra bằng máy</button></div>
      </div>
      {error && <p className="ss-error" role="alert">{error}</p>}
    </section>
  );
}

/** Teacher approval of the scene, as the server checks it now (#71); never the math gate's verdict on an answer. */
function reviewText(scene, check) {
  const review = reviewState(scene);
  const at = value => new Date(value).toLocaleDateString('vi-VN');
  if (review.state === 'confirmed') {
    if (check?.status === 'valid') return `giáo viên đã duyệt bản này (${at(review.at)})`;
    if (check?.status === 'revoked') return `giáo viên đã thu hồi xác nhận (${at(check.revoked_at)}), chưa duyệt lại`;
    if (check?.status === 'key_not_listed') return 'xác nhận được ký bằng khóa không còn trong danh sách khóa giáo viên, coi là chưa duyệt';
    if (check?.status === 'invalid') return `xác nhận không còn hiệu lực, coi là chưa duyệt (${String(check.reason ?? '').replace(/\.$/, '')})`;
    return 'xác nhận của giáo viên chưa kiểm lại được, coi là chưa duyệt';
  }
  if (review.state === 'revoked' && review.reason === 'revoked_by_teacher') return `giáo viên đã thu hồi xác nhận (${at(review.at)}), chưa duyệt lại`;
  if (review.state === 'revoked') return `xác nhận cũ đã thu hồi (${at(review.at)}) vì nội dung đã sửa, chưa duyệt lại`;
  return 'chưa có giáo viên duyệt';
}

function Summary({ summary, approvedCount, total }) {
  return (
    <section className="ss-form" aria-label="Đánh giá và Luyện tập">
      <p><strong>Đánh giá:</strong> {summary.verified === 0 ? 'Chưa đủ dữ liệu đánh giá'
        : summary.answered === 0 ? `Chưa trả lời câu đánh giá nào (${summary.verified} câu đã kiểm chứng)`
          : `${summary.correct}/${summary.answered} câu đúng ở lần tự giải đầu (trên ${summary.verified} câu đã kiểm chứng)`}</p>
      <p><strong>Duyệt:</strong> {approvedCount}/{total} Cảnh được giáo viên duyệt; phần còn lại là bản nháp do AI hoặc người tạo, vẫn học được.</p>
      <p><strong>Luyện tập:</strong> {summary.practiceAttempts} lượt làm, không chấm điểm và không tính vào Đánh giá.</p>
    </section>
  );
}

/** Full-screen Learn. The lesson content is a snapshot taken on open; only the history store is written. */
/** Lời giảng of the block on screen (AI text, read by the browser's own voice on request). Shown only when the block has one. */
function Narration({ text, reviewed }) {
  const [voice, setVoice] = useState(null);
  const [speaking, setSpeaking] = useState(false);
  const synth = typeof window !== 'undefined' ? window.speechSynthesis : null;
  useEffect(() => {
    if (!synth) return undefined;
    const pick = () => setVoice(synth.getVoices().find(entry => entry.lang?.toLowerCase().startsWith('vi')) ?? null);
    pick();
    synth.addEventListener?.('voiceschanged', pick);
    return () => synth.removeEventListener?.('voiceschanged', pick);
  }, [synth]);
  useEffect(() => () => { synth?.cancel(); setSpeaking(false); }, [synth, text]);
  const toggle = () => {
    if (speaking) { synth.cancel(); setSpeaking(false); return; }
    const utterance = new SpeechSynthesisUtterance(speakableText(wrapBareMath(text)));
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.onend = utterance.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(utterance);
    setSpeaking(true);
  };
  return (
    <aside className="ss-learn-narration" aria-label="Lời giảng">
      <span className="ss-learn-narration-avatar" aria-hidden="true">GV</span>
      <div className="ss-learn-narration-bubble">
        <div className="ss-learn-narration-head">
          <strong>Lời giảng</strong>
          <span>{reviewed ? 'AI tạo · giáo viên đã xác nhận Cảnh này' : 'AI tạo · chưa có giáo viên duyệt'}</span>
          <button type="button" className="ss-learn-narration-voice" disabled={!voice} title={voice ? undefined : 'Máy này chưa có giọng đọc tiếng Việt'} onClick={toggle}>{speaking ? 'Dừng đọc' : 'Đọc to'}</button>
        </div>
        <p><MathText text={text} /></p>
      </div>
    </aside>
  );
}

/** Asked when "Về workspace" is pressed and the last answers cannot be stored: nothing is dropped until the person says so. "Ở lại" (or Escape) changes nothing. */
function LeaveUnsaved({ open, status, onStay, onDiscard, onRetry }) {
  const dialog = useRef(null);
  useEffect(() => {
    if (open && !dialog.current.open) dialog.current.showModal();
    if (!open && dialog.current.open) dialog.current.close();
  }, [open]);
  return (
    <dialog ref={dialog} className="wb-dialog" aria-labelledby="ss-learn-leave-title" onCancel={event => { event.preventDefault(); onStay(); }}>
      <h2 id="ss-learn-leave-title" className="wb-h3">Phần vừa học chưa được lưu</h2>
      {open && (
        <div className="wb-form">
          <p className="wb-meta">{`Còn ${status.pending} thao tác học (gợi ý, lời giải hoặc câu trả lời) chưa lưu được. Nếu về workspace lúc này, chúng sẽ mất.`}</p>
          {status.error && <p className="ss-error" role="alert">{messageOf(status.error)}</p>}
          <div className="wb-form-row">
            <button type="button" className="wb-btn" onClick={onStay}>Ở lại</button>
            <button type="button" className="wb-btn" onClick={onDiscard}>Bỏ phần chưa lưu, về workspace</button>
            <button type="button" className="wb-btn wb-btn--primary" disabled={status.saving} onClick={onRetry}>Lưu lại rồi về workspace</button>
          </div>
        </div>
      )}
    </dialog>
  );
}

export default function SelfStudyLearn({ record, versionId = null, onClose }) {
  const [version] = useState(() => structuredClone(learnVersion(record, versionId)));
  const scenes = version ? learnScenes(version) : [];
  const lessonId = record.lesson.lesson_id;
  const [history, setHistory] = useState(null);
  const [pos, setPos] = useState({ sceneIndex: 0, stepIndex: 0 });
  const [note, setNote] = useState('');
  const [saveStatus, setSaveStatus] = useState({ error: null, pending: 0, saving: false });
  const [loadError, setLoadError] = useState('');
  const [verifiedKeys, setVerifiedKeys] = useState(() => new Set());
  const [verifyNote, setVerifyNote] = useState('');
  const [proofs, setProofs] = useState({});
  const [approved, setApproved] = useState({}); // scene_id -> the server's check of the teacher's signature for this content (#71)
  const [verifying, setVerifying] = useState(true);
  const [leaving, setLeaving] = useState(false); // "Về workspace" pressed while something is still not stored: ask before it is dropped
  const status = useRef(saveStatus); // the newest save status, for an event handler that has waited for a save
  const writer = useRef(null);
  const scroller = useRef(null);
  const toc = useRef(null);
  const startWriter = loaded => {
    const onStatus = next => {
      status.current = next;
      setSaveStatus(next);
      if (!next.error && !next.saving) setLoadError(''); // what came back from the store now holds the earlier history too
    };
    writer.current = historyWriter(loaded, { onChange: setHistory, onStatus });
    setHistory(loaded);
  };

  useEffect(() => {
    if (!version) return;
    loadHistory(lessonId, version.version_id).then(loaded => {
      startWriter(loaded);
      const where = resolvePosition(scenes, loaded);
      setPos({ sceneIndex: where.sceneIndex, stepIndex: where.stepIndex });
      if (where.lost) setNote('Vị trí đã học trước đó không còn trong phiên bản này. Bạn bắt đầu từ đầu.');
    }, error => { setLoadError(messageOf(error)); startWriter(emptyHistory(lessonId, version.version_id)); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Evidence counts only after the server's math gate re-proves it for this question version; if it cannot be reached, the answer stays unverified.
  useEffect(() => {
    const questions = scenes.flatMap(entry => entry.blocks.filter(block => block.kind === 'question').map(block => block.question)).filter(question => !question.blocked && question.evidence?.length);
    let alive = true;
    (async () => {
      const keys = new Set();
      const shown = {};
      for (const question of questions) {
        try {
          // the stored fingerprint must still describe the text on screen; an altered record is never verified
          if (await questionFingerprint(question) !== question.question_fingerprint) { setVerifyNote('Một câu có nội dung không khớp dấu vân tay đã lưu; câu đó tính là luyện tập.'); continue; }
          const { evidence } = await verifyAssessment(question);
          // a machine proof and a teacher approval are both counted, and labelled apart; the machine's wins the label when both hold. A machine proof counts
          // only when the server, which re-judges it against this question, answered valid (FF1.2); nothing about the maths is decided on this side.
          const valid = acceptedEvidence(question, evidence);
          if (valid) { keys.add(`${question.question_id}:${question.question_fingerprint}`); shown[question.question_id] = valid; }
        } catch { if (alive) setVerifyNote('Chưa kiểm tra lại được bằng chứng đáp án với máy chủ; các câu đó tạm tính là luyện tập.'); }
      }
      if (alive) { setVerifiedKeys(keys); setProofs(shown); setVerifying(false); }
      try {
        const checks = [];
        for (const entry of scenes) {
          if (entry.confirmation && await sceneFingerprint(entry) === entry.content_fingerprint) checks.push({ token: entry.confirmation.token, scope: 'scene', subject_id: entry.scene_id, content_fingerprint: entry.content_fingerprint });
        }
        const { items } = checks.length ? await verifyConfirmations(checks) : { items: [] };
        if (alive) setApproved(Object.fromEntries(items.map(item => [item.subject_id, item])));
      } catch { if (alive) setVerifyNote(previous => previous || 'Chưa kiểm tra lại được xác nhận của giáo viên với máy chủ; các Cảnh được coi là chưa duyệt.'); }
    })();
    return () => { alive = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Show the change at once, then store it; saves run one after another, a change made during a save is never
  // dropped (#69), and a failure never hides the learning screen.
  const unsaved = needsLeaveWarning(saveStatus);
  useEffect(() => leaveGuard(unsaved, window), [unsaved]);
  // A step opens at its top (DR-H7). The main column is the scroller, so without this the offset left from the step just read would carry over to the next one
  // and hide its heading. The sidebar is a scroll box of its own (vertical, or horizontal on a narrow screen); it moves only as far as needed to show the open
  // part, and never moves the page.
  const ready = history !== null;
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = 0;
    const box = toc.current;
    const open = box?.querySelector('[aria-current="step"]');
    if (!box || !open) return;
    const outer = box.getBoundingClientRect();
    const inner = open.getBoundingClientRect();
    if (inner.top < outer.top || inner.bottom > outer.bottom + 1) box.scrollTop += inner.top - outer.top - 8;
    if (inner.left < outer.left || inner.right > outer.right + 1) box.scrollLeft += inner.left - outer.left - 8;
  }, [ready, pos.sceneIndex, pos.stepIndex]);
  const persist = next => writer.current.persist(next);
  const change = operation => writer.current.change(operation);
  const leave = async () => {
    if (needsLeaveWarning(status.current)) await writer.current.flush();
    if (needsLeaveWarning(status.current)) setLeaving(true); else onClose();
  };

  if (!version) return <div className="wb ss"><main className="ss-main"><p className="ss-error" role="alert">Chỉ học được từ Dàn ý đã xác nhận.</p><button type="button" className="wb-btn" onClick={onClose}>Về workspace</button></main></div>;
  if (!history) return <div className="wb ss"><main className="ss-main"><p className="ss-note" role="status">{loadError || 'Đang mở lịch sử học…'}</p></main></div>;

  const scene = scenes[pos.sceneIndex];
  const blocks = scene ? visibleBlocks(scene, history) : [];
  const stepIndex = Math.min(pos.stepIndex, Math.max(blocks.length - 1, 0));
  const go = (sceneIndex, step) => {
    setPos({ sceneIndex, stepIndex: step });
    persist(moveTo(writer.current.current, scenes[sceneIndex].scene_id, step));
  };
  const previous = () => (stepIndex > 0 ? go(pos.sceneIndex, stepIndex - 1) : pos.sceneIndex > 0 && go(pos.sceneIndex - 1, Math.max(visibleBlocks(scenes[pos.sceneIndex - 1], history).length - 1, 0)));
  const next = () => (stepIndex < blocks.length - 1 ? go(pos.sceneIndex, stepIndex + 1) : pos.sceneIndex < scenes.length - 1 && go(pos.sceneIndex + 1, 0));
  const block = blocks[stepIndex];
  const stepCount = Math.max(blocks.length, 1);
  const progress = scenes.length ? Math.round(((pos.sceneIndex + (stepIndex + 1) / stepCount) / scenes.length) * 100) : 0;

  return (
    <div className="wb ss ss-learn" aria-label="Học">
      <header className="ss-learn-header">
        <button type="button" className="ss-learn-back" onClick={leave}>← Về workspace</button>
        <div className="ss-learn-heading">
          <span className="ss-learn-heading-label">Bài học tự học</span>
          <h1>{record.lesson.title || 'Bài học tự học'}</h1>
        </div>
        <div className="ss-learn-header-meta">
          <span className="ss-learn-version" aria-label="Bản đang học">{confirmedVersionLabel(record, version)}</span>
          <span className={`ss-learn-save${saveStatus.error ? ' ss-learn-save--bad' : ''}`} role="status" aria-label="Lưu lịch sử học" title={saveNotice(saveStatus).consequence || undefined}>{saveNotice(saveStatus).text}</span>
        </div>
      </header>
      <div className="ss-learn-progress" role="progressbar" aria-label="Tiến độ bài học" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
      <div className="ss-learn-layout">
        <aside className="ss-learn-sidebar" aria-label="Tiến trình bài học" ref={toc}>
          <div className="ss-learn-sidebar-top">
            <span className="ss-learn-sidebar-label">Các phần trong bài</span>
            <strong>{scene ? `${pos.sceneIndex + 1} / ${scenes.length}` : `0 / ${scenes.length}`}</strong>
          </div>
          {scene && <nav aria-label="Các phần"><ol className="ss-learn-scenes">{scenes.map((entry, at) => (
            <li key={entry.scene_id}><button type="button" aria-current={at === pos.sceneIndex ? 'step' : undefined} onClick={() => go(at, 0)}><span className="ss-learn-scene-number">{String(at + 1).padStart(2, '0')}</span><span><MathText text={entry.title} /></span></button></li>
          ))}</ol></nav>}
          {scenes.length > 0 && <div className="ss-learn-summary"><Summary summary={assessmentSummary(history, scenes, verifiedKeys)} approvedCount={scenes.filter(entry => approved[entry.scene_id]?.status === 'valid').length} total={scenes.length} /></div>}
        </aside>
        <div className="ss-learn-column">
        <main className="ss-learn-main" ref={scroller}>
          <div className="ss-learn-notices">
            {note && <p className="ss-note" role="status">{note}</p>}
            {loadError && <div className="ss-error" role="alert"><p>{`Chưa đọc được lịch sử học đã lưu: ${loadError.replace(/[.\s]+$/, '')}. Những lượt đã lưu trước đây không mất; phần bạn học lúc này sẽ được ghép thêm vào khi lưu được.`}</p></div>}
            {saveStatus.error && <div className="ss-error" role="alert"><p>{messageOf(saveStatus.error)} {saveStatus.pending > 0 ? `Còn ${saveStatus.pending} thao tác học chưa lưu (gợi ý, lời giải hoặc câu trả lời); chúng vẫn còn trên màn hình. ${saveNotice(saveStatus).consequence}` : ''}</p><button type="button" className="wb-btn" onClick={() => writer.current.flush()}>Lưu lại lịch sử học</button></div>}
            {verifyNote && <p className="ss-note" role="status">{verifyNote}</p>}
          </div>
          {scenes.length === 0 && <p className="ss-note">Chưa có Cảnh nào học được. Dựng Cảnh ở workspace trước.</p>}
          {scene && <article className="ss-learn-card" aria-label={`Phần ${scene.title}`}>
            <div className="ss-learn-card-head">
              <div className="ss-learn-card-count">Phần {pos.sceneIndex + 1}/{scenes.length} · Nội dung {stepIndex + 1} trong {blocks.length}</div>
              <h2><MathText text={scene.title} /></h2>
              <div className="ss-learn-card-meta"><span>{STAGE_TEXT[scene.stage] ?? ''}{scene.status === 'needs_review' ? ' · Bản nháp, chưa được kiểm hết' : ''}</span><span aria-label="Nguồn gốc và duyệt">{`Nguồn: ${scene.origin === 'ai' ? 'AI tạo' : scene.origin === 'manual' ? 'đã sửa tay' : 'nhập từ bài cũ'} · ${reviewText(scene, approved[scene.scene_id])}`}</span></div>
            </div>
            <div className="ss-learn-block">
              {block?.kind === 'visual' && <SelfStudyVisual key={`visual-${scene.scene_id}-${scene.blocks.indexOf(block)}`} lessonId={lessonId} versionId={version.version_id} scene={scene} blockIndex={scene.blocks.indexOf(block)} />}
              {block?.kind === 'visual' && ['graph', 'bbt'].includes(block.visual.kind) && block.visual.data?.expression
                ? <MachineCheck key={`${scene.scene_id}-${scene.blocks.indexOf(block)}`} scene={scene} blockIndex={scene.blocks.indexOf(block)} block={block} history={history} onChange={change} />
                : block?.kind === 'question'
                ? <Question key={block.question.question_id} scene={scene} question={block.question} history={history} verified={!block.question.equivalent_of && verifiedKeys.has(`${block.question.question_id}:${block.question.question_fingerprint}`)} proof={proofs[block.question.question_id]} verifying={verifying} onChange={change} />
                : block && block.kind !== 'visual' && <Block block={block} />}
            </div>
          </article>}
        </main>
          {scene && typeof block?.narration === 'string' && block.narration.trim() && history && (
            // a question's Lời giảng may name the answer (AI text, a self-check has no option to test it against), so like the
            // proven statement (#70) it appears only after a first try or the opened solution
            block.kind !== 'question' || questionHistory(history, block.question).attempts.length > 0 || questionHistory(history, block.question).solutionOpened
              ? <Narration key={`${scene.scene_id}-${stepIndex}`} text={block.narration} reviewed={approved[scene.scene_id]?.status === 'valid'} />
              : <p className="ss-learn-narration-later">Lời giảng của câu này sẽ hiện sau khi bạn nộp lượt trả lời hoặc mở lời giải.</p>
          )}
        </div>
      </div>
      {scene && <footer className="ss-learn-footer">
        <button type="button" className="ss-learn-nav ss-learn-nav--previous" disabled={pos.sceneIndex === 0 && stepIndex === 0} onClick={previous}>← <span>Trước</span></button>
        <span className="ss-learn-footer-position">Bước {stepIndex + 1}/{blocks.length}</span>
        <button type="button" className="ss-learn-nav ss-learn-nav--next" disabled={pos.sceneIndex === scenes.length - 1 && stepIndex >= blocks.length - 1} onClick={next}><span>Tiếp</span> →</button>
      </footer>}
      <LeaveUnsaved open={leaving} status={saveStatus} onStay={() => setLeaving(false)} onDiscard={onClose} onRetry={leave} />
    </div>
  );
}
