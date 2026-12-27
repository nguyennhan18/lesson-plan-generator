/**
 * Khóa học (T03, #81): refers to Bài học by ID, never copies them. It owns only the order of the lessons and the
 * prerequisite edges between them, so reordering or sharing a lesson never touches the lesson or its learning history.
 * Every operation returns a new, validated Course; an invalid one is refused with a SelfStudyDataError.
 */
import { SelfStudyDataError } from './selfStudy.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const refuse = message => { throw new SelfStudyDataError(message); };

export function newCourse({ title = '', goals = [] } = {}) {
  return normalizeCourse({ course_id: crypto.randomUUID(), revision: 0, title, goals, lesson_ids: [], prerequisites: [] });
}

function findCycle(ids, edges) {
  const needs = new Map(ids.map(id => [id, []]));
  for (const edge of edges) needs.get(edge.lesson_id).push(edge.requires_lesson_id);
  const state = new Map(); // 1: on the current path, 2: done
  const visit = id => {
    if (state.get(id) === 1) return true;
    if (state.get(id) === 2) return false;
    state.set(id, 1);
    if (needs.get(id).some(visit)) return true;
    state.set(id, 2);
    return false;
  };
  return ids.some(visit);
}

export function normalizeCourse(input) {
  if (!input || typeof input !== 'object') refuse('Khóa học không đúng cấu trúc.');
  if (typeof input.course_id !== 'string' || !UUID.test(input.course_id)) refuse('ID Khóa học không hợp lệ.');
  if (!Number.isInteger(input.revision) || input.revision < 0) refuse('Revision của Khóa học không hợp lệ.');
  if (typeof input.title !== 'string') refuse('Tên Khóa học không hợp lệ.');
  if (!Array.isArray(input.goals) || input.goals.some(goal => typeof goal !== 'string')) refuse('Mục tiêu của Khóa học không hợp lệ.');
  const ids = input.lesson_ids;
  if (!Array.isArray(ids) || ids.some(id => typeof id !== 'string' || !UUID.test(id))) refuse('ID Bài học trong Khóa học không hợp lệ.');
  if (new Set(ids).size !== ids.length) refuse('Bài học bị trùng trong Khóa học.');
  const edges = input.prerequisites ?? [];
  if (!Array.isArray(edges)) refuse('Quan hệ tiên quyết không đúng cấu trúc.');
  const seen = new Set();
  for (const edge of edges) {
    if (!edge || typeof edge.lesson_id !== 'string' || typeof edge.requires_lesson_id !== 'string') refuse('Quan hệ tiên quyết không đúng cấu trúc.');
    if (!ids.includes(edge.lesson_id) || !ids.includes(edge.requires_lesson_id)) refuse('Cả hai đầu của quan hệ tiên quyết phải thuộc cùng Khóa học.');
    if (edge.lesson_id === edge.requires_lesson_id) refuse('Một Bài học không thể là tiên quyết của chính nó.');
    const key = `${edge.lesson_id}>${edge.requires_lesson_id}`;
    if (seen.has(key)) refuse('Quan hệ tiên quyết bị trùng.');
    seen.add(key);
  }
  if (findCycle(ids, edges)) refuse('Quan hệ tiên quyết tạo thành vòng: không có thứ tự học hợp lệ.');
  return {
    course_id: input.course_id, revision: input.revision, title: input.title, goals: [...input.goals], lesson_ids: [...ids],
    prerequisites: edges.map(edge => ({ lesson_id: edge.lesson_id, requires_lesson_id: edge.requires_lesson_id })),
  };
}

export function addLessonToCourse(course, lessonId) {
  if (course.lesson_ids.includes(lessonId)) refuse('Bài học đã có trong Khóa học.');
  return normalizeCourse({ ...course, lesson_ids: [...course.lesson_ids, lessonId] });
}

/** Removing a lesson also removes the edges it was an end of. */
export function removeLessonFromCourse(course, lessonId) {
  if (!course.lesson_ids.includes(lessonId)) refuse('Bài học không có trong Khóa học.');
  return normalizeCourse({
    ...course, lesson_ids: course.lesson_ids.filter(id => id !== lessonId),
    prerequisites: course.prerequisites.filter(edge => edge.lesson_id !== lessonId && edge.requires_lesson_id !== lessonId),
  });
}

export function moveLessonInCourse(course, lessonId, toIndex) {
  const from = course.lesson_ids.indexOf(lessonId);
  if (from < 0) refuse('Bài học không có trong Khóa học.');
  const rest = course.lesson_ids.filter(id => id !== lessonId);
  rest.splice(Math.max(0, Math.min(toIndex, rest.length)), 0, lessonId);
  return normalizeCourse({ ...course, lesson_ids: rest });
}

export function addPrerequisite(course, lessonId, requiresLessonId) {
  return normalizeCourse({ ...course, prerequisites: [...course.prerequisites, { lesson_id: lessonId, requires_lesson_id: requiresLessonId }] });
}

export function removePrerequisite(course, lessonId, requiresLessonId) {
  return normalizeCourse({
    ...course, prerequisites: course.prerequisites.filter(edge => !(edge.lesson_id === lessonId && edge.requires_lesson_id === requiresLessonId)),
  });
}

/**
 * What the Khóa học screen shows for one lesson: its prerequisites in the order of the course, those the course still
 * places after it (`late`), and the lessons that can be added (`blocked`: it already needs this one, which would close a loop).
 */
export function prerequisiteView(course, lessonId) {
  const { lesson_ids: ids, prerequisites: edges } = course;
  const held = new Set(edges.filter(edge => edge.lesson_id === lessonId).map(edge => edge.requires_lesson_id));
  const after = new Set([lessonId]); // the lessons that need this one, directly or through another; the loop also visits what it adds
  for (const id of after) for (const edge of edges) if (edge.requires_lesson_id === id) after.add(edge.lesson_id);
  const needs = ids.filter(id => held.has(id));
  return {
    needs,
    late: needs.filter(id => ids.indexOf(id) > ids.indexOf(lessonId)),
    choices: ids.filter(id => id !== lessonId && !held.has(id)).map(id => ({ lesson_id: id, blocked: after.has(id) })),
  };
}
