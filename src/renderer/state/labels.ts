import { englishLanguageName, koreanLanguageName } from '@core/project/languages'
import type { Messages, UiLanguage } from '@shared/i18n'
import { TranslationStatus } from '@shared/schema/project'

/** 번역 상태 이름. CSV 에서 읽은 모르는 값은 그대로 보여 준다 */
export function statusLabel(status: string, t: Messages): string {
  const parsed = TranslationStatus.safeParse(status)
  return parsed.success ? t.status[parsed.data] : status
}

/** 화면 언어로 쓴 언어 이름. 모르는 코드면 빈 글자 */
export function languageName(code: string, uiLanguage: UiLanguage): string {
  return uiLanguage === 'ko' ? koreanLanguageName(code) : englishLanguageName(code)
}

/** 스타일 규칙의 적용 언어. 언어면 코드와 이름(`en 영어`), null 이면 "모든 언어" */
export function ruleLanguageLabel(language: string | null, uiLanguage: UiLanguage, t: Messages): string {
  return language === null ? t.ruleLanguage.all : `${language} ${languageName(language, uiLanguage)}`.trimEnd()
}
