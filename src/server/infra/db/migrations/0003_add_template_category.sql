-- ============================================================
-- 0003_add_template_category.sql
-- ADR-0013: 템플릿을 생애주기 단계로 그룹핑하기 위한 category 컬럼 추가.
-- enum(첫접촉/미팅후속/제안/계약/온보딩/운영/최적화/갱신/공지/기타)은
-- 서비스 계층에서 검증한다(DB CHECK 대신 — 값 추가 시 마이그레이션 없이 유연).
-- 기존 시드 템플릿("AWS 파트너십 미팅 공유")은 미팅후속으로 분류.
-- ============================================================

ALTER TABLE template ADD COLUMN category TEXT NOT NULL DEFAULT '기타';

UPDATE template SET category = '미팅후속' WHERE name = 'AWS 파트너십 미팅 공유';
