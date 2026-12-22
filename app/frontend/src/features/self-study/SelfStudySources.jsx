import React, { useEffect, useState } from 'react';
import { fetchSourceAsset, importSource, resolveSource, sourceAssetUrl } from '../../shared/api/selfStudyApi.js';
import { cacheSourceFromServer, loadSourceAsset } from '../../shared/storage/selfStudySources.js';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';
import { activeVersion } from '../../shared/storage/selfStudy.js';
import { addSourceText, attachSourceFigure, figureProblem, unitProblem } from '../../shared/storage/sourceFigures.js';

const STATUS_TEXT = {
  resolved: 'Đã đối chiếu', needs_location_review: 'Vị trí chưa rõ — cần đối chiếu nguồn', needs_condition_review: 'Điều kiện chưa đối chiếu', blocked: 'Bị chặn',
};
const messageOf = error => error?.message || 'Có lỗi không xác định.';
const where = locator => (locator ? `${locator.kind === 'slide' ? 'Slide' : 'Trang'} ${locator.index}` : 'vị trí chưa rõ');
const percent = value => `${Math.round(value * 100)}%`;
/** A candidate the server offered: its page and, when it has one, the region (several pictures on one page differ only by region). */
const candidateName = (entry, at, all) => `${where(entry)}${entry.box ? `, vùng ${all.filter(other => other.index === entry.index).indexOf(entry) + 1} (cách mép trên ${percent(entry.box.y)}, mép trái ${percent(entry.box.x)})` : ''}`;
const candidateKey = entry => entry.candidate_id ?? String(entry.index);

/**
 * Where to open an asset of a source from (#84): the copy kept on this browser when there is one, else the server's file. An
 * asset id never changes its bytes, so a kept copy is always right. `null` until the lookup is done.
 */
function useAssetUrl(sourceId, assetId) {
  const [found, setFound] = useState(null);
  useEffect(() => {
    let alive = true, made = null;
    setFound(null);
    if (!assetId) return undefined;
    loadSourceAsset(sourceId, assetId).catch(() => null).then(asset => {
      if (!alive) return;
      made = asset ? URL.createObjectURL(new Blob([asset.bytes], { type: asset.media_type })) : null;
      setFound({ href: made ?? sourceAssetUrl(sourceId, assetId), local: Boolean(made) });
    });
    return () => { alive = false; if (made) URL.revokeObjectURL(made); };
  }, [sourceId, assetId]);
  return found;
}

// A figure with no text around it (a PDF page, a paragraph or slide text that is not clear: S5.1b). Missing text must never read as "no conditions".
const NO_NEARBY_TEXT = 'Không trích được chữ quanh hình này. Thiếu chữ không có nghĩa là hình không có điều kiện: hãy đọc điều kiện trên trang hoặc slide gốc.';

const GONE = 'Không mở được: máy chủ không còn tệp này và trình duyệt chưa có bản sao. Nhập lại đúng tệp nguồn ở mục "Nguồn tài liệu" để lưu bản sao, hoặc nhập tệp sao lưu có kèm nguồn.';

/** The original place of a figure: the page or slide as displayed with the crop outlined, so the person can check axes, labels and conditions. */
export function SourceViewer({ figure, onClose }) {
  const pageAsset = figure.page_asset_id;
  const crop = figure.crop;
  const page = useAssetUrl(figure.source_id, pageAsset);
  const original = useAssetUrl(figure.source_id, figure.original_asset_id);
  const [pageFailed, setPageFailed] = useState(false);
  return (
    <div className="ss-viewer" role="dialog" aria-label={`Nguồn gốc của hình ${figure.display_name ?? ''}`.trim()}>
      <p><strong>{figure.display_name}</strong> · {where(figure.locator)}</p>
      {figure.nearby_text ? <p className="ss-note">{`Đoạn quanh hình: ${figure.nearby_text}`}</p> : figure.figure_kind && <p className="ss-note">{NO_NEARBY_TEXT}</p>}
      {pageAsset
        ? (
          <div style={{ position: 'relative', display: 'inline-block', maxWidth: '100%' }}>
            {page && !pageFailed && <img alt={`${where(figure.locator)} của ${figure.display_name}`} src={page.href} style={{ maxWidth: '100%' }} onError={() => setPageFailed(true)} />}
            {pageFailed && <p className="ss-error" role="alert">{GONE}</p>}
            {crop && !pageFailed && <div aria-hidden="true" style={{ position: 'absolute', border: '2px solid #d33', left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }} />}
          </div>
        )
        : <p className="ss-note">Không có bản dựng trang. Mở tệp gốc để đối chiếu.</p>}
      {original && <p><a href={original.href} {...(original.local ? { download: figure.display_name } : { target: '_blank', rel: 'noreferrer' })}>Tải tệp gốc</a>{original.local && <span className="ss-note"> (bản sao lưu trên máy này)</span>}</p>}
      {onClose && <button type="button" className="wb-btn" onClick={onClose}>Đóng nguồn</button>}
    </div>
  );
}

