import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  activeVersion, addOutlineItem, applyFactDecisions, confirmOutline, confirmScene, moveOutlineItem, newSelfStudyLesson,
  outlineProblem, removeItemSources, removeOutlineItem, reopenOutline, sourceChangeNotice, updateLessonInfo, updateOutlineItem,
} from '../../shared/storage/selfStudy.js';
import { buildBackup, importSelfStudyBackup, listCourses, listSelfStudyLessons, loadCourse, loadSelfStudyLesson, saveSelfStudyLesson } from '../../shared/storage/selfStudyStore.js';
import { buildBackupBundle } from '../../shared/storage/selfStudyBackup.js';
import { buildSourcePack } from '../../shared/storage/selfStudySources.js';
import { deliverStep } from '../../shared/storage/selfStudyResults.js';
import { confirmedVersionLabel, confirmedVersions } from '../../shared/storage/selfStudyHistory.js';
import SelfStudyLearn from './SelfStudyLearn.jsx';
import SelfStudyItemSources from './SelfStudyItemSources.jsx';
import SelfStudyScenes from './SelfStudyScenes.jsx';
import SelfStudySources from './SelfStudySources.jsx';
import SelfStudyCourse from './SelfStudyCourse.jsx';
import SelfStudyCourses from './SelfStudyCourses.jsx';
import SelfStudyConvert from './SelfStudyConvert.jsx';
import SelfStudyTasks from './SelfStudyTasks.jsx';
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

/** One lesson as it is on screen (it may not be saved yet). The sources it cites go along when this browser keeps them (#84); a failure there never blocks the download. */
async function download(record, report = () => {}) {
  let pack = { sources: [], assets: [], missing: [] };
  try { pack = await buildSourcePack([record]); } catch (failure) { report(`Đã tải bản sao lưu nhưng không kèm nguồn tài liệu: ${messageOf(failure)}`); }
  saveText(JSON.stringify(buildBackupBundle([record], [], [], pack), null, 2), `dan-y-tu-hoc-${record.lesson.lesson_id.slice(0, 8)}.json`);
  if (pack.missing.length) report(`Đã tải bản sao lưu. ${pack.missing.length} nguồn tài liệu của Bài học này chưa có (đủ) bản sao trên máy nên không nằm (đủ) trong tệp: ${pack.missing.map(entry => entry.display_name).join(', ')}.`);
}

