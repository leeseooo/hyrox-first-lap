import { describe, expect, it } from 'vitest';
import { SignBudget } from './signs.js';

// 간판 아틀라스 대역: 어떤 글자가 어떤 종류로 그려졌는지만 적는다.
function fakeAtlas() {
  const drawn = [];
  return {
    drawn,
    slot(text, kind) {
      drawn.push([kind, text]);
      return drawn.length - 1;
    },
    uv: (i) => i,
  };
}

describe('SignBudget 판 글자', () => {
  it('도로명판은 실제 이름이 들어와도 ROAD 나 ALLEY 로만 그린다', () => {
    const atlas = fakeAtlas();
    const b = new SignBudget(atlas);
    b.uv('가짜대로', 'plate');
    b.uv('가짜대로3번길', 'plate');
    b.uv('가짜대로7번길', 'plate'); // 같은 글자는 한 칸을 같이 쓴다
    expect(atlas.drawn).toEqual([
      ['plate', 'ROAD'],
      ['plate', 'ALLEY'],
    ]);
  });

  it('정류장 판은 이름 대신 정류장', () => {
    const atlas = fakeAtlas();
    const b = new SignBudget(atlas);
    b.uv('가짜정류장', 'bus');
    expect(atlas.drawn).toEqual([['bus', '정류장']]);
  });

  it('가게 간판 글자는 그대로 둔다', () => {
    const atlas = fakeAtlas();
    new SignBudget(atlas).uv('가짜편의점', 'shop');
    expect(atlas.drawn).toEqual([['shop', '가짜편의점']]);
  });
});