/** A figure inside a scene: the cut region, where it comes from, and the plain statement that the source is not maths-verified. */
export function SourceFigure({ block }) {
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const crop = useAssetUrl(block.source_id, block.crop.asset_id);
  return (
    <figure aria-label={`Hình từ nguồn ${block.display_name}`}>
      {failed
        ? <p className="ss-error" role="alert">{`Không mở được ảnh nguồn. ${GONE}`}</p>
        : crop && <img alt={`Hình từ ${block.display_name}, ${where(block.locator)}`} src={crop.href} style={{ maxWidth: '100%' }} onError={() => setFailed(true)} />}
      <figcaption className="ss-note">{`Hình từ nguồn: ${block.display_name}, ${where(block.locator)}. Chưa được kiểm chứng Toán và chưa có giáo viên duyệt.`}</figcaption>
      <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setOpen(!open)}>{open ? 'Đóng nguồn gốc' : 'Mở nguồn gốc'}</button>
      {open && <SourceViewer figure={block} />}
    </figure>
  );
}

function RefCard({ source, reference, onResolved, onAttach, scenes, disabled }) {
  const [viewer, setViewer] = useState(false);
  const sameBox = (a, b) => a && b && ['x', 'y', 'width', 'height'].every(key => a[key] === b[key]);
  const [picked, setPicked] = useState(() => {
    const kept = reference.candidates.find(entry => entry.box && sameBox(entry.box, reference.crop));
    return kept ? candidateKey(kept) : (reference.locator && !reference.candidates.some(entry => entry.candidate_id) ? String(reference.locator.index) : '');
  });
  const [conditions, setConditions] = useState(false);
  const [sceneId, setSceneId] = useState('');
  const [depends, setDepends] = useState([]);
  const [error, setError] = useState('');
  const problem = figureProblem(reference);
  const scene = scenes.find(entry => entry.scene_id === sceneId);
  const confirm = async () => {
    setError('');
    try {
      const entry = reference.candidates.find(candidate => candidateKey(candidate) === picked);
      const { candidate_id: candidateId, box, ...chosen } = entry ?? reference.locator ?? {};
      onResolved(await resolveSource({ sourceId: source.source_id, originalSha256: source.content_sha256, reference: { ...reference, locator: entry ? { kind: chosen.kind, index: chosen.index, snapshot_sha256: chosen.snapshot_sha256 } : reference.locator }, conditionsConfirmed: conditions, candidateId }));
    } catch (failure) { setError(messageOf(failure)); }
  };
  const label = `Hình ${reference.ref_id.slice(0, 4)}`;
  return (
    <li className="ss-item" aria-label={label}>
      <p><strong>{where(reference.locator)}</strong> · {STATUS_TEXT[reference.status]}</p>
      {reference.crop && <img alt={`Vùng cắt ${label}`} src={sourceAssetUrl(source.source_id, reference.crop.asset_id)} style={{ maxWidth: '12rem' }} />}
      {reference.reason && <p className="ss-note">{reference.reason}</p>}
      {!reference.nearby_text && <p className="ss-note">{NO_NEARBY_TEXT}</p>}
      <button type="button" className="wb-btn wb-btn--quiet" onClick={() => setViewer(!viewer)}>{viewer ? 'Đóng nguồn' : `Mở nguồn gốc ${label}`}</button>
      {viewer && <SourceViewer figure={{ ...reference, source_id: source.source_id, display_name: source.display_name, original_asset_id: source.original_asset_id }} />}
      {reference.status !== 'resolved' && (
        <>
          {(!reference.locator || reference.candidates.some(entry => entry.candidate_id)) && reference.candidates.length > 0 && (
            <>
              <label className="ss-field">{`Chọn đúng vị trí của ${label}`}
                <select value={picked} onChange={event => setPicked(event.target.value)}>
                  <option value="">— chọn —</option>
                  {reference.candidates.map((entry, at, all) => <option key={candidateKey(entry) + at} value={candidateKey(entry)}>{candidateName(entry, at, all)}</option>)}
                </select>
              </label>
              {(() => {
                const entry = reference.candidates.find(candidate => candidateKey(candidate) === picked);
                return entry?.box && entry.page_asset_id
                  ? <SourceViewer figure={{ source_id: source.source_id, display_name: source.display_name, original_asset_id: source.original_asset_id, locator: entry, page_asset_id: entry.page_asset_id, crop: entry.box }} />
                  : null;
              })()}
            </>
          )}
          <label><input type="checkbox" checked={conditions} onChange={event => setConditions(event.target.checked)} /> {`Tôi đã đối chiếu với nguồn gốc: các điều kiện của ${label} nằm trong vùng cắt hoặc đã ghi ở Cảnh`}</label>
          <button type="button" className="wb-btn" disabled={disabled || !conditions || (!reference.locator && !picked)} onClick={confirm}>{`Xác nhận ${label}`}</button>
        </>
      )}
      {error && <p className="ss-error" role="alert">{error}</p>}
      {problem && reference.status === 'resolved' && <p className="ss-error" role="alert">{problem}</p>}
      {!problem && (
        <div className="ss-form">
          <label className="ss-field">{`Gắn ${label} vào Cảnh`}
            <select value={sceneId} onChange={event => { setSceneId(event.target.value); setDepends([]); }}>
              <option value="">— chọn Cảnh —</option>
              {scenes.map(entry => <option key={entry.scene_id} value={entry.scene_id}>{entry.title}</option>)}
            </select>
          </label>
          {scene && (
            <fieldset className="ss-field"><legend>Phần của Cảnh chỉ đúng khi hình đúng (chờ khi hình chưa đối chiếu)</legend>
              {scene.blocks.map((block, at) => (block.kind === 'source_figure' ? null : (
                <label key={at}><input type="checkbox" checked={depends.includes(at)} onChange={event => setDepends(event.target.checked ? [...depends, at] : depends.filter(i => i !== at))} /> {`Khối ${at + 1}: ${block.kind === 'text' ? block.text.slice(0, 40) : block.kind}`}</label>
              )))}
            </fieldset>
          )}
          <button type="button" className="wb-btn wb-btn--primary" disabled={!scene} onClick={() => onAttach(scene.scene_id, reference, { dependsOn: depends })}>{`Gắn hình ${reference.ref_id.slice(0, 4)}`}</button>
        </div>
      )}
    </li>
  );
}

