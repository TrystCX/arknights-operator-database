"""主线与全剧情人物身份解析：聚焦状态机、档案/密录真名抽取、多轮高纯度双向自举与覆写校验。"""

from __future__ import annotations

import json
import re
from collections import Counter, defaultdict
from dataclasses import dataclass, field
from pathlib import Path

from arknights_db.paths import GAMEDATA_MAIN_STORY_DIR, GAMEDATA_STORY_DIR, OVERRIDES_DIR

SPEAKER_RE = re.compile(r'\[name="([^"]+)"\]', re.IGNORECASE)
SPRITE_CHAR_RE = re.compile(r"(?:char|avg|avgnew)_(\d+_[a-zA-Z0-9]+)", re.IGNORECASE)
SPRITE_NPC_RE = re.compile(r"(?:avg_)?npc_[a-zA-Z0-9_]+", re.IGNORECASE)
CHARACTER_LINE_RE = re.compile(r"^\[(?:Character|charslot|charslsot)\b", re.IGNORECASE)

CMD_FULL_RE = re.compile(r"^\[(Character|charslot|charslsot)(?:\((.*)\))?\]$", re.IGNORECASE)
ATTR_RE = re.compile(r'([A-Za-z0-9_]+)\s*=\s*(?:"([^"]*)"|([^\s,\)]+))')
SLOT_DIRECTION_TOKENS = {"left", "right", "middle", "mid", "l", "r", "m", "c", "char_empty", ""}

# 档案真名正则提取模式
ARCHIVE_REALNAME_PATTERNS = [
    re.compile(r"(?:本名|原名|真名(?:为|是)?|登记姓名为)\s*[“\"「]?([^\s，。、“”」；：（）()]{2,24})[”\"」]?"),
    re.compile(r"^[，,、]?(?:本名|原名)\s*([^\s，。、“”；：（）()]{2,24})"),
]

# 泛称与龙套说话人过滤规则（宁缺毋滥）
GENERIC_EXACT = {
    "？？？", "???", "？", "?", "旁白", "众", "众人", "全部", "大家", "系统", "广播", "广播声",
    "通信器", "通讯器", "声音", "低语", "画外音", "未知", "陌生人", "匿名", "线人", "狱警",
    "大祭司", "博士（选项）",
    # 亲属与身份泛称
    "父亲", "母亲", "爸爸", "妈妈", "爷爷", "奶奶", "外公", "外婆", "祖父", "祖母",
    "哥哥", "姐姐", "弟弟", "妹妹", "兄长", "叔叔", "阿姨", "伯父", "伯母", "姑母", "舅舅",
    "丈夫", "妻子", "儿子", "女儿", "老师", "教师", "教授", "校长", "导师",
    "上司", "老板", "店长", "同事", "邻居", "朋友", "好友", "同伴", "队友", "队长", "首领",
}
GENERIC_SUFFIX_RE = re.compile(
    r"(?:干员|成员|居民|记者|官员|士兵|警卫|守卫|侍从|佣兵|贵族|医生|护士|学生|学徒|"
    r"路人|市民|商人|富商|工人|老人|老者|少年|少女|男孩|女孩|孩子|小孩|男性|女性|女人|男人|"
    r"民众|听众|群众|队员|助手|主播|声音|广播|通信器|通讯器|系统|使者|店主|老板|"
    r"船员|矿工|摊贩|牧师|修女|护工|战士|术师|狙击手|侦察兵|传令兵|雇佣兵|猎人|"
    r"警员|警察|警官|警司|督察|保安|狱卒|囚犯|骑士团|长老|祭司|游客|乘客|行人|观众|主持人|服务员|"
    r"女仆|管家|司仪|书记|代表|信使|线人|杀手|刺客|劫匪|强盗|暴徒|感染者|平民|"
    r"主管|高层|长官|将军|司令|探员|特工|先生|小姐|夫人|女士|公爵|伯爵|大公|陛下|殿下)[A-Za-z0-9一二三四五六七八九十甲乙丙丁？?]*$"
)


def is_generic_speaker(speaker: str) -> bool:
    """判断说话人字符串是否属于泛称、描述语或多人合说。"""
    s = speaker.strip()
    if not s or s in GENERIC_EXACT:
        return True
    if any(ch in s for ch in ("？", "?", "&", "、", "/", "（", "）", "(", ")")):
        return True
    if s.endswith("的") or ("的" in s and len(s) >= 4):
        return True
    if s.startswith(("未知", "某", "不知名", "路过", "惊慌", "愤怒", "激动", "冷静", "年轻", "年迈", "受伤", "神秘", "奇怪", "紧张", "喘息")):
        return True
    if GENERIC_SUFFIX_RE.search(s):
        return True
    return False


