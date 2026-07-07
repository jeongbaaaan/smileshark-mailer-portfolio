-- ============================================================
-- 0005_history_recipient_columns.sql
-- 핸드오프 발송 이력(수동 "보냄 표시")을 위한 수신자 컬럼 추가.
-- 앱이 발송 주체가 아니므로 gmail_message_id는 없지만(ADR-0011), 누구에게
-- 보냈는지는 기록해야 한다. 콜드메일은 DB에 없는 주소일 수 있어 to_email을 직접 저장.
-- to_email이 기존 contact.email과 일치하면 서비스에서 contact_id로 매칭한다.
-- ============================================================

ALTER TABLE send_history ADD COLUMN to_email TEXT;
ALTER TABLE send_history ADD COLUMN to_name TEXT;
