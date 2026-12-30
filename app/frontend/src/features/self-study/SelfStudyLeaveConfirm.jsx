import React, { useEffect, useRef } from 'react';

/** Asked when "Danh sách" is pressed over unsaved work: nothing is dropped until the person says so. "Ở lại" (or Escape) changes nothing. */
export default function SelfStudyLeaveConfirm({ open, busy, error, onStay, onDiscard, onSave }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (open && !element.open) element.showModal?.();
    if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog ref={dialogRef} className="wb-dialog" aria-labelledby="ss-leave-title"
      onCancel={event => { event.preventDefault(); if (open && !busy) onStay(); }}>
      <h2 id="ss-leave-title" className="wb-h3">Bài học chưa được lưu</h2>
      {open && (
        <div className="wb-form">
          <p className="wb-meta">Nếu về danh sách mà không lưu, những gì bạn vừa nhập hoặc nhờ AI soạn ở đây sẽ mất.</p>
          {error && <p className="ss-error" role="alert">{error}</p>}
          <div className="wb-form-row">
            <button type="button" className="wb-btn" disabled={busy} onClick={onStay}>Ở lại</button>
            <button type="button" className="wb-btn" disabled={busy} onClick={onDiscard}>Không lưu, về danh sách</button>
            <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={onSave}>Lưu rồi về danh sách</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
