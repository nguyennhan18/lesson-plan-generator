import React, { useEffect, useState } from 'react';
import { listLessons } from '../../shared/storage/lessonProject.js';
import { previewConversion, saveConversion } from '../../shared/storage/legacyConvertStore.js';
import { reportFile } from '../../shared/storage/legacyLesson.js';

const messageOf = error => error?.message || 'Có lỗi không xác định.';

function download(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Make a new Bài học tự học from an existing Bài giảng. The original is only read; every conversion is a new copy with a report. */
export default function SelfStudyConvert({ onCreated, onClose }) {
  const [sources, setSources] = useState(null);
  const [preview, setPreview] = useState(null); // { projectId, title, record, report }
  const [done, setDone] = useState(null); // { saved, backup }
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    listLessons().then(setSources, failure => { setSources({ lessons: [], legacyProjects: [] }); setError(`Không đọc được Bài giảng đã lưu: ${messageOf(failure)}`); });
  }, []);

  const run = async work => { setBusy(true); setError(''); try { await work(); } catch (failure) { setError(messageOf(failure)); } finally { setBusy(false); } };
  const choose = (entry, legacy) => run(async () => {
    setDone(null);
    setPreview({ projectId: entry.project_id, title: entry.title, legacy, ...(await previewConversion({ projectId: entry.project_id, legacy })) });
  });
  const save = () => run(async () => { setDone(await saveConversion(preview)); await onCreated?.(); });

  const report = preview?.report;
  return (
    <section className="ss-form" aria-label="Chuyển Bài giảng cũ">
      <h2>Chuyển từ Bài giảng cũ</h2>
      <p className="ss-note">Mỗi lần chuyển tạo một Bài học tự học mới. Bài giảng gốc không bị sửa hay xóa. Nội dung chưa kiểm chứng và chưa được giáo viên duyệt; phần không chuyển được sẽ được nêu rõ để xem lại.</p>
      <button type="button" className="wb-btn" onClick={onClose}>Đóng</button>
      {error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      {sources === null && <p className="ss-note">Đang đọc Bài giảng đã lưu…</p>}
      {sources && sources.lessons.length + sources.legacyProjects.length === 0 && <p className="ss-note">Chưa có Bài giảng cũ nào trên máy này.</p>}
      <ul className="ss-list" aria-label="Bài giảng có thể chuyển">
        {sources?.lessons.map(entry => (
          <li key={entry.project_id}><button type="button" className="wb-btn wb-btn--quiet ss-grow" disabled={busy} onClick={() => choose(entry, false)}>{`Chuyển ${entry.title || 'Bài giảng chưa đặt tên'}`}</button>
            <span className="ss-status">{`Bản 3 · ${entry.items} Mục · ${entry.slides} slide`}</span></li>
        ))}
        {sources?.legacyProjects.map(entry => (
          <li key={entry.project_id}><button type="button" className="wb-btn wb-btn--quiet ss-grow" disabled={busy} onClick={() => choose(entry, true)}>{`Chuyển ${entry.title}`}</button>
            <span className="ss-status">{`Bản 2 · ${entry.slides} slide`}</span></li>
        ))}
      </ul>
      {report && (
        <div aria-label="Báo cáo chuyển đổi">
          <h3>{`Báo cáo: ${preview.title || 'Bài giảng'}`}</h3>
          <p>{`${report.items} Mục, ${report.scenes} Cảnh, ${report.blocks} khối nội dung đã chuyển. ${report.unconverted.length} phần chưa chuyển được; ${report.dropped_confirmations.length} xác nhận cũ không được mang sang.`}</p>
          {report.notices.map((notice, at) => <p key={at} className="ss-note">{notice}</p>)}
          {report.split?.length > 0 && (
            <ul className="ss-steps" aria-label="Slide được tách thành nhiều Cảnh">{report.split.map((entry, at) => <li key={at}>{`${entry.slide}: ${entry.blocks} khối thành ${entry.parts} Cảnh liền nhau theo thứ tự gốc.${entry.forced ? ' Có nhóm phụ thuộc phải cắt giữa nhóm; hãy đối chiếu Bài giảng gốc.' : ''}`}</li>)}</ul>
          )}
          {report.unconverted.length > 0 && (
            <ul className="ss-steps" aria-label="Phần chưa chuyển được">{report.unconverted.map((entry, at) => <li key={at}>{`${entry.slide ?? 'Bài giảng'}: ${entry.reason}`}</li>)}</ul>
          )}
          {report.dropped_confirmations.length > 0 && (
            <ul className="ss-steps" aria-label="Xác nhận cần làm lại">{report.dropped_confirmations.map((entry, at) => <li key={at}>{entry.reason}</li>)}</ul>
          )}
          <p className="ss-note">Mọi Cảnh vào trạng thái "Cần xem lại" và chưa được kiểm chứng hoặc duyệt.</p>
          {!done && <button type="button" className="wb-btn wb-btn--primary" disabled={busy} onClick={save}>Tạo Bài học tự học từ bản sao</button>}
          <button type="button" className="wb-btn" onClick={() => { const file = reportFile(report, preview.title); download(file.filename, file.text); }}>Tải báo cáo chuyển đổi</button>
        </div>
      )}
      {done && (
        <div role="status">
          <p>{`Đã tạo Bài học "${done.saved.lesson.title || 'chưa đặt tên'}" (bản sao). Bài giảng gốc không đổi.`}</p>
          <button type="button" className="wb-btn" onClick={() => download('sao-luu-bai-hoc-tu-hoc.json', done.backup)}>Tải bản sao lưu</button>
        </div>
      )}
    </section>
  );
}
