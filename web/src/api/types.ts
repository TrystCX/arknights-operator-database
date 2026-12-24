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
  is_limited_companion: boolean
  limited_series: string | null
  release_activity_type: string
  release_activity_name: string
  main_story_appeared: boolean
  story_types: string[]
  story_groups: string[]
  max_pot_dp_cost: number
  max_pot_block: number
  max_hp: number
  max_atk: number
  max_def: number
  max_res: number
  illustrator: string
  avatar_path: string | null
  aliases?: string[]
  skin_count: number
  skin_brands: string[]
  garrison_appeared: boolean
  garrison_phases: string[]
  damage_types: string[]
  anti_air_type: string
  acq_categories: string[]
  module_count?: number
}

export interface FacetValue {
  value: string | number
  count: number
}

export interface Facets {
  [field: string]: FacetValue[] | unknown
  sub_profession_tree: { profession: string; subs: FacetValue[] }[]
  max_pot_block?: FacetValue[]
  cost_bounds?: { min: number; max: number }
  flag?: FacetValue[]
  story_groups?: FacetValue[]
}

export interface Meta {
  total_records: number
  unique_operators: number
  latest_release: string
  voice_lines: number
  stories?: {
    total_groups: number
    total_stories: number
    total_lines: number
    by_type: Record<string, number>
  }
}

export interface RangeCell {
  row: number
  col: number
}

export interface PhaseStats {
  max_hp: number
  atk: number
  def: number
  magic_resistance: number
  cost: number
  block_cnt: number
  base_attack_time: number
  respawn_time: number
  attack_speed: number
}

export interface PhaseData {
  phase: number
  max_level: number
  range_id: string | null
  min_stats: PhaseStats
  max_stats: PhaseStats
}

export interface FavorBonus {
  max_hp: number
  atk: number
  def: number
  magic_resistance: number
}

export interface PotentialRank {
  rank: number
  description: string
  modifiers: Partial<Record<keyof PhaseStats, number>>
}

export interface TraitCandidate {
  unlock_phase: number
  required_potential: number
  description: string
  rich_description?: string
}

export interface CombatProfile {
  phases: PhaseData[]
  favor: FavorBonus
  potentials: PotentialRank[]
  trait_candidates: TraitCandidate[]
  ranges: Record<string, RangeCell[]>
}

export interface TalentCandidate {
  name: string
  unlock_phase: number
  unlock_level: number
  required_potential: number
  description: string
  rich_description?: string
}

export interface Talent {
  slot?: number
  name: string
  description: string
  rich_description?: string
  candidates?: TalentCandidate[]
}

export interface SkillLevel {
  level: number
  sp_cost: number
  init_sp: number
  duration: number
  range_id: string | null
  description: string
  rich_description?: string
}

export interface Skill {
  slot: number
  skill_id: string
  name: string
  skill_type: string
  skill_type_label?: string
  sp_type: string | number
  sp_type_label?: string
  sp_cost: number
  init_sp: number
  duration: number
  description: string
  max_level?: number
  levels?: SkillLevel[]
}

export interface ModuleStageTraitEffect {
  mode: 'add' | 'override'
  required_potential: number
  description: string
  rich_description?: string
}

export interface ModuleStageTalentEffect {
  talent_index: number
  name: string
  required_potential: number
  description: string
  rich_description?: string
}

export interface ModuleStage {
  level: number
  attributes: Partial<Record<Exclude<keyof PhaseStats, 'base_attack_time'>, number>>
  trait_effects: ModuleStageTraitEffect[]
  talent_effects: ModuleStageTalentEffect[]
  range_override_id: string | null
}

