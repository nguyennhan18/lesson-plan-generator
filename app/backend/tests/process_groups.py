"""Dọn những tiến trình một test để lại (tests/test_jobs_*.py). Tên không bắt đầu bằng `test_` nên pytest không thu thập."""
import os
import signal


def kill_group(process):
    """Giết mọi tiến trình còn chạy trong nhóm của `process` (khởi động bằng `start_new_session=True`); không còn gì để giết thì thôi.

    Nhóm đã hết thì hệ điều hành báo ESRCH. macOS còn báo EPERM khi nhóm chỉ còn tiến trình đã thoát mà chưa được thu hồi: cũng không còn gì để giết,
    và mọi tiến trình ở đây đều do test tạo ra nên EPERM không thể là thiếu quyền."""
    try:
        os.killpg(process.pid, signal.SIGKILL)
    except (ProcessLookupError, PermissionError):
        pass
