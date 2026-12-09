// 与 src/arknights_web/queries.py 出参一一对应

export interface OperatorLite {
  char_id: string
  canonical_operator_id: string
  code_name: string
  appellation: string
  rarity_num: number
  profession: string
  sub_profession: string
  position: string
  faction: string
  race: string
  birthplace: string
  gender: string
  is_infected: string
  exam_physical_strength: string
  exam_mobility: string
  exam_physical_resilience: string
  exam_tactical_acumen: string
  exam_combat_skill: string
  exam_originium_arts_assimilation: string
  arts_special_type: string
  cn_release_date: string | null
  acq_tier1: string
  acq_tier2_list: string[]
  tags: string[]
  is_class_change: boolean
  class_change_label: string | null
  is_alter: boolean
  alter_base_char_id: string | null
  is_collab: boolean
  is_limited: boolean
  main_story_appeared: boolean
  max_pot_dp_cost: number
  max_pot_block: number
  max_hp: number
  max_atk: number
  max_def: number
  max_res: number
  illustrator: string
  avatar_path: string | null
}

export interface FacetValue {
  value: string | number
  count: number
}

export interface Facets {
  [field: string]: FacetValue[] | unknown
  sub_profession_tree: { profession: string; subs: FacetValue[] }[]
}

export interface Meta {
  total_records: number
  unique_operators: number
  latest_release: string
  voice_lines: number
}

export interface Talent {
  name: string
  description: string
}

export interface Skill {
  slot: number
  skill_id: string
  name: string
  skill_type: string
  sp_type: string
  sp_cost: number
  init_sp: number
  duration: number
  description: string
}

export interface Module {
  equip_id: string
  name: string
  type_name: string
  description: string
}

export interface RelatedOperator {
  char_id: string
  code_name: string
  rarity_num: number
  profession: string
  avatar_path: string | null
  is_alter: boolean
  is_class_change: boolean
}

export interface OperatorDetail extends OperatorLite {
  trait_text: string
  respawn_time: number
  base_attack_time: number
  combat_experience: string
  birthday: string
  height_raw: string
  infection_text: string
  initial_release_source: string
  alter_base_code_name: string | null
  main_story_chapters: string[]
  talents: Talent[]
  skills: Skill[]
  modules: Module[]
  profile_stories: { title: string; text: string }[]
  cv: Record<string, string[]>
  story_appearances: { story_type: string; chapter_id: string; chapter_name: string; stage_count: number }[]
  related: RelatedOperator[]
  voice_count: number
}

export interface VoiceLine {
  voice_id: string
  voice_title: string
  voice_text: string
  unlock_type: string
}

export interface VoiceHit {
  char_id: string
  code_name: string
  voice_title: string
  text: string // \u0001 ... \u0002 包裹高亮片段
  avatar_path: string | null
}

export interface TimelineRepOperator {
  char_id: string
  code_name: string
  rarity_num: number
  acq_tier1?: string
  avatar_path: string | null
}

export interface TimelineEvent {
  release_date: string
  year: string
  month_day: string
  title: string
  event_type: 'main' | 'limited' | 'collab' | 'ss' | 'mini' | 'standard' | string
  operator_count: number
  record_count: number
  rep_operators: TimelineRepOperator[]
  operator_names: string[]
}