export interface Module {
  equip_id: string
  name: string
  type_name: string
  type_code?: string
  shining_color?: string
  is_special?: boolean
  special_desc?: string
  unlock_phase?: number
  unlock_level?: number
  missions?: string[]
  story?: string
  description: string
  stages?: ModuleStage[]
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

export interface IllustFocus {
  x: number
  y: number
  w: number
  h: number
  cy0?: number
  cy1?: number
}

export interface IllustItem {
  label: string
  portrait_id: string
  illust_id: string
  skin_id: string
  illustrators?: string[]
  focus?: IllustFocus | null
}

export interface SkinItem {
  skin_id: string
  skin_name: string
  brand_id: string
  brand_name: string
  group_name: string
  portrait_id: string
  illustrators: string[]
  obtain_approach: string
  description: string
  dialog: string
  focus?: IllustFocus | null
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
  voice_packs?: VoicePack[]
  default_illusts: IllustItem[]
  skins: SkinItem[]
  combat?: CombatProfile
}

export interface VoiceLangOption {
  lang: string
  label: string
  cv_names: string[]
  word_key: string
  text_word_key: string
  audio_folder: 'voice_cn' | 'voice' | 'voice_en' | 'voice_kr' | 'voice_custom' | string
}

export interface VoicePack {
  word_key: string
  label: string
  is_default: boolean
  langs: VoiceLangOption[]
}

export interface VoiceLine {
  voice_id: string
  voice_title: string
  voice_text: string
  unlock_type: string
  word_key?: string
}

export interface VoiceVariant {
  text: string
}

export interface VoiceHit {
  char_id: string
  code_name: string
  voice_id?: string
  voice_title: string
  text: string // \u0001 ... \u0002 包裹高亮片段
  avatar_path: string | null
  variants?: VoiceVariant[]
}

export interface VoiceTitleFacet {
  voice_title: string
  operator_count: number
  line_count: number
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

export interface StoryLineItem {
  line_no: number
  line_type: 'dialogue' | 'narration' | 'decision' | 'subtitle' | string
  speaker: string | null
  person_id: string | null
  char_id: string | null
  code_name?: string | null
  avatar_path: string | null
  text: string
  is_hit?: boolean
}

export interface StorySearchHit {
  story_id: string
  line_no: number
  group_id: string
  group_name: string
  entry_type: 'main' | 'ss' | 'mini' | 'memory' | string
  story_code: string
  story_name: string
  avg_tag: string
  context: StoryLineItem[]
}

export interface StorySummary {
  story_id: string
  story_code: string
  story_name: string
  avg_tag: string
  line_count: number
}

export interface StoryGroup {
  group_id: string
  group_name: string
  entry_type: 'main' | 'ss' | 'mini' | 'memory' | string
  start_time: number
  story_count: number
  matched_alias?: string | null
  stories: StorySummary[]
}

export interface StoryGroupMatch extends StoryGroup {
  matched_alias?: string | null
}

export interface StoryStageMatch extends StorySummary {
  group_id: string
  group_name: string
  entry_type: 'main' | 'ss' | 'mini' | 'memory' | string
  match_source: 'code' | 'title' | string
}

export interface StorySearchResponse {
  total: number
  items: StorySearchHit[]
  matched_groups?: StoryGroupMatch[]
  matched_stories?: StoryStageMatch[]
}

export interface StoryCastMember {
  person_id: string
  char_id: string
  code_name: string
  avatar_path: string | null
  rarity_num: number
  line_count: number
  has_sprite: boolean
}

export interface StoryReaderData {
  story_id: string
  group_id: string
  group_name: string
  entry_type: 'main' | 'ss' | 'mini' | 'memory' | string
  story_code: string
  story_name: string
  avg_tag: string
  line_count: number
  prev_story: { story_id: string; story_code: string; story_name: string; avg_tag: string } | null
  next_story: { story_id: string; story_code: string; story_name: string; avg_tag: string } | null
  cast: StoryCastMember[]
  lines: StoryLineItem[]
}

export interface OperatorStoryGroup {
  group_id: string
  group_name: string
  entry_type: 'main' | 'ss' | 'mini' | 'memory' | string
  start_time: number
  total_lines: number
  stories: (StorySummary & { has_sprite: boolean })[]
}
