import { acceptedEvidence } from '../../shared/storage/selfStudyHistory.js';

/** The machine proofs a question holds: the only evidence the Workspace asks the server about (a teacher's signature is a separate claim). */
export const machineProofs = question => (question.evidence ?? []).filter(entry => entry.kind === 'machine_proof');

/**
 * Whether the SERVER still stands behind the question's machine proof. The rule is the server's alone (`POST /assessment/verify`); this only reads
 * its answer, through the same `acceptedEvidence` Learn uses, so the two screens cannot disagree about which evidence counts. Pure.
 */
export function machineVerdict(question, statuses) {
  const proofs = machineProofs(question);
  if (acceptedEvidence({ evidence: proofs }, statuses)) return { valid: true, reason: null };
  const refused = (statuses ?? []).find(entry => proofs.some(proof => proof.evidence_id === entry.evidence_id) && entry.status !== 'valid');
  return { valid: false, reason: refused?.reason ?? null };
}

/**
 * What the server is asked about, whole: the fields the question's fingerprint covers plus every machine proof in full, never just an id. Two
 * questions with equal keys get the same answer, and an edit or a replaced proof gives a key no earlier answer can belong to.
 */
export const evidenceKey = question => JSON.stringify([
  question.question_id, question.prompt, question.conditions ?? null, question.options ?? null, question.answer_option_id ?? null, question.solution_steps ?? null,
  machineProofs(question).map(proof => Object.entries(proof).sort(([a], [b]) => (a < b ? -1 : 1))),
]);

const BASIS_TEXT = {
  none: 'chưa có phép kiểm máy',
  unopened: 'có bằng chứng máy đã lưu, chưa kiểm lại với máy chủ (bấm vào Cảnh này để kiểm)',
  checking: 'đang kiểm lại bằng Cổng toán…',
  valid: 'Cổng toán kiểm chứng',
  unverified: 'bằng chứng máy đã lưu không còn hợp lệ với quy tắc hiện hành, chưa coi là đã kiểm bằng máy',
  unreachable: 'chưa kiểm lại được với máy chủ, chưa coi là đã kiểm bằng máy',
};

/**
 * What the Workspace may say about a question's machine proof, from the checker's reading of it (`read`). Only the server's `valid` earns the
 * machine label; every other state says why it does not, and a refusal carries the server's own reason. Pure.
 */
export function basisOf(question, reading) {
  if (!machineProofs(question).length || reading.state === 'none') return { state: 'none', text: BASIS_TEXT.none };
  if (reading.state === 'done') {
    const verdict = machineVerdict(question, reading.statuses);
    return verdict.valid
      ? { state: 'valid', text: BASIS_TEXT.valid }
      : { state: 'unverified', text: `${BASIS_TEXT.unverified}${verdict.reason ? `: ${verdict.reason}` : ''}`, reason: verdict.reason };
  }
  if (reading.state === 'failed') return { state: 'unreachable', text: BASIS_TEXT.unreachable };
  return { state: reading.state === 'checking' ? 'checking' : 'unopened', text: BASIS_TEXT[reading.state === 'checking' ? 'checking' : 'unopened'] };
}

/** The question's legend: "đã kiểm bằng máy" only on a valid machine verdict; a teacher's stored approval keeps its own wording. */
export function legendOf(question, basis) {
  if (basis.state === 'valid') return 'Câu trắc nghiệm · đã kiểm bằng máy';
  if (question.evidence?.some(entry => entry.kind === 'teacher_confirmation')) return 'Câu trắc nghiệm · giáo viên đã duyệt đáp án';
  return 'Câu trắc nghiệm · đáp án chưa xác minh';
}

/**
 * Re-asks the server about the machine proofs of questions in scenes the teacher has opened, one request at a time (each is a Math Gate run).
 * Answers are kept by `evidenceKey` for this checker's lifetime only: an answer is read back only for the exact content it was asked about, so one
 * that arrives late after an edit, a replaced proof or a scene change can never describe what is on screen now. Nothing is written anywhere.
 * `sync(scenes)` takes `[{ sceneId, questions }]`; `read(sceneId, question)` gives `none | unopened | checking | failed | done`.
 */
export function createMachineChecker({ verify, onChange }) {
  const opened = new Set();
  const answers = new Map(); // key -> statuses
  const failed = new Set();
  const asked = new Set(); // queued or in flight
  const queue = [];
  let wanted = new Set();
  let scenes = [];
  let running = false;
  let disposed = false;

  const notify = () => { if (!disposed) onChange?.(); };

  async function pump() {
    if (running || disposed) return;
    running = true;
    while (queue.length && !disposed) {
      const { key, question } = queue.shift();
      let statuses = null;
      try {
        statuses = (await verify({ ...question, evidence: machineProofs(question) })).evidence;
      } catch { statuses = null; }
      asked.delete(key);
      if (disposed || !wanted.has(key)) continue; // nobody is looking at this content any more
      if (statuses) answers.set(key, statuses); else failed.add(key);
      notify();
    }
    running = false;
  }

  return {
    open(sceneId) {
      let changed = !opened.has(sceneId);
      opened.add(sceneId);
      for (const scene of scenes.filter(entry => entry.sceneId === sceneId)) for (const question of scene.questions) changed = failed.delete(evidenceKey(question)) || changed;
      if (changed) notify(); // opening again is a retry only for a check that failed; otherwise nothing to redraw
    },
    sync(next) {
      scenes = next;
      wanted = new Set();
      const fresh = [];
      for (const scene of next.filter(entry => opened.has(entry.sceneId))) {
        for (const question of scene.questions.filter(entry => machineProofs(entry).length)) {
          const key = evidenceKey(question);
          wanted.add(key);
          if (!answers.has(key) && !failed.has(key) && !asked.has(key)) { asked.add(key); fresh.push({ key, question }); }
        }
      }
      for (let at = queue.length - 1; at >= 0; at -= 1) if (!wanted.has(queue[at].key)) { asked.delete(queue[at].key); queue.splice(at, 1); }
      queue.push(...fresh);
      pump();
    },
    read(sceneId, question) {
      if (!machineProofs(question).length) return { state: 'none' };
      const key = evidenceKey(question);
      if (answers.has(key)) return { state: 'done', statuses: answers.get(key) };
      if (failed.has(key)) return { state: 'failed' };
      if (asked.has(key) || opened.has(sceneId)) return { state: 'checking' };
      return { state: 'unopened' };
    },
    dispose() { disposed = true; queue.length = 0; },
  };
}
