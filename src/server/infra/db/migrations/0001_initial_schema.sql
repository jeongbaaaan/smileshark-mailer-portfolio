-- ============================================================
-- 0001_initial_schema.sql
-- 전체 스키마를 한 번에 생성. Slice 1에서는 customer/contact만 사용하지만,
-- 향후 슬라이스에서 추가 마이그레이션 없이 바로 사용할 수 있도록 모두 정의한다.
-- 외래키 참조 순서를 고려해 cc_preset/attachment를 template보다 먼저 정의.
-- ============================================================

CREATE TABLE customer (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    company_name    TEXT NOT NULL,
    domain          TEXT,
    aws_account_id  TEXT,
    notes           TEXT,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_customer_company_name ON customer(company_name);


CREATE TABLE contact (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id     INTEGER NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
    name            TEXT NOT NULL,
    email           TEXT NOT NULL CHECK(email LIKE '%@%'),
    role            TEXT,
    phone           TEXT,
    is_primary      INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0, 1)),
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_contact_customer ON contact(customer_id);
CREATE UNIQUE INDEX idx_contact_email ON contact(email);


CREATE TABLE cc_preset (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL UNIQUE,
    emails          TEXT NOT NULL,           -- JSON 배열로 직렬화된 이메일 목록
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE attachment (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    display_name    TEXT NOT NULL,
    file_path       TEXT NOT NULL,
    size_bytes      INTEGER NOT NULL CHECK(size_bytes >= 0),
    mime_type       TEXT NOT NULL,
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE template (
    id                      INTEGER PRIMARY KEY AUTOINCREMENT,
    name                    TEXT NOT NULL UNIQUE,
    subject_template        TEXT NOT NULL,
    body_html_template      TEXT NOT NULL,
    variables_schema        TEXT NOT NULL DEFAULT '[]',
    default_cc_preset_id    INTEGER REFERENCES cc_preset(id) ON DELETE SET NULL,
    created_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at              DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);


CREATE TABLE template_attachment (
    template_id     INTEGER NOT NULL REFERENCES template(id)   ON DELETE CASCADE,
    attachment_id   INTEGER NOT NULL REFERENCES attachment(id) ON DELETE CASCADE,
    PRIMARY KEY (template_id, attachment_id)
);


CREATE TABLE send_history (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id         INTEGER REFERENCES customer(id) ON DELETE SET NULL,
    contact_id          INTEGER REFERENCES contact(id)  ON DELETE SET NULL,
    template_id         INTEGER REFERENCES template(id) ON DELETE SET NULL,
    subject_rendered    TEXT NOT NULL,
    gmail_message_id    TEXT,
    gmail_thread_id     TEXT,
    cc_emails           TEXT NOT NULL DEFAULT '[]',
    status              TEXT NOT NULL CHECK(status IN ('sent','failed','retrying')),
    error_message       TEXT,
    sent_at             DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_history_contact ON send_history(contact_id, sent_at);
CREATE INDEX idx_history_status  ON send_history(status);


CREATE TABLE send_history_attachment (
    send_history_id INTEGER NOT NULL REFERENCES send_history(id) ON DELETE CASCADE,
    attachment_id   INTEGER NOT NULL REFERENCES attachment(id)   ON DELETE RESTRICT,
    PRIMARY KEY (send_history_id, attachment_id)
);