function UnitCard({ unit, scenes, onAdd }) {
  const [text, setText] = useState(unit.text);
  const [sceneId, setSceneId] = useState('');
  const [reviewed, setReviewed] = useState(false);
  const problem = unitProblem(unit, reviewed ? text : null);
  return (
    <li className="ss-item" aria-label={`Đoạn nguồn ${unit.unit_id.slice(0, 4)}`}>
      <p><strong>{unit.kind === 'table' ? 'Bảng' : 'Đoạn'}</strong> · {where(unit.locator)} · {unit.status === 'clear' ? 'Đọc rõ' : `Chưa rõ${unit.reason ? `: ${unit.reason}` : ''}`}</p>
      {unit.status === 'clear' ? <p className="ss-note">{unit.text}</p> : (
        <>
          <label className="ss-field">{`Nội dung đúng theo nguồn (${unit.unit_id.slice(0, 4)})`}
            <textarea rows={2} value={text} onChange={event => setText(event.target.value)} />
          </label>
          <label><input type="checkbox" checked={reviewed} onChange={event => setReviewed(event.target.checked)} /> Tôi đã đối chiếu và sửa theo nguồn gốc</label>
        </>
      )}
      <label className="ss-field">{`Thêm đoạn ${unit.unit_id.slice(0, 4)} vào Cảnh`}
        <select value={sceneId} onChange={event => setSceneId(event.target.value)}>
          <option value="">— chọn Cảnh —</option>
          {scenes.map(entry => <option key={entry.scene_id} value={entry.scene_id}>{entry.title}</option>)}
        </select>
      </label>
      <button type="button" className="wb-btn" disabled={!sceneId || Boolean(problem)} title={problem ?? undefined} onClick={() => onAdd(sceneId, unit, unit.status === 'clear' ? null : text)}>{`Thêm đoạn ${unit.unit_id.slice(0, 4)}`}</button>
    </li>
  );
}

