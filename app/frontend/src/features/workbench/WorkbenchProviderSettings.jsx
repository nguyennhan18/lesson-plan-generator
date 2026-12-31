import React, { useEffect, useImperativeHandle, useRef, useState } from 'react';
import { ensureOwner, postJson } from '../../shared/api/client.js';

const TASKS = [
  { id: 'outline', label: 'Dàn ý' },
  { id: 'content_deepen', label: 'Mở rộng nội dung' },
  { id: 'content_build', label: 'Dựng nội dung (Slide/KHBD)' },
  { id: 'chat', label: 'Trợ giảng AI' },
  { id: 'self_study_outline', label: 'Dàn ý tự học' },
  { id: 'self_study_scenes', label: 'Cảnh tự học' },
];
// Preset gọi được thật và biến môi trường duy nhất máy chủ lấy khóa cho nó (KEY_ENV trong core/provider_catalog.py; máy chủ từ chối lưu tên khác).
const KEY_ENV = { google: 'GEMINI_API_KEY', groq: 'GROQ_API_KEY' };

let connectionSeq = 0;
const newConnectionId = () => `conn-${Date.now()}-${connectionSeq++}`;

function toEditableConnections(views) {
  return views.map(({ secret_configured, ...rest }) => ({ ...rest, secret_configured }));
}

function toEditableAssignments(assignments) {
  return TASKS.map(({ id }) => {
    const found = assignments.find(a => a.task === id);
    return found
      ? { ...found }
      : { task: id, primary_connection_id: '', primary_model: '', fallback_connection_id: null, fallback_model: null, enabled: false };
  });
}

const isBlank = a => !(a.enabled || a.primary_connection_id || a.primary_model || a.fallback_connection_id || a.fallback_model);

// Phần gửi đi khi lưu. So với bản nhận từ máy chủ thì biết khung còn thay đổi chưa lưu hay không.
function toPayload(connections, assignments) {
  return {
    connections: connections.map(({ secret_configured, ...rest }) => ({
      ...rest,
      allowed_models: rest.allowed_models.filter(Boolean),
    })),
    assignments: assignments
      .filter(a => !isBlank(a))
      .map(({ task, primary_connection_id, primary_model, fallback_connection_id, fallback_model, enabled }) => ({
        task, primary_connection_id, primary_model,
        fallback_connection_id: fallback_connection_id || null,
        fallback_model: fallback_model || null,
        enabled,
      })),
  };
}
const snapshot = (connections, assignments) => JSON.stringify(toPayload(connections, assignments));

// Nhiệm vụ cần cả kết nối chính và model chính; dự phòng thì có đủ đôi hoặc bỏ trống cả đôi, vì máy chủ bỏ qua một nửa.
// Dòng điền dở thì trình duyệt không cho lưu và đưa con trỏ tới ô còn thiếu.
const required = (needed, value, message) => element => element?.setCustomValidity(needed && !value?.trim() ? message : '');

// Khung dài hơn màn hình: thông báo vừa hiện thì cuộn tới, để người bấm nút ở cuối khung cũng thấy.
const intoView = element => element?.scrollIntoView({ block: 'nearest' });

