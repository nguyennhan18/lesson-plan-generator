/**
 * Bàn làm việc (spec #36, #37–#59): default and sole teaching studio interface.
 * - Top bar: breadcrumbs, expert confirmation status tag, Soạn bài mới, Bộ slide / Kế hoạch bài dạy tabs (#50),
 *   Kiểm tra bài & Xác nhận chuyên môn (#49), Trình chiếu with preflight (#41, #49), Tệp (JSON/PPTX/DOCX/ZIP #44, #50),
 *   Menu phụ (Cài đặt & Phân tích lớp học #46).
 * - Left column: saved Bài giảng bản 3 + one-click v2-to-v3 conversion (#58), or Dàn ý tree with 45-min budget & slide thumbnails.
 * - Centre: Phiếu Dàn ý, or 16:9 SlideCanvas + Dải slide (#40, #42, #48, #51–#57), or Kế hoạch bài dạy 5512 (#50).
 * - Right column: tabs Thuộc tính (Mục, Slide, Phần tử, Yêu cầu trực quan) and Trợ giảng AI (#45).
 */
import React, { useEffect, useRef, useState } from 'react';
import OutlineRequest from './OutlineRequest.jsx';
import WorkbenchHome from './WorkbenchHome.jsx';
import SlideCanvas, { ELEMENT_TYPE_LABELS, findSlideVisual, quizOptions } from './SlideCanvas.jsx';
import WorkbenchPresenter from './WorkbenchPresenter.jsx';
import { AddVisualForm, VisualConfirmCard } from './WorkbenchVisuals.jsx';
import WorkbenchProviderSettings from './WorkbenchProviderSettings.jsx';
import { proposedChanges } from './workbenchActions.js';
import AnalyticsScreen from '../analytics/AnalyticsScreen.jsx';
import LessonPlanEditor from '../lesson-plan/LessonPlanEditor.jsx';
import MathText from '../../shared/math/MathText';
import MathLiveModal from '../../shared/math/MathLiveModal.jsx';
import { Logo } from '../../shared/components/studio/Logo.jsx';
import { Sidebar } from '../../shared/components/studio/Sidebar.jsx';
import { Stepper } from '../../shared/components/studio/Stepper.jsx';
import {
  ACTIVITIES,
  ITEM_KINDS,
  KIND_ACTIVITY,
  LESSON_MINUTES,
  VISUAL_KIND_NAMES,
  isExpertConfirmed,
  measureElementTextFit,
} from '../../shared/storage/lessonProject.js';
import './workbench.css';

const UNTITLED = 'Bài giảng chưa đặt tên';
const isDataConfirmed = visual => visual.status === 'confirmed';
const plannedSlides = items => items.reduce((sum, item) => sum + item.slide_count, 0);

function groupByActivity(items) {
  return ACTIVITIES.map(activity => {
    const entries = items.map((item, index) => ({ item, number: index + 1 })).filter(({ item }) => item.activity === activity);
    return { activity, entries, minutes: entries.reduce((sum, { item }) => sum + item.minutes, 0) };
  });
}

export function validateImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('Chưa chọn tệp ảnh.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được tệp ảnh đã chọn.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
        reject(new Error('Tệp không phải định dạng ảnh PNG hoặc JPEG hợp lệ.'));
        return;
      }
      const b64 = dataUrl.split(',')[1] || '';
      try {
        const binary = atob(b64.slice(0, 32));
        const bytes = Array.from(binary, ch => ch.charCodeAt(0));
        const isPng = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
        const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
        const isWebp = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
        if (!isPng && !isJpeg && !isWebp) {
          reject(new Error('Tệp ảnh bị hỏng hoặc không đúng định dạng PNG/JPEG.'));
          return;
        }
      } catch {
        reject(new Error('Tệp ảnh bị hỏng, không thể giải mã dữ liệu ảnh.'));
        return;
      }
      resolve(dataUrl);
    };
    reader.readAsDataURL(file);
  });
}

function StatusTag({ confirmed }) {
  const detail = confirmed
    ? 'Bộ slide có Xác nhận chuyên môn đã lưu. Máy chủ kiểm tra lại xác nhận này mỗi khi dùng tới.'
    : 'Bộ slide chưa có Xác nhận chuyên môn cho phiên bản hiện tại.';
  return <span className={`wb-tag${confirmed ? ' is-confirmed' : ''}`} title={detail}>{confirmed ? 'Đã xác nhận chuyên môn' : 'Bản nháp'}</span>;
}

function SlideGlyphs({ count }) {
  return (
    <span className="wb-glyphs" role="img" aria-label={`${count} slide`}>
      {Array.from({ length: count }, (_, index) => <i key={index} />)}
    </span>
  );
}

function VisualMark({ visual }) {
  const label = `${VISUAL_KIND_NAMES[visual.kind]}, ${isDataConfirmed(visual) ? 'đã xác nhận' : 'chờ xác nhận'}`;
  return <span className={`wb-vmark${isDataConfirmed(visual) ? ' is-confirmed' : ''}`} role="img" aria-label={label} title={label} />;
}

function VisualChip({ visual, number, onSelect }) {
  const confirmed = isDataConfirmed(visual);
  const state = confirmed ? 'đã xác nhận' : visual.origin === 'ai' ? 'AI đề xuất, chờ xác nhận' : 'chờ xác nhận';
  const Chip = onSelect ? 'button' : 'span';
  return (
    <Chip type={onSelect ? 'button' : undefined} className={`wb-chip${confirmed ? ' is-confirmed' : ''}`} onClick={onSelect}>
      <span className={`wb-vmark${confirmed ? ' is-confirmed' : ''}`} aria-hidden="true" />
      <span className="wb-chip-kind">{VISUAL_KIND_NAMES[visual.kind]}</span>
      {visual.label && <MathText text={visual.label} />}
      <span className="wb-chip-state">{number ? `Mục ${number}, ${state}` : state}</span>
    </Chip>
  );
}

