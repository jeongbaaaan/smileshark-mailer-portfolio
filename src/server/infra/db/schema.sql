-- ============================================================
-- schema.sql — Postgres 통합 스키마 (ADR-0015)
-- SQLite 마이그레이션 0001~0008을 현재 최종 상태로 통합. 신규 DB라 이력 보존 불필요.
-- 부팅 시 idempotent하게 실행(CREATE TABLE IF NOT EXISTS, 시드는 ON CONFLICT DO NOTHING).
-- SQLite 마이그레이션 파일은 git 이력에 보존.
-- ============================================================

CREATE TABLE IF NOT EXISTS customer (
    id               SERIAL PRIMARY KEY,
    company_name     TEXT NOT NULL,
    domain           TEXT,
    aws_account_id   TEXT,
    notes            TEXT,
    stage            TEXT,
    next_action      TEXT,
    next_action_date TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_customer_company_name ON customer(company_name);

CREATE TABLE IF NOT EXISTS contact (
    id           SERIAL PRIMARY KEY,
    customer_id  INTEGER NOT NULL REFERENCES customer(id) ON DELETE CASCADE,
    name         TEXT NOT NULL,
    email        TEXT NOT NULL CHECK (email LIKE '%@%'),
    role         TEXT,
    phone        TEXT,
    is_primary   BOOLEAN NOT NULL DEFAULT false,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_contact_customer ON contact(customer_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_contact_email ON contact(email);

CREATE TABLE IF NOT EXISTS cc_preset (
    id          SERIAL PRIMARY KEY,
    name        TEXT NOT NULL UNIQUE,
    emails      TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS attachment (
    id           SERIAL PRIMARY KEY,
    display_name TEXT NOT NULL,
    file_path    TEXT NOT NULL,
    size_bytes   INTEGER NOT NULL CHECK (size_bytes >= 0),
    mime_type    TEXT NOT NULL,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS template (
    id                   SERIAL PRIMARY KEY,
    name                 TEXT NOT NULL UNIQUE,
    subject_template     TEXT NOT NULL,
    body_html_template   TEXT NOT NULL,
    variables_schema     TEXT NOT NULL DEFAULT '[]',
    category             TEXT NOT NULL DEFAULT '기타',
    default_cc_preset_id INTEGER REFERENCES cc_preset(id) ON DELETE SET NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS template_attachment (
    template_id   INTEGER NOT NULL REFERENCES template(id)   ON DELETE CASCADE,
    attachment_id INTEGER NOT NULL REFERENCES attachment(id) ON DELETE CASCADE,
    PRIMARY KEY (template_id, attachment_id)
);

CREATE TABLE IF NOT EXISTS send_history (
    id               SERIAL PRIMARY KEY,
    customer_id      INTEGER REFERENCES customer(id) ON DELETE SET NULL,
    contact_id       INTEGER REFERENCES contact(id)  ON DELETE SET NULL,
    template_id      INTEGER REFERENCES template(id) ON DELETE SET NULL,
    subject_rendered TEXT NOT NULL,
    gmail_message_id TEXT,
    gmail_thread_id  TEXT,
    cc_emails        TEXT NOT NULL DEFAULT '[]',
    status           TEXT NOT NULL CHECK (status IN ('sent','failed','retrying')),
    error_message    TEXT,
    to_email         TEXT,
    to_name          TEXT,
    sent_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_history_contact ON send_history(contact_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_history_status  ON send_history(status);

CREATE TABLE IF NOT EXISTS send_history_attachment (
    send_history_id INTEGER NOT NULL REFERENCES send_history(id) ON DELETE CASCADE,
    attachment_id   INTEGER NOT NULL REFERENCES attachment(id)   ON DELETE RESTRICT,
    PRIMARY KEY (send_history_id, attachment_id)
);

-- ── 시드 템플릿 (idempotent) ──────────────────────────────────────────────────

INSERT INTO template (name, subject_template, body_html_template, category, variables_schema)
VALUES (
  'AWS 파트너십 미팅 공유',
  '[스마일샤크] {{고객사명}} AWS 파트너십 미팅 내용 공유드립니다',
  '<p>안녕하세요, {{담당자명}} 님.</p>
<p>스마일샤크 Account Manager {{발신자명}}입니다.<br>
지난 미팅에서 논의된 내용을 정리해 공유드립니다.</p>
<p><strong>[미팅 주요 내용]</strong></p>
<ul>
  <li><mark data-color="#fef08a" style="background-color: #fef08a; color: inherit">AWS 파트너 프로그램 혜택 안내</mark> — 기술 지원·크레딧·교육 포함</li>
  <li>현재 인프라 비용 절감 방안: <s>온디맨드 100% 운영</s> → Savings Plans 전환 검토</li>
  <li>스마일샤크 MSP 서비스 범위 및 SLA 조건</li>
</ul>
<p><strong>[다음 단계]</strong></p>
<ol>
  <li>{{고객사명}} 측 AWS 계정 현황 공유 (콘솔 접근 또는 Cost Explorer 스크린샷)</li>
  <li>스마일샤크에서 비용 절감 시뮬레이션 후 제안서 발송 (2주 내)</li>
  <li>제안서 검토 후 미팅 2차 일정 조율</li>
</ol>
<p>추가 문의사항은 언제든지 연락 주십시오.<br>감사합니다.</p>',
  '미팅후속',
  '[]'
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO template (name, subject_template, body_html_template, category, variables_schema)
VALUES (
  'AWS 파트너 제안·미팅 요청',
  '[스마일샤크] {{고객사명}} AWS 파트너 혜택 안내 및 미팅 제안',
  '<p>안녕하세요. {{고객사명}}의 {{담당자명}}님.<br>AWS 공식 파트너 스마일샤크 김민준입니다.</p>
<p>AWS 파트너 제안을 위해 서면으로 인사드립니다.</p>
<p>저희는 AWS 파트너사로, 다양한 기업에 기술 및 비용 지원을 드리고 있습니다.</p>
<p>현재 AWS를 활용하고 계시거나 새롭게 클라우드 도입을 검토 중이신지 여쭈어 봅니다.</p>
<p>{{고객사명}}에 적용 가능한 혜택 안내드리기 위해<br>20분 정도의 가벼운 온/오프라인 커피챗을 요청드립니다.</p>
<p>{{고객사명}}에 제안드릴 수 있는 부분은 대략적으로 아래와 같습니다.</p>
<p>✅ 무상지원 현황<br>1) AWS 기술 지원 및 크레딧 프로그램<br>2) 기술 담당자와 컨설팅 미팅<br>3) 인프라 현황 점검 프로그램<br>4) 파트너사를 통한 추가 크레딧 지원</p>
<p>{{제안월}} 중으로 편하신 일정 2~3개 전달주시면 일정 조율하여 회신드리겠습니다.</p>
<p>가볍게 정보 공유하는 자리로 생각해주셔도 좋습니다.</p>
<p>그 외 궁금하신 사항 있다면 언제든지 말씀 부탁드립니다.</p>',
  '첫접촉',
  '[{"key":"고객사명","label":"고객사명","required":true,"type":"text"},{"key":"담당자명","label":"담당자명","required":true,"type":"text"},{"key":"제안월","label":"미팅 제안 월","required":true,"type":"text"}]'
)
ON CONFLICT (name) DO NOTHING;

INSERT INTO template (name, subject_template, body_html_template, category, variables_schema)
VALUES (
  '계정 초대 링크·후속 절차 안내',
  '[스마일샤크] {{고객사명}} 계정 초대 링크 발송 / 후속 절차 안내',
  '<p>안녕하세요, {{고객사명}} {{담당자명}}님.<br>스마일샤크 김민준입니다.</p>
<p>설문 공유 감사드립니다.</p>
<p>설문해 주신 계정으로 링크 초대 발송해 드렸습니다.<br>아래 가이드를 참고하시어 링크 수락을 진행해 주시기를 부탁드립니다.</p>
<p>👉 <a href="https://smileshark.kr/support/org-invite-guide">조직 가입 가이드 바로가기</a></p>
<p>📌 링크 수락 이후 후속 단계 및 안내 사항</p>
<p><strong>1) 웰컴 메일 발송 (수락 후 2일 이내)</strong><br>링크 수락이 확인되면, 영업일 기준 2일 이내에 서비스 이용을 위한 웰컴 메일 발송</p>
<p><strong>2) 빌링 솔루션 이용 안내</strong><br>향후 빌링 내역은 별도 솔루션을 통해 확인</p>
<p><strong>3) 데이터 수집 시간 안내</strong><br>수락 직후에는 아직 데이터가 수집되지 않은 상태입니다. 정상적으로 데이터를 확인하시기까지 약 2일 정도의 시간이 소요되는 점 미리 안내해 드립니다.</p>
<p>그 외 문의는 편히 말씀 주세요.</p>
<p>감사합니다.</p>',
  '온보딩',
  '[{"key":"고객사명","label":"고객사명","required":true,"type":"text"},{"key":"담당자명","label":"담당자명(고객명)","required":true,"type":"text"}]'
)
ON CONFLICT (name) DO NOTHING;
