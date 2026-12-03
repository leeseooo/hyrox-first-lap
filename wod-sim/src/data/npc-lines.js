// NPC 대사. 사람마다 운동 전(before)과 운동 후(after) 두 묶음이 있고 E 를 누를 때마다 다음 줄이 나온다(끝나면 처음으로 돈다).
// 운동 후는 운동 장면에서 박스로 돌아온 뒤부터 박스를 떠날 때까지다(world/box-phase.js).
// 한 줄은 짧게(두 문장 안쪽) 쓴다. 가상의 인물이라 실제 이름과 가게 이름은 쓰지 않는다.
// 지문은 괄호로 감싼다. 캐슈는 말을 못 하니 소리와 몸짓을 글로 적는다.

export const PHASES = ['before', 'after'];

export const NPC_LINES = {
  seungwoo: {
    before: ['안녕하십니까.', '오 언제 왔어요? 오는걸 못봤는데?'],
    after: [
      '별로 안 힘들어 보이는데요? 운동 제대로 안했죠!',
      '또 도망가기 전에 오운완 사진 빨리 찍으시죠!',
    ],
  },
  sanghyun: {
    before: [
      '...오셨어요.',
      '오늘 좀 피곤해보이는데요?',
      '오늘 좀 안 피곤해보이네요?',
      '좀 살빠지신 것 같은데요?',
    ],
    after: ['(손을 들어 하이파이브) 나이스.', '이번주 언제 올거에요?'],
  },
  jeonga: {
    before: [
      '왔어~?',
      '아이고~',
      '아... 안녕하세요~ 저는 그냥 조용히 하고 있을게요~',
      '오늘은 사람이 좀 많네요~ 좋아요~',
    ],
    after: [
      '고생했어요~ 오늘 되게 열심히 하던데요~',
      '물 많이 마셔요~ 땀 아직 많이 나잖아요~',
      '조심히 들어가요~ 다음에 또 봐요~',
    ],
  },
  chaewon: {
    before: [
      '어 왔어~?',
      '왜 이렇게 오랜만에 보는 것 같지?',
      '근육 많이 풀어주고 들어가요',
      '이번 주 언제와!',
    ],
    after: ['잘가용~', '주말 잘 보내용~'],
  },
  cashew: {
    before: ['(꼬리를 흔든다) 멍!', '(채원 쪽을 한 번 보고 다시 당신을 본다) 낑...'],
    after: ['(앞발을 들고 올려다본다) 왈왈!', '(귀를 쫑긋 세운다) 멍멍!'],
  },
};

export function linesOf(id, phase = 'before') {
  return NPC_LINES[id]?.[phase] ?? [];
}

// 몇 번째 줄을 보여 줄지. n 이 몇 번이든 돌아서 범위 안에 들어온다.
export function lineAt(id, n, phase = 'before') {
  const list = linesOf(id, phase);
  if (list.length === 0) return '';
  return list[((n % list.length) + list.length) % list.length];
}
