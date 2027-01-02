import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeVersion, addOutlineItem, applyFactDecisions, confirmOutline, confirmScene, moveOutlineItem, newSelfStudyLesson,
  outlineProblem, removeItemSources, removeOutlineItem, reopenOutline, sourceChangeNotice, updateLessonInfo, updateOutlineItem, withLateEdits,
} from '../../shared/storage/selfStudy.js';
import { buildBackup, importSelfStudyBackup, listCourses, listSelfStudyLessons, loadCourse, loadSelfStudyLesson, saveSelfStudyLesson, separateCopy } from '../../shared/storage/selfStudyStore.js';
import { buildBackupBundle } from '../../shared/storage/selfStudyBackup.js';
import { buildSourcePack, describeLeftOutSources, SelfStudyOversizedPackError } from '../../shared/storage/selfStudySources.js';
import { deliverStep } from '../../shared/storage/selfStudyResults.js';
import { confirmedVersionLabel, confirmedVersions } from '../../shared/storage/selfStudyHistory.js';
import { latestRead, readFailureMessage } from './listRead.js';
import SelfStudyLearn from './SelfStudyLearn.jsx';
import { useBackupDownload } from './SelfStudyBackupConfirm.jsx';
import SelfStudyImportConfirm from './SelfStudyImportConfirm.jsx';
import SelfStudyItemSources from './SelfStudyItemSources.jsx';
import SelfStudyLeaveConfirm from './SelfStudyLeaveConfirm.jsx';
import SelfStudyScenes from './SelfStudyScenes.jsx';
import SelfStudySources from './SelfStudySources.jsx';
import SelfStudyCourse from './SelfStudyCourse.jsx';
import SelfStudyCourses from './SelfStudyCourses.jsx';
import SelfStudyConvert from './SelfStudyConvert.jsx';
import SelfStudyTasks from './SelfStudyTasks.jsx';
import DemoBanner from './DemoBanner.jsx';
import { DEMO_REPLAY, DEMO_REQUEST } from '../../shared/demo.js';
import '../workbench/workbench.css';
import './selfStudy.css';

const lines = text => text.split('\n');
const messageOf = error => error?.message || 'Có lỗi không xác định.';

/** Textarea that keeps what the teacher typed (blank lines included) while the record keeps clean entries. */
function ListField({ label, values, onChange, disabled, hint }) {
  const [text, setText] = useState(values.join('\n'));
  return (
    <label className="ss-field">{label}
      <textarea rows={3} value={text} disabled={disabled} placeholder={hint}
        onChange={event => { setText(event.target.value); onChange(lines(event.target.value)); }} />
    </label>
  );
}

/** Where the Bài học stands in the four-step flow, read from the record itself; a step button only scrolls to its section. */
function StudioSteps({ version, locked, problem, title, learnable, learnReady, onGo }) {
  const scenes = version.scenes?.length ?? 0;
  const steps = [
    { label: 'Thông tin Bài học', detail: title.trim() ? 'Đã đặt tên' : 'Chưa đặt tên', done: Boolean(title.trim()), target: 'Thông tin Bài học' },
    { label: 'Dàn ý', detail: `${version.items.length} Mục, ${locked ? 'đã xác nhận' : 'bản nháp'}`, done: locked, target: version.items.length ? 'Các Mục của Dàn ý' : 'Tạo Dàn ý bằng AI' },
    { label: 'Cảnh học', detail: locked ? `${scenes} Cảnh` : 'Mở sau khi xác nhận Dàn ý', done: locked && scenes > 0, target: locked ? 'Cảnh học' : null },
    { label: 'Học', detail: !learnable.length ? 'Cần Dàn ý đã xác nhận' : !learnReady ? 'Lưu trước khi học' : locked && scenes === 0 ? 'Chưa có Cảnh để học' : 'Sẵn sàng', done: false, target: null },
  ];
  const current = steps.findIndex(step => !step.done);
  const next = !locked
    ? (version.items.length === 0 ? 'Việc tiếp theo: tạo Dàn ý bằng AI ở phần dưới, hoặc bấm «Thêm Mục» để tự soạn.'
      : problem ? `Việc tiếp theo: ${problem} Sửa xong thì bấm «Xác nhận Dàn ý».` : 'Việc tiếp theo: đọc lại các Mục rồi bấm «Xác nhận Dàn ý».')
    : scenes === 0 ? 'Việc tiếp theo: chọn Mục và tạo Cảnh ở phần Cảnh học.'
      : 'Việc tiếp theo: đọc và duyệt từng Cảnh, rồi bấm «Học» để học thử.';
  return (
    <nav className="ss-flow" aria-label="Các bước soạn">
      <ol>
        {steps.map((step, index) => {
          const state = step.done ? 'done' : index === current ? 'current' : 'todo';
          const body = <><span className="ss-flow-num" aria-hidden="true">{step.done ? '✓' : index + 1}</span><span className="ss-flow-text"><strong>{step.label}</strong><small>{step.detail}</small></span></>;
          return (
            <li key={step.label} className={`ss-flow-step ss-flow-step--${state}`} aria-current={state === 'current' ? 'step' : undefined}>
              {step.target
                ? <button type="button" aria-label={`Đi tới bước ${index + 1}, ${step.label}: ${step.detail}`} onClick={() => onGo(step.target)}>{body}</button>
                : <div aria-label={`Bước ${index + 1}, ${step.label}: ${step.detail}`}>{body}</div>}
            </li>
          );
        })}
      </ol>
      <p className="ss-flow-next">{next}</p>
    </nav>
  );
}

