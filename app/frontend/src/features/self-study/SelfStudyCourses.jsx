import React, { useRef, useState } from 'react';
import {
  addLessonToCourse, addPrerequisite, moveLessonInCourse, newCourse, prerequisiteView, removeLessonFromCourse, removePrerequisite,
} from '../../shared/storage/courseModel.js';
import { saveCourse } from '../../shared/storage/selfStudyStore.js';

const messageOf = error => error?.message || 'Có lỗi không xác định.';
/** The chosen ID is read at once: the change may wait for an earlier one, and the list is back on its first option by then. */
const picked = act => event => { const id = event.target.value; if (id) act(id); };

/** One lesson's prerequisites inside one Khóa học. They only inform: nothing is locked. */
function Prerequisites({ course, lessonId, titleOf, change }) {
  const { needs, late, choices } = prerequisiteView(course, lessonId);
  const title = titleOf(lessonId);
  return (
    <>
      <div className="ss-prereq">
        {needs.length > 0 && <span>Bài tiên quyết: </span>}
        {needs.map(id => (
          <span key={id} className="ss-prereq-item">{titleOf(id)}
            <button type="button" className="wb-btn wb-btn--quiet" aria-label={`Gỡ ${titleOf(id)} khỏi bài tiên quyết của ${title} trong ${course.title}`} onClick={() => change(course, current => removePrerequisite(current, lessonId, id))}>Gỡ</button>
          </span>
        ))}
        {choices.length > 0 && (
          <select value="" aria-label={`Thêm bài tiên quyết cho ${title} trong ${course.title}`} onChange={picked(id => change(course, current => addPrerequisite(current, lessonId, id)))}>
            <option value="">Thêm bài tiên quyết…</option>
            {choices.map(({ lesson_id: id, blocked }) => <option key={id} value={id} disabled={blocked}>{blocked ? `${titleOf(id)} (đang cần học sau bài này)` : titleOf(id)}</option>)}
          </select>
        )}
      </div>
      {late.length > 0 && <p className="ss-note ss-prereq-late">{`Thứ tự chưa khớp: ${late.map(id => `«${titleOf(id)}»`).join(', ')} cần học trước nhưng đang xếp sau bài này.`}</p>}
    </>
  );
}

/** Khóa học: a list of the lessons above, in an order. A lesson can be in several (it is referenced, not copied). */
export default function SelfStudyCourses({ lessons, courses, onChanged }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const titleOf = id => lessons.find(entry => entry.lesson_id === id)?.title || 'Bài học chưa đặt tên';

  // Each change is saved at once, one after another: a second press starts from the copy the first one stored, or it would be refused as a change made
  // in another tab. A refused save (conflict, full storage, broken link) keeps what is stored and says why; after a conflict the list shows the newer copy.
  const stored = useRef(new Map()); // course_id -> the copy this screen stored last
  const queue = useRef(Promise.resolve());
  const change = (course, operation) => {
    queue.current = queue.current.then(async () => {
      const mine = stored.current.get(course.course_id);
      try {
        const saved = await saveCourse(operation(mine?.revision > course.revision ? mine : course));
        stored.current.set(saved.course_id, saved);
        setError('');
      } catch (failure) {
        setError(messageOf(failure));
        if (failure?.reason !== 'conflict') return;
      }
      await onChanged();
    });
    return queue.current;
  };
  const create = async () => {
    try { await saveCourse(newCourse({ title: title.trim() })); setTitle(''); setError(''); await onChanged(); } catch (failure) { setError(messageOf(failure)); }
  };

  return (
    <section className="ss-form" aria-label="Khóa học">
      <h2>Khóa học</h2>
      <p className="ss-note">Khóa học gom các Bài học theo thứ tự. Một Bài học có thể nằm trong nhiều Khóa học; đổi thứ tự không đổi nội dung hay tiến độ học của bài. Bài tiên quyết là bài cần học trước; máy chỉ ghi lại để nhắc, không khóa bài nào.</p>
      {error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      <label className="ss-field">Tên Khóa học mới
        <input value={title} onChange={event => setTitle(event.target.value)} />
      </label>
      <button type="button" className="wb-btn" disabled={!title.trim() || lessons.length === 0} onClick={create}>Tạo Khóa học</button>
      {courses.map(course => (
        <div key={course.course_id} className="ss-form" role="group" aria-label={`Khóa học ${course.title}`}>
          <h3>{course.title || 'Khóa học chưa đặt tên'}</h3>
          <ol className="ss-items">
            {course.lesson_ids.map((id, index) => (
              <li key={id}>
                <span>{titleOf(id)}</span>
                <button type="button" className="wb-btn wb-btn--quiet" disabled={index === 0} aria-label={`Đưa ${titleOf(id)} lên trong ${course.title}`} onClick={() => change(course, current => moveLessonInCourse(current, id, current.lesson_ids.indexOf(id) - 1))}>Lên</button>
                <button type="button" className="wb-btn wb-btn--quiet" disabled={index === course.lesson_ids.length - 1} aria-label={`Đưa ${titleOf(id)} xuống trong ${course.title}`} onClick={() => change(course, current => moveLessonInCourse(current, id, current.lesson_ids.indexOf(id) + 1))}>Xuống</button>
                <button type="button" className="wb-btn wb-btn--quiet" aria-label={`Bỏ ${titleOf(id)} khỏi ${course.title}`} onClick={() => change(course, current => removeLessonFromCourse(current, id))}>Bỏ</button>
                <Prerequisites course={course} lessonId={id} titleOf={titleOf} change={change} />
              </li>
            ))}
          </ol>
          <label className="ss-field">{`Thêm Bài học vào ${course.title}`}
            <select value="" onChange={picked(id => change(course, current => addLessonToCourse(current, id)))}>
              <option value="">Chọn Bài học…</option>
              {lessons.filter(entry => !course.lesson_ids.includes(entry.lesson_id)).map(entry => <option key={entry.lesson_id} value={entry.lesson_id}>{entry.title || 'Bài học chưa đặt tên'}</option>)}
            </select>
          </label>
        </div>
      ))}
    </section>
  );
}