def load_story_overrides() -> dict:
    """加载 overrides/story_aliases.json，向后兼容旧键名并支持黑白名单。"""
    path = OVERRIDES_DIR / "story_aliases.json"
    if not path.exists():
        return {
            "speaker_aliases": {},
            "sprite_prefix_aliases": {},
            "blocked_speakers": set(),
            "blocked_sprites": set(),
            "blocked_pairs": set(),
        }
    data = json.loads(path.read_text(encoding="utf-8"))
    blocked_pairs = {
        (str(pair[0]).strip(), str(pair[1]).strip())
        for pair in (data.get("blocked_pairs") or [])
        if isinstance(pair, (list, tuple)) and len(pair) == 2
    }
    return {
        "speaker_aliases": data.get("speaker_aliases", {}),
        "sprite_prefix_aliases": {
            k.lower(): v for k, v in (data.get("sprite_prefix_aliases") or {}).items()
        },
        "blocked_speakers": {str(x).strip() for x in (data.get("blocked_speakers") or [])},
        "blocked_sprites": {str(x).strip().lower() for x in (data.get("blocked_sprites") or [])},
        "blocked_pairs": blocked_pairs,
    }


def load_story_aliases() -> tuple[dict[str, str], dict[str, str]]:
    """兼容旧接口：返回 (speaker_aliases, sprite_prefix_aliases)。"""
    ov = load_story_overrides()
    return ov["speaker_aliases"], ov["sprite_prefix_aliases"]


def build_chapter_name_map(story_review_table: dict) -> dict[str, tuple[str, str]]:
    """从 story_review_table 构建 storyTxt -> (chapter_id, chapter_name)。"""
    txt_to_chapter: dict[str, tuple[str, str]] = {}
    for chapter_id, chapter_info in story_review_table.items():
        chapter_name = chapter_info.get("name", chapter_id)
        for st in chapter_info.get("infoUnlockDatas") or []:
            story_txt = (st.get("storyTxt") or "").replace("\\", "/").strip("/")
            if story_txt:
                txt_to_chapter[story_txt] = (chapter_id, chapter_name)
    return txt_to_chapter


def normalize_sprite_base(raw_sprite: str) -> str:
    """
    将原始剧本立绘路径归一化为小写的角色立绘基名。
    例：avg_1012_skadiSP_1#4$1 -> avg_1012_skadisp
        char_003_kaltsn07_1 -> char_003_kaltsn07
        avgnew_173_slchan_1#1$1 -> avgnew_173_slchan
        avg_npc_1072_1#1 -> avg_npc_1072
    """
    s = raw_sprite.strip()
    if not s:
        return ""
    low = s.lower()
    if low in SLOT_DIRECTION_TOKENS:
        return ""
    s = re.sub(r"[#$].*$", "", s).strip()
    if not s or s.lower() in SLOT_DIRECTION_TOKENS:
        return ""
    parts = s.split("_")
    # 常见末尾数字后缀（表情/阶段编号 _1, _2），但注意保留 avg_npc_1072 或 npc_10002 主编号
    if len(parts) >= 4 and parts[-1].isdigit():
        s = "_".join(parts[:-1])
    elif len(parts) == 3 and parts[0].lower() == "npc" and parts[1].isdigit() and parts[2].isdigit():
        s = "_".join(parts[:2])
    return s.lower()


def direct_match_sprite(
    base_sp: str,
    char_to_person: dict[str, str],
    sprite_aliases: dict[str, str],
    blocked_sprites: set[str] | None = None,
    num_to_person: dict[str, str] | None = None,
) -> str | None:
    """高确定性立绘基名直接匹配（支持明确前缀、旧标签与唯一数字编号校验）。"""
    if not base_sp:
        return None
    low = base_sp.lower()
    if blocked_sprites and low in blocked_sprites:
        return None
    if low in sprite_aliases:
        target = sprite_aliases[low]
        return char_to_person.get(target, target)

    # 仅支持明确前缀 char / avg / avgnew（严格排除 avg_npc_ / npc_）
    m = re.match(r"^(?:char|avg|avgnew)_(\d+)_([a-z0-9]+)", low)
    if m:
        num, tag = m.group(1), m.group(2)
        cid = f"char_{num}_{tag}"
        if cid in sprite_aliases:
            target = sprite_aliases[cid]
            return char_to_person.get(target, target)
        if cid in char_to_person:
            return char_to_person[cid]
        # 处理如 char_003_kaltsn07 -> char_003_kalts
        tag_stripped = re.sub(r"n\d+$", "", tag)
        if tag_stripped != tag:
            cid2 = f"char_{num}_{tag_stripped}"
            if cid2 in char_to_person:
                return char_to_person[cid2]
        # 唯一数字编号安全兜底（如 avg_496_wdmane -> 野鬃 496，avg_1012_skadisp -> 浊心斯卡蒂 1012）
        if num_to_person and num in num_to_person:
            return num_to_person[num]

    # 严禁把 avg_npc_<编号> 或 npc_<编号> 误当成倒序编号！NPC 编号池与干员编号池完全独立
    if low.startswith(("avg_npc_", "npc_")):
        return None

    # 处理倒序如 avg_lolxh_4067（要求 tag 非 npc）
    m2 = re.match(r"^(?:char|avg|avgnew)_([a-z0-9]+)_(\d+)$", low)
    if m2:
        tag, num = m2.group(1), m2.group(2)
        if tag != "npc":
            cid = f"char_{num}_{tag}"
            if cid in char_to_person:
                return char_to_person[cid]
            if num_to_person and num in num_to_person:
                return num_to_person[num]

    return None