function ItemEditor({ item, index, count, disabled, rejection, onChange, onMove, onRemove, onApplySources, onRemoveSources }) {
  return (
    <li className="ss-item" aria-label={`Mục ${index + 1}`}>
      <div className="ss-item-head">
        <strong>Mục {index + 1}</strong>
        <button type="button" className="wb-btn wb-btn--quiet" disabled={disabled || index === 0} aria-label={`Đưa Mục ${index + 1} lên`} onClick={() => onMove(index - 1)}>Lên</button>
        <button type="button" className="wb-btn wb-btn--quiet" disabled={disabled || index === count - 1} aria-label={`Đưa Mục ${index + 1} xuống`} onClick={() => onMove(index + 1)}>Xuống</button>
        <button type="button" className="wb-btn wb-btn--quiet" disabled={disabled} aria-label={`Xóa Mục ${index + 1}`} onClick={onRemove}>Xóa</button>
      </div>
      <label className="ss-field">Tiêu đề Mục {index + 1}
        <input value={item.title} disabled={disabled} onChange={event => onChange({ title: event.target.value })} />
      </label>
      <ListField label={`Các ý của Mục ${index + 1} (mỗi dòng một ý)`} values={item.points} disabled={disabled} onChange={points => onChange({ points })} />
      {item.source_refs.some(ref => ref?.display_name) && (
        <p className="ss-note" aria-label={`Nguồn của Mục ${index + 1}`}>
          {`Nguồn: ${item.source_refs.filter(ref => ref?.display_name).map(ref => `${ref.display_name} (${ref.locator ? `${ref.locator.kind === 'slide' ? 'Slide' : 'Trang'} ${ref.locator.index}` : 'toàn tài liệu'})`).join('; ')}. Bản nháp: hãy đối chiếu với tài liệu trước khi xác nhận.`}
        </p>
      )}
      <SelfStudyItemSources item={item} index={index} disabled={disabled} rejection={rejection} onApply={onApplySources} onRemove={onRemoveSources} />
    </li>
  );
}

/** One lesson as it is on screen (it may not be saved yet), ready for `offer` of useBackupDownload. The sources it cites go along when this browser keeps them (#84). */
async function lessonBackup(record) {
  const filename = `dan-y-tu-hoc-${record.lesson.lesson_id.slice(0, 8)}.json`;
  try {
    const pack = await buildSourcePack([record]);
    return { text: JSON.stringify(buildBackupBundle([record], [], [], pack), null, 2), filename, missing: pack.missing };
  } catch (failure) {
    return { text: JSON.stringify(buildBackupBundle([record], [], [], { sources: [], assets: [] }), null, 2), filename, failure: messageOf(failure) };
  }
}

