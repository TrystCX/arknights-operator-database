"""多语种 CV 与语音台词全文提取。"""

from __future__ import annotations

from collections import defaultdict

from arknights_db.parse.core import strip_rich_text


def parse_all_voices(charword_table: dict) -> tuple[dict[str, dict[str, list[str]]], dict[str, list[dict]]]:
    """提取所有干员的各语种 CV 与台词明细，按 char_id 分组返回。"""
    cv_by_char: dict[str, dict[str, list[str]]] = {}
    voice_lang_dict = charword_table.get("voiceLangDict", {})
    for char_id, info in voice_lang_dict.items():
        lang_map: dict[str, list[str]] = {}
        for lang_code, entry in (info.get("dict") or {}).items():
            names = [n.strip() for n in (entry.get("cvName") or []) if n and n.strip()]
            if names:
                lang_map[lang_code] = names
        cv_by_char[char_id] = lang_map

    voices_by_char: dict[str, list[dict]] = defaultdict(list)
    char_words = charword_table.get("charWords", {})
    for word_id, entry in char_words.items():
        char_id = entry.get("charId")
        if not char_id:
            continue
        voices_by_char[char_id].append(
            {
                "voice_id": entry.get("voiceId", word_id),
                "voice_title": (entry.get("voiceTitle") or "").strip(),
                "voice_text": strip_rich_text(entry.get("voiceText")),
                "unlock_type": entry.get("unlockType", ""),
            }
        )

    return cv_by_char, dict(voices_by_char)
