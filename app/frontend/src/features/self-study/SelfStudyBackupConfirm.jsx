import React, { useCallback, useEffect, useRef, useState } from 'react';
import { describeMissingSources } from '../../shared/storage/selfStudySources.js';

export function saveText(text, filename) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** The sentence that follows a download which left sources out, so the user knows what to do about it. */
const afterIncomplete = missing => `Đã tải bản sao lưu. ${missing.length} nguồn tài liệu không nằm (đủ) trong tệp: ${describeMissingSources(missing).join('; ')}. Nhập lại tệp nguồn ở mục "Nguồn tài liệu" (nếu chưa có bản sao trên máy) rồi tải lại bản sao lưu để kèm nguồn; nguồn quá lớn không thể kèm vào tệp.`;

/**
 * Writing a backup file (R2). A file that is whole is written at once. One that leaves a cited source out (`missing`), or could not
 * look at the sources at all (`failure`), is held until the user answers in the app: "Vẫn tải" writes it, "Hủy" (or Escape) writes nothing.
 * Returns [offer, dialog]: call `offer({ text, filename, missing, failure })`, render `dialog` once in the screen. `notify(message)` reports the outcome.
 */
export function useBackupDownload(notify) {
  const dialogRef = useRef(null);
  const [held, setHeld] = useState(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (held && !element.open) element.showModal?.();
    if (!held && element.open) element.close();
  }, [held]);

  const offer = useCallback(({ text, filename, missing = [], failure = '' }) => {
    if (!missing.length && !failure) { saveText(text, filename); notify(''); return; }
    setHeld({ text, filename, missing, failure });
  }, [notify]);

  const confirm = () => {
    const { text, filename, missing, failure } = held;
    setHeld(null);
    saveText(text, filename);
    notify(failure ? `Đã tải bản sao lưu nhưng không kèm nguồn tài liệu: ${failure}` : afterIncomplete(missing));
  };
  const cancel = () => {
    setHeld(null);
    notify('Đã hủy, chưa tải tệp nào.');
  };

  const dialog = (
    <dialog ref={dialogRef} className="wb-dialog" aria-labelledby="ss-backup-title"
      onCancel={event => { event.preventDefault(); if (held) cancel(); }}>
      <h2 id="ss-backup-title" className="wb-h3">Bản sao lưu chưa đầy đủ</h2>
      {held && (
        <div className="wb-form">
          <p className="wb-meta">
            {held.failure
              ? `Không đọc được các nguồn tài liệu đã lưu trên máy (${held.failure}), nên tệp chỉ có Bài học, không kèm nguồn.`
              : `Tệp sao lưu này không kèm đủ ${held.missing.length} nguồn tài liệu mà Bài học trích dẫn. Mở tệp trên máy khác, các hình và trang từ những nguồn đó sẽ không mở được bản gốc:`}
          </p>
          {!held.failure && <ul className="wb-points">{describeMissingSources(held.missing).map(line => <li key={line}>{line}</li>)}</ul>}
          <div className="wb-form-row">
            <button type="button" className="wb-btn" onClick={cancel}>Hủy, không tải</button>
            <button type="button" className="wb-btn wb-btn--primary" onClick={confirm}>Vẫn tải bản sao lưu không đầy đủ</button>
          </div>
        </div>
      )}
    </dialog>
  );
  return [offer, dialog];
}