function Editor({ initial, said, onSeparate, onBack }) {
  const [record, setRecord] = useState(initial);
  const [saveState, setSaveState] = useState(initial.lesson.revision === 0 ? 'unsaved' : 'saved'); // saved | saving | unsaved
  const [confirming, setConfirming] = useState(false); // the Dàn ý is being written as confirmed: its fields close at once, a change typed now could not be kept
  const [error, setError] = useState('');
  const [conflict, setConflict] = useState(''); // the refusal of a write because another tab stored a newer copy: it comes with a way to keep both
  const [learning, setLearning] = useState(false);
  const [chosenVersionId, setChosenVersionId] = useState(null); // null: the newest confirmed version
  // Versions already written to this browser. A confirmed version never changes, so one of them can be learnt while the draft on top of it is unsaved.
  const persistedVersionIds = useRef(new Set(initial.lesson.revision === 0 ? [] : initial.versions.map(entry => entry.version_id)));
  const [rejections, setRejections] = useState({}); // item_id -> what the server said about the Mục it left out of the newest scenes request (W9)
  const [handled, setHandled] = useState({}); // item_id -> the scenes task whose refusal of that Mục was dealt with here; a newer task speaks for itself
  const rejectedBy = useRef(null);
  const handledRef = useRef(handled);
  handledRef.current = handled;
  const [notice, setNotice] = useState(said);
  const [leaving, setLeaving] = useState(false); // "Danh sách" pressed over unsaved work: ask first
  const touched = useRef(false); // typed or pressed anything below the header, in the lesson or in an AI form
  const recordRef = useRef(record);
  const writing = useRef(null); // the write that is running: { edits: operations made on screen since it began, done }
  const mainRef = useRef(null);
  recordRef.current = record;
  const [offerBackup, backupDialog] = useBackupDownload(setNotice);
  const downloadLesson = async () => offerBackup(await lessonBackup(recordRef.current));

  const version = activeVersion(record);
  const locked = version.outline_status === 'confirmed';
  const closed = locked || confirming;
  const problem = outlineProblem(version);

  useEffect(() => {
    if (saveState === 'saved') return undefined;
    const handler = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveState]);

  // Every edit keeps the open record; a failed operation never drops what is on screen. While a write is running the edit is also handed to
  // `save`, which runs it a second time: an ID a later edit refers to must come from outside the operation (see "Thêm Mục").
  const apply = useCallback(operation => {
    try {
      recordRef.current = operation(recordRef.current);
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
    setRecord(recordRef.current);
    setError('');
    if (writing.current) writing.current.edits.push(operation); else setSaveState('unsaved');
    return true;
  }, []);
  const editInfo = changes => apply(current => updateLessonInfo(current, changes));

  // The stored copy replaces the one on screen, because it may bring what the screen does not show yet (an AI result, a confirmation).
  // What was edited meanwhile goes on top of it, and the status says "Chưa lưu" again.
  const save = useCallback(candidate => {
    const edits = [];
    const store = async () => {
      setSaveState('saving');
      try {
        const saved = await saveSelfStudyLesson(candidate);
        persistedVersionIds.current = new Set(saved.versions.map(entry => entry.version_id));
        const { record: next, refused } = withLateEdits(saved, edits);
        recordRef.current = next;
        setRecord(next);
        setSaveState(edits.length ? 'unsaved' : 'saved');
        setError(refused);
        return true;
      } catch (failure) {
        setSaveState('unsaved');
        setError(messageOf(failure));
        setConflict(failure?.reason === 'conflict' ? messageOf(failure) : '');
        return false;
      } finally {
        writing.current = null;
      }
    };
    writing.current = { edits, done: store() };
    return writing.current.done;
  }, []);

  // One write at a time: what is built to be written next starts from here, or it would be refused as a change made in another tab.
  const settled = useCallback(async () => {
    while (writing.current) await writing.current.done;
    return recordRef.current;
  }, []);

  // An applied AI result is stored in this browser first, with its "applied" mark in the same write (#78);
  // the server hears about it only after that succeeds. build(payload, record) returns the next record.
  const deliver = useCallback((task, step, build, expectedKind) => deliverStep(task, step, settled, build, async next => {
    if (!(await save(next))) throw new Error('Chưa lưu được vào trình duyệt nên chưa áp dụng. Kết quả AI vẫn còn trên máy chủ.');
  }, expectedKind), [save, settled]);

  const confirmSceneContent = useCallback(async (sceneId, signed) => {
    try {
      return await save(confirmScene(await settled(), sceneId, signed));
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
  }, [save, settled]);

  const confirm = async () => {
    setConfirming(true);
    try {
      if (await save(confirmOutline(recordRef.current))) setNotice('');
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setConfirming(false);
    }
  };

  // Another tab stored a newer copy: this one becomes a lesson of its own, so both stay. The editor then starts again on it, since the panels below
  // belong to one lesson ID; its fields are closed meanwhile, like while the Dàn ý is being confirmed.
  const saveSeparately = async () => {
    setConfirming(true);
    try {
      if (await save(separateCopy(await settled()))) onSeparate(recordRef.current);
    } finally {
      setConfirming(false);
    }
  };

  // W9: the sources of one Mục change and are written at once. `save` seals the fingerprints and writes `source_refs` with them in ONE
  // transaction; if the write fails the change stays on screen, marked unsaved, and nothing half-written is in the store.
  const changeSources = useCallback(async (itemId, operation, what) => {
    if (!apply(operation)) return false;
    const next = await settled();
    if (!(await save(next))) return false;
    setRejections(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId)));
    setHandled(current => ({ ...current, [itemId]: rejectedBy.current }));
    setNotice(sourceChangeNotice(next, itemId, what));
    return true;
  }, [apply, save, settled]);
  const onRejected = useCallback((entries, taskId) => {
    rejectedBy.current = taskId;
    const dealt = entry => handledRef.current[entry.item_id] && handledRef.current[entry.item_id] === taskId; // already updated here after this very request
    setRejections(Object.fromEntries(entries.filter(entry => !dealt(entry)).map(entry => [entry.item_id, entry])));
  }, []);

  const learnable = confirmedVersions(record);
  const learnId = learnable.some(entry => entry.version_id === chosenVersionId) ? chosenVersionId : learnable[0]?.version_id;
  const learnReady = Boolean(learnId) && persistedVersionIds.current.has(learnId) && saveState !== 'saving';
  if (learning) return <SelfStudyLearn record={record} versionId={learnId} onClose={() => setLearning(false)} />;

  const statusText = saveState === 'saving' ? 'Đang lưu…' : saveState === 'saved' ? 'Đã lưu' : 'Chưa lưu';

  return (
    <div className="wb ss ss-studio">
      <header className="ss-bar">
        <button type="button" className="wb-btn" onClick={() => (saveState === 'unsaved' && touched.current ? setLeaving(true) : onBack())} disabled={saveState === 'saving'}>Danh sách</button>
        <h1>Dàn ý tự học</h1>
        <span className={`ss-status ${saveState === 'unsaved' ? 'ss-status--bad' : ''}`} role="status">{statusText}</span>
        <span className="ss-status">{locked ? 'Dàn ý đã xác nhận' : 'Dàn ý nháp'}</span>
        <button type="button" className="wb-btn" onClick={downloadLesson}>Tải bản sao lưu</button>
        {learnable.length > 1 && (
          <select aria-label="Bản để học" value={learnId} onChange={event => setChosenVersionId(event.target.value)}>
            {learnable.map(entry => <option key={entry.version_id} value={entry.version_id}>{confirmedVersionLabel(record, entry)}</option>)}
          </select>
        )}
        {learnable.length > 0 && <button type="button" className="wb-btn wb-btn--primary" disabled={!learnReady} title={learnReady ? undefined : 'Lưu Bài học trước khi học'} onClick={() => setLearning(true)}>Học</button>}
        <button type="button" className="wb-btn" disabled={saveState !== 'unsaved'} onClick={() => save(recordRef.current)}>Lưu</button>
        {locked
          ? <button type="button" className="wb-btn wb-btn--primary" onClick={() => apply(reopenOutline)}>Sửa tiếp</button>
          : <button type="button" className="wb-btn wb-btn--primary" disabled={Boolean(problem) || saveState === 'saving'} title={problem || undefined} onClick={confirm}>Xác nhận Dàn ý</button>}
      </header>
      <main className="ss-main" ref={mainRef} onInputCapture={() => { touched.current = true; }} onClickCapture={() => { touched.current = true; }}>
        <StudioSteps version={version} locked={locked} problem={problem} title={record.lesson.title} learnable={learnable} learnReady={learnReady}
          onGo={label => {
            const target = mainRef.current?.querySelector(`section[aria-label="${label}"]`);
            const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
            target?.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'start' });
          }} />
        <DemoBanner />
        {error && (
          <div className="ss-error" role="alert">
            <p>{error}{error === conflict && ' Chọn "Lưu thành Bài học riêng" để giữ cả hai bản. Muốn lấy bản ở tab kia thì về danh sách mà không lưu, rồi mở lại Bài học.'}</p>
            {error === conflict && <button type="button" className="wb-btn wb-btn--primary" disabled={saveState === 'saving'} onClick={saveSeparately}>Lưu thành Bài học riêng</button>}
            <button type="button" className="wb-btn" onClick={downloadLesson}>Tải bản sao lưu</button>
            <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setError('')}>Đóng</button>
          </div>
        )}
        {notice && <p className="ss-note" role="status">{notice}</p>}
        <section className="ss-form" aria-label="Thông tin Bài học">
          <h2>Thông tin Bài học</h2>
          <label className="ss-field">Tên Bài học
            <input value={record.lesson.title} disabled={closed} onChange={event => editInfo({ title: event.target.value })} />
          </label>
          <ListField label="Mục tiêu (mỗi dòng một mục tiêu)" values={record.lesson.goals} disabled={closed} onChange={goals => editInfo({ goals })} />
          <ListField label="Trình độ / kiến thức đầu vào (mỗi dòng một ý)" values={record.lesson.prerequisite_notes} disabled={closed} onChange={notes => editInfo({ prerequisite_notes: notes })} />
          <div className="ss-row">
            <label className="ss-field">Ngôn ngữ (có thể bỏ trống)
              <input value={record.lesson.language ?? ''} disabled={closed} onChange={event => editInfo({ language: event.target.value })} />
            </label>
            <label className="ss-field">Thời lượng, phút (có thể bỏ trống)
              <input inputMode="numeric" value={record.lesson.duration_minutes ?? ''} disabled={closed}
                onChange={event => {
                  const raw = event.target.value.trim();
                  editInfo({ duration_minutes: raw === '' ? null : Number(raw) });
                }} />
            </label>
          </div>
        </section>
        <SelfStudyTasks record={record} locked={locked} onDeliver={deliver} />
        <section className="ss-form" aria-label="Các Mục của Dàn ý">
          <h2>Các Mục của Dàn ý</h2>
          <ol className="ss-items">
            {version.items.map((item, index) => (
              <ItemEditor key={item.item_id} item={item} index={index} count={version.items.length} disabled={closed} rejection={rejections[item.item_id]}
                onApplySources={decisions => changeSources(item.item_id, current => applyFactDecisions(current, item.item_id, decisions), 'Đã cập nhật dữ kiện của')}
                onRemoveSources={() => changeSources(item.item_id, current => removeItemSources(current, item.item_id), 'Đã gỡ nguồn khỏi')}
                onChange={changes => apply(current => updateOutlineItem(current, item.item_id, changes))}
                onMove={target => apply(current => moveOutlineItem(current, item.item_id, target))}
                onRemove={() => apply(current => removeOutlineItem(current, item.item_id))} />
            ))}
          </ol>
          {version.items.length === 0 && <p className="ss-note">Chưa có Mục nào. Thêm Mục đầu tiên cho Dàn ý.</p>}
          <button type="button" className="wb-btn" disabled={closed} onClick={() => { const item_id = crypto.randomUUID(); apply(current => addOutlineItem(current, { item_id })); }}>Thêm Mục</button>
        </section>
        {locked && <SelfStudyScenes record={record} saved={saveState === 'saved'} onEdit={apply} onDeliver={deliver} onConfirmScene={confirmSceneContent} onRejected={onRejected} onReopen={() => apply(reopenOutline)} fixedItems={handled} />}
        {locked && <SelfStudySources record={record} onEdit={apply} />}
        {locked && <p className="ss-note">Dàn ý đã xác nhận được giữ nguyên. "Sửa tiếp" tạo một bản nháp mới; bản đã xác nhận vẫn còn.</p>}
      </main>
      {backupDialog}
      <SelfStudyLeaveConfirm open={leaving} busy={saveState === 'saving'} error={error} onStay={() => setLeaving(false)} onDiscard={onBack}
        onSave={async () => { if (await save(recordRef.current)) onBack(); }} />
    </div>
  );
}

