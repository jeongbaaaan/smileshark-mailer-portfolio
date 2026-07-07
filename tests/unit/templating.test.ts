import { describe, it, expect } from 'vitest';
import {
  extractVariableKeys,
  renderString,
  findMissingKeys,
  renderEmail,
} from '@shared/templating';

describe('templating', () => {
  describe('extractVariableKeys', () => {
    it('extracts keys in order, deduped', () => {
      const text = '{{고객사명}}의 {{담당자명}}님, {{고객사명}} 관련';
      expect(extractVariableKeys(text)).toEqual(['고객사명', '담당자명']);
    });

    it('trims whitespace inside braces and allows spaces in keys', () => {
      expect(extractVariableKeys('{{ 고객사명 }} {{미팅 제안 월}}')).toEqual([
        '고객사명',
        '미팅 제안 월',
      ]);
    });

    it('returns empty array when no tokens', () => {
      expect(extractVariableKeys('plain text, no vars')).toEqual([]);
    });

    it('ignores empty braces', () => {
      expect(extractVariableKeys('{{}} and {{  }}')).toEqual([]);
    });
  });

  describe('renderString', () => {
    it('replaces known keys', () => {
      const out = renderString('{{고객사명}}의 {{담당자명}}님', {
        고객사명: '메가존',
        담당자명: '홍길동',
      });
      expect(out).toBe('메가존의 홍길동님');
    });

    it('leaves unknown keys intact so the user notices in Gmail', () => {
      const out = renderString('{{고객사명}} / {{제안월}}', { 고객사명: '메가존' });
      expect(out).toBe('메가존 / {{제안월}}');
    });

    it('replaces all occurrences of a repeated key', () => {
      const out = renderString('{{x}}-{{x}}-{{x}}', { x: 'A' });
      expect(out).toBe('A-A-A');
    });

    it('does not treat $ in values as replacement patterns', () => {
      const out = renderString('{{v}}', { v: '$100 & $&' });
      expect(out).toBe('$100 & $&');
    });

    it('replaces with empty string when value is explicitly empty', () => {
      expect(renderString('a{{v}}b', { v: '' })).toBe('ab');
    });
  });

  describe('findMissingKeys', () => {
    it('reports keys with no value or blank value', () => {
      const text = '{{a}} {{b}} {{c}}';
      const missing = findMissingKeys(text, { a: 'x', b: '   ' });
      expect(missing.sort()).toEqual(['b', 'c']);
    });

    it('returns empty when all filled', () => {
      expect(findMissingKeys('{{a}}', { a: 'x' })).toEqual([]);
    });
  });

  describe('renderEmail', () => {
    it('renders subject + body and aggregates missing across both', () => {
      const result = renderEmail({
        subjectTemplate: '[스마일샤크] {{고객사명}} 제안',
        bodyTemplate: '{{담당자명}}님, {{제안월}} 미팅 어떠신가요',
        values: { 고객사명: '메가존', 담당자명: '홍길동' },
      });
      expect(result.subject).toBe('[스마일샤크] 메가존 제안');
      expect(result.body).toBe('홍길동님, {{제안월}} 미팅 어떠신가요');
      expect(result.missing).toEqual(['제안월']);
    });

    it('missing is empty when everything is provided', () => {
      const result = renderEmail({
        subjectTemplate: '{{a}}',
        bodyTemplate: '{{b}}',
        values: { a: '1', b: '2' },
      });
      expect(result.missing).toEqual([]);
    });
  });
});
