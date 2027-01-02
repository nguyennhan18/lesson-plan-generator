import React from 'react';
import { GraduationCap, Plus } from 'lucide-react';
import { Button } from './Button.jsx';
import { Logo } from './Logo.jsx';
import { cn } from './cn.js';

/**
 * "Studio" sidebar — ported layout from the reference design, but data-driven:
 * no hardcoded sample history. `lessons` comes from the real saved list
 * (`listLessons`): `null` while it is still being read (or when reading it failed:
 * `listFailed`), `[]` when this browser holds none. `legacyProjects` keeps the
 * bản 2 -> bản 3 conversion entry (#58).
 * `onOpenSelfStudy` is the entry point of the self-study line (Soạn Dàn ý tự học, #66).
 */
export function Sidebar({
  lessons,
  listFailed = false,
  legacyCount = 0,
  legacyProjects = [],
  activeId,
  onNew,
  onOpen,
  onOpenSelfStudy,
  onNavigate,
  showLogo = true,
  tagline,
  renderTitle = title => title,
}) {
  const open = projectId => {
    onOpen?.(projectId);
    onNavigate?.();
  };

  return (
    <div className="flex h-full flex-col bg-studio-sidebar text-studio-sidebar-foreground">
      {showLogo && (
        <div className="flex h-16 shrink-0 items-center px-4">
          <Logo tagline={tagline} />
        </div>
      )}

      {(onNew || onOpenSelfStudy) && (
        <div className="space-y-1.5 px-3 pb-2 pt-3">
          {onNew && (
            <Button
              onClick={() => {
                onNew();
                onNavigate?.();
              }}
              className="h-9 w-full justify-start gap-2 px-3"
            >
              <Plus className="size-4" aria-hidden="true" />
              Bài giảng mới
            </Button>
          )}
          {onOpenSelfStudy && (
            <Button
              variant="outline"
              onClick={() => {
                onOpenSelfStudy();
                onNavigate?.();
              }}
              className="h-9 w-full justify-start gap-2 px-3"
            >
              <GraduationCap className="size-4" aria-hidden="true" />
              Soạn Dàn ý tự học
            </Button>
          )}
        </div>
      )}

      <div className="flex-1 overflow-y-auto px-3 py-2">
        {lessons === null && (
          <p className="px-2.5 py-2 text-sm text-studio-muted-foreground">
            {listFailed ? 'Chưa đọc được các Bài giảng đã lưu. Hãy tải lại trang để đọc lại.' : 'Đang đọc các Bài giảng đã lưu…'}
          </p>
        )}
        {lessons?.length === 0 && (
          <p className="px-2.5 py-2 text-sm text-studio-muted-foreground">
            Chưa có Bài giảng bản 3 nào trên máy này. Nhập tệp JSON từ menu Tệp.
          </p>
        )}
        {lessons?.length > 0 && (
          <ul className="space-y-0.5">
            {lessons.map(lesson => {
              const active = lesson.project_id === activeId;
              return (
                <li key={lesson.project_id}>
                  <button
                    type="button"
                    onClick={() => open(lesson.project_id)}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'w-full rounded-studio-lg px-2.5 py-2 text-left transition-colors hover:bg-studio-sidebar-accent/70',
                      active && 'bg-studio-sidebar-accent text-studio-sidebar-accent-foreground',
                    )}
                  >
                    <span className="block truncate text-sm font-medium">{renderTitle(lesson.title)}</span>
                    {lesson.sgk && (
                      <span className="mt-0.5 block truncate text-xs text-studio-muted-foreground">{lesson.sgk}</span>
                    )}
                    <span className="mt-0.5 block truncate text-xs text-studio-muted-foreground">
                      {lesson.items} Mục, {lesson.slides ? `${lesson.slides} slide` : 'chưa có slide'}
                      {lesson.expert_confirmed ? ' · Đã xác nhận chuyên môn' : ' · Bản nháp'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}

        {legacyCount > 0 && (
          <div className="mt-4 border-t border-studio-sidebar-border pt-3">
            <p className="px-2.5 pb-1.5 text-xs text-studio-muted-foreground">
              Máy này có {legacyCount} dự án bản 2. Chọn để chuyển sang Bài giảng bản 3 (bản 2 gốc vẫn được giữ nguyên):
            </p>
            {legacyProjects.length > 0 && (
              <ul className="space-y-0.5">
                {legacyProjects.map(proj => (
                  <li key={proj.project_id}>
                    <button
                      type="button"
                      onClick={() => open(proj.project_id)}
                      className="w-full rounded-studio-lg px-2.5 py-2 text-left transition-colors hover:bg-studio-sidebar-accent/70"
                    >
                      <span className="block truncate text-sm font-medium">{proj.title}</span>
                      <span className="mt-0.5 block text-xs text-studio-muted-foreground">
                        Dự án bản 2 ({proj.slides} slide) — bấm để chuyển sang bản 3
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