export default function SelfStudyOutline({ onClose }) {
  const [lessons, setLessons] = useState(null);
  const [confirmedRecords, setConfirmedRecords] = useState([]); // full records of the lessons the multi-lesson run can use (T12)
  const [courses, setCourses] = useState([]); // full Khóa học (#81, #74)
  const [open, setOpen] = useState(null); // a record in the editor
  const [said, setSaid] = useState(''); // what the editor says when it opens on a copy saved as a lesson of its own
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState(''); // only a failed read of the list; refresh() never touches `error` (#97)
  const [notice, setNotice] = useState('');
  const [heldImport, setHeldImport] = useState(null); // a backup with sources over the ceilings, waiting for the person's answer: { filename, text, leftOut } (FF2)
  const [importing, setImporting] = useState(false);
  const picker = useRef(null);
  const reads = useRef(latestRead());
  const [offerBackup, backupDialog] = useBackupDownload(setNotice);

  const refresh = useCallback(async () => {
    const isCurrent = reads.current.begin();
    try {
      const summaries = await listSelfStudyLessons();
      const records = [];
      for (const summary of summaries.filter(entry => entry.outline_status === 'confirmed')) {
        try { records.push(await loadSelfStudyLesson(summary.lesson_id)); } catch { /* a damaged record is not offered for generation */ }
      }
      const found = [];
      for (const summary of await listCourses()) {
        try { found.push(await loadCourse(summary.course_id)); } catch { /* a damaged Course is not offered */ }
      }
      if (!isCurrent()) return; // a newer read has started: this one must not put back older data
      setLessons(summaries);
      setConfirmedRecords(records);
      setCourses(found);
      setReadError('');
    } catch (failure) {
      if (!isCurrent()) return;
      setLessons([]);
      setReadError(readFailureMessage(failure));
    }
  }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const openLesson = async lessonId => {
    try {
      setOpen(await loadSelfStudyLesson(lessonId));
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  const downloadFull = async () => {
    try {
      const { text, missingSources } = await buildBackup((lessons ?? []).map(entry => entry.lesson_id));
      offerBackup({ text, filename: 'tu-hoc-day-du.json', missing: missingSources });
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  const runImport = async (text, filename, options = {}) => {
    try {
      const result = await importSelfStudyBackup(text, options);
      const parts = [`Đã nhập ${result.imported} Bài học`];
      if (result.same) parts.push(`${result.same} đã có sẵn, giữ nguyên`);
      if (result.conflicts.length) parts.push(`${result.conflicts.length} trùng ID nhưng khác nội dung nên giữ bản trên máy: ${result.conflicts.map(entry => entry.title || entry.lesson_id).join(', ')}`);
      if (result.courses) parts.push(`Khóa học: ${result.courses.imported} mới, ${result.courses.same} đã có sẵn${result.courses.conflicts.length ? `, ${result.courses.conflicts.length} khác nội dung nên giữ bản trên máy` : ''}`);
      if (result.history) parts.push(`lịch sử học: ${result.history.imported} phiên bản được gộp thêm, ${result.history.same} không đổi${result.history.skipped ? `, ${result.history.skipped} bỏ qua vì phiên bản Bài học không khớp` : ''}`);
      if (result.sources) {
        const { imported, same, conflicts, missing, left_out: leftOut = [] } = result.sources;
        parts.push(`nguồn tài liệu: ${imported} được thêm, ${same} không đổi${conflicts.length ? `, ${conflicts.length} khác với bản trên máy nên giữ bản trên máy: ${conflicts.map(entry => entry.display_name).join(', ')}` : ''}`);
        if (leftOut.length) parts.push(`${leftOut.length} nguồn bị bỏ vì vượt trần dung lượng (nội dung của chúng không được đọc hay kiểm hash; tệp sao lưu của bạn không đổi): ${describeLeftOutSources(leftOut).join('; ')}`);
        const left = new Set(leftOut.map(entry => entry.source_id));
        const others = missing.filter(entry => !left.has(entry.source_id));
        if (others.length) parts.push(`${others.length} nguồn được trích dẫn mà tệp sao lưu và máy này chưa có (đủ), nên chưa mở được bản gốc/trang/vùng cắt của: ${others.map(entry => entry.display_name).join(', ')}`);
      }
      setNotice(`${parts.join('; ')}.`);
      setError('');
      await refresh();
    } catch (failure) {
      if (failure instanceof SelfStudyOversizedPackError && !options.leaveOutOversizedSources && failure.leftOut.length) {
        setNotice('');
        setError('');
        setHeldImport({ filename, text, leftOut: failure.leftOut }); // nothing was written; the person decides
        return;
      }
      setNotice('');
      setError(messageOf(failure));
    }
  };

  const importChosen = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await runImport(await file.text(), file.name);
  };

  const confirmPartialImport = async () => {
    const { text, filename } = heldImport;
    setImporting(true);
    try { await runImport(text, filename, { leaveOutOversizedSources: true }); } finally { setImporting(false); setHeldImport(null); }
  };

  if (open) {
    return <Editor key={open.lesson.lesson_id} initial={open} said={said} onBack={() => { setOpen(null); setSaid(''); refresh(); }}
      onSeparate={copy => { setSaid(`Đã lưu thành Bài học riêng «${copy.lesson.title}». Bài học ở tab kia và lịch sử học của nó không đổi.`); setOpen(copy); }} />;
  }
  return (
    <div className="wb ss ss-studio">
      <header className="ss-bar">
        <button type="button" className="wb-btn" onClick={onClose}>Bàn làm việc</button>
        <h1>Bài học tự học</h1>
        <button type="button" className="wb-btn" disabled={!lessons?.length} onClick={downloadFull}>Tải sao lưu đầy đủ</button>
        <button type="button" className="wb-btn" onClick={() => picker.current?.click()}>Nhập bản sao lưu</button>
        <input ref={picker} type="file" accept="application/json,.json" className="wb-hidden" tabIndex={-1} aria-label="Nhập tệp sao lưu JSON" onChange={importChosen} />
        <button type="button" className="wb-btn" onClick={() => setConverting(!converting)}>Chuyển từ Bài giảng cũ</button>
        {DEMO_REPLAY && <button type="button" className="wb-btn" onClick={() => setOpen(updateLessonInfo(newSelfStudyLesson(), { title: DEMO_REQUEST.title, goals: DEMO_REQUEST.goals }))}>Bài học mẫu (demo)</button>}
        <button type="button" className="wb-btn wb-btn--primary" onClick={() => setOpen(newSelfStudyLesson())}>Bài học mới</button>
      </header>
      <main className="ss-main">
        <DemoBanner />
        {error && <div className="ss-error" role="alert"><p>{error}</p></div>}
        {readError && <div className="ss-error" role="alert"><p>{readError}</p></div>}
        {notice && <p className="ss-note" role="status">{notice}</p>}
        {lessons === null && <p className="ss-note">Đang đọc các Bài học đã lưu…</p>}
        {lessons?.length === 0 && !readError && <p className="ss-note">Chưa có Bài học tự học nào trên máy này.</p>}
        {converting && <SelfStudyConvert onCreated={refresh} onClose={() => setConverting(false)} />}
        {lessons?.length > 0 && <SelfStudyCourses lessons={lessons} courses={courses} onChanged={refresh} />}
        {(confirmedRecords.length > 1 || (courses.length > 0 && confirmedRecords.length > 0)) && <SelfStudyCourse records={confirmedRecords} courses={courses} onApplied={refresh} />}
        {lessons?.length > 0 && (
          <ul className="ss-list" aria-label="Bài học tự học đã lưu">
            {lessons.map(lesson => (
              <li key={lesson.lesson_id}>
                <button type="button" className="wb-btn wb-btn--quiet ss-grow" onClick={() => openLesson(lesson.lesson_id)}>{lesson.title || 'Bài học chưa đặt tên'}</button>
                <span className="ss-status">{lesson.items} Mục · {lesson.outline_status === 'confirmed' ? 'Dàn ý đã xác nhận' : 'Dàn ý nháp'}</span>
              </li>
            ))}
          </ul>
        )}
      </main>
      {backupDialog}
      <SelfStudyImportConfirm held={heldImport} busy={importing} onConfirm={confirmPartialImport} onCancel={() => { setHeldImport(null); setNotice('Đã hủy, chưa nhập gì.'); }} />
    </div>
  );
}