def _norm_slot(val: str) -> str:
    v = val.strip().lower()
    if v in ("l", "left", "1"):
        return "l"
    if v in ("r", "right", "2"):
        return "r"
    if v in ("m", "middle", "mid", "c"):
        return "m"
    return v


class StoryFocusTracker:
    """跟踪剧本中 [Character] / [charslot] 的三槽状态与当前单焦点立绘。"""

    def __init__(self) -> None:
        self.slots: dict[str, str] = {}
        self.focus_slot: str | None = None

    def feed_directive(self, line: str) -> tuple[bool, list[str]]:
        """
        尝试消费一条 [Character] / [charslot] 控制行。
        返回 (是否为立绘指令, 本行出现的归一化立绘基名列表)。
        """
        mc = CMD_FULL_RE.match(line)
        if not mc:
            return False, []
        cmd = mc.group(1).lower()
        args_str = mc.group(2)
        mentioned: list[str] = []

        if not args_str:
            self.slots.clear()
            self.focus_slot = None
            return True, mentioned

        attrs = {k.lower(): (v1 if v1 != "" else v2) for k, v1, v2 in ATTR_RE.findall(args_str)}
        if cmd == "character":
            n1 = normalize_sprite_base(attrs.get("name", ""))
            n2 = normalize_sprite_base(attrs.get("name2", ""))
            self.slots.clear()
            if n1:
                self.slots["l"] = n1
                mentioned.append(n1)
            if n2:
                self.slots["r"] = n2
                mentioned.append(n2)
            foc = attrs.get("focus", "").strip().lower()
            if foc == "1" and "l" in self.slots:
                self.focus_slot = "l"
            elif foc == "2" and "r" in self.slots:
                self.focus_slot = "r"
            elif foc in ("-1", "none", "all"):
                self.focus_slot = None
            elif len(self.slots) == 1:
                self.focus_slot = next(iter(self.slots.keys()))
            else:
                self.focus_slot = None
        else:  # charslot / charslsot
            sl = _norm_slot(attrs.get("slot", "m"))
            if "name" in attrs:
                nb = normalize_sprite_base(attrs["name"])
                if nb:
                    self.slots[sl] = nb
                    mentioned.append(nb)
                else:
                    self.slots.pop(sl, None)
                    if self.focus_slot == sl:
                        self.focus_slot = None
            if attrs.get("ato") in ("0", "0.0") and "name" not in attrs:
                self.slots.pop(sl, None)
                if self.focus_slot == sl:
                    self.focus_slot = None

            if "focus" in attrs:
                foc_val = attrs["focus"].strip().lower()
                if "," in foc_val or foc_val in ("none", "all", "-1"):
                    self.focus_slot = None
                else:
                    ns = _norm_slot(foc_val)
                    self.focus_slot = ns if ns in self.slots else None
            elif len(self.slots) == 1:
                self.focus_slot = next(iter(self.slots.keys()))
            elif self.focus_slot not in self.slots:
                self.focus_slot = None

        return True, mentioned

    def current_focus_sprite(self) -> str | None:
        if self.focus_slot and self.focus_slot in self.slots:
            return self.slots[self.focus_slot]
        if len(self.slots) == 1:
            return next(iter(self.slots.values()))
        return None


