import React, { useState } from 'react';
import { importSource, isFact, reconcileItemFacts, rejectionAdvice } from '../../shared/api/selfStudyApi.js';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';

const messageOf = error => error?.message || 'Có lỗi không xác định.';
const where = locator => (locator ? `${locator.kind === 'slide' ? 'Slide' : 'Trang'} ${locator.index}` : 'toàn tài liệu');
const textOf = fact => fact.text || '(hình đã đối chiếu)';

const STATE_TEXT = {
  same: 'Không đổi so với nguồn.',
  reid: 'Cùng nội dung, máy chủ dùng mã khác (thường sau khi khôi phục sao lưu hoặc nhập lại nguồn).',
  changed: 'Chữ hoặc vị trí đã đổi so với nguồn.',
  missing: 'Không có dữ kiện tương ứng đã đối chiếu.',
};

/**
 * One cited source of a Mục: pick the file again, see the facts the server has now beside the ones the Mục holds, and decide fact by
 * fact. Every fact starts as "keep" (nothing is accepted for the person); what is written is only what the person chose, and what
 * goes into the Mục is the server's own fact, never one composed here.
 */
function UpdateFromSource({ item, number, cited, rejection, disabled, onApply }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState(null); // { imported, rows }
  const [choices, setChoices] = useState({}); // fact_id -> 'keep' | 'accept' | 'drop'
  const { session, connect } = useOwnerSession(setError);

  const replacements = rejection?.fact_id && rejection.replacement_fact_id ? { [rejection.fact_id]: rejection.replacement_fact_id } : {};
  const choose = async file => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      if (!(await connect())) return; // no recovery right yet: the notice asks first; the person picks the file again
      const imported = await importSource(file);
      setView({ imported, rows: reconcileItemFacts({ item, imported, sourceId: cited.source_id, replacements }) });
      setChoices({});
    } catch (failure) {
      setError(messageOf(failure));
    } finally {
      setBusy(false);
    }
  };

  const choiceOf = row => choices[row.fact_id] ?? 'keep';
  const decisions = (view?.rows ?? []).flatMap(row => {
    if (choiceOf(row) === 'accept' && row.next) return [{ fact_id: row.fact_id, action: 'accept', fact: row.next }];
    return choiceOf(row) === 'drop' ? [{ fact_id: row.fact_id, action: 'drop' }] : [];
  });
  const apply = async () => {
    setBusy(true);
    try {
      if (await onApply(decisions)) { setView(null); setChoices({}); }
    } finally { setBusy(false); }
  };

  return (
    <div className="ss-form">
      <label className="ss-field">{`Cập nhật dữ kiện từ nguồn "${cited.display_name}" của Mục ${number}`}
        <input type="file" accept=".docx,.pptx,.pdf" disabled={disabled || busy} onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {session !== 'starting' && session !== 'ready' ? <OwnerSessionNotice session={session} error={error} connect={connect} /> : error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      {view && view.rows.length === 0 && (
        <p className="ss-note" role="status">Tệp này không có dữ kiện nào ghép được với nguồn của Mục. Chọn đúng tệp nguồn, hoặc gỡ nguồn khỏi Mục.</p>
      )}
      {view && view.rows.length > 0 && (
        <div aria-label={`So sánh dữ kiện của Mục ${number}`} role="group">
          {view.imported.warnings?.length > 0 && view.imported.warnings.map((warning, at) => <p key={at} className="ss-note" role="status">{warning}</p>)}
          <ul className="ss-items">
            {view.rows.map(row => (
              <li key={row.fact_id} className="ss-item" aria-label={`Dữ kiện: ${textOf(row.old).slice(0, 40)}`}>
                <p><strong>{where(row.old.locator)}</strong> · {STATE_TEXT[row.state]}</p>
                {row.differentFile && <p className="ss-note">Tệp này khác tệp mà dữ kiện được lấy (hash khác): đây là tài liệu khác, hãy đọc kỹ chữ mới trước khi chấp nhận.</p>}
                <p className="ss-note">{`Chữ cũ: ${textOf(row.old)}`}</p>
                {row.next && row.state !== 'same' && <p className="ss-note">{`Chữ mới: ${textOf(row.next)}${row.next.locator && JSON.stringify(row.next.locator) !== JSON.stringify(row.old.locator) ? ` (${where(row.next.locator)})` : ''}`}</p>}
                {row.reason && <p className="ss-error" role="status">{row.reason}</p>}
                {row.state !== 'same' && (
                  <fieldset className="ss-field">
                    <legend>Quyết định cho dữ kiện này</legend>
                    <label><input type="radio" name={`${item.item_id}-${row.fact_id}`} checked={choiceOf(row) === 'keep'} onChange={() => setChoices({ ...choices, [row.fact_id]: 'keep' })} /> Giữ nguyên (chưa quyết)</label>
                    {row.next && <label><input type="radio" name={`${item.item_id}-${row.fact_id}`} checked={choiceOf(row) === 'accept'} onChange={() => setChoices({ ...choices, [row.fact_id]: 'accept' })} /> Chấp nhận chữ mới</label>}
                    <label><input type="radio" name={`${item.item_id}-${row.fact_id}`} checked={choiceOf(row) === 'drop'} onChange={() => setChoices({ ...choices, [row.fact_id]: 'drop' })} /> Bỏ dữ kiện này</label>
                  </fieldset>
                )}
              </li>
            ))}
          </ul>
          <div className="ss-actions">
            <button type="button" className="wb-btn wb-btn--primary" disabled={disabled || busy || decisions.length === 0} onClick={apply}>{`Áp dụng lựa chọn cho Mục ${number}`}</button>
            <button type="button" className="wb-btn" disabled={busy} onClick={() => { setView(null); setChoices({}); }}>Đóng so sánh</button>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The facts a Mục rests on (W9). On a draft: update them from the source file (old text beside new, accept per fact) or remove the
 * source from this Mục. `rejection` is what the server said when it left this Mục out of a scenes request.
 */
export default function ItemSources({ item, index, disabled, rejection, onApply, onRemove }) {
  const [busy, setBusy] = useState(false);
  const number = index + 1;
  const facts = (item.source_refs ?? []).filter(isFact);
  if (!facts.length && !rejection) return null;
  const cited = [...new Map(facts.map(fact => [fact.source_id, fact])).values()];
  const remove = async () => { setBusy(true); try { await onRemove(); } finally { setBusy(false); } };
  return (
    <section className="ss-form" aria-label={`Dữ kiện đã gắn vào Mục ${number}`}>
      {rejection && (
        <div className="ss-error" role="alert">
          <p>{`Máy chủ không nhận dữ kiện nguồn của Mục này: ${rejection.message} (${rejection.code}). ${rejectionAdvice(rejection.code)}`}</p>
        </div>
      )}
      {rejection && disabled && <p className="ss-note">Dàn ý đã xác nhận. Bấm «Sửa tiếp» để cập nhật hoặc gỡ nguồn của Mục này.</p>}
      {facts.length > 0 && <p className="ss-note">{`Mục này dựa trên ${facts.length} dữ kiện từ ${cited.length} tài liệu. Cảnh đã dựng từ chúng không đổi khi bạn cập nhật hoặc gỡ nguồn.`}</p>}
      {cited.map(fact => (
        <UpdateFromSource key={fact.source_id} item={item} number={number} cited={fact} rejection={rejection} disabled={disabled} onApply={onApply} />
      ))}
      {facts.length > 0 && (
        <div className="ss-actions">
          <button type="button" className="wb-btn wb-btn--quiet" disabled={disabled || busy} aria-label={`Gỡ nguồn khỏi Mục ${number}`} onClick={remove}>Gỡ nguồn khỏi Mục</button>
        </div>
      )}
    </section>
  );
}
