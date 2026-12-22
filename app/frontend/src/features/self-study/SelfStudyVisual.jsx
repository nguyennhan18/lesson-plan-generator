import React, { useEffect, useMemo, useRef, useState } from 'react';
import { authorizeRender, renderVisual } from '../../shared/api/selfStudyApi.js';
import { sceneFingerprint } from '../../shared/storage/selfStudy.js';
import { BbtFigure, GraphFigure, SpaceFigure } from '../workbench/WorkbenchVisuals.jsx';
import { OwnerSessionNotice, useOwnerSession } from './OwnerSession.jsx';

// mode "present" turns on the figure's own controls (zoom, pan, rotate, show special points); they change the view only
const FIGURES = { graph: GraphFigure, bbt: BbtFigure, solid: SpaceFigure, oxyz: SpaceFigure };
const messageOf = error => error?.message || 'Có lỗi không xác định.';

/**
 * One visual block of a Cảnh drawn in Learn (#90). The server draws it (owner-bound permission, fingerprint recomputed there);
 * the browser computes nothing from the expression and makes no image. A permission and every answer belong to ONE
 * context (lesson, version, scene, block, content fingerprint): when any of them changes the figure is remounted, so an
 * old answer or permission can never be shown as the picture of new content. Drawing confirms nothing: no
 * confirmation is created and no verified or approved label is derived from it.
 */
export default function SelfStudyVisual({ lessonId, versionId, scene, blockIndex }) {
  const visual = scene.blocks[blockIndex].visual;
  const Figure = FIGURES[visual.kind];
  const blocked = scene.status === 'blocked'; // Learn leaves these out; guarded here too so no request is ever sent
  const [error, setError] = useState('');
  const { session, connect } = useOwnerSession(setError);
  const [fingerprint, setFingerprint] = useState(null);
  const [permission, setPermission] = useState(null); // { context, token }
  const [problem, setProblem] = useState(null); // { context, message }
  const [attempt, setAttempt] = useState(0);

  useEffect(() => { connect(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    let alive = true;
    setFingerprint(null);
    sceneFingerprint(scene).then(value => { if (alive) setFingerprint(value); });
    return () => { alive = false; };
  }, [scene]);

  const context = fingerprint ? [lessonId, versionId, scene.scene_id, blockIndex, fingerprint].join('|') : null;
  const current = useRef(context);
  current.current = context;
  const request = useMemo(() => (context ? {
    lesson_id: lessonId, version_id: versionId, scene_id: scene.scene_id, block_index: blockIndex, content_fingerprint: fingerprint,
    scene: { title: scene.title, stage: scene.stage, blocks: scene.blocks, status: scene.status },
  } : null), [context]); // eslint-disable-line react-hooks/exhaustive-deps
  const fail = (forContext, failure) => { if (current.current === forContext) setProblem({ context: forContext, message: messageOf(failure) }); };

  useEffect(() => {
    if (blocked || session !== 'ready' || !request) return undefined;
    let alive = true;
    setPermission(null);
    setProblem(null);
    authorizeRender(request).then(reply => {
      if (!alive) return;
      if (reply.content_fingerprint !== request.content_fingerprint) throw new Error('Quyền dựng hình không thuộc nội dung này.');
      setPermission({ context, token: reply.render_token });
    }).catch(failure => {
      if (!alive) return;
      if (failure.code === 'recovery_required') { connect().then(ok => { if (ok && alive) fail(context, failure); }); return; } // ask again, never enroll silently
      fail(context, failure);
    });
    return () => { alive = false; };
  }, [context, session, attempt, blocked]); // eslint-disable-line react-hooks/exhaustive-deps

  const source = useMemo(() => {
    if (!permission || permission.context !== context) return null;
    const draw = viewport => renderVisual({ ...request, render_token: permission.token, ...(viewport ? { viewport } : {}) }).then(reply => {
      if (reply.content_fingerprint !== request.content_fingerprint || reply.block_index !== blockIndex) throw new Error('Hình máy chủ trả về không thuộc nội dung này.');
      return reply.data;
    }).catch(failure => { fail(context, failure); throw failure; });
    return { key: context, graph: ({ xMin, xMax }) => draw({ x_min: xMin, x_max: xMax }), load: () => draw(null) };
  }, [permission, context]); // eslint-disable-line react-hooks/exhaustive-deps
  const figureVisual = useMemo(() => ({ ...visual, visual_id: `ss-${scene.scene_id}-${blockIndex}` }), [context]); // eslint-disable-line react-hooks/exhaustive-deps

  if (blocked) return <p className="ss-note" role="status">Cảnh này đang bị chặn nên không dựng hình.</p>;
  if (!Figure) return <p className="ss-note" role="status">{`Hình toán (${visual.kind}) chưa được hỗ trợ ở Learn.`}</p>;
  const shownProblem = problem && problem.context === context ? problem.message : '';
  return (
    <div className="ss-visual">
      <OwnerSessionNotice session={session} error={error} connect={connect} />
      {shownProblem && (
        <div className="ss-error" role="alert">
          <p>{shownProblem}</p>
          <button type="button" className="wb-btn" onClick={() => { setProblem(null); setPermission(null); setAttempt(count => count + 1); }}>Thử lại</button>
        </div>
      )}
      {source && !shownProblem && <Figure key={`${context}|${attempt}`} visual={figureVisual} mode="present" source={source} />}
      {!source && !shownProblem && session === 'ready' && <p className="ss-note" role="status">Đang dựng hình…</p>}
    </div>
  );
}