def build_person_maps(
    regular_chars: list,
    blocked_speakers: set[str] | None = None,
) -> tuple[dict[str, str], dict[str, str]]:
    """
    构建按角色本人（本体+全部异格+阿米娅三形态统一）归组的映射：
    - name_to_person: 官方代号 / 安全英文代号 -> person_id
    - char_to_person: 任意 char_id -> person_id
    """
    blocked = blocked_speakers or set()
    name_to_person: dict[str, str] = {}
    char_to_person: dict[str, str] = {}
    appellation_owners: dict[str, set[str]] = defaultdict(set)

    for c in regular_chars:
        person_id = c.alter_base_char_id or c.canonical_operator_id
        char_to_person[c.char_id] = person_id
        char_to_person[c.canonical_operator_id] = person_id
        cname = c.raw["name"].strip()
        if cname not in blocked:
            name_to_person[cname] = person_id
        app = (c.raw.get("appellation") or "").strip()
        if app and app not in blocked:
            appellation_owners[app].add(person_id)

    # 仅在多个不同角色不碰撞的前提下加入 appellation（且避免过短通用词被误命中，长度<=2如 "W" 已由 override 覆盖或仅无碰撞纳入）
    for app, pids in appellation_owners.items():
        if len(pids) == 1 and app not in name_to_person:
            name_to_person[app] = next(iter(pids))

    return name_to_person, char_to_person


def extract_archive_real_names(
    regular_chars: list,
    handbook_table: dict | None,
    char_to_person: dict[str, str],
    valid_script_speakers: set[str],
    blocked_speakers: set[str],
    blocked_pairs: set[tuple[str, str]],
) -> dict[str, tuple[str, str]]:
    """
    从官方干员档案（handbookDict）中抽取结构化真名/本名/原名线索，
    仅保留真实在剧本文本中作过 speaker 且无跨干员重名冲突的候选。
    返回 {alias: (person_id, "archive")}。
    """
    if not handbook_table:
        return {}
    hb_dict = handbook_table.get("handbookDict") or {}
    cand_to_pids: dict[str, set[str]] = defaultdict(set)

    for c in regular_chars:
        pid = char_to_person[c.char_id]
        hb = hb_dict.get(c.char_id) or {}
        for sec in hb.get("storyTextAudio") or []:
            title = sec.get("storyTitle") or ""
            if not any(k in title for k in ("基础档案", "客观履历", "档案资料")):
                continue
            for st in sec.get("stories") or []:
                txt = st.get("storyText") or ""
                for raw_line in txt.splitlines():
                    line = raw_line.strip()
                    if not line:
                        continue
                    for pat in ARCHIVE_REALNAME_PATTERNS:
                        for m in pat.finditer(line):
                            full_nm = re.sub(r"[，。、“”」；：()（）].*$", "", m.group(1).strip())
                            candidates = [full_nm]
                            if "·" in full_nm:
                                candidates.append(full_nm.split("·", 1)[0].strip())
                            for cand in candidates:
                                if (
                                    2 <= len(cand) <= 16
                                    and cand in valid_script_speakers
                                    and cand not in blocked_speakers
                                    and (cand, pid) not in blocked_pairs
                                    and not is_generic_speaker(cand)
                                ):
                                    cand_to_pids[cand].add(pid)

    return {
        cand: (next(iter(pids)), "archive")
        for cand, pids in cand_to_pids.items()
        if len(pids) == 1
    }


@dataclass
class StoryIdentityResolution:
    speaker_to_person: dict[str, str]
    sprite_to_person: dict[str, str]
    char_to_person: dict[str, str]
    person_to_code_name: dict[str, str]
    person_aliases: dict[str, list[dict]] = field(default_factory=dict)
    person_sprites: dict[str, list[dict]] = field(default_factory=dict)
    blocked_sprites: set[str] = field(default_factory=set)
    blocked_speakers: set[str] = field(default_factory=set)
    stats: dict[str, int] = field(default_factory=dict)


def _collect_all_story_texts(story_review_table: dict | None, story_dir: Path) -> list[tuple[str, str]]:
    """读取全部剧情脚本正文列表 [(story_rel_id, text)]。"""
    items: list[tuple[str, str]] = []
    seen: set[str] = set()
    if story_review_table:
        for ginfo in story_review_table.values():
            for st in ginfo.get("infoUnlockDatas") or []:
                rel = (st.get("storyTxt") or "").replace("\\", "/").strip("/")
                if not rel or rel in seen:
                    continue
                p = story_dir / f"{rel}.txt"
                if p.exists():
                    seen.add(rel)
                    items.append((rel, p.read_text(encoding="utf-8", errors="replace")))
    elif story_dir.exists():
        for p in sorted(story_dir.rglob("*.txt")):
            rel = p.relative_to(story_dir).as_posix().replace(".txt", "")
            if rel not in seen:
                seen.add(rel)
                items.append((rel, p.read_text(encoding="utf-8", errors="replace")))
    return items


