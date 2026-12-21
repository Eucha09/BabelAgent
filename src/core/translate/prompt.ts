import type { ProjectConfig, StyleRule } from '@shared/schema/project'
import type { MasterRow } from '@shared/schema/strings'
import { sameLanguage } from '../project/settings'
import type { GlossaryTerm } from './glossary'

/** 제출 도구 이름. MCP 서버에 붙일 때와 프롬프트에서 같은 값을 쓴다. */
export const SUBMIT_TOOL = 'submit_translations'

/** 프롬프트에 쓰는 언어 표기. 예: `ko (Korean)`. 이름을 모르는 코드는 코드만 쓴다. */
export function languageLabel(code: string): string {
  try {
    const name = new Intl.DisplayNames(['en'], { type: 'language' }).of(code)
    return name && name !== code ? `${code} (${name})` : code
  } catch {
    return code
  }
}

export function section(title: string, body: string): string {
  return `# ${title}\n${body.trim() === '' ? '(not provided)' : body.trim()}`
}

/**
 * max_len 을 셀 때의 화면 길이 규칙. QA 의 길이 계산(`measureDisplayLength`)과 같은 기준을 에이전트에게 알린다.
 * 이 문장이 없으면 에이전트가 태그까지 세어 태그가 많은 문장을 필요 이상으로 줄인다. 번역과 컨텍스트 추정이 같이 쓴다.
 */
export const DISPLAY_LENGTH_RULE =
  '- Display length counts only what the player sees: rich text tags such as <color=...> and <b> are not counted, a placeholder counts as its example value in vars (as written when it has no example), and a formatter with branches such as {count:plural:...|...} counts as its longest branch.'

/** 게임 소개와 장르. 번역·컨텍스트 추정·용어 추출의 고정 부분이 같이 쓴다. */
export function gameSection(config: ProjectConfig): string {
  return section('Game', [config.game.intro, config.game.genre ? `Genre: ${config.game.genre}` : ''].filter(Boolean).join('\n'))
}

/**
 * 스타일 규칙 절. 추가 순서가 아니라 id 순으로 넣는다 — 같은 규칙이면 문자 하나까지 같아야 캐시가 걸린다.
 * 모든 언어 규칙과 languages 에 맞는 언어별 규칙만 넣는다. 다른 언어의 규칙은 넣지 않는다.
 * 언어별 규칙이 있을 때만 언어마다 소제목으로 나누고, 모든 언어 규칙과 부딪치면 언어별 규칙을 따르게 한다.
 * 문장 번역과 용어 번역·[용어 추가]·[선택 재번역]이 같이 쓴다.
 */
export function styleRulesSection(config: ProjectConfig, languages: readonly string[]): string {
  const sorted = [...config.styleRules].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  const list = (rules: readonly StyleRule[]): string => rules.map((rule) => `- ${rule.text}`).join('\n')

  const common = list(sorted.filter((rule) => rule.language === null))
  const perLanguage = languages.flatMap((language) => {
    const own = sorted.filter((rule) => rule.language !== null && sameLanguage(rule.language, language))
    if (own.length === 0) return []
    return [`## ${languageLabel(language)} only (these win over the rules for all languages)\n${list(own)}`]
  })
  if (perLanguage.length === 0) return section('Style rules', common)
  return section('Style rules', [...(common === '' ? [] : [`## All languages\n${common}`]), ...perLanguage].join('\n\n'))
}

/**
 * 고정 부분. 프로젝트 설정과 대상 언어가 같으면 문자 하나까지 같아야 한다(프롬프트 캐싱).
 * 시각·배치 번호·진행률처럼 매번 바뀌는 값을 넣지 않는다. 스타일 규칙은 id 순으로 정렬한다.
 */
export function buildSystemPrompt(config: ProjectConfig, language: string): string {
  return [
    'You are a professional game localization translator.',
    `Translate each source string from ${languageLabel(config.sourceLanguage)} into ${languageLabel(language)}.`,
    '',
    'Rules:',
    '- Keep every placeholder exactly as in the source: {name}, {0}, Smart String syntax such as {count:plural:...}, and rich text tags such as <color=#fff>...</color>. Do not translate, add, or remove them.',
    '- When max_len is given, the display length of the final text must not exceed that many characters.',
    DISPLAY_LENGTH_RULE,
    '- When a glossary term appears, use its fixed translation.',
    '- Follow the tone guide and style rules below.',
    '- If you are unsure, still translate, lower confidence, and explain why in note.',
    // 메모는 검토자가 읽는다. 검토자는 원문을 쓰는 사람이므로 원문 언어로 받는다
    `- Write every note in ${languageLabel(config.sourceLanguage)}, the language of the source text, so the reviewer can read it.`,
    '- confidence is a number from 0 to 1.',
    '',
    'Output:',
    `- Call the ${SUBMIT_TOOL} tool exactly once with one entry for every key in the batch. Do not answer with text.`,
    '- If the tool reports problems, fix them and call it one more time.',
    '',
    gameSection(config),
    '',
    section('Tone guide', config.game.toneGuide),
    '',
    styleRulesSection(config, [language])
  ].join('\n')
}

/** 가변 부분. 이번 배치의 문자열과, 그 문자열에 나오는 용어만 담는다. */
export function buildBatchPrompt(rows: readonly MasterRow[], terms: readonly GlossaryTerm[]): string {
  const glossary =
    terms.length === 0
      ? '(none)'
      : terms
          .map((term) => {
            const note = term.note ? ` — ${term.note}` : ''
            const fixed = term.translation ? ` → ${term.translation}` : ''
            return `- ${term.term}${fixed}${note}`
          })
          .join('\n')

  // 비어 있는 열은 빼서 토큰을 아낀다
  const strings = rows.map((row) => {
    const item: Record<string, string> = { key: row.key, source: row.source }
    if (row.context) item['context'] = row.context
    if (row.ui_type) item['ui_type'] = row.ui_type
    if (row.max_len) item['max_len'] = row.max_len
    if (row.vars) item['vars'] = row.vars
    return item
  })

  return [
    '# Glossary',
    glossary,
    '',
    `# Strings (${rows.length})`,
    JSON.stringify(strings, null, 1)
  ].join('\n')
}

export type RerollCurrent = {
  text: string
  /** 원문이 바뀐 뒤라면 그 번역이 보고 쓴 원문. 바뀌지 않았으면 null. */
  previousSource: string | null
}

/**
 * 행 하나 재번역의 가변 부분. 시스템 프롬프트(고정 부분)는 배치와 같은 문자열을 쓴다 — 캐시가 그대로 걸린다.
 * 검토자의 지시는 사용자가 쓴 그대로 넣는다.
 */
export function buildRerollPrompt(
  row: MasterRow,
  terms: readonly GlossaryTerm[],
  current: RerollCurrent | null,
  instruction: string
): string {
  const parts = [buildBatchPrompt([row], terms), '', '# Current translation', current?.text.trim() ? current.text : '(none)']
  if (current && current.previousSource !== null) {
    parts.push('', '# Source text the current translation was made from (the source has changed since)', current.previousSource)
  }
  parts.push(
    '',
    '# Reviewer request',
    instruction.trim() === '' ? 'Offer a better alternative to the current translation.' : instruction.trim(),
    '',
    `Submit exactly one entry for this key with ${SUBMIT_TOOL}. Follow the reviewer request, but never break placeholders or tags.`
  )
  return parts.join('\n')
}
