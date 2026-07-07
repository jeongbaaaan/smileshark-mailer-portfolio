-- ============================================================
-- 0008_customer_pipeline_fields.sql
-- ADR-0014: 개인용 파이프라인 — 고객사에 단계 필드 부여(딜 엔티티 없음).
-- stage가 NULL이면 파이프라인 밖(콜드). 초도미팅 성사 시 stage를 부여해 승격.
-- 단계 enum(초도미팅/제안/계약/온보딩/운영/보류/실주)은 서비스 계층에서 검증.
-- next_action_date는 'YYYY-MM-DD' 문자열.
-- ============================================================

ALTER TABLE customer ADD COLUMN stage TEXT;
ALTER TABLE customer ADD COLUMN next_action TEXT;
ALTER TABLE customer ADD COLUMN next_action_date TEXT;
