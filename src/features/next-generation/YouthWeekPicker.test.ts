import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import YouthWeekPicker from './YouthWeekPicker';

function render(selectedDate: Date) {
  return renderToStaticMarkup(createElement(YouthWeekPicker, {
    selectedDate, today: new Date(2027, 0, 3, 10), onSelect: () => {},
  }));
}

describe('청년부 맥체인 주간 선택기', () => {
  it('연도가 바뀌어도 12월 27일부터 1월 2일까지 같은 주로 표시한다', () => {
    const html = render(new Date(2027, 0, 1));
    expect(html).toContain('12월 27일 일요일');
    expect(html).toContain('1월 2일 토요일');
    expect(html).toContain('1월 1일 금요일" aria-pressed="true"');
    expect(html).not.toContain('1월 3일 일요일');
    expect(html).not.toContain(' disabled=""');
  });

  it('1월 3일에는 오늘만 선택할 수 있고 이후 날짜와 다음 주를 잠근다', () => {
    const html = render(new Date(2027, 0, 3));
    expect(html).toContain('max="2027-01-03"');
    expect(html).toContain('1월 3일 일요일" aria-pressed="true" aria-current="date"');
    expect(html).toMatch(/aria-label="다음 주"[^>]* disabled=""/);
    expect(html).not.toMatch(/aria-label="지난주"[^>]* disabled=""/);
    expect(html.match(/aria-pressed="false"[^>]* disabled=""/g)).toHaveLength(6);
  });
});