def resolve_story_identities(
    regular_chars: list,
    story_review_table: dict | None = None,
    handbook_table: dict | None = None,
    story_dir: Path = GAMEDATA_STORY_DIR,
    script_items: list[tuple[str, str]] | None = None,
) -> StoryIdentityResolution:
    """
    综合官方档案、密录归属、手动覆写与精确焦点共现状态机，构建宁缺毋滥的
    全剧情说话人别称与多立绘映射表。
    """
    ov = load_story_overrides()
    blocked_speakers: set[str] = ov["blocked_speakers"]
    blocked_sprites: set[str] = ov["blocked_sprites"]
    blocked_pairs: set[tuple[str, str]] = ov["blocked_pairs"]

    name_to_person, char_to_person = build_person_maps(regular_chars, blocked_speakers=blocked_speakers)
    speaker_overrides = {
        k: char_to_person.get(v, v)
        for k, v in ov["speaker_aliases"].items()
        if k not in blocked_speakers
    }
    sprite_overrides = {
        k: char_to_person.get(v, v)
        for k, v in ov["sprite_prefix_aliases"].items()
        if k not in blocked_sprites
    }

    person_to_code_name: dict[str, str] = {}
    for c in regular_chars:
        pid = char_to_person[c.char_id]
        if pid == c.char_id or pid not in person_to_code_name:
            person_to_code_name[pid] = c.raw["name"]

    # 统计每个干员的数字编号（已验证 regular_chars 中 443 条记录无跨人碰撞）
    num_owners: dict[str, set[str]] = defaultdict(set)
    for c in regular_chars:
        parts = c.char_id.split("_")
        if len(parts) >= 2 and parts[1].isdigit():
            num_owners[parts[1]].add(char_to_person[c.char_id])
    num_to_person = {num: next(iter(pids)) for num, pids in num_owners.items() if len(pids) == 1}

    # 干员密录硬绑定表: story_rel_id -> owner_person_id
    memory_owner_by_story: dict[str, str] = {}
    if handbook_table:
        hb_dict = handbook_table.get("handbookDict") or {}
        for c in regular_chars:
            pid = char_to_person[c.char_id]
            hb = hb_dict.get(c.char_id) or {}
            for avg_set in hb.get("handbookAvgList") or []:
                for avg_item in avg_set.get("avgList") or []:
                    rel = (avg_item.get("storyTxt") or "").replace("\\", "/").strip("/")
                    if rel:
                        memory_owner_by_story[rel] = pid

    items = script_items if script_items is not None else _collect_all_story_texts(story_review_table, story_dir)

    # 第一遍扫描：提取全部精确焦点 (story_rel, focus_sprite_base, speaker) 对与说话人总数统计
    focus_pairs: list[tuple[str, str, str]] = []
    speaker_total_counts: Counter[str] = Counter()
    sprite_total_counts: Counter[str] = Counter()
    all_script_sprites: set[str] = set()
    story_speaker_counts: dict[str, Counter[str]] = defaultdict(Counter)

    for rel, text in items:
        tracker = StoryFocusTracker()
        for raw_line in text.splitlines():
            s = raw_line.strip()
            if not s or s.startswith("//"):
                continue
            is_cmd, mentioned = tracker.feed_directive(s)
            if is_cmd:
                for spb in mentioned:
                    all_script_sprites.add(spb)
                continue
            m_spk = SPEAKER_RE.match(s)
            if m_spk:
                spk = m_spk.group(1).strip()
                speaker_total_counts[spk] += 1
                story_speaker_counts[rel][spk] += 1
                fb = tracker.current_focus_sprite()
                if fb:
                    focus_pairs.append((rel, fb, spk))
                    sprite_total_counts[fb] += 1

    valid_script_speakers = set(speaker_total_counts.keys())

    # L0 种子：官方代号 + 档案真名 + 手动覆写
    speaker_to_person: dict[str, str] = dict(name_to_person)
    speaker_source: dict[str, str] = {k: "official" for k in name_to_person}

    archive_names = extract_archive_real_names(
        regular_chars,
        handbook_table,
        char_to_person,
        valid_script_speakers,
        blocked_speakers,
        blocked_pairs,
    )
    for k, (pid, src) in archive_names.items():
        if k not in speaker_to_person:
            speaker_to_person[k] = pid
            speaker_source[k] = src

    for k, pid in speaker_overrides.items():
        if pid in person_to_code_name and (k, pid) not in blocked_pairs:
            speaker_to_person[k] = pid
            speaker_source[k] = "override"

    # 先对精确 ID / 显式覆写匹配的立绘做一轮直接映射，并对数字编号兜底候选做无冲突校验
    sprite_known_speaker_pids: dict[str, Counter[str]] = defaultdict(Counter)
    for _, fb, spk in focus_pairs:
        sp_pid = speaker_to_person.get(spk)
        if sp_pid:
            sprite_known_speaker_pids[fb][sp_pid] += 1

    sprite_to_person: dict[str, str] = {}
    sprite_source: dict[str, str] = {}
    for spb in all_script_sprites:
        exact_pid = direct_match_sprite(spb, char_to_person, sprite_overrides, blocked_sprites=blocked_sprites)
        if exact_pid and exact_pid in person_to_code_name:
            sprite_to_person[spb] = exact_pid
            sprite_source[spb] = "override" if spb in sprite_overrides else "direct"
            continue
        num_pid = direct_match_sprite(
            spb,
            char_to_person,
            sprite_overrides,
            blocked_sprites=blocked_sprites,
            num_to_person=num_to_person,
        )
        if num_pid and num_pid in person_to_code_name:
            # 冲突防护：不能有另一位已知干员在当前立绘上频繁发言
            spk_pids = sprite_known_speaker_pids.get(spb)
            if spk_pids:
                top_sp_pid, top_sp_cnt = spk_pids.most_common(1)[0]
                tot_sp = sprite_total_counts.get(spb, 0) or sum(spk_pids.values())
                if top_sp_pid != num_pid and top_sp_cnt >= 3 and (top_sp_cnt / tot_sp) > 0.3:
                    continue
            sprite_to_person[spb] = num_pid
            sprite_source[spb] = "direct_num"

    def run_speaker_pass(min_hits: int, min_global_ratio: float, min_known_purity: float) -> int:
        # 严格全局分母：统计每个说话人在全部焦点对（含未认主立绘）中的分布
        spk_known_cnt: dict[str, Counter[str]] = defaultdict(Counter)
        spk_focus_total: Counter[str] = Counter()
        spk_stories: dict[str, set[str]] = defaultdict(set)
        for rel, fb, spk in focus_pairs:
            if spk in blocked_speakers or spk in speaker_to_person or is_generic_speaker(spk):
                continue
            spk_focus_total[spk] += 1
            pid = sprite_to_person.get(fb)
            if pid and (spk, pid) not in blocked_pairs:
                spk_known_cnt[spk][pid] += 1
                spk_stories[spk].add(rel)

        added = 0
        for spk, cnts in spk_known_cnt.items():
            top_pid, top_n = cnts.most_common(1)[0]
            known_total = sum(cnts.values())
            global_total = spk_focus_total[spk]
            known_purity = top_n / known_total if known_total else 0.0
            global_ratio = top_n / global_total if global_total else 0.0
            n_stories = len(spk_stories[spk])
            ok_count = top_n >= min_hits or (n_stories >= 2 and top_n >= max(3, min_hits - 1))
            if ok_count and known_purity >= min_known_purity and global_ratio >= min_global_ratio:
                speaker_to_person[spk] = top_pid
                speaker_source[spk] = "cooccurrence"
                added += 1
        return added

    def run_sprite_pass(min_hits: int, min_global_purity: float) -> int:
        # 严格全局分母：分母包含该立绘下全部非泛称说话人总数，防止大牌 NPC 立绘被少数串场台词吞并
        fb_pid_cnt: dict[str, Counter[str]] = defaultdict(Counter)
        fb_non_generic_total: Counter[str] = Counter()
        fb_unresolved_speakers: dict[str, set[str]] = defaultdict(set)
        for rel, fb, spk in focus_pairs:
            if fb in blocked_sprites or fb in sprite_to_person or is_generic_speaker(spk):
                continue
            fb_non_generic_total[fb] += 1
            pid = speaker_to_person.get(spk)
            if pid and (spk, pid) not in blocked_pairs:
                fb_pid_cnt[fb][pid] += 1
            elif spk not in blocked_speakers:
                fb_unresolved_speakers[fb].add(spk)

        added = 0
        for fb, cnts in fb_pid_cnt.items():
            top_pid, top_n = cnts.most_common(1)[0]
            total_ng = fb_non_generic_total[fb]
            global_purity = top_n / total_ng if total_ng else 0.0
            # 防共用龙套立绘：过多不同未解析专名且频次不够集中时跳过
            if len(fb_unresolved_speakers[fb]) >= 4 and global_purity < 0.85:
                continue
            if top_n >= min_hits and global_purity >= min_global_purity:
                sprite_to_person[fb] = top_pid
                sprite_source[fb] = "cooccurrence"
                added += 1
        return added

    # Pass 1: 已知直连立绘 -> 发现真实别称
    p1_sp = run_speaker_pass(min_hits=4, min_global_ratio=0.25, min_known_purity=0.88)

    # L0.5 个人密录无代号主角解锁（在 Pass 1 之后执行，避免已靠主线立绘认出名字的配角被误吸，例如灰毫->格蕾纳蒂）
    owner_memories: dict[str, list[str]] = defaultdict(list)
    for rel, pid in memory_owner_by_story.items():
        if rel in story_speaker_counts:
            owner_memories[pid].append(rel)

    for owner_pid, rels in owner_memories.items():
        official_hits = 0
        for rel in rels:
            for spk, cnt in story_speaker_counts[rel].items():
                if speaker_to_person.get(spk) == owner_pid:
                    official_hits += cnt
        if official_hits > 0:
            continue
        mem_unk_counts: Counter[str] = Counter()
        for rel in rels:
            for spk, cnt in story_speaker_counts[rel].items():
                if spk in blocked_speakers or spk in speaker_to_person or is_generic_speaker(spk):
                    continue
                if (spk, owner_pid) in blocked_pairs:
                    continue
                mem_unk_counts[spk] += cnt
        if not mem_unk_counts:
            continue
        top_spk, top_cnt = mem_unk_counts.most_common(1)[0]
        second_cnt = mem_unk_counts.most_common(2)[1][1] if len(mem_unk_counts) > 1 else 0
        mem_set = set(rels)
        owner_direct_sprites_in_mem = {
            fb for rel, fb, _ in focus_pairs if rel in mem_set and sprite_to_person.get(fb) == owner_pid
        }
        if owner_direct_sprites_in_mem:
            direct_hits_for_top = sum(
                1
                for rel, fb, spk in focus_pairs
                if rel in mem_set
                and sprite_to_person.get(fb) == owner_pid
                and spk in (top_spk, f"{top_spk}？", f"{top_spk}?")
            )
            if direct_hits_for_top == 0:
                continue
        if top_cnt >= 15 and top_cnt >= second_cnt * 1.35:
            other_known = Counter()
            for _, fb, spk in focus_pairs:
                if spk == top_spk and fb in sprite_to_person:
                    other_known[sprite_to_person[fb]] += 1
            if not other_known or (other_known.most_common(1)[0][0] == owner_pid):
                speaker_to_person[top_spk] = owner_pid
                speaker_source[top_spk] = "memory"

    # Pass 2 (全量已知名称 -> 历史/NPC立绘) -> Pass 3 (历史立绘 -> 补充真名)
    p2_spr = run_sprite_pass(min_hits=4, min_global_purity=0.82)
    p3_sp = run_speaker_pass(min_hits=5, min_global_ratio=0.50, min_known_purity=0.90)

    # 为 341 名有密录的干员兜底：如果某人密录中只有唯一一个未认主且高频发言角色与干员档案/编号匹配，已在上述 Pass 中自动捕获
    # 整理人维度的别名列表与非直连立绘清单
    official_names_by_pid: dict[str, set[str]] = defaultdict(set)
    for c in regular_chars:
        pid = char_to_person[c.char_id]
        official_names_by_pid[pid].add(c.raw["name"].strip())

    person_aliases: dict[str, list[dict]] = defaultdict(list)
    for spk, pid in speaker_to_person.items():
        if spk in official_names_by_pid[pid]:
            continue
        person_aliases[pid].append(
            {
                "name": spk,
                "source": speaker_source.get(spk, "unknown"),
                "hits": speaker_total_counts.get(spk, 0),
            }
        )
    for pid in person_aliases:
        person_aliases[pid].sort(key=lambda x: (-x["hits"], x["name"]))

    person_sprites: dict[str, list[dict]] = defaultdict(list)
    for spb, pid in sprite_to_person.items():
        src = sprite_source.get(spb, "direct")
        if src != "direct":
            person_sprites[pid].append(
                {
                    "sprite": spb,
                    "source": src,
                    "hits": sprite_total_counts.get(spb, 0),
                }
            )
    for pid in person_sprites:
        person_sprites[pid].sort(key=lambda x: (-x["hits"], x["sprite"]))

    return StoryIdentityResolution(
        speaker_to_person=speaker_to_person,
        sprite_to_person=sprite_to_person,
        char_to_person=char_to_person,
        person_to_code_name=person_to_code_name,
        person_aliases=dict(person_aliases),
        person_sprites=dict(person_sprites),
        blocked_sprites=blocked_sprites,
        blocked_speakers=blocked_speakers,
        stats={
            "story_files": len(items),
            "focus_pairs": len(focus_pairs),
            "total_speaker_mappings": len(speaker_to_person),
            "total_sprite_mappings": len(sprite_to_person),
            "pass1_aliases": p1_sp,
            "pass2_sprites": p2_spr,
            "pass3_aliases": p3_sp,
        },
    )