function TimeBudget({ items, compact = false }) {
  const groups = groupByActivity(items);
  const total = groups.reduce((sum, group) => sum + group.minutes, 0);
  const slides = plannedSlides(items);
  const free = LESSON_MINUTES - total;
  const summary = `Thời lượng: ${groups.map(group => `${group.activity} ${group.minutes} phút`).join(', ')}; tổng ${total} trên ${LESSON_MINUTES} phút.`;
  return (
    <div className={`wb-budget${compact ? ' is-compact' : ''}`}>
      <span className="wb-budget-bar" role="img" aria-label={summary}>
        {groups.map((group, index) => group.minutes > 0 && (
          <span key={group.activity} className={`wb-budget-seg wb-budget-seg--${index}`} style={{ flexGrow: group.minutes }} title={`${group.activity}: ${group.minutes} phút`} />
        ))}
        {free > 0 && <span className="wb-budget-free" style={{ flexGrow: free }} title={`Còn ${free} phút`} />}
      </span>
      <span className="wb-budget-text">
        <strong>{total}</strong>/{LESSON_MINUTES} phút, {slides} slide{free < 0 ? `, vượt ${-free} phút` : ''}
      </span>
      {!compact && (
        <ul className="wb-budget-legend">
          {groups.map((group, index) => (
            <li key={group.activity}><span className={`wb-budget-seg wb-budget-seg--${index}`} aria-hidden="true" />{group.activity}: {group.minutes} phút</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function OutlineTree({ lesson, selectedId, activeSlideId, expandedItems, onSelectItem, onSelectSlide, animate }) {
  const items = lesson.outline.items;
  const allSlides = lesson.deck?.slides || [];
  return (
    <>
      <div className="wb-tree-head"><TimeBudget items={items} compact /></div>
      {groupByActivity(items).map(group => (
        <section key={group.activity} className="wb-act" aria-label={group.activity}>
          <h3 className="wb-act-title"><span>{group.activity}</span><span>{group.minutes} phút</span></h3>
          {group.entries.length === 0 ? <p className="wb-meta wb-act-empty">Chưa có Mục.</p> : (
            <ol className="wb-items">
              {group.entries.map(({ item, number }) => {
                const ownSlides = allSlides.filter(s => s.item_id === item.item_id);
                const isExpanded = Boolean(expandedItems?.[item.item_id]);
                return (
                  <li key={item.item_id} className={animate ? 'wb-ink' : undefined} style={animate ? { animationDelay: `${Math.min(number - 1, 24) * 65}ms` } : undefined}>
                    <button
                      type="button"
                      className="wb-item"
                      aria-current={item.item_id === selectedId ? 'true' : undefined}
                      onClick={() => onSelectItem(item.item_id)}
                    >
                      <span className="wb-item-n">{number}</span>
                      <span className="wb-item-body">
                        <span className="wb-item-title"><MathText text={item.title} /></span>
                        <span className="wb-item-meta">
                          <span className="wb-meta">{item.kind}</span>
                          <SlideGlyphs count={item.slide_count} />
                          {item.visuals.map(visual => <VisualMark key={visual.visual_id} visual={visual} />)}
                          {item.needs_review && <span className="wb-review-mark">Cần xem lại</span>}
                        </span>
                      </span>
                    </button>
                    {isExpanded && ownSlides.length > 0 && (
                      <div className="wb-item-slides" role="group" aria-label={`Slide của Mục ${number}`}>
                        {ownSlides.map(slide => {
                          const globalIndex = allSlides.indexOf(slide) + 1;
                          const isCurrent = slide.slide_id === activeSlideId;
                          return (
                            <button
                              key={slide.slide_id}
                              type="button"
                              className={`wb-mini${isCurrent ? ' is-current' : ''}`}
                              aria-label={`Mục ${number}, Slide ${globalIndex}`}
                              aria-current={isCurrent ? 'true' : undefined}
                              onClick={() => onSelectSlide(slide.slide_id)}
                            >
                              <SlideCanvas lesson={lesson} slide={slide} mode="thumb" fit="width" className="wb-sheet-thumb" />
                              <span className="wb-meta">Slide {globalIndex}</span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      ))}
    </>
  );
}

function OutlineSheet({ lesson, onSelect, onBuildSlides, buildingSlides, buildError, disabled }) {
  const items = lesson.outline.items;
  const visuals = items.flatMap((item, index) => item.visuals.map(visual => ({ item, number: index + 1, visual })));
  const sources = Array.isArray(lesson.source_refs)
    ? lesson.source_refs.filter(source => typeof source?.id === 'string' && typeof source?.source_type === 'string')
    : [];
  const pending = visuals.filter(({ visual }) => !isDataConfirmed(visual)).length;
  const planned = plannedSlides(items);
  const about = [lesson.sgk, lesson.level && `Trình độ lớp: ${lesson.level.toLowerCase()}`].filter(Boolean).join('. ');
  return (
    <article className="wb-sheet wb-fade" aria-labelledby="wb-sheet-title">
      <p className="wb-label">Phiếu Dàn ý, chỉ xem</p>
      <h1 id="wb-sheet-title" className="wb-sheet-title"><MathText text={lesson.title || UNTITLED} /></h1>
      {about && <p className="wb-meta">{about}</p>}
      <dl className="wb-facts">
        <div><dt>Mục dàn ý</dt><dd>{items.length}</dd></div>
        <div><dt>Slide dự kiến</dt><dd>{planned}</dd></div>
        <div><dt>Bộ slide</dt><dd>{lesson.deck ? `${lesson.deck.slides.length} slide` : 'chưa dựng'}</dd></div>
      </dl>
      <TimeBudget items={items} />
      {items.reduce((total, item) => total + item.minutes, 0) !== LESSON_MINUTES &&
        <p className="wb-meta" role="status">Thời lượng dự kiến khác {LESSON_MINUTES} phút.</p>}
      <section aria-label="Nguồn đã duyệt">
        {sources.length > 0 ? <>
          <h2 className="wb-h3">Nguồn đã duyệt đã dùng</h2>
          <ul>{sources.map((source, index) => <li key={index}>{source.id} · {source.source_type}</li>)}</ul>
        </> : <p className="wb-meta">Chưa có nguồn đã duyệt cho bài này</p>}
      </section>
      <section className="wb-visuals" aria-labelledby="wb-sheet-visuals">
        <h2 id="wb-sheet-visuals" className="wb-h3">Yêu cầu trực quan</h2>
        {visuals.length === 0 ? <p className="wb-meta">Dàn ý chưa có Yêu cầu trực quan nào.</p> : (
          <>
            <p className="wb-meta">
              {pending ? `${pending} hình chờ xác nhận dữ kiện. Hình chỉ được dựng sau khi dữ kiện được xác nhận.` : 'Mọi hình đã được xác nhận dữ kiện.'}
            </p>
            <ul className="wb-chips">
              {visuals.map(({ item, number, visual }) => (
                <li key={visual.visual_id}><VisualChip visual={visual} number={number} onSelect={() => onSelect(item.item_id)} /></li>
              ))}
            </ul>
          </>
        )}
      </section>
      {buildError && <p role="alert" className="wb-error-text">{buildError}</p>}
      <div className="wb-form-row">
        <button
          type="button"
          className="wb-btn wb-btn--primary"
          disabled={disabled || buildingSlides || items.length === 0}
          onClick={onBuildSlides}
        >
          {buildingSlides ? 'Đang dựng bộ slide…' : 'Dựng bộ slide'}
        </button>
      </div>
    </article>
  );
}

function SlideProperties({ lesson, slide, actions, disabled, showDetails = false }) {
  const imgInput = useRef(null);
  const [imgError, setImgError] = useState('');

  const handleImagePicked = async event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setImgError('');
    try {
      const dataUrl = await validateImageFile(file);
      await actions.addElement(slide.slide_id, { type: 'image', src: dataUrl, alt: file.name });
    } catch (err) {
      setImgError(err.message);
    }
  };

  return (
    <div className="wb-panel wb-fade" key={`slide-tools-${slide.slide_id}`}>
      {showDetails && (
        <>
          <h3 className="wb-h3">Slide</h3>
          <dl className="wb-props">
            <dt>Bố cục mẫu</dt><dd>{slide.layout}</dd>
            <dt>Số phần tử</dt><dd>{slide.elements.length}</dd>
            {slide.edited && <><dt>Trạng thái</dt><dd>Đã sửa tay</dd></>}
          </dl>
          <p className="wb-meta">Chọn một phần tử trên canvas để xem vị trí, kích thước và sửa nội dung. Nhấp đúp vào chữ hoặc công thức để sửa nhanh.</p>
        </>
      )}

      <h4 className="wb-label">Thêm phần tử vào slide (#48)</h4>
      <div className="wb-form-row">
        <button type="button" className="wb-btn" disabled={disabled} onClick={() => actions.addElement(slide.slide_id, { type: 'paragraph', text: 'Đoạn văn mới' })}>
          + Đoạn văn
        </button>
        <button type="button" className="wb-btn" disabled={disabled} onClick={() => actions.addElement(slide.slide_id, { type: 'formula', latex: "f'(x) = 0" })}>
          + Công thức
        </button>
        <button type="button" className="wb-btn" disabled={disabled} onClick={() => actions.addElement(slide.slide_id, { type: 'table', headers: ['x', 'y'], rows: [['0', '1']] })}>
          + Bảng
        </button>
        <button type="button" className="wb-btn" disabled={disabled} onClick={() => imgInput.current?.click()}>
          + Hình ảnh
        </button>
        <input ref={imgInput} type="file" accept="image/png,image/jpeg,.png,.jpg,.jpeg" className="wb-hidden" aria-label="Tải ảnh lên slide" onChange={handleImagePicked} />
      </div>
      {imgError && <p role="alert" className="wb-error-text">{imgError}</p>}
    </div>
  );
}

/**
 * What the form of an element was filled with. Changed elsewhere (on the canvas, in the formula editor, by taking the copy of another tab), the form
 * is filled again: saving it must never put old text back on the slide. Position and size are left out, so moving the element keeps what is being typed.
 */
const contentOf = ({ text, items, latex, headers, rows, question, options }) => JSON.stringify([text, items, latex, headers, rows, question, options]);

/**
 * The fields of a Câu hỏi trắc nghiệm: its words, which option is right, and the explanation «Hiện đáp án» shows under each option.
 * An answer is preselected only when the question marks exactly one; the app never picks one for the teacher.
 */
function QuizFields({ element }) {
  const options = quizOptions(element), lettersOf = test => options.filter(test).map(option => option.label).join(', ');
  const marked = options.filter(option => option.correct).length;
  const [answer, setAnswer] = useState(marked === 1 ? options.findIndex(option => option.correct) : null);
  const changed = lettersOf((option, i) => option.correct !== (i === answer));
  let note = changed && `Hãy xem lại lời giải thích ${changed} trước khi lưu.`;
  if (answer === null) note = marked ? `Đang ghi ${marked} đáp án đúng: ${lettersOf(option => option.correct)}. Hãy chọn một.` : 'Chưa chọn đáp án đúng.';
  return (
    <>
      <label>Câu hỏi trắc nghiệm
        <textarea name="question" rows={2} defaultValue={element.question || ''} required />
      </label>
      <fieldset className="wb-answer-key">
        <legend>Đáp án đúng</legend>
        {options.map(({ label }, i) => (
          <label key={i} className="wb-check-label">
            <input type="radio" name="answer" value={i} checked={answer === i} onChange={() => setAnswer(i)} />
            {label}
          </label>
        ))}
        <p role="status" className="wb-review-mark">{note}</p>
      </fieldset>
      {options.map(({ label, text, why }, i) => (
        <React.Fragment key={i}>
          <label>Phương án {label}
            <input name={`text_${i}`} defaultValue={text || ''} required />
          </label>
          <label>Giải thích {label}
            <textarea name={`why_${i}`} rows={2} defaultValue={why} required />
          </label>
        </React.Fragment>
      ))}
    </>
  );
}

/** The panel of another element starts at its top, wherever the last one was scrolled to: that is where a question says it has no answer yet. */
const startAtTop = panel => panel?.closest('.wb-right').scrollTo(0, 0);

function ElementProperties({ lesson, slide, element, actions, onOpenMathModal, disabled }) {
  const fit = measureElementTextFit(element);
  const isOverflow = Boolean(element.overflow || fit.overflow);
  const typeLabel = ELEMENT_TYPE_LABELS[element.type] || element.type;
  const reveal = element.reveal ?? 0;
  const parts = element.parts ?? 1;
  const visual = findSlideVisual(lesson, slide, element.visual_id);
  const ownerItem = lesson?.outline?.items.find(it => it.item_id === slide?.item_id);

  const saveElementContent = event => {
    event.preventDefault();
    const blank = [...event.currentTarget.elements].find(field => field.required && !field.value.trim()); // spaces alone pass the browser's own check
    if (blank) {
      blank.value = '';
      blank.reportValidity();
      return;
    }
    const fd = new FormData(event.currentTarget);
    if (element.type === 'title' || element.type === 'paragraph' || element.type === 'caption') {
      actions.changeElement(slide.slide_id, element.element_id, { text: String(fd.get('text') || '').trim() });
    } else if (element.type === 'text' || element.type === 'steps') {
      const items = String(fd.get('items') || '').split('\n').map(s => s.trim()).filter(Boolean);
      if (items.length > 0) {
        actions.changeElement(slide.slide_id, element.element_id, { items, parts: items.length });
      }
    } else if (element.type === 'formula') {
      actions.changeElement(slide.slide_id, element.element_id, { latex: String(fd.get('latex') || '').trim() });
    } else if (element.type === 'table') {
      const headers = String(fd.get('headers') || '').split('|').map(s => s.trim()).filter(Boolean);
      const rows = String(fd.get('rows') || '').split('\n').map(line => line.split('|').map(c => c.trim())).filter(r => r.some(Boolean));
      if (headers.length > 0 && rows.length > 0) {
        actions.changeElement(slide.slide_id, element.element_id, { headers, rows });
      }
    } else if (element.type === 'quiz') {
      const answer = fd.get('answer'); // null while none is chosen: the question keeps the marks it has
      actions.changeElement(slide.slide_id, element.element_id, {
        question: fd.get('question').trim(),
        options: quizOptions(element).map((option, i) => ({
          ...option,
          text: fd.get(`text_${i}`).trim(),
          correct: answer === null ? option.correct : answer === String(i),
          why: fd.get(`why_${i}`).trim(),
        })),
      });
    }
  };

  return (
    <div className="wb-panel wb-fade" key={element.element_id} ref={startAtTop}>
      <h3 className="wb-h3">{typeLabel}</h3>
      <dl className="wb-props">
        <dt>Loại phần tử</dt><dd>{typeLabel}</dd>
        <dt>Vị trí</dt><dd>{element.x}, {element.y}</dd>
        <dt>Kích thước</dt><dd>{element.w} × {element.h}</dd>
        <dt>Hiện dần</dt><dd>Bước {reveal}, {parts} phần</dd>
        {isOverflow && <><dt>Cảnh báo</dt><dd><span className="wb-review-mark">Tràn chữ</span></dd></>}
      </dl>

      {visual && ownerItem ? (
        <VisualConfirmCard key={JSON.stringify(visual)} lesson={lesson} item={ownerItem} visual={visual} actions={actions} disabled={disabled} />
      ) : (
        <form key={contentOf(element)} className="wb-form" onSubmit={saveElementContent}>
          <fieldset disabled={disabled}>
            {(element.type === 'title' || element.type === 'paragraph' || element.type === 'caption') && (
              <label>Nội dung chữ
                <textarea name="text" rows={3} defaultValue={element.text || ''} required />
              </label>
            )}
            {(element.type === 'text' || element.type === 'steps') && (
              <label>Các dòng (mỗi dòng một ý)
                <textarea name="items" rows={4} defaultValue={(element.items || []).join('\n')} required />
              </label>
            )}
            {element.type === 'formula' && (
              <>
                <label>Công thức LaTeX
                  <input name="latex" defaultValue={element.latex || element.text || ''} required />
                </label>
                <button type="button" className="wb-btn" onClick={() => onOpenMathModal(element)}>
                  Mở bộ gõ công thức
                </button>
              </>
            )}
            {element.type === 'table' && (
              <>
                <label>Tiêu đề cột (ngăn cách bằng |)
                  <input name="headers" defaultValue={(element.headers || []).join(' | ')} required />
                </label>
                <label>Các dòng dữ liệu (mỗi dòng một hàng, ngăn cách ô bằng |)
                  <textarea name="rows" rows={3} defaultValue={(element.rows || []).map(r => r.join(' | ')).join('\n')} required />
                </label>
              </>
            )}
            {element.type === 'quiz' && <QuizFields element={element} />}
            {element.type !== 'image' && (
              <button type="submit" className="wb-btn wb-btn--primary">Lưu nội dung phần tử</button>
            )}
          </fieldset>
        </form>
      )}

      <div className="wb-form-row">
        <button
          type="button"
          className="wb-btn"
          disabled={disabled}
          onClick={() => actions.removeElement(slide.slide_id, element.element_id)}
        >
          Xóa phần tử
        </button>
      </div>
    </div>
  );
}

function ItemProperties({ lesson, itemId, activeSlideId, actions, disabled }) {
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenError, setRegenError] = useState('');

  if (!lesson) return <p className="wb-panel wb-meta">Mở một Bài giảng để xem Dàn ý và thuộc tính của từng Mục.</p>;
  const index = lesson.outline.items.findIndex(item => item.item_id === itemId);
  if (index < 0) return <p className="wb-panel wb-meta">Chọn một Mục ở cột trái để xem Loại mục, số slide, số phút và hình của Mục đó.</p>;
  const item = lesson.outline.items[index];
  const ownSlides = lesson.deck ? lesson.deck.slides.filter(slide => slide.item_id === item.item_id) : [];
  const built = ownSlides.length;
  const hasEditedSlides = ownSlides.some(slide => Boolean(slide.edited));

  const runRegenerate = async () => {
    setRegenError('');
    setRegenBusy(true);
    try {
      await actions.regenerateItemSlides(item.item_id);
      setConfirmRegen(false);
    } catch (error) {
      setRegenError(error.message);
    } finally {
      setRegenBusy(false);
    }
  };

  const handleRegenClick = () => {
    if (hasEditedSlides && !confirmRegen) {
      setConfirmRegen(true);
      return;
    }
    runRegenerate();
  };

  return (
    <div className="wb-panel wb-fade" key={item.item_id}>
      <p className="wb-meta">Mục {index + 1}, {item.activity}</p>
      <h3 className="wb-h3"><MathText text={item.title} /></h3>
      <dl className="wb-props">
        <dt>Loại mục</dt><dd>{item.kind}</dd>
        <dt>Số slide</dt><dd>{item.slide_count} <SlideGlyphs count={item.slide_count} /></dd>
        <dt>Số phút</dt><dd>{item.minutes}</dd>
        <dt>Slide đã dựng</dt><dd>{built}</dd>
        {item.needs_review && <><dt>Trạng thái</dt><dd><span className="wb-review-mark">Cần xem lại</span></dd></>}
      </dl>
      {item.needs_review && lesson.deck && (
        <div className="wb-regen-box">
          <button
            type="button"
            className="wb-btn"
            disabled={disabled || regenBusy}
            onClick={handleRegenClick}
          >
            {regenBusy ? 'Đang sinh lại…' : 'Sinh lại slide của mục này'}
          </button>
          {confirmRegen && (
            <div className="wb-regen-warn" role="alert">
              <p className="wb-meta">Các slide của Mục này đã được sửa tay. Sinh lại sẽ thay thế các chỉnh sửa đó.</p>
              <div className="wb-form-row">
                <button type="button" className="wb-btn wb-btn--primary" disabled={regenBusy} onClick={runRegenerate}>
                  Xác nhận sinh lại
                </button>
                <button type="button" className="wb-btn" disabled={regenBusy} onClick={() => setConfirmRegen(false)}>
                  Hủy
                </button>
              </div>
            </div>
          )}
          {regenError && <p role="alert" className="wb-error-text">{regenError}</p>}
        </div>
      )}
      {item.points.length > 0 && (
        <>
          <h4 className="wb-label">Các ý</h4>
          <ul className="wb-points">{item.points.map((point, i) => <li key={i}><MathText text={point} /></li>)}</ul>
        </>
      )}
      <ItemEditor key={JSON.stringify(item)} item={item} index={index} items={lesson.outline.items}
        built={built} actions={actions} disabled={disabled} />
      <h4 className="wb-label">Hình</h4>
      {item.visuals.length > 0 && (
        <>
          <ul className="wb-chips">{item.visuals.map(visual => <li key={visual.visual_id}><VisualChip visual={visual} /></li>)}</ul>
          {item.visuals.map(visual => (
            <VisualConfirmCard key={JSON.stringify(visual)} lesson={lesson} item={item} visual={visual} actions={actions} disabled={disabled} />
          ))}
        </>
      )}
      <AddVisualForm item={item} activeSlideId={activeSlideId} actions={actions} disabled={disabled} />
    </div>
  );
}

function ItemEditor({ item, index, items, built, actions, disabled }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const apply = async action => {
    setError('');
    setBusy(true);
    try { await action(); }
    catch (error) { setError(error.message); }
    finally { setBusy(false); }
  };
  const initialPoints = item.points.join('\n');
  const save = event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const title = fields.get('title');
    const points = fields.get('points');
    if (!title.trim()) { setError('Hãy nhập tiêu đề Mục.'); return; }
    apply(() => actions.editItem(item.item_id, {
      title: title === item.title ? item.title : title.trim(),
      points: points === initialPoints ? item.points : points.split('\n').map(point => point.trim()).filter(Boolean),
      slide_count: Number(fields.get('slide_count')), minutes: Number(fields.get('minutes'))
    }));
  };
  return <form className="wb-form" onSubmit={save}>
    <fieldset disabled={disabled || busy}>
      <label>Tiêu đề Mục<input name="title" defaultValue={item.title} required /></label>
      <label>Các ý (mỗi dòng một ý)<textarea name="points" rows={4} defaultValue={initialPoints} /></label>
      <label>Số slide dự kiến<input type="number" name="slide_count" min="1" max="4" required defaultValue={item.slide_count} /></label>
      <label>Số phút dự kiến<input type="number" name="minutes" min="1" max={LESSON_MINUTES} required defaultValue={item.minutes} /></label>
      <button className="wb-btn wb-btn--primary" type="submit">Lưu Mục</button>
      <div className="wb-form-row">
        {[-1, 1].map(direction => <button key={direction} type="button" className="wb-btn"
          disabled={items[index + direction]?.activity !== item.activity}
          onClick={() => apply(() => actions.moveItem(item.item_id, direction))}>{direction < 0 ? 'Lên' : 'Xuống'}</button>)}
        <button type="button" className="wb-btn" onClick={() => setConfirmDelete(value => !value)}>Xóa Mục</button>
      </div>
      {confirmDelete && <div className="wb-form-row">
        <p className="wb-meta">{built ? `Xóa cả ${built} slide đã dựng từ Mục này?` : 'Xóa Mục này khỏi Dàn ý?'}</p>
        <button type="button" className="wb-btn" onClick={() => apply(() => actions.removeItem(item.item_id))}>Xác nhận xóa</button>
      </div>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>;
}

function AddItem({ actions, onSelect, disabled }) {
  const [activity, setActivity] = useState(ACTIVITIES[0]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const kinds = ITEM_KINDS.filter(kind => !KIND_ACTIVITY[kind] || KIND_ACTIVITY[kind] === activity);

  async function add(event) {
    event.preventDefault();
    const kind = new FormData(event.currentTarget).get('kind');
    setBusy(true);
    setError('');
    try {
      const id = await actions.addItem(activity, kind);
      if (id) onSelect(id);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  return <form className="wb-panel wb-form" onSubmit={add}>
    <fieldset disabled={disabled || busy}>
      <label>Hoạt động của Mục mới
        <select value={activity} onChange={event => setActivity(event.target.value)}>
          {ACTIVITIES.map(value => <option key={value}>{value}</option>)}
        </select>
      </label>
      <label>Loại mục mới
        <select key={activity} name="kind">{kinds.map(kind => <option key={kind}>{kind}</option>)}</select>
      </label>
      <button className="wb-btn" type="submit">Thêm Mục</button>
    </fieldset>
    {error && <p role="alert">{error}</p>}
  </form>;
}

function AssistantPanel({ slides, activeSlide, actions, disabled }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [proposal, setProposal] = useState(null);

  if (!activeSlide) {
    return <p className="wb-panel wb-meta">Hãy dựng và chọn một slide trên canvas để dùng Trợ giảng AI.</p>;
  }

  const handleSubmit = async event => {
    event.preventDefault();
    if (!message.trim()) return;
    setBusy(true);
    setError('');
    try {
      const result = await actions.askAssistant(activeSlide.slide_id, message.trim());
      setProposal(result);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  // The slide that was asked about, which need not be the one now open.
  const target = proposal && slides.find(slide => slide.slide_id === proposal.slide_id);
  const numberOf = slide => slides.indexOf(slide) + 1;
  const changes = target ? proposedChanges(target, proposal.diffs) : [];

  const handleApply = async () => {
    if (!await actions.applyAssistantPatch(proposal)) return;
    setProposal(null);
    setMessage('');
  };

  return (
    <div className="wb-panel wb-fade">
      <h3 className="wb-h3">Trợ giảng AI</h3>
      <p className="wb-meta">Chỉ đề xuất sửa phần tử chữ cho slide đang chọn. Không tự thêm hay sửa Hình tương tác.</p>
      <form className="wb-form" onSubmit={handleSubmit}>
        <fieldset disabled={disabled || busy}>
          <label>Yêu cầu cho slide đang chọn
            <textarea
              rows={3}
              value={message}
              onChange={e => setMessage(e.target.value)}
              placeholder="Ví dụ: Rút gọn tiêu đề hoặc làm rõ bước giải thứ hai"
              required
            />
          </label>
          <button type="submit" className="wb-btn wb-btn--primary">
            {busy ? 'Đang hỏi Trợ giảng AI…' : 'Gửi yêu cầu'}
          </button>
        </fieldset>
      </form>
      {error && <p role="alert" className="wb-error-text">{error}</p>}
      {target && (
        <div className="wb-assistant-proposal" data-testid="wb-assistant-proposal">
          <h4 className="wb-h3">Đề xuất cho Slide {numberOf(target)}</h4>
          {target !== activeSlide && (
            <p className="wb-review-mark">Bạn đang mở Slide {numberOf(activeSlide)}; «Áp dụng» sẽ sửa Slide {numberOf(target)}.</p>
          )}
          <p><strong>Phản hồi AI:</strong> <MathText text={proposal.ai_response} /></p>
          {changes.length > 0 ? (
            <ul className="wb-changes">
              {changes.map(({ element_id, type, part, before, after }) => (
                <li key={`${element_id}/${part}`}>
                  <strong>{ELEMENT_TYPE_LABELS[type] || type}{part && `: ${part}`}</strong>
                  <dl>
                    {[['Trước', before], ['Sau', after]].map(([when, words]) => (
                      <React.Fragment key={when}>
                        <dt>{when}</dt>
                        <dd>{words ? <MathText text={words} block={type === 'formula'} /> : '(không có)'}</dd>
                      </React.Fragment>
                    ))}
                  </dl>
                </li>
              ))}
            </ul>
          ) : (
            <p className="wb-meta">Không có thay đổi phần tử nào được đề xuất.</p>
          )}
          <div className="wb-form-row">
            <button type="button" className="wb-btn wb-btn--primary" onClick={handleApply}>
              Áp dụng
            </button>
            <button type="button" className="wb-btn" onClick={() => setProposal(null)}>
              Bỏ qua
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function LessonPlanWorkbench({ lesson, actions, disabled }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exportErr, setExportErr] = useState('');

  const handleGenerate = async () => {
    setBusy(true);
    setError('');
    try {
      await actions.generateLessonPlan();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExport = async fn => {
    setExportErr('');
    try {
      await fn();
    } catch (err) {
      setExportErr(err.message);
    }
  };

  return (
    <article className="wb-sheet wb-fade" aria-label="Kế hoạch bài dạy">
      <div className="wb-form-row" style={{ justifyContent: 'space-between' }}>
        <div>
          <p className="wb-label">Kế hoạch bài dạy theo Công văn 5512 (#50)</p>
          <h1 className="wb-sheet-title"><MathText text={lesson.title || UNTITLED} /></h1>
        </div>
        {lesson.plan?.needs_review && (
          <span className="wb-tag" data-testid="wb-plan-stale-badge">Lệch Dàn ý</span>
        )}
      </div>

      {lesson.plan?.needs_review && (
        <p role="status" className="wb-meta">
          Dàn ý đã thay đổi sau khi soạn Kế hoạch bài dạy này. Bạn có thể bấm «Soạn Kế hoạch bài dạy» để sinh lại theo Dàn ý mới.
        </p>
      )}

      <div className="wb-form-row">
        <button
          type="button"
          className="wb-btn wb-btn--primary"
          disabled={disabled || busy}
          onClick={handleGenerate}
        >
          {busy ? 'Đang soạn Kế hoạch bài dạy…' : 'Soạn Kế hoạch bài dạy'}
        </button>
        {lesson.plan && (
          <>
            <button type="button" className="wb-btn" disabled={disabled} onClick={() => handleExport(actions.exportDocx)}>
              Xuất Word (.docx)
            </button>
            <button type="button" className="wb-btn" disabled={disabled} onClick={() => handleExport(actions.exportZip)}>
              Xuất gói ZIP
            </button>
          </>
        )}
      </div>

      {error && <p role="alert" className="wb-error-text">{error}</p>}
      {exportErr && <p role="alert" className="wb-error-text">{exportErr}</p>}

      {lesson.plan ? (
        <div className="wb-plan-content">
          <LessonPlanEditor
            plan={lesson.plan}
            onChange={next => actions.updateLessonPlan(next)}
          />
          <section className="wb-plan-activities">
            {(lesson.plan.activities || []).map(act => (
              <div key={act.activity_number} className="wb-visual-card">
                <h3 className="wb-h3">
                  {/* AI thường đã mở đầu mục tiêu bằng «Hoạt động n» */}
                  {!new RegExp(`^\\s*hoạt động\\s+${act.activity_number}(?!\\d)`, 'iu').test(act.goal) && `Hoạt động ${act.activity_number}: `}
                  <MathText text={act.goal || ''} /> ({act.time_minutes} phút)
                </h3>
                <p><strong>Sản phẩm dự kiến:</strong> <MathText text={act.expected_product || ''} /></p>
              </div>
            ))}
          </section>
        </div>
      ) : (
        <p className="wb-meta">Chưa có Kế hoạch bài dạy cho Bài giảng này. Bấm «Soạn Kế hoạch bài dạy» để sinh trực tiếp từ Dàn ý đã duyệt.</p>
      )}
    </article>
  );
}

function FileMenu({ lesson, actions }) {
  const [open, setOpen] = useState(false);
  const [exportErr, setExportErr] = useState('');
  const box = useRef(null), picker = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = event => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !box.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  const importChosen = event => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setOpen(false);
    if (file) actions.importFile(file);
  };
  const runExport = async fn => {
    setOpen(false);
    setExportErr('');
    try {
      await fn();
    } catch (err) {
      setExportErr(err.message);
    }
  };
  const canExport = Boolean(lesson);
  const hasSlides = Boolean(lesson?.deck?.slides?.length);
  const hasPlan = Boolean(lesson?.plan);
  return (
    <div className="wb-menu" ref={box}>
      <button type="button" className="wb-btn" aria-expanded={open} aria-controls="wb-file-menu" onClick={() => setOpen(value => !value)}>Tệp</button>
      <input ref={picker} type="file" accept="application/json,.json" className="wb-hidden" aria-label="Nhập tệp JSON" tabIndex={-1} onChange={importChosen} />
      {open && (
        <div id="wb-file-menu" className="wb-menu-list" role="group" aria-label="Tệp">
          <button type="button" onClick={() => picker.current?.click()}>Nhập tệp JSON bản 3…</button>
          <button type="button" disabled={!canExport} onClick={() => { setOpen(false); actions.exportLesson(); }}>Xuất tệp JSON</button>
          <button type="button" disabled={!hasSlides} onClick={() => runExport(actions.exportPptx)}>Xuất PPTX</button>
          <button type="button" disabled={!hasPlan} onClick={() => runExport(actions.exportDocx)}>Xuất Word (.docx)</button>
          <button type="button" disabled={!hasSlides && !hasPlan} onClick={() => runExport(actions.exportZip)}>Xuất gói ZIP</button>
        </div>
      )}
      {exportErr && <span role="alert" className="wb-error-text">{exportErr}</span>}
    </div>
  );
}

function SecondaryMenu({ onOpenSettings, onOpenAnalytics }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = event => {
      if (event.type === 'keydown' ? event.key === 'Escape' : !box.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('keydown', close);
    };
  }, [open]);
  return (
    <div className="wb-menu" ref={box}>
      <button type="button" className="wb-btn" aria-expanded={open} aria-controls="wb-aux-menu" onClick={() => setOpen(v => !v)}>
        Menu phụ
      </button>
      {open && (
        <div id="wb-aux-menu" className="wb-menu-list" role="group" aria-label="Menu phụ">
          <button type="button" onClick={() => { setOpen(false); onOpenSettings(); }}>Cài đặt</button>
          <button type="button" onClick={() => { setOpen(false); onOpenAnalytics(); }}>Phân tích lớp học</button>
        </div>
      )}
    </div>
  );
}

/** What each kind of notice offers: [label, action]; the first one is the primary button. Any other kind only needs closing. */
const NOTICE_BUTTONS = {
  'save-failed': [['Lưu lại', 'retrySave'], ['Xuất tệp JSON dự phòng', 'exportLesson']],
  'unsaved-hold': [['Lưu lại', 'retrySave'], ['Xuất tệp JSON dự phòng', 'exportLesson'], ['Bỏ bản đang mở', 'dropDraft']],
  'save-conflict': [['Xuất tệp JSON dự phòng', 'exportLesson'], ['Ghi đè bằng bản ở tab này', 'overwriteStored'], ['Lấy bản đã lưu ở tab kia', 'takeStored']],
  conflict: [['Thay bằng bản trong tệp', 'replaceStored'], ['Giữ bản trên máy', 'keepStored']],
};

function Notice({ notice, actions }) {
  const buttons = NOTICE_BUTTONS[notice.kind];
  return (
    <div className="wb-notice" role="alert">
      <p>{notice.message}</p>
      <div className="wb-notice-actions">
        {buttons?.map(([label, action], index) => (
          <button key={action} type="button" className={index === 0 ? 'wb-btn wb-btn--primary' : 'wb-btn'} onClick={() => actions[action]()}>{label}</button>
        ))}
        {!buttons && <button type="button" className="wb-btn wb-btn--quiet" onClick={actions.dismissNotice}>Đóng</button>}
      </div>
    </div>
  );
}

export default function Workbench({ session, actions, onOpenSelfStudy }) {
  const { lesson, notice } = session;
  const [modalOpen, setModalOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [buildingSlides, setBuildingSlides] = useState(false);
  const [buildError, setBuildError] = useState('');
  const [presentingSlideId, setPresentingSlideId] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [qualityOpen, setQualityOpen] = useState(false);
  const [qualityReport, setQualityReport] = useState(null);
  const [qualityAck, setQualityAck] = useState(false);
  const [qualityBusy, setQualityBusy] = useState(false);
  const [qualityError, setQualityError] = useState('');
  const [preflightOpen, setPreflightOpen] = useState(false);
  const [centreTab, setCentreTab] = useState('slides'); // 'slides' | 'plan'
  const [rightTab, setRightTab] = useState('props');   // 'props' | 'assistant'
  const [mathModalEl, setMathModalEl] = useState(null);
  const [dropError, setDropError] = useState('');

  const dialog = useRef(null);
  const settingsDialog = useRef(null);
  const routingPanel = useRef(null);
  const analyticsDialog = useRef(null);
  const qualityDialog = useRef(null);
  const preflightDialog = useRef(null);
  const disabled = session.saveState !== 'saved';

  const created = () => {
    if (dialog.current?.open) dialog.current.close();
  };

  const [selection, setSelection] = useState({
    lessonId: null,
    itemId: null,
    slideId: null,
    elementId: null,
    expanded: {},
  });

  const isSameLesson = Boolean(lesson && selection.lessonId === lesson.project_id);
  const selectedId = isSameLesson ? selection.itemId : null;
  const slides = lesson?.deck?.slides || [];
  const activeSlide = (isSameLesson && slides.find(s => s.slide_id === selection.slideId)) || slides[0] || null;
  const selectedElementId = isSameLesson ? selection.elementId : null;
  const selectedElement = activeSlide?.elements.find(el => el.element_id === selectedElementId) || null;
  const expandedItems = isSameLesson ? selection.expanded : {};

  // The four wizard stages are the states the Bàn làm việc already has, read back out.
  const busyStage = disabled || generating || buildingSlides;
  const wizardStage = !lesson ? 'compose'
    : buildingSlides ? 'generating'
      : slides.length === 0 ? 'outline' : 'present';

  const selectItem = itemId => {
    if (!lesson) return;
    const firstSlideOfItem = (lesson.deck?.slides || []).find(s => s.item_id === itemId);
    setSelection(prev => {
      const prevExpanded = prev.lessonId === lesson.project_id ? prev.expanded : {};
      return {
        lessonId: lesson.project_id,
        itemId,
        slideId: firstSlideOfItem ? firstSlideOfItem.slide_id : (prev.lessonId === lesson.project_id ? prev.slideId : null),
        elementId: null,
        expanded: { ...prevExpanded, [itemId]: true },
      };
    });
  };

  const selectSlide = slideId => {
    if (!lesson) return;
    const targetSlide = (lesson.deck?.slides || []).find(s => s.slide_id === slideId);
    setSelection(prev => {
      const prevExpanded = prev.lessonId === lesson.project_id ? prev.expanded : {};
      return {
        lessonId: lesson.project_id,
        itemId: targetSlide ? targetSlide.item_id : null,
        slideId,
        elementId: null,
        expanded: targetSlide ? { ...prevExpanded, [targetSlide.item_id]: true } : prevExpanded,
      };
    });
  };

  const selectElement = elementId => {
    if (!lesson) return;
    setSelection(prev => ({
      lessonId: lesson.project_id,
      itemId: elementId ? null : prev.itemId,
      slideId: activeSlide?.slide_id || null,
      elementId,
      expanded: prev.lessonId === lesson.project_id ? prev.expanded : {},
    }));
  };

  const handleBuildSlides = async () => {
    setBuildError('');
    setBuildingSlides(true);
    try {
      await actions.buildSlides();
      setCentreTab('slides');
    } catch (error) {
      setBuildError(error.message.startsWith('[') ? error.message : `[invalid_ai_output] ${error.message}`);
    } finally {
      setBuildingSlides(false);
    }
  };

  const launchPresentationNow = () => {
    if (!slides.length) return;
    if (preflightDialog.current?.open) preflightDialog.current.close();
    setPreflightOpen(false);
    document.documentElement.requestFullscreen?.().catch(() => {});
    setPresentingSlideId(activeSlide?.slide_id || slides[0].slide_id);
  };

  const placedVisualIds = new Set(
    slides.flatMap(s => (s.elements || []).map(el => el.visual_id).filter(Boolean))
  );
  const unconfirmedVisualsOnSlides = (lesson?.outline?.items || []).flatMap((item, idx) =>
    (item.visuals || []).filter(v => v.status !== 'confirmed' && placedVisualIds.has(v.visual_id)).map(v => ({
      ...v,
      item_number: idx + 1,
      item_title: item.title,
    }))
  );

  const handleStartPresentation = () => {
    if (!slides.length) return;
    if (unconfirmedVisualsOnSlides.length > 0) {
      setPreflightOpen(true);
      preflightDialog.current?.showModal?.();
      return;
    }
    launchPresentationNow();
  };

  const handleExitPresentation = returnedSlideId => {
    setPresentingSlideId(null);
    if (returnedSlideId) {
      selectSlide(returnedSlideId);
    }
  };

  const unclearQuestions = (qualityReport?.issues || []).filter(issue => issue.code === 'quiz_answer_unclear');
  const blockingErrors = (qualityReport?.issues || []).filter(issue => issue.severity === 'error');

  const openQualityModal = async () => {
    setQualityOpen(true);
    setQualityReport(null); // never show what was found in an earlier version as if it still stood
    setQualityAck(false);
    setQualityError('');
    qualityDialog.current?.showModal?.();
    setQualityBusy(true);
    try {
      const rep = await actions.checkDeckQuality();
      setQualityReport(rep);
    } catch (err) {
      setQualityError(err.message);
    } finally {
      setQualityBusy(false);
    }
  };

  const handleApproveQuality = async event => {
    event.preventDefault();
    if (!qualityAck || !qualityReport) return;
    setQualityBusy(true);
    setQualityError('');
    try {
      const warningIds = (qualityReport.issues || []).filter(i => i.severity === 'warning').map(i => i.issue_id);
      const res = await actions.approveDeckQuality(qualityReport.content_fingerprint, warningIds);
      setQualityReport(res.report);
      qualityDialog.current?.close?.();
      setQualityOpen(false);
    } catch (err) {
      setQualityError(err.message);
    } finally {
      setQualityBusy(false);
    }
  };

  const openSettingsModal = () => {
    setSettingsOpen(true);
    settingsDialog.current?.showModal?.();
  };

  const openAnalyticsModal = () => {
    setAnalyticsOpen(true);
    analyticsDialog.current?.showModal?.();
  };

  const closeSettings = () => {
    settingsDialog.current?.close?.();
    setSettingsOpen(false);
  };

  // «Lưu cài đặt», «Đóng cài đặt» và Esc đều đóng cả hộp, nên phần kết nối còn thay đổi chưa lưu thì phải hỏi trước.
  const leaveSettings = () => { if (!routingPanel.current?.keepsOpen()) closeSettings(); };
  const holdSettings = event => { if (routingPanel.current?.keepsOpen()) event.preventDefault(); };

  const saveSettingsForm = event => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    actions.updateSettings({
      model_provider: formData.get('model_provider') || '',
      model_id: formData.get('model_id') || '',
    });
    leaveSettings();
  };

  const handleCanvasDrop = async event => {
    if (!activeSlide || disabled) return;
    const files = event.dataTransfer?.files;
    if (!files?.length) return;
    event.preventDefault();
    setDropError('');
    try {
      const dataUrl = await validateImageFile(files[0]);
      await actions.addElement(activeSlide.slide_id, { type: 'image', src: dataUrl, alt: files[0].name });
    } catch (err) {
      setDropError(err.message);
    }
  };

  return (
    <div className="wb">
      {presentingSlideId && lesson?.deck?.slides?.length > 0 && (
        <WorkbenchPresenter
          lesson={lesson}
          initialSlideId={presentingSlideId}
          onUpdatePoll={actions.updatePoll}
          onExit={handleExitPresentation}
        />
      )}

      {mathModalEl && activeSlide && (
        <MathLiveModal
          isOpen={Boolean(mathModalEl)}
          initialLatex={mathModalEl.latex || mathModalEl.text || ''}
          fieldLabel="Công thức trên Slide"
          onClose={() => setMathModalEl(null)}
          onSave={(_, expandedLatex) => {
            actions.changeElement(activeSlide.slide_id, mathModalEl.element_id, { latex: expandedLatex });
            setMathModalEl(null);
          }}
        />
      )}

      <header className="wb-top">
        {/* Màn mở đầu đã có hero mang nhận diện, nên thanh đỉnh chỉ còn các nút. */}
        {lesson && (
          <>
            <Logo brand="LessonAI" />
            <nav className="wb-crumbs" aria-label="Đường dẫn">
              <button type="button" className="wb-link" onClick={actions.closeLesson}>Bài giảng</button>
              <span className="wb-crumb-sep" aria-hidden="true">/</span>
              <span className="wb-crumb-title" aria-current="page"><MathText text={lesson.title || UNTITLED} /></span>
            </nav>
          </>
        )}
        {lesson && <StatusTag confirmed={isExpertConfirmed(lesson)} />}
        {session.saveState === 'unsaved' && <span className="wb-unsaved">Chưa lưu</span>}

        {lesson && (
          <div className="wb-mode-tabs" role="tablist" aria-label="Chế độ soạn">
            <button
              type="button"
              role="tab"
              aria-selected={centreTab === 'slides'}
              className={`wb-btn${centreTab === 'slides' ? ' wb-btn--primary' : ''}`}
              onClick={() => setCentreTab('slides')}
            >
              Bộ slide
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={centreTab === 'plan'}
              className={`wb-btn${centreTab === 'plan' ? ' wb-btn--primary' : ''}`}
              onClick={() => setCentreTab('plan')}
            >
              Kế hoạch bài dạy{lesson.plan?.needs_review ? ' (lệch Dàn ý)' : ''}
            </button>
          </div>
        )}

        <div className="wb-top-end">
          <button type="button" className="wb-btn" disabled={disabled || generating || buildingSlides} onClick={() => {
            setModalOpen(true);
            dialog.current.showModal();
          }}>Soạn bài mới</button>
          {slides.length > 0 && (
            <>
              <button
                type="button"
                className="wb-btn"
                disabled={disabled || generating || buildingSlides}
                onClick={openQualityModal}
              >
                Kiểm tra bài
              </button>
              <button
                type="button"
                className="wb-btn wb-btn--primary"
                disabled={disabled || generating || buildingSlides}
                onClick={handleStartPresentation}
              >
                Trình chiếu
              </button>
            </>
          )}
          <FileMenu lesson={lesson} actions={actions} />
          <SecondaryMenu onOpenSettings={openSettingsModal} onOpenAnalytics={openAnalyticsModal} />
        </div>
      </header>

      <div className="wb-wizard-bar">
        <Stepper
          steps={[
            { id: 'compose', label: 'Soạn yêu cầu', enabled: !busyStage },
            { id: 'outline', label: 'Dàn ý' },
            // Labels stay distinct from the real action buttons ("Dựng bộ slide",
            // "Trình chiếu"), so a by-name locator still resolves to one element.
            { id: 'generating', label: 'Dựng slide' },
            { id: 'present', label: 'Sẵn sàng chiếu', enabled: slides.length > 0 && !busyStage },
          ]}
          stageId={wizardStage}
          onGo={step => {
            if (step === 'compose') {
              setModalOpen(true);
              dialog.current.showModal();
            } else if (step === 'present') {
              handleStartPresentation();
            }
          }}
        />
      </div>

      <dialog ref={dialog} className="wb-dialog" aria-labelledby="wb-new-title" onClose={() => setModalOpen(false)}
        onCancel={event => {
          if (generating) event.preventDefault();
        }}>
        <h2 id="wb-new-title" className="wb-h3">Soạn bài mới</h2>
        {modalOpen && (
          <OutlineRequest
            actions={actions}
            onCreated={created}
            onBusyChange={setGenerating}
            disabled={disabled}
            defaultLevel={session.preferredLevel}
          />
        )}
        <button type="button" className="wb-btn" disabled={generating} onClick={() => dialog.current.close()}>Đóng hộp soạn bài</button>
      </dialog>

      <dialog ref={qualityDialog} className="wb-dialog wb-dialog--wide" aria-labelledby="wb-quality-title" onClose={() => setQualityOpen(false)}>
        <h2 id="wb-quality-title" className="wb-h3">Kiểm tra bài & Xác nhận chuyên môn</h2>
        {qualityOpen && (
          <div className="wb-form">
            {qualityBusy && <p className="wb-meta">Đang kiểm tra Bộ slide…</p>}
            {qualityError && <p role="alert" className="wb-error-text">{qualityError}</p>}
            {qualityReport && (
              <>
                {blockingErrors.length > 0 && (
                  <section aria-label="Lỗi phải sửa trước khi xác nhận">
                    <h3 className="wb-label">Lỗi phải sửa trước khi xác nhận ({blockingErrors.length})</h3>
                    <ul className="wb-points">
                      {blockingErrors.map(issue => <li key={issue.issue_id}><MathText text={issue.message} /></li>)}
                    </ul>
                  </section>
                )}
                <section aria-label="Hình chưa xác nhận dữ kiện">
                  <h3 className="wb-label">Hình chưa xác nhận dữ kiện ({qualityReport.unconfirmed_visuals?.length || 0})</h3>
                  {qualityReport.unconfirmed_visuals?.length > 0 ? (
                    <ul className="wb-points">
                      {qualityReport.unconfirmed_visuals.map(v => (
                        <li key={v.visual_id}>Mục {v.item_number} ({VISUAL_KIND_NAMES[v.kind] || v.kind}): {v.reason}</li>
                      ))}
                    </ul>
                  ) : <p className="wb-meta">Không có hình chờ xác nhận.</p>}
                </section>
                <section aria-label="Câu trắc nghiệm chưa rõ đáp án">
                  <h3 className="wb-label">Câu trắc nghiệm chưa rõ đáp án ({unclearQuestions.length})</h3>
                  {unclearQuestions.length > 0 ? (
                    <>
                      <ul className="wb-points">
                        {unclearQuestions.map(issue => <li key={issue.issue_id}>{issue.message}</li>)}
                      </ul>
                      <p className="wb-meta">Bấm vào câu hỏi trên slide để chọn đáp án đúng ở cột «Thuộc tính».</p>
                    </>
                  ) : <p className="wb-meta">Không có câu nào chưa rõ đáp án.</p>}
                </section>
                <section aria-label="Phần tử tràn chữ">
                  <h3 className="wb-label">Phần tử tràn chữ ({qualityReport.overflow_elements?.length || 0})</h3>
                  {qualityReport.overflow_elements?.length > 0 ? (
                    <ul className="wb-points">
                      {qualityReport.overflow_elements.map(el => (
                        <li key={el.element_id}>{el.message}</li>
                      ))}
                    </ul>
                  ) : <p className="wb-meta">Không có phần tử tràn chữ.</p>}
                </section>
                <section aria-label="Slide đã sửa tay">
                  <h3 className="wb-label">Slide đã sửa tay ({qualityReport.edited_slides?.length || 0})</h3>
                  {qualityReport.edited_slides?.length > 0 ? (
                    <ul className="wb-points">
                      {qualityReport.edited_slides.map(s => (
                        <li key={s.slide_id}>Slide {s.slide_number} ({s.layout})</li>
                      ))}
                    </ul>
                  ) : <p className="wb-meta">Chưa có slide nào sửa tay.</p>}
                </section>
                {qualityReport.issues?.some(i => i.code === 'confirmation_key_changed') && (
                  <p role="alert" className="wb-error-text">
                    {qualityReport.issues.find(i => i.code === 'confirmation_key_changed').message}
                  </p>
                )}
                <form className="wb-form" onSubmit={handleApproveQuality}>
                  <label className="wb-check-label">
                    <input
                      type="checkbox"
                      checked={qualityAck}
                      onChange={e => setQualityAck(e.target.checked)}
                    />
                    <span>Tôi đã đối chiếu đề, điều kiện, lời giải, nguồn và tiến trình của phiên bản này</span>
                  </label>
                  <div className="wb-form-row">
                    <button
                      type="submit"
                      className="wb-btn wb-btn--primary"
                      disabled={!qualityAck || qualityBusy || qualityReport.status === 'blocked'}
                    >
                      Lưu Xác nhận chuyên môn
                    </button>
                    <button type="button" className="wb-btn" onClick={() => { qualityDialog.current?.close?.(); setQualityOpen(false); }}>
                      Đóng kiểm tra
                    </button>
                  </div>
                  {blockingErrors.length > 0 && (
                    <p className="wb-error-text">Nút này còn khóa vì có {blockingErrors.length} lỗi phải sửa, ghi ở đầu bảng. Sửa xong, bấm «Kiểm tra bài» lại.</p>
                  )}
                </form>
              </>
            )}
          </div>
        )}
      </dialog>

      <dialog ref={preflightDialog} className="wb-dialog" aria-labelledby="wb-preflight-title" onClose={() => setPreflightOpen(false)}>
        <h2 id="wb-preflight-title" className="wb-h3">Trước khi trình chiếu</h2>
        {preflightOpen && (
          <div className="wb-form">
            <p className="wb-meta">
              Bài giảng còn {unconfirmedVisualsOnSlides.length} hình chưa xác nhận dữ kiện (sẽ bị ẩn khi trình chiếu):
            </p>
            <ul className="wb-points">
              {unconfirmedVisualsOnSlides.map(v => (
                <li key={v.visual_id}>Mục {v.item_number}: {VISUAL_KIND_NAMES[v.kind] || v.kind}</li>
              ))}
            </ul>
            <div className="wb-form-row">
              <button
                type="button"
                className="wb-btn"
                onClick={() => {
                  preflightDialog.current?.close?.();
                  setPreflightOpen(false);
                  openQualityModal();
                }}
              >
                Quay lại kiểm tra
              </button>
              <button type="button" className="wb-btn wb-btn--primary" onClick={launchPresentationNow}>
                Vẫn trình chiếu
              </button>
            </div>
          </div>
        )}
      </dialog>

      <dialog ref={settingsDialog} className="wb-dialog" aria-labelledby="wb-settings-title" onClose={() => setSettingsOpen(false)}
        onCancel={holdSettings} onKeyDown={event => { if (event.key === 'Escape') holdSettings(event); }}>
        <h2 id="wb-settings-title" className="wb-h3">Cài đặt</h2>
        {settingsOpen && (
          <form className="wb-form" onSubmit={saveSettingsForm}>
            <label>Nhà cung cấp AI
              <select name="model_provider" defaultValue={session.settings?.model_provider || ''}>
                <option value="">Tự động theo hệ thống</option>
                <option value="google">Google Gemini</option>
                <option value="groq">Groq</option>
              </select>
            </label>
            <label>Model AI
              <input name="model_id" defaultValue={session.settings?.model_id || ''} placeholder="Ví dụ: openai/gpt-oss-120b" />
            </label>
            <div className="wb-form-row">
              <button type="submit" className="wb-btn wb-btn--primary">Lưu cài đặt</button>
              <button type="button" className="wb-btn" onClick={leaveSettings}>Đóng cài đặt</button>
            </div>
          </form>
        )}
        {settingsOpen && <WorkbenchProviderSettings ref={routingPanel} onClose={closeSettings} />}
      </dialog>

      <dialog ref={analyticsDialog} className="wb-dialog wb-dialog--wide" aria-labelledby="wb-analytics-title" onClose={() => setAnalyticsOpen(false)}>
        <h2 id="wb-analytics-title" className="wb-h3">Phân tích lớp học</h2>
        {analyticsOpen && (
          <AnalyticsScreen
            analyticsData={session.analyticsData}
            onClassificationSuccess={actions.setAnalyticsResult}
            onApplyToLessonPlan={proficiencyLabel => {
              actions.applyClassLevel(proficiencyLabel);
              analyticsDialog.current?.close?.();
              setAnalyticsOpen(false);
            }}
          />
        )}
        <button type="button" className="wb-btn" onClick={() => { analyticsDialog.current?.close?.(); setAnalyticsOpen(false); }}>Đóng phân tích lớp học</button>
      </dialog>

      {notice && <Notice key={notice.message} notice={notice} actions={actions} />}
      <div className={`wb-body${lesson ? '' : ' wb-body--home'}`}>
        <aside className="wb-left" aria-label={lesson ? 'Dàn ý' : 'Bài giảng đã lưu'}>
          <h2 className="wb-column-title">{lesson ? 'Dàn ý' : 'Bài giảng đã lưu'}</h2>
          {lesson
            ? (
              <OutlineTree
                lesson={lesson}
                selectedId={selectedId}
                activeSlideId={activeSlide?.slide_id || null}
                expandedItems={expandedItems}
                onSelectItem={selectItem}
                onSelectSlide={selectSlide}
                animate={session.introducedId === lesson.project_id}
              />
            )
            : (
              <Sidebar
                lessons={session.lessons}
                listFailed={session.listFailed}
                legacyCount={session.legacyCount}
                legacyProjects={session.legacyProjects}
                onOpen={actions.openLesson}
                onNew={disabled || generating || buildingSlides ? null : () => {
                  setModalOpen(true);
                  dialog.current.showModal();
                }}
                showLogo={false}
                renderTitle={title => <MathText text={title || UNTITLED} />}
                onOpenSelfStudy={onOpenSelfStudy}
              />
            )}
        </aside>
        <main
          className="wb-center"
          onDragOver={e => e.preventDefault()}
          onDrop={handleCanvasDrop}
        >
          {dropError && (
            <div className="wb-notice" role="alert">
              <p>{dropError}</p>
              <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setDropError('')}>Đóng</button>
            </div>
          )}
          {!lesson && (
            <WorkbenchHome
              actions={actions}
              onCreated={created}
              onBusyChange={setGenerating}
              disabled={disabled || modalOpen}
              generating={generating}
              defaultLevel={session.preferredLevel}
            />
          )}
          {lesson && centreTab === 'plan' && (
            <LessonPlanWorkbench lesson={lesson} actions={actions} disabled={disabled} />
          )}
          {lesson && centreTab === 'slides' && slides.length === 0 && (
            <OutlineSheet
              key={lesson.project_id}
              lesson={lesson}
              onSelect={selectItem}
              onBuildSlides={handleBuildSlides}
              buildingSlides={buildingSlides}
              buildError={buildError}
              disabled={disabled}
            />
          )}
          {lesson && centreTab === 'slides' && slides.length > 0 && activeSlide && (
            <div className="wb-work">
              <div className="wb-canvas-wrap">
                <SlideCanvas
                  key={activeSlide.slide_id}
                  lesson={lesson}
                  slide={activeSlide}
                  mode="edit"
                  fit="contain"
                  selectedElementId={selectedElementId}
                  onSelectElement={selectElement}
                  onChangeElement={actions.changeElement}
                  onEditFormula={el => setMathModalEl(el)}
                  className="wb-sheet-canvas"
                />
              </div>
              <div className="wb-strip" role="region" aria-label="Dải slide">
                {lesson.outline.items.map((item, idx) => {
                  const own = slides.filter(s => s.item_id === item.item_id);
                  if (!own.length) return null;
                  return (
                    <div key={item.item_id} className="wb-strip-group" title={item.title}>
                      <span className="wb-strip-n">{idx + 1}</span>
                      {own.map(s => {
                        const globalNumber = slides.indexOf(s) + 1;
                        const isCurrent = s.slide_id === activeSlide.slide_id;
                        return (
                          <button
                            key={s.slide_id}
                            type="button"
                            className={`wb-strip-slide wb-fade${isCurrent ? ' is-current' : ''}`}
                            aria-label={`Slide ${globalNumber}`}
                            aria-current={isCurrent ? 'true' : undefined}
                            onClick={() => selectSlide(s.slide_id)}
                          >
                            <SlideCanvas lesson={lesson} slide={s} mode="thumb" fit="width" className="wb-sheet-thumb" />
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </main>
        <aside className="wb-right" aria-label="Thuộc tính">
          <div className="wb-right-head">
            <h2 className="wb-column-title">Thuộc tính</h2>
            {activeSlide && (
              <div className="wb-right-tabs" role="tablist" aria-label="Bảng bên phải">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === 'props'}
                  className={`wb-btn${rightTab === 'props' ? ' wb-btn--primary' : ''}`}
                  onClick={() => setRightTab('props')}
                >
                  Thuộc tính
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === 'assistant'}
                  className={`wb-btn${rightTab === 'assistant' ? ' wb-btn--primary' : ''}`}
                  onClick={() => setRightTab('assistant')}
                >
                  Trợ giảng AI
                </button>
              </div>
            )}
          </div>
          {rightTab === 'assistant' && activeSlide ? (
            <AssistantPanel key={lesson.project_id} slides={slides} activeSlide={activeSlide} actions={actions} disabled={disabled} />
          ) : (
            <>
              {selectedElement ? (
                <ElementProperties
                  lesson={lesson}
                  slide={activeSlide}
                  element={selectedElement}
                  actions={actions}
                  onOpenMathModal={el => setMathModalEl(el)}
                  disabled={disabled}
                />
              ) : (
                <ItemProperties lesson={lesson} itemId={selectedId} activeSlideId={activeSlide?.slide_id || null} actions={actions} disabled={disabled} />
              )}
              {activeSlide && centreTab === 'slides' && (
                <SlideProperties
                  lesson={lesson}
                  slide={activeSlide}
                  actions={actions}
                  disabled={disabled}
                  showDetails={!selectedElement && !selectedId}
                />
              )}
              {lesson && <AddItem key={lesson.project_id} actions={actions} onSelect={selectItem} disabled={disabled} />}
            </>
          )}
        </aside>
      </div>
    </div>
  );
}
