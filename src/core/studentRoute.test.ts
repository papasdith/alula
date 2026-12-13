import { describe, expect, it } from 'vitest';
import {
  buildStudentJoinPath,
  buildStudentKey,
  buildStudentWorkPath,
  parseAppRoute,
} from './studentRoute';

describe('studentRoute', () => {
  it('parses teacher root path', () => {
    expect(parseAppRoute('/')).toEqual({ kind: 'teacher' });
    expect(parseAppRoute('/unknown')).toEqual({ kind: 'teacher' });
  });

  it('parses /l/:workCode student join path', () => {
    expect(parseAppRoute('/l/CHI-842')).toEqual({
      kind: 'student-join',
      workCode: 'CHI-842',
    });
    expect(parseAppRoute('/l/CHI-842/')).toEqual({
      kind: 'student-join',
      workCode: 'CHI-842',
    });
  });

  it('parses /l/:workCode/:studentKey with URL-encoded Chinese name', () => {
    const path = buildStudentWorkPath('CHI-842', '05 陳大文');
    expect(path).toBe('/l/CHI-842/05%20%E9%99%B3%E5%A4%A7%E6%96%87');
    expect(parseAppRoute(path)).toEqual({
      kind: 'student-work',
      workCode: 'CHI-842',
      studentKey: '05 陳大文',
    });
  });

  it('builds normalized student keys consistently', () => {
    expect(buildStudentKey('5', '陳大文')).toBe('05 陳大文');
    expect(buildStudentKey('12', '  林詩雅  ')).toBe('12 林詩雅');
    expect(buildStudentKey('', '張志豪')).toBe('張志豪');
    expect(buildStudentJoinPath('CHI-101')).toBe('/l/CHI-101');
  });
});
