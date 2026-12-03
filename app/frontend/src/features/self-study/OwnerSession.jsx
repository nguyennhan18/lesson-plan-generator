import React, { useCallback, useEffect, useRef, useState } from 'react';
import { connectOnce } from '../../shared/api/selfStudyApi.js';

// One person confirming in one panel connects every panel waiting for it (the cookie is shared), so no second prompt stays behind.
const bus = new EventTarget();

const messageOf = error => error?.message || 'Có lỗi không xác định.';

/**
 * The connection every self-study panel shares (#79). session: starting | ready | enroll | lost | error.
 * `enroll`: this browser has no recovery right yet; nothing is created until the person confirms (connect({ startNew: true })).
 * `lost`: the right expired or was revoked; a new owner is only made by the same explicit confirmation, never silently.
 * connect() resolves true only when the old owner is bound (or was just confirmed) and requests may be sent.
 */
export function useOwnerSession(setError = () => {}) {
  const [session, setSession] = useState('starting');
  const connect = useCallback(async options => {
    try {
      const status = await connectOnce(options);
      if (status === 'enroll_required') { setSession('enroll'); setError(''); return false; }
      setSession('ready');
      setError('');
      if (options?.startNew) bus.dispatchEvent(new Event('enrolled'));
      return true;
    } catch (failure) {
      setSession(failure.code === 'recovery_unavailable' ? 'lost' : 'error');
      setError(messageOf(failure));
      return false;
    }
  }, [setError]);
  const latest = useRef(session);
  latest.current = session;
  useEffect(() => {
    const onEnrolled = () => { if (latest.current === 'enroll' || latest.current === 'lost') connect(); };
    bus.addEventListener('enrolled', onEnrolled);
    return () => bus.removeEventListener('enrolled', onEnrolled);
  }, [connect]);
  return { session, connect };
}

/** What a panel shows while it cannot send yet; renders nothing once ready. `error` is shown by the caller for `lost`/`error`. */
export function OwnerSessionNotice({ session, error, connect }) {
  if (session === 'starting') return <p className="ss-note">Đang kết nối…</p>;
  if (session === 'enroll') {
    return (
      <div className="ss-note" role="status" aria-label="Cho phép khôi phục tác vụ">
        <p>Trình duyệt này chưa có quyền khôi phục tác vụ AI. Cho phép để tạo tác vụ và mở lại chúng sau khi đóng tab hoặc tải lại trang. Nếu trước đây bạn đã tạo tác vụ ở đây rồi xóa cookie, các tác vụ cũ sẽ không mở lại được.</p>
        <button type="button" className="wb-btn" onClick={() => connect({ startNew: true })}>Cho phép khôi phục tác vụ</button>
      </div>
    );
  }
  if (session === 'lost') {
    return <div className="ss-error" role="alert"><p>{error} Bắt đầu mới sẽ tạo quyền khôi phục mới cho trình duyệt này; các tác vụ cũ sẽ không mở lại được.</p><button type="button" className="wb-btn" onClick={() => connect({ startNew: true })}>Bắt đầu mới</button></div>;
  }
  if (session === 'error') {
    return <div className="ss-error" role="alert"><p>{error}</p><button type="button" className="wb-btn" onClick={() => connect()}>Thử lại</button></div>;
  }
  return null;
}