/** Import a source, check where its figures are, and put only confirmed figures and clear (or person-corrected) text into scenes. */
export default function SelfStudySources({ record, onEdit }) {
  const version = activeVersion(record);
  const [imported, setImported] = useState(null); // { source, references, units, warnings }
  const [error, setError] = useState('');
  const [warning, setWarning] = useState('');
  const [busy, setBusy] = useState(false);
  const { session, connect } = useOwnerSession(setError);
  const scenes = version.scenes;

  // A copy of what a lesson cites, kept on this browser while the server still has it, so the backup can carry it (#84).
  const keepCopy = async (source, assetIds) => {
    try {
      const { failed } = await cacheSourceFromServer({ source, assetIds }, fetchSourceAsset);
      setWarning(failed.length ? `Chưa lưu được ${failed.length} tệp của nguồn "${source.display_name}" trên máy này nên bản sao lưu sẽ báo nguồn này chưa đủ. Nhập lại tệp nguồn để thử lại.` : '');
    } catch (failure) {
      setWarning(`Chưa lưu được bản sao nguồn "${source.display_name}" trên máy này (${messageOf(failure)}). Bản sao lưu sẽ báo nguồn này chưa đủ.`);
    }
  };

  const run = async work => {
    setBusy(true); setError('');
    try { await work(); } catch (failure) { setError(messageOf(failure)); } finally { setBusy(false); }
  };
  const choose = file => file && run(async () => {
    if (!(await connect())) return; // no recovery right yet: the notice below asks first; the person picks the file again
    const result = await importSource(file);
    setImported(result);
    await keepCopy(result.source, result.references.flatMap(reference => (reference.status === 'resolved' && reference.crop ? [reference.crop.asset_id, reference.page_asset_id] : [])));
  });
  const edit = change => { try { onEdit(change); setError(''); return true; } catch (failure) { setError(messageOf(failure)); return false; } };

  return (
    <section className="ss-form" aria-label="Nguồn tài liệu">
      <h2>Nguồn tài liệu</h2>
      <p className="ss-note">Nhập DOCX, PPTX hoặc PDF có lớp chữ (không OCR). Hình chỉ vào Cảnh sau khi bạn đối chiếu vị trí và điều kiện với nguồn gốc. Hình nguồn không tự thành đã kiểm chứng.</p>
      <label className="ss-field">Chọn tệp nguồn
        <input type="file" accept=".docx,.pptx,.pdf" disabled={busy} onChange={event => { choose(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {session !== 'starting' && session !== 'ready' ? <OwnerSessionNotice session={session} error={error} connect={connect} /> : error && <div className="ss-error" role="alert"><p>{error}</p></div>}
      {warning && <p className="ss-note" role="status">{warning}</p>}
      {imported && (
        <div aria-label={`Nguồn ${imported.source.display_name}`}>
          <h3>{imported.source.display_name}</h3>
          {imported.warnings.map((warning, at) => <p key={at} className="ss-note" role="status">{warning}</p>)}
          <h4>Hình</h4>
          {imported.references.length === 0 && <p className="ss-note">Không thấy hình nào trong nguồn.</p>}
          <ol className="ss-items">
            {imported.references.map(reference => (
              <RefCard key={reference.ref_id} source={imported.source} reference={reference} scenes={scenes} disabled={busy}
                onResolved={updated => setImported(current => ({ ...current, references: current.references.map(entry => (entry.ref_id === updated.ref_id ? updated : entry)) }))}
                onAttach={(sceneId, ref, options) => edit(current => attachSourceFigure(current, sceneId, ref, imported.source, options)) && keepCopy(imported.source, [ref.crop?.asset_id, ref.page_asset_id])} />
            ))}
          </ol>
          <h4>Chữ, công thức và bảng</h4>
          <ol className="ss-items">
            {imported.units.map(unit => (
              <UnitCard key={unit.unit_id} unit={unit} scenes={scenes} onAdd={(sceneId, entry, text) => edit(current => addSourceText(current, sceneId, imported.source, entry, text)) && keepCopy(imported.source, [])} />
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
