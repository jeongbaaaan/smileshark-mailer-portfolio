/**
 * 템플릿 변수 치환 엔진 (순수 함수).
 *
 * 변수 토큰 형식: `{{키}}`. 키에는 한국어·공백 허용 (예: `{{고객사명}}`, `{{미팅 제안 월}}`).
 * 중괄호 `{`·`}` 자체는 키에 포함할 수 없다.
 *
 * 발송 모델이 "작성 보조(핸드오프)"이므로(ADR-0011) 이 모듈은 **포맷 중립적**이다 —
 * 순수 문자열 치환만 수행하고, HTML escape·DOM 주입은 호출부(크롬 확장 R3)의 책임이다.
 * 서버(미리보기)와 확장(주입)이 동일 결과를 얻도록 shared에 둔다.
 */

const TOKEN_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** 텍스트에 등장하는 변수 키를 등장 순서대로, 중복 없이 반환. */
export function extractVariableKeys(text: string): string[] {
  const seen = new Set<string>();
  const keys: string[] = [];
  for (const match of text.matchAll(TOKEN_RE)) {
    const key = (match[1] ?? '').trim();
    if (key.length === 0 || seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
  }
  return keys;
}

/**
 * `{{키}}`를 값으로 치환. `values`에 없는 키는 **원형(`{{키}}`)을 유지**한다 —
 * 사용자가 Gmail 작성창에서 미입력 변수를 눈으로 즉시 알아채도록 하기 위함.
 */
export function renderString(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(TOKEN_RE, (whole, rawKey: string) => {
    const value = values[rawKey.trim()];
    return value === undefined ? whole : value;
  });
}

/** 텍스트에 필요한 변수 중 값이 비어있는(미정의 또는 공백) 키 목록. */
export function findMissingKeys(
  text: string,
  values: Record<string, string>,
): string[] {
  return extractVariableKeys(text).filter((key) => {
    const value = values[key];
    return value === undefined || value.trim().length === 0;
  });
}

export interface RenderedEmail {
  subject: string;
  body: string;
  /** 제목·본문을 통틀어 값이 채워지지 않은 변수 키. UI가 발송 전 경고에 사용. */
  missing: string[];
}

/** 제목·본문 템플릿을 한 번에 렌더링하고 미충족 변수를 집계. */
export function renderEmail(input: {
  subjectTemplate: string;
  bodyTemplate: string;
  values: Record<string, string>;
}): RenderedEmail {
  const { subjectTemplate, bodyTemplate, values } = input;
  const missing = new Set<string>([
    ...findMissingKeys(subjectTemplate, values),
    ...findMissingKeys(bodyTemplate, values),
  ]);
  return {
    subject: renderString(subjectTemplate, values),
    body: renderString(bodyTemplate, values),
    missing: [...missing],
  };
}
