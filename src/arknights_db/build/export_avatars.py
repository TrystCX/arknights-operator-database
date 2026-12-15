"""将缓存的头像 PNG 压缩为 160px AVIF，输出到 dist/avatars/。"""

from __future__ import annotations

from PIL import Image

from arknights_db.paths import AVATARS_DIST_DIR, AVATARS_RAW_DIR, OVERRIDES_DIR

AVATAR_SIZE = 160
AVIF_QUALITY = 55
AVIF_SPEED = 6
DOCTOR_AVATAR_SRC = OVERRIDES_DIR / "assets" / "doctor.png"
DOCTOR_AVATAR_DEST_NAME = "doctor.avif"


def _export_single_avif(src: Path, dest: Path) -> None:
    if dest.exists() and dest.stat().st_mtime >= src.stat().st_mtime:
        return
    with Image.open(src) as img:
        img = img.convert("RGBA")
        if max(img.size) > AVATAR_SIZE:
            img.thumbnail((AVATAR_SIZE, AVATAR_SIZE), Image.Resampling.LANCZOS)
        img.save(dest, format="AVIF", quality=AVIF_QUALITY, speed=AVIF_SPEED)


def export_avatars(operators: list[dict]) -> dict[str, dict]:
    """为每个干员生成 AVIF（缺本人头像则回退 canonical_operator_id），并导出博士固定头像。"""
    AVATARS_DIST_DIR.mkdir(parents=True, exist_ok=True)
    result: dict[str, dict] = {}

    for op in operators:
        cid = op["char_id"]
        src = AVATARS_RAW_DIR / f"{cid}.png"
        if not src.exists():
            src = AVATARS_RAW_DIR / f"{op['canonical_operator_id']}.png"
        if not src.exists():
            continue

        dest = AVATARS_DIST_DIR / f"{cid}.avif"
        _export_single_avif(src, dest)
        result[cid] = {"avatar": f"avatars/{cid}.avif", "bytes": dest.stat().st_size}

    if DOCTOR_AVATAR_SRC.exists():
        _export_single_avif(DOCTOR_AVATAR_SRC, AVATARS_DIST_DIR / DOCTOR_AVATAR_DEST_NAME)

    return result
