import { describe, expect, it } from 'vitest'
import { createDefaultProjectConfig, type ProjectConfig } from '@shared/schema/project'
import type { MasterRow } from '@shared/schema/strings'
import { buildBatchPrompt, buildRerollPrompt, buildSystemPrompt, DISPLAY_LENGTH_RULE, SUBMIT_TOOL } from './prompt'

function config(overrides: Partial<ProjectConfig> = {}): ProjectConfig {
  return {
    ...createDefaultProjectConfig({ name: 'p', sourceLanguage: 'ko', targetLanguages: ['en'], schemaVersion: 1 }),
    ...overrides
  }
}

const row = (key: string, extra: Partial<MasterRow> = {}): MasterRow => ({
  key,
  source: `원문 ${key}`,
  context: '',
  ui_type: '',
  max_len: '',
  vars: '',
  smart: '',
  tags: '',
  source_hash: 'h',
  ...extra
})

describe('buildSystemPrompt', () => {
  it('같은 설정이면 문자 하나까지 같다(프롬프트 캐싱)', () => {
    expect(buildSystemPrompt(config(), 'en')).toBe(buildSystemPrompt(config(), 'en'))
  })

  it('원문 언어와 대상 언어를 밝힌다', () => {
    const prompt = buildSystemPrompt(config(), 'ja')
    expect(prompt).toContain('ko (Korean)')
    expect(prompt).toContain('ja (Japanese)')
  })

  it('메모(note)는 원문 언어로 쓰라고 지시한다', () => {
    expect(buildSystemPrompt(config(), 'en')).toContain('Write every note in ko (Korean)')
    const japanese = { ...config(), sourceLanguage: 'ja' }
    expect(buildSystemPrompt(japanese, 'en')).toContain('Write every note in ja (Japanese)')
  })

  it('max_len 은 QA 와 같은 화면 길이로 세라고 알린다(태그 제외, 변수는 example)', () => {
    const prompt = buildSystemPrompt(config(), 'en')
    expect(prompt).toContain('display length of the final text must not exceed')
    expect(prompt).toContain(DISPLAY_LENGTH_RULE)
    expect(DISPLAY_LENGTH_RULE).toContain('rich text tags such as <color=...> and <b> are not counted')
    expect(DISPLAY_LENGTH_RULE).toContain('example value in vars')
    expect(DISPLAY_LENGTH_RULE).toContain('longest branch')
  })

  it('제출 도구 이름을 쓴다', () => {
    expect(buildSystemPrompt(config(), 'en')).toContain(SUBMIT_TOOL)
  })

  it('스타일 규칙은 추가 순서가 아니라 id 순', () => {
    const rules = [
      { id: 'r2', text: '둘째 규칙', language: null, createdAt: '2026-10-20' },
      { id: 'r1', text: '첫째 규칙', language: null, createdAt: '2026-10-21' }
    ]
    const prompt = buildSystemPrompt(config({ styleRules: rules }), 'en')
    expect(prompt.indexOf('첫째 규칙')).toBeLessThan(prompt.indexOf('둘째 규칙'))
  })

  it('모든 언어 규칙과 그 언어의 규칙만 넣는다. 언어별 규칙이 앞선다고 밝힌다', () => {
    const rule = (id: string, text: string, language: string | null) => ({ id, text, language, createdAt: '' })
    const styleRules = [rule('r3', 'Title Case', 'en'), rule('r2', '공통', null), rule('r1', '敬語', 'ja')]
    const english = buildSystemPrompt(config({ styleRules }), 'en')
    expect(english).toContain(
      '# Style rules\n## All languages\n- 공통\n\n## en (English) only (these win over the rules for all languages)\n- Title Case'
    )
    expect(english).not.toContain('敬語')
    // 그 언어의 규칙이 없으면 소제목 없이 지금까지와 같은 목록
    expect(buildSystemPrompt(config({ styleRules }), 'fr')).toMatch(/# Style rules\n- 공통$/)
  })

  it('다른 언어의 규칙을 고쳐도 이 언어의 고정 부분은 그대로다(프롬프트 캐싱)', () => {
    const rules = (text: string) => [
      { id: 'r1', text: '공통', language: null, createdAt: '' },
      { id: 'r2', text, language: 'ja', createdAt: '' }
    ]
    expect(buildSystemPrompt(config({ styleRules: rules('敬語') }), 'en')).toBe(
      buildSystemPrompt(config({ styleRules: rules('常体') }), 'en')
    )
  })

  it('게임 소개와 톤 가이드를 넣고, 비어 있으면 표시한다', () => {
    const filled = buildSystemPrompt(
      config({ game: { genre: 'RPG', intro: '바벨탑을 오르는 이야기', toneGuide: '담담하게' } }),
      'en'
    )
    expect(filled).toContain('바벨탑을 오르는 이야기')
    expect(filled).toContain('Genre: RPG')
    expect(filled).toContain('담담하게')
    expect(buildSystemPrompt(config(), 'en')).toContain('(not provided)')
  })
})

describe('buildBatchPrompt', () => {
  it('모든 키를 담고 빈 열은 뺀다', () => {
    const prompt = buildBatchPrompt([row('a', { context: '버튼' }), row('b')], [])
    expect(prompt).toContain('"key": "a"')
    expect(prompt).toContain('"context": "버튼"')
    expect(prompt).toContain('"key": "b"')
    expect(prompt).not.toContain('"ui_type"')
    expect(prompt).toContain('# Strings (2)')
  })

  it('용어가 없으면 none', () => {
    expect(buildBatchPrompt([row('a')], [])).toContain('(none)')
  })

  it('넘겨 받은 용어만 넣는다', () => {
    const prompt = buildBatchPrompt([row('a')], [{ term: '물약', translation: 'Potion', note: '', strict: false }])
    expect(prompt).toContain('- 물약 → Potion')
  })
})

describe('buildRerollPrompt', () => {
  it('배치 프롬프트 형식에 현재 번역과 검토자 지시를 붙인다', () => {
    const prompt = buildRerollPrompt(row('k1'), [], { text: 'Old', previousSource: null }, '  더 짧게  ')
    expect(prompt.startsWith(buildBatchPrompt([row('k1')], []))).toBe(true)
    expect(prompt).toContain('# Current translation\nOld')
    expect(prompt).toContain('# Reviewer request\n더 짧게')
    expect(prompt).not.toContain('has changed since')
  })

  it('원문이 바뀐 행은 번역이 보고 쓴 원문을 함께 준다', () => {
    const prompt = buildRerollPrompt(row('k1'), [], { text: 'Old', previousSource: '옛 원문' }, '')
    expect(prompt).toContain('has changed since)\n옛 원문')
    expect(prompt).toContain('Offer a better alternative')
  })

  it('번역이 없으면 (none)', () => {
    expect(buildRerollPrompt(row('k1'), [], null, '')).toContain('# Current translation\n(none)')
  })
})