def parse_single_story_script(
    script_text: str,
    name_to_person: dict[str, str],
    speaker_aliases: dict[str, str],
    sprite_aliases: dict[str, str],
    char_to_person: dict[str, str] | None = None,
    npc_aliases: dict[str, str] | None = None,
    blocked_sprites: set[str] | None = None,
) -> set[str]:
    """严格口径：同一脚本内同时出现某角色立绘指令（含干员立绘与映射立绘）与说话人对话，返回其 person_id。"""
    sprite_hits: set[str] = set()
    speaker_hits: set[str] = set()
    c2p = char_to_person or {}
    npc_map = npc_aliases or {}
    blocked_sp = blocked_sprites or set()

    for line in script_text.splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        if CHARACTER_LINE_RE.match(stripped):
            for _, v1, v2 in ATTR_RE.findall(stripped):
                val = v1 if v1 != "" else v2
                # 快速过滤非 name 属性的值
                if "_" not in val and val.lower() not in npc_map:
                    continue
                spb = normalize_sprite_base(val)
                if not spb or spb in blocked_sp:
                    continue
                if spb in npc_map:
                    sprite_hits.add(npc_map[spb])
                    continue
                if c2p:
                    pid = direct_match_sprite(
                        spb,
                        c2p,
                        sprite_aliases,
                        blocked_sprites=blocked_sp,
                    )
                    if pid:
                        sprite_hits.add(c2p.get(pid, pid))
                else:
                    m_ch = SPRITE_CHAR_RE.search(spb)
                    if m_ch:
                        cid = f"char_{m_ch.group(1)}"
                        sprite_hits.add(sprite_aliases.get(cid, cid))
        m_speaker = SPEAKER_RE.search(stripped)
        if m_speaker:
            speaker = m_speaker.group(1).strip()
            pid = speaker_aliases.get(speaker) or name_to_person.get(speaker)
            if pid:
                speaker_hits.add(c2p.get(pid, pid))

    return sprite_hits & speaker_hits