/** Hộp Cài đặt gọi `ref.current.keepsOpen()` trước khi đóng: còn thay đổi chưa lưu thì khung hỏi người dùng và hộp ở lại. */
export default function WorkbenchProviderSettings({ ref, onClose }) {
  const [catalog, setCatalog] = useState(null);
  const [revision, setRevision] = useState(null);
  const [connections, setConnections] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const [stored, setStored] = useState(() => snapshot([], []));
  const [leaving, setLeaving] = useState(false); // đã bấm đóng khi còn thay đổi chưa lưu
  const leavingRef = useRef(leaving);
  leavingRef.current = leaving;

  const receive = config => {
    const nextConnections = toEditableConnections(config.connections);
    const nextAssignments = toEditableAssignments(config.assignments);
    setRevision(config.revision);
    setConnections(nextConnections);
    setAssignments(nextAssignments);
    setStored(snapshot(nextConnections, nextAssignments));
  };

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    (async () => {
      try {
        await ensureOwner();
        const [catalogRes, configRes] = await Promise.all([
          fetch('/api/v1/providers/catalog'),
          fetch('/api/v1/providers/config'),
        ]);
        if (!catalogRes.ok || !configRes.ok) throw new Error('Không tải được cấu hình nhà cung cấp.');
        const catalogData = await catalogRes.json();
        const configData = await configRes.json();
        if (cancelled) return;
        setCatalog(catalogData.presets);
        receive(configData);
      } catch (err) {
        if (!cancelled) setError(err.message || 'Không tải được cấu hình nhà cung cấp.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [reloadKey]);

  const unsaved = !loading && snapshot(connections, assignments) !== stored;
  if (leaving && !unsaved) setLeaving(false);
  useImperativeHandle(ref, () => ({
    keepsOpen() {
      if (unsaved) setLeaving(true);
      return unsaved;
    },
  }), [unsaved]);

  const llmPresets = (catalog || []).filter(p => p.capability === 'llm');

  const updateConnection = (id, fields) => {
    setConnections(current => current.map(c => (c.id === id ? { ...c, ...fields } : c)));
  };

  const addConnection = () => {
    const id = newConnectionId();
    setConnections(current => [...current, {
      id, preset_id: 'groq', label: '', base_url: null, region: null,
      secret_ref: KEY_ENV.groq, allowed_models: [], secret_configured: false,
    }]);
  };

  const removeConnection = id => {
    setConnections(current => current.filter(c => c.id !== id));
    setAssignments(current => current.map(a => ({
      ...a,
      primary_connection_id: a.primary_connection_id === id ? '' : a.primary_connection_id,
      fallback_connection_id: a.fallback_connection_id === id ? null : a.fallback_connection_id,
    })));
  };

  const updateAssignment = (task, fields) => {
    setAssignments(current => current.map(a => (a.task === task ? { ...a, ...fields } : a)));
  };

  const handleSave = async event => {
    event.preventDefault();
    setSaving(true);
    setError('');
    try {
      const response = await postJson('/api/v1/providers/config', {
        expected_revision: revision,
        ...toPayload(connections, assignments),
      });
      const result = await response.json();
      if (!response.ok) {
        if (result.detail?.code === 'provider_config_conflict') {
          throw new Error(`${result.detail.message} (bấm "Tải lại" rồi áp lại thay đổi của bạn.)`);
        }
        throw new Error(result.detail?.message || 'Không lưu được cấu hình nhà cung cấp.');
      }
      receive(result);
      if (leavingRef.current) onClose(); // kể cả khi bấm đóng lúc lượt lưu này còn đang chạy
    } catch (err) {
      setError(err.message || 'Không lưu được cấu hình nhà cung cấp.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p className="wb-meta">Đang tải cấu hình nhà cung cấp…</p>;

  return (
    <form className="wb-form" onSubmit={handleSave} aria-label="Định tuyến nhà cung cấp (nâng cao)">
      {/* Lưu xong, khung nhận lại bản của máy chủ: khóa hết ô trong lúc chờ để không chỗ sửa nào bị đè mất. */}
      <fieldset disabled={saving}>
        {leaving && (
          <>
            <p role="alert" ref={intoView}>
              Phần Kết nối và Định tuyến theo nhiệm vụ bên dưới còn thay đổi chưa lưu. Đóng mà không lưu thì các thay đổi đó sẽ mất.
            </p>
            <div className="wb-form-row">
              <button type="button" className="wb-btn" autoFocus onClick={() => setLeaving(false)}>Ở lại</button>
              <button type="button" className="wb-btn" onClick={onClose}>Không lưu, đóng</button>
              <button type="submit" className="wb-btn wb-btn--primary">Lưu phần này rồi đóng</button>
            </div>
          </>
        )}
        <p className="wb-meta">
          Hiện chỉ Google Gemini và Groq thực sự chạy được; các preset khác trong danh mục chưa được nối tới máy chủ.
          Mỗi Kết nối tham chiếu TÊN một biến môi trường trên máy — không dán khóa API vào đây.
          Chưa hỗ trợ khóa riêng cho từng kết nối: Google luôn dùng <code>GEMINI_API_KEY</code>, Groq luôn dùng <code>GROQ_API_KEY</code>.
        </p>
        {error && <p role="alert" className="wb-error-text" ref={intoView}>{error}</p>}

        <h4 className="wb-label">Kết nối</h4>
        {connections.length === 0 && <p className="wb-meta">Chưa có kết nối nào.</p>}
        {connections.map(conn => (
          <div className="wb-form-row" key={conn.id}>
            <select
              value={conn.preset_id}
              onChange={e => updateConnection(conn.id, {
                preset_id: e.target.value,
                // tên khóa cố định theo preset; rời Google/Groq thì bỏ tên cũ để không gắn nhầm khóa
                secret_ref: KEY_ENV[e.target.value] || (Object.values(KEY_ENV).includes(conn.secret_ref) ? '' : conn.secret_ref),
              })}
              aria-label="Preset"
            >
              {llmPresets.map(p => (
                <option key={p.id} value={p.id}>
                  {p.id}{KEY_ENV[p.id] ? '' : ' (chưa nối)'}
                </option>
              ))}
            </select>
            <input
              placeholder="Nhãn (tuỳ chọn)"
              value={conn.label}
              onChange={e => updateConnection(conn.id, { label: e.target.value })}
            />
            <input
              placeholder="Tên biến môi trường, ví dụ OPENAI_API_KEY"
              aria-label="Tên biến môi trường"
              value={conn.secret_ref}
              onChange={e => updateConnection(conn.id, { secret_ref: e.target.value.toUpperCase() })}
            />
            <input
              placeholder="Model cho phép, phân tách bởi dấu phẩy"
              value={conn.allowed_models.join(', ')}
              onChange={e => updateConnection(conn.id, {
                allowed_models: e.target.value.split(',').map(s => s.trim()),
              })}
            />
            {KEY_ENV[conn.preset_id] && conn.secret_ref !== KEY_ENV[conn.preset_id]
              ? <span className="wb-error-text">Tên này chưa dùng được, hãy đổi thành {KEY_ENV[conn.preset_id]}</span>
              : <span className="wb-meta">{conn.secret_configured ? '✅ đã đặt biến' : '❌ chưa đặt biến'}</span>}
            <button type="button" className="wb-btn wb-btn--quiet" onClick={() => removeConnection(conn.id)}>Xoá</button>
          </div>
        ))}
        <button type="button" className="wb-btn" onClick={addConnection}>Thêm kết nối</button>

        <h4 className="wb-label">Định tuyến theo nhiệm vụ</h4>
        {assignments.map(a => (
          <div className="wb-form-row" key={a.task}>
            <label className="wb-check-label">
              <input
                type="checkbox"
                checked={a.enabled}
                onChange={e => updateAssignment(a.task, { enabled: e.target.checked })}
              />
              <span>{TASKS.find(t => t.id === a.task)?.label}</span>
            </label>
            <select
              value={a.primary_connection_id}
              onChange={e => updateAssignment(a.task, { primary_connection_id: e.target.value })}
              aria-label="Kết nối chính"
              ref={required(!isBlank(a), a.primary_connection_id, 'Chọn kết nối chính, hoặc bỏ tích và để trống cả dòng này.')}
            >
              <option value="">— chọn kết nối chính —</option>
              {connections.map(c => (
                <option key={c.id} value={c.id}>{c.label || c.id} ({c.preset_id})</option>
              ))}
            </select>
            <input
              placeholder="Model chính"
              value={a.primary_model}
              onChange={e => updateAssignment(a.task, { primary_model: e.target.value })}
              ref={required(!isBlank(a), a.primary_model, 'Gõ model chính, hoặc bỏ tích và để trống cả dòng này.')}
            />
            <select
              value={a.fallback_connection_id || ''}
              onChange={e => updateAssignment(a.task, { fallback_connection_id: e.target.value || null })}
              aria-label="Kết nối dự phòng"
              ref={required(a.fallback_model, a.fallback_connection_id, 'Chọn kết nối dự phòng, hoặc xóa model dự phòng.')}
            >
              <option value="">— không có dự phòng —</option>
              {connections.map(c => (
                <option key={c.id} value={c.id}>{c.label || c.id} ({c.preset_id})</option>
              ))}
            </select>
            <input
              placeholder="Model dự phòng"
              value={a.fallback_model || ''}
              onChange={e => updateAssignment(a.task, { fallback_model: e.target.value || null })}
              ref={required(a.fallback_connection_id, a.fallback_model, 'Gõ model dự phòng, hoặc chọn «không có dự phòng».')}
            />
          </div>
        ))}

        <div className="wb-form-row">
          <button type="submit" className="wb-btn wb-btn--primary">
            {saving ? 'Đang lưu…' : 'Lưu định tuyến nhà cung cấp'}
          </button>
          <button type="button" className="wb-btn" onClick={() => setReloadKey(k => k + 1)}>
            Tải lại
          </button>
        </div>
      </fieldset>
    </form>
  );
}
