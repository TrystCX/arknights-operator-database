"""干员默认立绘、时装明细、皮肤数量与 25 大服装制造系列解析。"""

from __future__ import annotations

from collections import defaultdict

from arknights_db.parse.core import strip_rich_text


def _default_illust_order_and_label(skin_id: str) -> tuple[int, str]:
    if skin_id.endswith("#1"):
        return 0, "初始立绘"
    if skin_id.endswith("#1+"):
        return 1, "精英一立绘"
    if skin_id.endswith("#2"):
        return 2, "精英二立绘"
    return 3, "默认立绘"


def parse_operator_skins(regular_chars: list, skin_table: dict) -> dict[str, dict]:
    """
    从 skin_table.json 解析每位干员的默认立绘与真实时装列表：
    - default_illusts: [{label, portrait_id, illust_id, skin_id}]
    - skins: [{skin_id, skin_name, brand_id, brand_name, group_name, portrait_id, illustrators, obtain_approach, description, dialog}]
    - skin_count: int（仅计真实时装）
    - skin_brands: list[str]（去重保序的服装制造系列名）
    """
    reg_ids = {c.char_id for c in regular_chars}
    brands = skin_table.get("brandList") or {}
    group_to_brand: dict[str, tuple[str, str]] = {}
    for bk, binfo in brands.items():
        bname = (binfo.get("brandName") or bk).strip()
        for grp in binfo.get("groupList") or []:
            gid = grp.get("skinGroupId")
            if gid:
                group_to_brand[gid] = (bk, bname)

    defaults_map: dict[str, list[tuple[int, dict]]] = defaultdict(list)
    skins_map: dict[str, list[tuple[int, dict]]] = defaultdict(list)

    for sid, info in (skin_table.get("charSkins") or {}).items():
        if not isinstance(info, dict):
            continue
        cid = info.get("charId") or ""
        if cid not in reg_ids:
            continue

        # 判断是否明确属于阿米娅升变形态的皮肤条目
        prefix_cid = sid.split("@", 1)[0].split("#", 1)[0]
        target_cids = [cid]
        if prefix_cid in ("char_1001_amiya2", "char_1037_amiya3") and prefix_cid in reg_ids:
            target_cids = [prefix_cid]

        ds = info.get("displaySkin") or {}
        skin_name = (ds.get("skinName") or "").strip()
        group_name = (ds.get("skinGroupName") or "").strip()
        group_id = (ds.get("skinGroupId") or "").strip()
        portrait_id = (info.get("portraitId") or "").strip()
        illust_id = (info.get("illustId") or "").strip()

        is_default = (group_name == "默认服装") or not skin_name
        if is_default:
            if not portrait_id:
                continue
            order_idx, label = _default_illust_order_and_label(sid)
            item = {
                "label": label,
                "portrait_id": portrait_id,
                "illust_id": illust_id,
                "skin_id": sid,
                "illustrators": [x for x in (ds.get("drawerList") or []) if x],
            }
            for tcid in target_cids:
                defaults_map[tcid].append((order_idx, item))
            continue

        brand_id, brand_name = group_to_brand.get(group_id, ("other", group_name or "其他"))
        get_time = int(ds.get("getTime") or 0)
        skin_item = {
            "skin_id": sid,
            "skin_name": skin_name,
            "brand_id": brand_id,
            "brand_name": brand_name,
            "group_name": group_name,
            "portrait_id": portrait_id,
            "illustrators": [x for x in (ds.get("drawerList") or []) if x],
            "obtain_approach": (ds.get("obtainApproach") or "").strip(),
            "description": strip_rich_text(ds.get("content") or ""),
            "dialog": strip_rich_text(ds.get("dialog") or ""),
        }
        # 阿米娅本体保留全部 6 套真实时装；升变形态同时可展示其专属皮肤立绘
        skins_map[cid].append((get_time, skin_item))
        if prefix_cid != cid and prefix_cid in reg_ids:
            skins_map[prefix_cid].append((get_time, skin_item))

    out: dict[str, dict] = {}
    for cid in reg_ids:
        defs = [item for _, item in sorted(defaults_map.get(cid, []), key=lambda x: x[0])]
        sks = [item for _, item in sorted(skins_map.get(cid, []), key=lambda x: (x[0], x[1]["skin_id"]))]
        brands_seen: list[str] = []
        seen_set: set[str] = set()
        for sk in sks:
            bn = sk["brand_name"]
            if bn and bn not in seen_set:
                seen_set.add(bn)
                brands_seen.append(bn)
        out[cid] = {
            "default_illusts": defs,
            "skins": sks,
            "skin_count": len(sks),
            "skin_brands": brands_seen,
        }
    return out
