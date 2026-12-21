import type { StyleRule, StyleRuleChange } from '@shared/schema/project'
import { nextStyleRuleId, sameLanguage } from './settings'
import type { Messages } from '@shared/i18n'

/** 규칙 하나의 최대 글자 수. 고정 프롬프트에 매번 들어가므로 길게 두지 않는다. */
export const MAX_RULE_LENGTH = 500

/** 에이전트가 "모든 언어"를 가리킬 때 쓰는 값. 규칙을 보여 줄 때와 제안을 받을 때 같은 값을 쓴다. */
export const ALL_LANGUAGES = 'all'

/** 도구 응답에 실을 짧은 코드와 화면에 보여 줄 문장 */
export type RuleChangeProblem = {
  code: 'empty' | 'too-long' | 'duplicate' | 'unknown-id' | 'unknown-language' | 'unchanged'
  message: string
}

export type RuleChangeResult =
  | { ok: true; rules: StyleRule[]; ruleId: string }
  | { ok: false; problem: RuleChangeProblem }

const normalize = (text: string): string => text.trim().replace(/\s+/g, ' ').toLowerCase()

const sameScope = (a: string | null, b: string | null): boolean =>
  a === null || b === null ? a === b : sameLanguage(a, b)

/** 대상 언어가 아닌 언어의 규칙. 저장은 그대로 두지만 번역에는 쓰이지 않는다. */
export function isUnusedRule(rule: Pick<StyleRule, 'language'>, targetLanguages: readonly string[]): boolean {
  const { language } = rule
  return language !== null && !targetLanguages.some((code) => sameLanguage(code, language))
}

/** 에이전트가 update_project_rules 에 넣은 값 */
export type RuleToolInput = {
  op: 'add' | 'update' | 'remove'
  id?: string | undefined
  text?: string | undefined
  /** 대상 언어 코드 또는 `all`. 빼면 추가는 모든 언어, 수정은 지금 적용 언어 그대로 */
  language?: string | undefined
}

/**
 * 도구 입력을 규칙 변경으로 바꾼다. 수정에서 뺀 항목(글, 적용 언어)은 지금 규칙의 값으로 채운다.
 * 언어 코드는 프로젝트가 쓰는 표기로 맞춘다. 수정·삭제인데 id 가 없으면 null.
 */
export function toStyleRuleChange(
  input: RuleToolInput,
  rules: readonly StyleRule[],
  targetLanguages: readonly string[]
): StyleRuleChange | null {
  const scope = (fallback: string | null): string | null => {
    const raw = input.language?.trim() ?? ''
    if (raw === '') return fallback
    if (raw.toLowerCase() === ALL_LANGUAGES) return null
    return targetLanguages.find((code) => sameLanguage(code, raw)) ?? raw
  }
  if (input.op === 'add') return { op: 'add', text: input.text ?? '', language: scope(null) }

  const { id } = input
  if (id === undefined || id === '') return null
  if (input.op === 'remove') return { op: 'remove', id }
  const current = rules.find((rule) => rule.id === id)
  return { op: 'update', id, text: input.text ?? current?.text ?? '', language: scope(current?.language ?? null) }
}

/** 같은 글의 규칙이 이미 그 언어에 적용되고 있으면 겹친 것이다. 모든 언어 규칙은 언어마다 적용된다. */
function checkText(
  text: string,
  language: string | null,
  rules: readonly StyleRule[],
  selfId: string | null,
  t: Messages
): RuleChangeProblem | null {
  const trimmed = text.trim()
  if (trimmed === '') return { code: 'empty', message: t.ruleCheck.empty }
  if ([...trimmed].length > MAX_RULE_LENGTH) {
    return { code: 'too-long', message: t.ruleCheck.tooLong(MAX_RULE_LENGTH) }
  }
  const same = rules.find(
    (rule) =>
      rule.id !== selfId &&
      (rule.language === null || sameScope(rule.language, language)) &&
      normalize(rule.text) === normalize(trimmed)
  )
  if (same) return { code: 'duplicate', message: t.ruleCheck.duplicate(same.id) }
  return null
}

function checkLanguage(language: string | null, targetLanguages: readonly string[], t: Messages): RuleChangeProblem | null {
  if (language === null || !isUnusedRule({ language }, targetLanguages)) return null
  return { code: 'unknown-language', message: t.ruleCheck.unknownLanguage(language) }
}

/**
 * 스타일 규칙 하나를 추가·수정·삭제한 결과. 순수 함수 — 저장은 호출한 쪽이 한다.
 * 새 규칙 id 는 `r` + 번호로 붙이고, 수정은 id 를 그대로 둔다(프롬프트가 id 순으로 넣는다 — 캐싱).
 * 적용 언어는 대상 언어 중 하나여야 한다. 이미 대상에서 빠진 언어의 규칙은 언어를 그대로 두고 글만 고칠 수 있다.
 */
export function applyStyleRuleChange(
  rules: readonly StyleRule[],
  change: StyleRuleChange,
  targetLanguages: readonly string[],
  now: string,
  t: Messages
): RuleChangeResult {
  if (change.op === 'add') {
    const problem = checkLanguage(change.language, targetLanguages, t) ?? checkText(change.text, change.language, rules, null, t)
    if (problem) return { ok: false, problem }
    const id = nextStyleRuleId(rules)
    const rule: StyleRule = { id, text: change.text.trim(), language: change.language, createdAt: now }
    return { ok: true, rules: [...rules, rule], ruleId: id }
  }

  const index = rules.findIndex((rule) => rule.id === change.id)
  const current = rules[index]
  if (!current) return { ok: false, problem: { code: 'unknown-id', message: t.ruleCheck.unknownId(change.id) } }

  if (change.op === 'remove') {
    return { ok: true, rules: rules.filter((rule) => rule.id !== change.id), ruleId: change.id }
  }

  const scopeKept = sameScope(current.language, change.language)
  if (scopeKept && current.text.trim() === change.text.trim()) {
    return { ok: false, problem: { code: 'unchanged', message: t.ruleCheck.unchanged } }
  }
  const problem =
    (scopeKept ? null : checkLanguage(change.language, targetLanguages, t)) ??
    checkText(change.text, change.language, rules, change.id, t)
  if (problem) return { ok: false, problem }
  const next = [...rules]
  next[index] = { ...current, text: change.text.trim(), language: change.language }
  return { ok: true, rules: next, ruleId: change.id }
}
