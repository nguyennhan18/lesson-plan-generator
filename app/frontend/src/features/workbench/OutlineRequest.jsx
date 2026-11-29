import React, { useEffect, useState } from 'react';
import { ArrowUp, ChevronDown, Library } from 'lucide-react';
import { CLASS_LEVEL_LABELS, outlineRequest } from './workbenchActions.js';

/**
 * `suggestion` is `{ text, nonce }`: a new nonce on every click, so picking the same
 * card again after editing the box still refills it.
 */
export default function OutlineRequest({ actions, onCreated, onBusyChange, disabled, defaultLevel = 'standard', suggestion = null }) {
  const [request, setRequest] = useState('');
  const [level, setLevel] = useState(defaultLevel);
  useEffect(() => {
    if (defaultLevel && CLASS_LEVEL_LABELS[defaultLevel]) {
      setLevel(defaultLevel);
    }
  }, [defaultLevel]);
  const [match, setMatch] = useState(null);
  const [changing, setChanging] = useState(false);
  const [choice, setChoice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [lookupAttempt, setLookupAttempt] = useState(0);
  const query = request.trim();

  // A new request text drops everything chosen or reported for the old one.
  function applyRequest(value) {
    setRequest(value);
    setChoice(null);
    setChanging(false);
    setLookupError('');
    setError('');
    if (value.trim() === query && lookupError) setLookupAttempt(attempt => attempt + 1);
  }

  useEffect(() => {
    if (suggestion?.text && !busy) applyRequest(suggestion.text);
    // Only a new suggestion refills the box; `busy` is read, not watched.
  }, [suggestion]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const result = await outlineRequest('/api/v1/workbench/outline/identify', { request: query }, { signal: controller.signal });
        if (!controller.signal.aborted) setMatch({ ...result, query });
      } catch (error) {
        if (!controller.signal.aborted) setLookupError(error.message);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, lookupAttempt]);

  const current = match?.query === query ? match : null;
  const lessonId = choice ?? current?.lesson_id;
  const textbook = current?.lessons.find(lesson => lesson.lesson_id === lessonId);
  const canGenerate = current && !busy && !disabled && (!changing || Boolean(textbook));

  async function generate(event) {
    event.preventDefault();
    if (!canGenerate) return;
    setBusy(true);
    onBusyChange(true);
    setError('');
    try {
      const created = await actions.generateLesson({ request: query, level, lesson_id: lessonId ?? null });
      if (created) onCreated();
    } catch (error) {
      setError(error.message.startsWith('[') ? error.message : `[invalid_ai_output] ${error.message}`);
    } finally {
      setBusy(false);
      onBusyChange(false);
    }
  }

  return (
    <form className="wb-compose" onSubmit={generate}>
      <div className="wb-compose-card">
        {/* Labels wrap their control: the modal and the main screen both render this
            form, so an id would be duplicated in the same document. */}
        <label className="wb-compose-field">
          <span className="wb-hidden">Yêu cầu soạn bài</span>
          <textarea
            className="wb-compose-input"
            value={request}
            required
            maxLength={4000}
            rows={4}
            disabled={busy}
            placeholder="Ví dụ: Soạn bài 45 phút về khảo sát hàm số bậc ba cho lớp 12, có hoạt động khởi động và 2 ví dụ có lời giải…"
            onChange={event => applyRequest(event.target.value)}
          />
        </label>
        <div className="wb-compose-tools">
          <label className="wb-compose-pill">
            <span className="wb-hidden">Trình độ lớp</span>
            <select value={level} disabled={busy} onChange={event => setLevel(event.target.value)}>
              {Object.entries(CLASS_LEVEL_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <ChevronDown className="wb-compose-chevron" aria-hidden="true" />
          </label>
          {changing && current && (
            <label className="wb-compose-pill">
              <span className="wb-hidden">Bài SGK</span>
              <select value={lessonId ?? ''} disabled={busy} onChange={event => setChoice(event.target.value || null)}>
                <option value="" disabled>Chọn bài SGK</option>
                {current.lessons.map(lesson => <option key={lesson.lesson_id} value={lesson.lesson_id}>{lesson.title}</option>)}
              </select>
              <ChevronDown className="wb-compose-chevron" aria-hidden="true" />
            </label>
          )}
          <button type="button" className="wb-btn wb-btn--quiet wb-compose-swap" disabled={busy || !current?.lessons.length}
            onClick={() => setChanging(value => !value)}>{changing ? 'Xong' : 'Đổi bài'}</button>
          <button type="submit" className="wb-btn wb-btn--primary wb-compose-send" disabled={!canGenerate}>
            {busy ? 'Đang lập dàn ý…' : error ? 'Thử lại' : 'Lập dàn ý'}
            {!busy && <ArrowUp className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      <p className="wb-compose-status" aria-live="polite">
        <Library className="size-3.5" aria-hidden="true" />
        {textbook ? `Bài SGK: ${textbook.title}` : current ? 'Chưa nhận diện được bài SGK.' :
          query && !lookupError ? 'Đang nhận diện bài SGK…' : 'Bài SGK sẽ được nhận diện từ yêu cầu.'}
      </p>
      {lookupError && <p role="alert" className="wb-compose-alert">{lookupError} <button type="button" className="wb-btn" onClick={() => {
        setLookupError('');
        setLookupAttempt(value => value + 1);
      }}>Thử lại nhận diện</button></p>}
      {error && <p role="alert" className="wb-compose-alert">{error}</p>}
    </form>
  );
}
