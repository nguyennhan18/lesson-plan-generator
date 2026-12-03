import React, { useState } from 'react';
import {
  addLessonToCourse, moveLessonInCourse, newCourse, removeLessonFromCourse,
} from '../../shared/storage/courseModel.js';
import { saveCourse } from '../../shared/storage/selfStudyStore.js';

const messageOf = error => error?.message || 'Có lỗi không xác định.';

/** Khóa học: a list of the lessons above, in an order. A lesson can be in several (it is referenced, not copied). */
export default function SelfStudyCourses({ lessons, courses, onChanged }) {
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const titleOf = id => lessons.find(entry => entry.lesson_id === id)?.title || 'Bài học chưa đặt tên';

  // each change is saved at once; a refused save (conflict, full storage, broken link) keeps what is stored and says why
  const change = async (course, operation) => {
    try { await saveCourse(operation(course)); setError(''); await onChanged(); } catch (failure) { setError(messageOf(failure)); }
  };
  const create = async () => {
    try { await saveCourse(newCourse({ title: title.trim() })); setTitle(''); setError(''); await onChanged(); } catch (failure) { setError(messageOf(failure)); }
  };

  return (
    <section className="ss-form" aria-label="Khóa học">
      <h2>Khóa học</h2>
      <p className="ss-note">Khóa học gom các Bài học theo thứ tự. Một Bài học có thể nằm trong nhiều Khóa học; đổi thứ tự không đổi nội dung hay tiến độ học của bài.</p>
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
                <button type="button" className="wb-btn wb-btn--quiet" disabled={index === 0} aria-label={`Đưa ${titleOf(id)} lên trong ${course.title}`} onClick={() => change(course, current => moveLessonInCourse(current, id, index - 1))}>Lên</button>
                <button type="button" className="wb-btn wb-btn--quiet" disabled={index === course.lesson_ids.length - 1} aria-label={`Đưa ${titleOf(id)} xuống trong ${course.title}`} onClick={() => change(course, current => moveLessonInCourse(current, id, index + 1))}>Xuống</button>
                <button type="button" className="wb-btn wb-btn--quiet" aria-label={`Bỏ ${titleOf(id)} khỏi ${course.title}`} onClick={() => change(course, current => removeLessonFromCourse(current, id))}>Bỏ</button>
              </li>
            ))}
          </ol>
          <label className="ss-field">{`Thêm Bài học vào ${course.title}`}
            <select value="" onChange={event => event.target.value && change(course, current => addLessonToCourse(current, event.target.value))}>
              <option value="">Chọn Bài học…</option>
              {lessons.filter(entry => !course.lesson_ids.includes(entry.lesson_id)).map(entry => <option key={entry.lesson_id} value={entry.lesson_id}>{entry.title || 'Bài học chưa đặt tên'}</option>)}
            </select>
          </label>
        </div>
      ))}
    </section>
  );
}
