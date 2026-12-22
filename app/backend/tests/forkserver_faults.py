"""Một forkserver THẬT chết đúng một điểm, đúng một lần (tests/test_jobs_server_death.py). Chỉ dùng thư viện chuẩn, để server nạp nhẹ.

Test nạp module này vào server bằng `set_forkserver_preload`; server đọc môi trường **lúc nó khởi động** (con của server thừa kế nó), nên cấu hình đi qua một biến:
  LESSONAI_TEST_SERVER_FAULT_FLAG  đường dẫn một tệp. Server đầu tiên fork được một worker sẽ tạo tệp này (nguyên tử, O_EXCL), ghi pid của chính nó vào,
                                   rồi tự SIGKILL ngay sau khi fork và trước khi báo pid của worker cho client. Worker vẫn chạy; client chỉ thấy ống
                                   trạng thái đóng lại (EOFError). Server được dựng lại sau đó thấy tệp đã có nên chạy bình thường: chỉ một server chết.
Không đặt biến thì module không làm gì. Phần còn lại của `multiprocessing.forkserver` là thư viện chuẩn nguyên vẹn.

Nếu module không nạp được trong server, `multiprocessing.forkserver` nuốt ImportError và tệp cờ không bao giờ xuất hiện; test coi đó là lỗi chưa được chèn (đỏ),
không phải một lần chạy sạch."""
import multiprocessing.forkserver as forkserver
import os
import signal

_FLAG = os.environ.get("LESSONAI_TEST_SERVER_FAULT_FLAG", "")
_real_write_signed = forkserver.write_signed
_calls = 0


def _fires():
    try:
        fd = os.open(_FLAG, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
    except FileExistsError:
        return False
    try:
        os.write(fd, str(os.getpid()).encode())
    finally:
        os.close(fd)
    return True


def write_signed(fd, n):
    global _calls
    _calls += 1
    if _FLAG and _calls == 1 and _fires():  # trong server mới, lần ghi đầu là pid của worker vừa fork (chưa có worker nào thoát nên chưa có mã thoát để ghi)
        os.kill(os.getpid(), signal.SIGKILL)
    return _real_write_signed(fd, n)


forkserver.write_signed = write_signed
