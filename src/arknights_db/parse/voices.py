"""多语种 CV、语音包元数据与语音台词全文提取。"""

from __future__ import annotations

from collections import defaultdict

from arknights_db.parse.core import strip_rich_text

VOICE_LANG_ORDER = (
    "CN_MANDARIN",
    "JP",
    "EN",
    "KR",
    "CN_TOPOLECT",
    "ITA",
    "RUS",
    "GER",
    "FRE",
    "SPA",
    "LINKAGE",
)

VOICE_LANG_LABELS: dict[str, str] = {
    "CN_MANDARIN": "中文普通话",
    "JP": "日语",
    "EN": "英语",
    "KR": "韩语",
    "CN_TOPOLECT": "中文方言",
    "ITA": "意大利语",
    "RUS": "俄语",
    "GER": "德语",
    "FRE": "法语",
    "SPA": "西班牙语",
    "LINKAGE": "联动语音",
}

_LANG_RANK = {code: idx for idx, code in enumerate(VOICE_LANG_ORDER)}


def resolve_audio_folder(lang_code: str, voice_path: str | None) -> str:
    """根据官方语种标识与 voicePath 映射 PRTS 音频目录。"""
    if lang_code == "CN_MANDARIN":
        return "voice_cn"
    if lang_code == "JP":
        return "voice"
    if lang_code == "EN":
        return "voice_en"
    if lang_code == "KR":
        return "voice_kr"
    if lang_code in ("CN_TOPOLECT", "ITA", "RUS", "GER", "FRE", "SPA"):
        return "voice_custom"
    if lang_code == "LINKAGE":
        vp = (voice_path or "").lower()
        if "voice_cn" in vp:
            return "voice_cn"
        if "voice_en" in vp:
            return "voice_en"
        if "voice_kr" in vp:
            return "voice_kr"
        return "voice"
    return "voice_cn"


def _resolve_pack_label(pack_word_key: str, char_id: str, skins_by_char: dict | None) -> str:
    if pack_word_key == char_id:
        return "默认语音"
    if skins_by_char:
        skin_info = skins_by_char.get(char_id) or {}
        skins = skin_info.get("skins") or []
        norm_key = pack_word_key.lower().replace("#", "@")
        for sk in skins:
            sid = (sk.get("skin_id") or "").lower()
            pid = (sk.get("portrait_id") or "").lower()
            if sid == norm_key or pid == pack_word_key.lower() or sid.replace("@", "#") == pack_word_key.lower():
                name = (sk.get("skin_name") or "").strip()
                if name:
                    return f"时装：{name}"
            # 部分定制语音键省略了中间的 '@' 或品牌前缀，按尾段匹配
            if "#" in pack_word_key:
                suffix = pack_word_key.lower().split("_", 3)[-1].replace("#", "@")
                if suffix and suffix in sid:
                    name = (sk.get("skin_name") or "").strip()
                    if name:
                        return f"时装：{name}"
    return "定制语音"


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
                "word_key": entry.get("wordKey") or char_id,
            }
        )

    return cv_by_char, dict(voices_by_char)


def parse_voice_packs(charword_table: dict, skins_by_char: dict | None = None) -> dict[str, list[dict]]:
    """
    提取每个干员的完整语音包清单（默认包 + 定制时装语音包）。
    每个语种项包含 PRTS 音频目录、音频 word_key 及对应的台词 text_word_key。
    """
    char_words = charword_table.get("charWords", {})
    text_word_keys: set[str] = set()
    for entry in char_words.values():
        wk = entry.get("wordKey")
        if wk:
            text_word_keys.add(wk)

    voice_lang_dict = charword_table.get("voiceLangDict", {})
    packs_by_char: dict[str, list[dict]] = defaultdict(list)

    for dict_key, info in voice_lang_dict.items():
        lang_entries = info.get("dict") or {}
        if not lang_entries:
            continue
        owner_char_id = info.get("charId") or dict_key
        # 阿米娅升变形态（char_1001_amiya2 / char_1037_amiya3）在 voiceLangDict 里拥有独立主键，
        # 归属到自身形态 id，同时保证默认包 word_key 为自身 id。
        if dict_key in ("char_1001_amiya2", "char_1037_amiya3"):
            target_char_id = dict_key
        elif dict_key.startswith("char_1001_amiya2_"):
            target_char_id = "char_1001_amiya2"
        elif dict_key.startswith("char_1037_amiya3_"):
            target_char_id = "char_1037_amiya3"
        else:
            target_char_id = owner_char_id

        langs: list[dict] = []
        for lang_code, entry in lang_entries.items():
            names = [n.strip() for n in (entry.get("cvName") or []) if n and n.strip()]
            lang_wordkey = entry.get("wordkey") or dict_key
            text_wk = lang_wordkey if lang_wordkey in text_word_keys else dict_key
            langs.append(
                {
                    "lang": lang_code,
                    "label": VOICE_LANG_LABELS.get(lang_code, lang_code),
                    "cv_names": names,
                    "word_key": lang_wordkey,
                    "text_word_key": text_wk,
                    "audio_folder": resolve_audio_folder(lang_code, entry.get("voicePath")),
                }
            )
        langs.sort(key=lambda x: (_LANG_RANK.get(x["lang"], 99), x["lang"]))

        is_default = dict_key == target_char_id
        packs_by_char[target_char_id].append(
            {
                "word_key": dict_key,
                "label": _resolve_pack_label(dict_key, target_char_id, skins_by_char),
                "is_default": is_default,
                "langs": langs,
            }
        )

    # 默认包置顶，定制时装包按 word_key 排序
    result: dict[str, list[dict]] = {}
    for cid, packs in packs_by_char.items():
        packs.sort(key=lambda p: (0 if p["is_default"] else 1, p["word_key"]))
        result[cid] = packs
    return result
