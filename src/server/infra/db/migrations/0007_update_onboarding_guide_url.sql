-- ============================================================
-- 0007_update_onboarding_guide_url.sql
-- 0006에서 임시 placeholder로 넣은 조직 가입 가이드 링크를 확정 URL로 교체.
-- (적용된 마이그레이션 0006은 재작성하지 않고 append-only로 갱신 — 신규/기존 DB 수렴)
-- REPLACE로 href만 치환해 본문 나머지는 그대로 둔다.
-- 참고: 이 저장소는 포트폴리오 공개용 사본이라 실제 헬프센터 URL 대신 예시 URL을 사용한다.
-- ============================================================

UPDATE template
SET body_html_template = REPLACE(
  body_html_template,
  'https://smileshark.kr/guide/org-invite',
  'https://smileshark.kr/support/org-invite-guide'
)
WHERE name = '계정 초대 링크·후속 절차 안내';