def infer_npc_sprite_aliases(
    script_texts: list[str],
    name_to_person: dict[str, str],
    speaker_aliases: dict[str, str],
) -> dict[str, str]:
    """保留兼容旧单测/外部调用的焦点推断接口，改用 StoryFocusTracker 精确焦点。"""
    co: dict[str, Counter[str]] = defaultdict(Counter)
    for text in script_texts:
        tracker = StoryFocusTracker()
        for line in text.splitlines():
            s = line.strip()
            if not s:
                continue
            is_cmd, _ = tracker.feed_directive(s)
            if is_cmd:
                continue
            m = SPEAKER_RE.search(s)
            if m:
                sp = m.group(1).strip()
                fb = tracker.current_focus_sprite()
                if fb and ("npc_" in fb):
                    pid = speaker_aliases.get(sp) or name_to_person.get(sp)
                    if pid:
                        co[fb][pid] += 1

    inferred: dict[str, str] = {}
    for npc, cnts in co.items():
        pid, top_count = cnts.most_common(1)[0]
        total = sum(cnts.values())
        if top_count >= 2 and (top_count / total) >= 0.45:
            inferred[npc] = pid
    return inferred


def extract_main_story_appearances(
    regular_chars: list,
    story_review_table: dict,
    main_story_dir: Path = GAMEDATA_MAIN_STORY_DIR,
    resolution: StoryIdentityResolution | None = None,
) -> dict[str, list[dict]]:
    """遍历主线脚本目录，按角色本人 person_id 返回主线正式登场章节列表。"""
    if resolution is None:
        resolution = resolve_story_identities(regular_chars, story_review_table=story_review_table)

    txt_to_chapter = build_chapter_name_map(story_review_table)
    txt_files = sorted(main_story_dir.rglob("*.txt")) if main_story_dir.exists() else []

    person_chapter_counts: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    chapter_names: dict[str, str] = {}

    for txt_file in txt_files:
        content = txt_file.read_text(encoding="utf-8", errors="replace")
        rel_key = f"obt/main/{txt_file.name}".replace(".txt", "")
        rel_path = txt_file.relative_to(main_story_dir.parent.parent).as_posix().replace(".txt", "")
        chap_id, chap_name = txt_to_chapter.get(rel_path) or txt_to_chapter.get(rel_key) or (
            txt_file.stem.split("_")[0],
            txt_file.stem.split("_")[0],
        )
        chapter_names[chap_id] = chap_name

        matched = parse_single_story_script(
            content,
            resolution.speaker_to_person,
            {},
            resolution.sprite_to_person,
            char_to_person=resolution.char_to_person,
            npc_aliases=resolution.sprite_to_person,
            blocked_sprites=resolution.blocked_sprites,
        )
        for pid in matched:
            person_chapter_counts[pid][chap_id] += 1

    result: dict[str, list[dict]] = {}
    for pid, chap_map in person_chapter_counts.items():
        result[pid] = [
            {
                "story_type": "main",
                "chapter_id": ch_id,
                "chapter_name": chapter_names.get(ch_id, ch_id),
                "stage_count": cnt,
            }
            for ch_id, cnt in sorted(chap_map.items())
        ]
    return result