function saveText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function Editor({ initial, onBack }) {
  const [record, setRecord] = useState(initial);
  const [saveState, setSaveState] = useState(initial.lesson.revision === 0 ? 'unsaved' : 'saved'); // saved | saving | unsaved
  const [error, setError] = useState('');
  const [learning, setLearning] = useState(false);
  const [chosenVersionId, setChosenVersionId] = useState(null); // null: the newest confirmed version
  // Versions already written to this browser. A confirmed version never changes, so one of them can be learnt while the draft on top of it is unsaved.
  const persistedVersionIds = useRef(new Set(initial.lesson.revision === 0 ? [] : initial.versions.map(entry => entry.version_id)));
  const [rejections, setRejections] = useState({}); // item_id -> what the server said about the Mục it left out of the newest scenes request (W9)
  const [handled, setHandled] = useState({}); // item_id -> the scenes task whose refusal of that Mục was dealt with here; a newer task speaks for itself
  const rejectedBy = useRef(null);
  const handledRef = useRef(handled);
  handledRef.current = handled;
  const [notice, setNotice] = useState('');
  const recordRef = useRef(record);
  recordRef.current = record;

  const version = activeVersion(record);
  const locked = version.outline_status === 'confirmed';
  const problem = outlineProblem(version);

  useEffect(() => {
    if (saveState === 'saved') return undefined;
    const handler = event => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [saveState]);

  // Every edit keeps the open record; a failed operation never drops what is on screen.
  const apply = useCallback(operation => {
    try {
      setRecord(operation(recordRef.current));
      setSaveState('unsaved');
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  }, []);

  const save = useCallback(async candidate => {
    setSaveState('saving');
    try {
      const saved = await saveSelfStudyLesson(candidate);
      persistedVersionIds.current = new Set(saved.versions.map(entry => entry.version_id));
      setRecord(saved);
      setSaveState('saved');
      setError('');
      return true;
    } catch (failure) {
      setSaveState('unsaved');
      setError(messageOf(failure));
      return false;
    }
  }, []);

  // An applied AI result is stored in this browser first, with its "applied" mark in the same write (#78);
  // the server hears about it only after that succeeds. build(payload, record) returns the next record.
  const deliver = useCallback((task, step, build, expectedKind) => deliverStep(task, step, () => recordRef.current, build, async next => {
    if (!(await save(next))) throw new Error('Chưa lưu được vào trình duyệt nên chưa áp dụng. Kết quả AI vẫn còn trên máy chủ.');
  }, expectedKind), [save]);

  const confirmSceneContent = useCallback(async (sceneId, signed) => {
    try {
      return await save(confirmScene(recordRef.current, sceneId, signed));
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
  }, [save]);

  const confirm = async () => {
    try {
      if (await save(confirmOutline(recordRef.current))) setNotice('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  // W9: the sources of one Mục change and are written at once. `save` seals the fingerprints and writes `source_refs` with them in ONE
  // transaction; if the write fails the change stays on screen, marked unsaved, and nothing half-written is in the store.
  const changeSources = useCallback(async (itemId, operation, what) => {
    let next;
    try {
      next = operation(recordRef.current);
    } catch (failure) {
      setError(messageOf(failure));
      return false;
    }
    recordRef.current = next;
    setRecord(next);
    setSaveState('unsaved');
    if (!(await save(next))) return false;
    setRejections(current => Object.fromEntries(Object.entries(current).filter(([id]) => id !== itemId)));
    setHandled(current => ({ ...current, [itemId]: rejectedBy.current }));
    setNotice(sourceChangeNotice(next, itemId, what));
    return true;
  }, [save]);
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
    <div className="wb ss">
      <header className="ss-bar">
        <button type="button" className="wb-btn" onClick={onBack} disabled={saveState === 'saving'}>Danh sách</button>
        <h1>Dàn ý tự học</h1>
        <span className={`ss-status ${saveState === 'unsaved' ? 'ss-status--bad' : ''}`} role="status">{statusText}</span>
        <span className="ss-status">{locked ? 'Dàn ý đã xác nhận' : 'Dàn ý nháp'}</span>
        <button type="button" className="wb-btn" onClick={() => download(record, setError)}>Tải bản sao lưu</button>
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
      <main className="ss-main">
        {error && (
          <div className="ss-error" role="alert">
            <p>{error}</p>
            <button type="button" className="wb-btn" onClick={() => download(record, setError)}>Tải bản sao lưu</button>
            <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setError('')}>Đóng</button>
          </div>
        )}
        {notice && <p className="ss-note" role="status">{notice}</p>}
        <section className="ss-form" aria-label="Thông tin Bài học">
          <label className="ss-field">Tên Bài học
            <input value={record.lesson.title} disabled={locked} onChange={event => apply(current => updateLessonInfo(current, { title: event.target.value }))} />
          </label>
          <ListField label="Mục tiêu (mỗi dòng một mục tiêu)" values={record.lesson.goals} disabled={locked} onChange={goals => apply(current => updateLessonInfo(current, { goals }))} />
          <ListField label="Trình độ / kiến thức đầu vào (mỗi dòng một ý)" values={record.lesson.prerequisite_notes} disabled={locked} onChange={notes => apply(current => updateLessonInfo(current, { prerequisite_notes: notes }))} />
          <div className="ss-row">
            <label className="ss-field">Ngôn ngữ (có thể bỏ trống)
              <input value={record.lesson.language ?? ''} disabled={locked} onChange={event => apply(current => updateLessonInfo(current, { language: event.target.value }))} />
            </label>
            <label className="ss-field">Thời lượng, phút (có thể bỏ trống)
              <input inputMode="numeric" value={record.lesson.duration_minutes ?? ''} disabled={locked}
                onChange={event => {
                  const raw = event.target.value.trim();
                  apply(current => updateLessonInfo(current, { duration_minutes: raw === '' ? null : Number(raw) }));
                }} />
            </label>
          </div>
        </section>
        <SelfStudyTasks record={record} locked={locked} onDeliver={deliver} />
        <section aria-label="Các Mục của Dàn ý">
          <ol className="ss-items">
            {version.items.map((item, index) => (
              <ItemEditor key={item.item_id} item={item} index={index} count={version.items.length} disabled={locked} rejection={rejections[item.item_id]}
                onApplySources={decisions => changeSources(item.item_id, current => applyFactDecisions(current, item.item_id, decisions), 'Đã cập nhật dữ kiện của')}
                onRemoveSources={() => changeSources(item.item_id, current => removeItemSources(current, item.item_id), 'Đã gỡ nguồn khỏi')}
                onChange={changes => apply(current => updateOutlineItem(current, item.item_id, changes))}
                onMove={target => apply(current => moveOutlineItem(current, item.item_id, target))}
                onRemove={() => apply(current => removeOutlineItem(current, item.item_id))} />
            ))}
          </ol>
          {version.items.length === 0 && <p className="ss-note">Chưa có Mục nào. Thêm Mục đầu tiên cho Dàn ý.</p>}
          <button type="button" className="wb-btn" disabled={locked} onClick={() => apply(current => addOutlineItem(current, {}))}>Thêm Mục</button>
        </section>
        {locked && <SelfStudyScenes record={record} saved={saveState === 'saved'} onEdit={apply} onDeliver={deliver} onConfirmScene={confirmSceneContent} onRejected={onRejected} onReopen={() => apply(reopenOutline)} fixedItems={handled} />}
        {locked && <SelfStudySources record={record} onEdit={apply} />}
        {locked && <p className="ss-note">Dàn ý đã xác nhận được giữ nguyên. "Sửa tiếp" tạo một bản nháp mới; bản đã xác nhận vẫn còn.</p>}
      </main>
    </div>
  );
}

export default function SelfStudyOutline({ onClose }) {
  const [lessons, setLessons] = useState(null);
  const [confirmedRecords, setConfirmedRecords] = useState([]); // full records of the lessons the multi-lesson run can use (T12)
  const [courses, setCourses] = useState([]); // full Khóa học (#81, #74)
  const [open, setOpen] = useState(null); // a record in the editor
  const [converting, setConverting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const picker = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const summaries = await listSelfStudyLessons();
      setLessons(summaries);
      const records = [];
      for (const summary of summaries.filter(entry => entry.outline_status === 'confirmed')) {
        try { records.push(await loadSelfStudyLesson(summary.lesson_id)); } catch { /* a damaged record is not offered for generation */ }
      }
      setConfirmedRecords(records);
      const found = [];
      for (const summary of await listCourses()) {
        try { found.push(await loadCourse(summary.course_id)); } catch { /* a damaged Course is not offered */ }
      }
      setCourses(found);
      setError('');
    } catch (failure) {
      setLessons([]);
      setError(`Không đọc được các Bài học đã lưu: ${messageOf(failure)}`);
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
      saveText(text, 'tu-hoc-day-du.json');
      setNotice(missingSources.length ? `Đã tải bản sao lưu. ${missingSources.length} nguồn tài liệu được Bài học trích dẫn chưa có (đủ) bản sao trên máy nên không nằm (đủ) trong tệp: ${missingSources.map(entry => `${entry.display_name}${entry.reason === 'incomplete' ? ' (thiếu một phần)' : ''}`).join(', ')}. Nhập lại tệp nguồn ở mục "Nguồn tài liệu" rồi tải lại bản sao lưu để kèm nguồn.` : '');
      setError('');
    } catch (failure) {
      setError(messageOf(failure));
    }
  };

  const importChosen = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    try {
      const result = await importSelfStudyBackup(await file.text());
      const parts = [`Đã nhập ${result.imported} Bài học`];
      if (result.same) parts.push(`${result.same} đã có sẵn, giữ nguyên`);
      if (result.conflicts.length) parts.push(`${result.conflicts.length} trùng ID nhưng khác nội dung nên giữ bản trên máy: ${result.conflicts.map(entry => entry.title || entry.lesson_id).join(', ')}`);
      if (result.courses) parts.push(`Khóa học: ${result.courses.imported} mới, ${result.courses.same} đã có sẵn${result.courses.conflicts.length ? `, ${result.courses.conflicts.length} khác nội dung nên giữ bản trên máy` : ''}`);
      if (result.history) parts.push(`lịch sử học: ${result.history.imported} phiên bản được gộp thêm, ${result.history.same} không đổi${result.history.skipped ? `, ${result.history.skipped} bỏ qua vì phiên bản Bài học không khớp` : ''}`);
      if (result.sources) {
        const { imported, same, conflicts, missing } = result.sources;
        parts.push(`nguồn tài liệu: ${imported} được thêm, ${same} không đổi${conflicts.length ? `, ${conflicts.length} khác với bản trên máy nên giữ bản trên máy: ${conflicts.map(entry => entry.display_name).join(', ')}` : ''}`);
        if (missing.length) parts.push(`${missing.length} nguồn được trích dẫn mà tệp sao lưu và máy này chưa có (đủ), nên chưa mở được bản gốc/trang/vùng cắt của: ${missing.map(entry => entry.display_name).join(', ')}`);
      }
      setNotice(`${parts.join('; ')}.`);
      setError('');
      await refresh();
    } catch (failure) {
      setNotice('');
      setError(messageOf(failure));
    }
  };

  if (open) return <Editor initial={open} onBack={() => { setOpen(null); refresh(); }} />;
  return (
    <div className="wb ss">
      <header className="ss-bar">
        <button type="button" className="wb-btn" onClick={onClose}>Bàn làm việc</button>
        <h1>Bài học tự học</h1>
        <button type="button" className="wb-btn" disabled={!lessons?.length} onClick={downloadFull}>Tải sao lưu đầy đủ</button>
        <button type="button" className="wb-btn" onClick={() => picker.current?.click()}>Nhập bản sao lưu</button>
        <input ref={picker} type="file" accept="application/json,.json" className="wb-hidden" tabIndex={-1} aria-label="Nhập tệp sao lưu JSON" onChange={importChosen} />
        <button type="button" className="wb-btn" onClick={() => setConverting(!converting)}>Chuyển từ Bài giảng cũ</button>
        <button type="button" className="wb-btn wb-btn--primary" onClick={() => setOpen(newSelfStudyLesson())}>Bài học mới</button>
      </header>
      <main className="ss-main">
        {error && <div className="ss-error" role="alert"><p>{error}</p></div>}
        {notice && <p className="ss-note" role="status">{notice}</p>}
        {lessons === null && <p className="ss-note">Đang đọc các Bài học đã lưu…</p>}
        {lessons?.length === 0 && <p className="ss-note">Chưa có Bài học tự học nào trên máy này.</p>}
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
    </div>
  );
}
