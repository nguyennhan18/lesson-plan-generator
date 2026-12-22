"""Make a teacher key for Xác nhận chuyên môn tự học (#71, ADR 0016).

Run on the teacher's machine:
    PYTHONPATH=app/backend/src app/backend/venv/bin/python scripts/self_study/teacher_key.py --label "Cô A"

The private key goes to <config dir>/self_study_teacher_signing/<key_id>.pem (owner-only file; LESSONAI_CONFIG_DIR
overrides the config dir) and never leaves this machine. The script prints only the JSON entry for the project
owner, who decides whether to add it to "keys" in <config dir>/self_study_teacher_keys.json; the script never
edits that list. To stop a key counting, the owner adds "removed_at" to its entry.
"""
import argparse
import json
import sys

from lessonai.services.self_study.confirmations import SCOPES, new_teacher_key


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--label", required=True, help="Tên hiển thị của giáo viên trong danh sách khóa, ví dụ \"Cô A\".")
    parser.add_argument("--scopes", nargs="+", choices=SCOPES, default=list(SCOPES), help="Loại nội dung khóa này được ký.")
    args = parser.parse_args()
    path, entry = new_teacher_key(args.label, args.scopes)
    print(json.dumps(entry, ensure_ascii=False, indent=2))
    print(f"Khóa bí mật đã lưu tại {path}. Gửi khối JSON ở trên (không có khóa bí mật) cho chủ dự án.", file=sys.stderr)


if __name__ == "__main__":
    main()
