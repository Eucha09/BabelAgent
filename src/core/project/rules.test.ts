import { describe, expect, it } from 'vitest'
import type { StyleRule, StyleRuleChange } from '@shared/schema/project'
import { applyStyleRuleChange, isUnusedRule, MAX_RULE_LENGTH, toStyleRuleChange, type RuleChangeResult } from './rules'
import { ko } from '@shared/i18n/ko'

const NOW = '2026-10-22T00:00:00.000Z'
const TARGETS = ['en', 'ja', 'pt-BR']
const rules: StyleRule[] = [
  { id: 'r1', text: 'NPC 대사는 반말로', language: null, createdAt: '2026-10-20T00:00:00.000Z' },
  { id: 'r3', text: '버튼은 명사형으로', language: 'ja', createdAt: '2026-10-21T00:00:00.000Z' }
]

const apply = (change: StyleRuleChange, list: readonly StyleRule[] = rules): RuleChangeResult =>
  applyStyleRuleChange(list, change, TARGETS, NOW, ko)
const code = (result: RuleChangeResult): string | null => (result.ok ? null : result.problem.code)

describe('applyStyleRuleChange', () => {
  it('추가하면 가장 큰 번호 다음 id 를 붙이고 앞뒤 공백을 지운다', () => {
    expect(apply({ op: 'add', text: '  존댓말은 하십시오체  ', language: null })).toEqual({
      ok: true,
      ruleId: 'r4',
      rules: [...rules, { id: 'r4', text: '존댓말은 하십시오체', language: null, createdAt: NOW }]
    })
  })

  it('한 언어에만 적용하는 규칙을 추가한다', () => {
    const result = apply({ op: 'add', text: '버튼은 Title Case', language: 'en' })
    expect(result.ok && result.rules.at(-1)).toEqual({ id: 'r4', text: '버튼은 Title Case', language: 'en', createdAt: NOW })
  })

  it('빈 규칙·너무 긴 규칙·이미 있는 규칙은 받지 않는다', () => {
    const problem = (text: string): string | null => code(apply({ op: 'add', text, language: null }))
    expect(problem('   ')).toBe('empty')
    expect(problem('가'.repeat(MAX_RULE_LENGTH + 1))).toBe('too-long')
    expect(problem('npc  대사는 반말로')).toBe('duplicate')
  })

  it('같은 글이라도 적용 언어가 다르면 겹친 것이 아니다. 모든 언어 규칙은 어느 언어와도 겹친다', () => {
    const add = (text: string, language: string | null): string | null => code(apply({ op: 'add', text, language }))
    expect(add('버튼은 명사형으로', 'ja')).toBe('duplicate')
    expect(add('버튼은 명사형으로', 'en')).toBeNull()
    expect(add('버튼은 명사형으로', null)).toBeNull()
    expect(add('NPC 대사는 반말로', 'en')).toBe('duplicate')
  })

  it('대상 언어가 아닌 언어의 규칙은 받지 않는다', () => {
    expect(code(apply({ op: 'add', text: 'x', language: 'fr' }))).toBe('unknown-language')
    expect(code(apply({ op: 'update', id: 'r1', text: 'NPC 대사는 반말로', language: 'fr' }))).toBe('unknown-language')
  })

  it('수정은 id 와 만든 시각을 그대로 둔다', () => {
    const result = apply({ op: 'update', id: 'r1', text: 'NPC 대사는 존댓말로', language: null })
    expect(result.ok && result.rules[0]).toEqual({
      id: 'r1',
      text: 'NPC 대사는 존댓말로',
      language: null,
      createdAt: '2026-10-20T00:00:00.000Z'
    })
  })

  it('글은 그대로 두고 적용 언어만 바꿀 수 있다', () => {
    const narrowed = apply({ op: 'update', id: 'r1', text: 'NPC 대사는 반말로', language: 'ja' })
    expect(narrowed.ok && narrowed.rules[0]?.language).toBe('ja')
    const widened = apply({ op: 'update', id: 'r3', text: '버튼은 명사형으로', language: null })
    expect(widened.ok && widened.rules[1]?.language).toBeNull()
  })

  it('대상에서 뺀 언어의 규칙은 언어를 그대로 두고 글만 고칠 수 있다', () => {
    const list: StyleRule[] = [{ id: 'r1', text: '옛 글', language: 'fr', createdAt: '' }]
    const result = apply({ op: 'update', id: 'r1', text: '새 글', language: 'fr' }, list)
    expect(result.ok && result.rules[0]).toEqual({ id: 'r1', text: '새 글', language: 'fr', createdAt: '' })
  })

  it('없는 id, 바뀌지 않은 수정, 다른 규칙과 같아지는 수정은 거부한다', () => {
    expect(code(apply({ op: 'update', id: 'r9', text: 'x', language: null }))).toBe('unknown-id')
    expect(code(apply({ op: 'update', id: 'r1', text: ' NPC 대사는 반말로 ', language: null }))).toBe('unchanged')
    expect(code(apply({ op: 'update', id: 'r3', text: 'NPC 대사는 반말로', language: 'ja' }))).toBe('duplicate')
    expect(code(apply({ op: 'remove', id: 'r2' }))).toBe('unknown-id')
  })

  it('삭제', () => {
    const result = apply({ op: 'remove', id: 'r1' })
    expect(result.ok && result.rules.map((rule) => rule.id)).toEqual(['r3'])
  })
})

describe('toStyleRuleChange', () => {
  const change = (input: Parameters<typeof toStyleRuleChange>[0]): StyleRuleChange | null => toStyleRuleChange(input, rules, TARGETS)

  it('추가에서 언어를 빼거나 all 이면 모든 언어', () => {
    expect(change({ op: 'add', text: 'x' })).toEqual({ op: 'add', text: 'x', language: null })
    expect(change({ op: 'add', text: 'x', language: 'ALL' })).toEqual({ op: 'add', text: 'x', language: null })
  })

  it('언어 코드는 프로젝트 표기로 맞추고, 모르는 코드는 그대로 둔다', () => {
    expect(change({ op: 'add', text: 'x', language: 'pt-br' })).toEqual({ op: 'add', text: 'x', language: 'pt-BR' })
    expect(change({ op: 'add', text: 'x', language: 'fr' })).toEqual({ op: 'add', text: 'x', language: 'fr' })
  })

  it('수정에서 뺀 항목은 지금 규칙의 값으로 채운다', () => {
    expect(change({ op: 'update', id: 'r3', text: '새 글' })).toEqual({ op: 'update', id: 'r3', text: '새 글', language: 'ja' })
    expect(change({ op: 'update', id: 'r3', language: 'all' })).toEqual({
      op: 'update',
      id: 'r3',
      text: '버튼은 명사형으로',
      language: null
    })
  })

  it('수정·삭제에 id 가 없으면 null', () => {
    expect(change({ op: 'update', text: 'x' })).toBeNull()
    expect(change({ op: 'remove' })).toBeNull()
    expect(change({ op: 'remove', id: 'r1' })).toEqual({ op: 'remove', id: 'r1' })
  })
})

describe('isUnusedRule', () => {
  it('대상 언어가 아닌 언어의 규칙만 쓰이지 않는다', () => {
    expect(isUnusedRule({ language: null }, [])).toBe(false)
    expect(isUnusedRule({ language: 'pt-br' }, TARGETS)).toBe(false)
    expect(isUnusedRule({ language: 'fr' }, TARGETS)).toBe(true)
  })
})
