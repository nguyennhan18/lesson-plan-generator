import React, { useEffect, useRef } from 'react';
import { describeLeftOutSources, MAX_PACK_BYTES, MAX_SOURCE_BYTES } from '../../shared/storage/selfStudySources.js';

/**
 * FF2 (F2). A backup file with sources over the ceilings is held here until the person answers in the app: "Nhập phần còn lại" imports the
 * lessons, Khóa học, learning history and the sources that fit, and leaves out the ones listed; "Hủy" (or Escape) writes nothing. Nothing in
 * the file is changed either way, so the same file can be imported again later.
 * `held` is { filename, leftOut } or null.
 */
export default function SelfStudyImportConfirm({ held, busy, onConfirm, onCancel }) {
  const dialogRef = useRef(null);

  useEffect(() => {
    const element = dialogRef.current;
    if (!element) return;
    if (held && !element.open) element.showModal?.();
    if (!held && element.open) element.close();
  }, [held]);

  return (
    <dialog ref={dialogRef} className="wb-dialog" aria-labelledby="ss-import-title"
      onCancel={event => { event.preventDefault(); if (held && !busy) onCancel(); }}>
      <h2 id="ss-import-title" className="wb-h3">Tệp sao lưu có nguồn vượt trần</h2>
      {held && (
        <div className="wb-form">
          <p className="wb-meta">
            {`Tệp ${held.filename ? `"${held.filename}" ` : ''}có ${held.leftOut.length} nguồn tài liệu lớn hơn trần ${MAX_SOURCE_BYTES / 1024 / 1024} MiB mỗi nguồn và ${MAX_PACK_BYTES / 1024 / 1024} MiB cả tệp. `
              + 'Có thể nhập Bài học, Khóa học, lịch sử học và các nguồn còn lại, bỏ những nguồn sau (máy này sẽ không có bản gốc, trang và vùng cắt của chúng; nội dung của chúng cũng không được đọc hay kiểm hash):'}
          </p>
          <ul className="wb-points">{describeLeftOutSources(held.leftOut).map(line => <li key={line}>{line}</li>)}</ul>
          <p className="wb-meta">Tệp của bạn không bị đổi. Nhập lại sau này vẫn được; dữ liệu đã có trên máy này không bị xóa hay ghi đè.</p>
          <div className="wb-form-row">
            <button type="button" className="wb-btn" disabled={busy} onClick={onCancel}>Hủy, không nhập</button>
            <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={onConfirm}>Nhập phần còn lại, bỏ các nguồn này</button>
          </div>
        </div>
      )}
    </dialog>
  );
}
