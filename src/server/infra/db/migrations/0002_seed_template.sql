-- ============================================================
-- 0002_seed_template.sql
-- "AWS 파트너십 미팅 공유" 시드 템플릿.
-- 실제 메일 구조를 반영한 HTML: 볼드 섹션 헤더, 노란 하이라이트,
-- 취소선, 하이퍼링크, 표, 번호 리스트 포함.
-- Slice 4+ 에서 {{변수}} 치환 로직이 추가되기 전까지는 텍스트로만 처리됨.
-- ============================================================

INSERT INTO template (name, subject_template, body_html_template, variables_schema)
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

<p><strong>[AWS MSP 계약 프로세스]</strong></p>
<table>
  <tbody>
    <tr>
      <th>단계</th>
      <th>내용</th>
      <th>담당</th>
      <th>예상 기간</th>
    </tr>
    <tr>
      <td>1. 니즈 파악</td>
      <td>현재 인프라 현황 및 요구사항 수집</td>
      <td>스마일샤크 AM</td>
      <td>1주</td>
    </tr>
    <tr>
      <td>2. 제안서 제출</td>
      <td>비용 절감 시뮬레이션 + 서비스 범위 확정</td>
      <td>스마일샤크 SA</td>
      <td>1~2주</td>
    </tr>
    <tr>
      <td>3. 계약 검토</td>
      <td>MSP 계약서 법무 검토</td>
      <td>양사 법무</td>
      <td>1~2주</td>
    </tr>
    <tr>
      <td>4. 온보딩</td>
      <td>AWS 계정 이전 및 모니터링 설정</td>
      <td>스마일샤크 기술팀</td>
      <td>1~2주</td>
    </tr>
  </tbody>
</table>

<p><strong>[다음 단계]</strong></p>
<ol>
  <li>{{고객사명}} 측 AWS 계정 현황 공유 (콘솔 접근 또는 Cost Explorer 스크린샷)</li>
  <li>스마일샤크에서 비용 절감 시뮬레이션 후 제안서 발송 (2주 내)</li>
  <li>제안서 검토 후 미팅 2차 일정 조율</li>
</ol>

<p>추가 문의사항은 언제든지 연락 주십시오.<br>
감사합니다.</p>

<p>—<br>
<strong>{{발신자명}}</strong><br>
Account Manager, <a href="https://smileshark.kr">스마일샤크</a><br>
<a href="https://smileshark.kr/about">회사소개서</a> | <a href="https://smileshark.kr/cases">고객사례집</a> | <a href="https://smileshark.kr/support">테크서포트</a></p>',
  '[]'
);
