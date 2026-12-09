// HYROX rules quiz bank, season 26/27. Every question was checked by hand against the official
// rulebook PDFs listed in SOURCES (read 2026-12-09, from https://hyrox.com/rulebook/). The wording is
// our own, not copied from the rulebook. `page` is the PDF page number, which matches the printed
// footer. Questions whose answer the rulebook leaves unclear were left out (chalk, Roxzone length,
// mixed weights, wristband colours, DNF against DQ, spitting): see the Step 6 report.
//
// A new season adds its own questions with a new `season`; old ones stay, labelled with their
// season, so they never read as the current rules.

export const QUIZ_VERSION = 1;

export const SOURCES = {
  'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf': 'HYROX Single Rulebook',
  'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf': 'HYROX Doubles Rulebook',
  'https://maintain.hyrox.com/rulebooks/HYROX_RulebookRelay_EN.pdf': 'HYROX Team Relay Rulebook',
};

export const QUESTIONS = [
  {
    id: 'basics-total-run-distance',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'How far do you run in total during a HYROX race?',
      ko: 'HYROX 한 경기에서 달리는 거리는 모두 몇 km일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '4 km',
          ko: '4km',
        },
      },
      {
        id: 'b',
        text: {
          en: '6 km',
          ko: '6km',
        },
      },
      {
        id: 'c',
        text: {
          en: '8 km',
          ko: '8km',
        },
      },
      {
        id: 'd',
        text: {
          en: '10 km',
          ko: '10km',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Eight runs of about 1 km each, one before every station, add up to 8 km.',
      ko: '스테이션 앞마다 약 1km씩, 8번을 달려서 모두 8km예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '1 Concept',
    page: 4,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-min-age',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What is the minimum age to take part in a HYROX event?',
      ko: 'HYROX 대회에 나가려면 대회 당일 기준 최소 몇 살이어야 할까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '14',
          ko: '14세',
        },
      },
      {
        id: 'b',
        text: {
          en: '16',
          ko: '16세',
        },
      },
      {
        id: 'c',
        text: {
          en: '18',
          ko: '18세',
        },
      },
      {
        id: 'd',
        text: {
          en: '21',
          ko: '21세',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Racers must be at least 16 on the day of the race.',
      ko: '대회 당일에 만 16세 이상이면 참가할 수 있어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '2.2 Preconditions for participation',
    page: 5,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-singles-division-count',
    season: '26/27',
    division: 'singles',
    category: 'basics',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'How many divisions does the HYROX Single race offer?',
      ko: 'HYROX 싱글에는 디비전이 몇 개 있을까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Two',
          ko: '2개',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Three',
          ko: '3개',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Four',
          ko: '4개',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Five',
          ko: '5개',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Four divisions: Women, Women Pro, Men and Men Pro.',
      ko: '여자, 여자 프로, 남자, 남자 프로까지 4개예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '4.1 HYROX Divisions',
    page: 8,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-fast-lane-pace',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'On the run course, who must use the Fast Lane?',
      ko: '러닝 코스에서 패스트 레인을 꼭 써야 하는 사람은 누구일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Anyone running 3:00/km or faster',
          ko: '1km에 3분 페이스 이내로 달리는 사람',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Only racers in a Pro division',
          ko: '프로 디비전 선수만',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Anyone running 4:00/km or faster',
          ko: '1km에 4분 페이스 이내로 달리는 사람',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Anyone running 5:00/km or faster',
          ko: '1km에 5분 페이스 이내로 달리는 사람',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'A pace of 4 minutes per km or faster means the Fast Lane. Everyone else stays in the Running Lane.',
      ko: '1km에 4분 이내로 달리면 패스트 레인이에요. 나머지는 러닝 레인을 써요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '7.2 Running',
    page: 23,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-last-station',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'Which station is station 8, the last one before the finish?',
      ko: '피니시 직전, 8번째이자 마지막 스테이션은 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Sandbag Lunges',
          ko: '샌드백 런지',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Wall Balls',
          ko: '월볼',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Rowing',
          ko: '로잉',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Farmers Carry',
          ko: '파머스 캐리',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'The rulebook names station 8 as Wall Balls.',
      ko: '룰북에서 8번 스테이션은 월볼이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.1.2 Completing the stations in the incorrect order',
    page: 43,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-timing-chip-location',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'Where must the timing chip be worn during the race?',
      ko: '경기 중 타이밍 칩은 어디에 차야 할까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'On the wrist',
          ko: '손목',
        },
      },
      {
        id: 'b',
        text: {
          en: 'In the shoe',
          ko: '신발 안',
        },
      },
      {
        id: 'c',
        text: {
          en: 'On the ankle',
          ko: '발목',
        },
      },
      {
        id: 'd',
        text: {
          en: 'On the race number',
          ko: '배번호',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'The chip must be on an ankle. Any other spot can give an invalid or incomplete time.',
      ko: '칩은 발목에 차야 해요. 다른 곳에 차면 기록이 잘못될 수 있어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '11.1 Registration, timing chip and wristbands',
    page: 41,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-headphones',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 1,
    type: 'ox',
    question: {
      en: 'Racers may wear headphones during the race.',
      ko: '경기 중에 헤드폰을 써도 된다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Headphones are on the forbidden list at all times.',
      ko: '헤드폰은 언제나 금지 품목이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '10.2 Forbidden items',
    page: 39,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-permitted-item',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'Which of these items is on the permitted list?',
      ko: '다음 중 허용 목록에 있는 물건은 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Headphones',
          ko: '헤드폰',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Ear plugs',
          ko: '귀마개',
        },
      },
      {
        id: 'c',
        text: {
          en: 'A weightlifting belt',
          ko: '웨이트 벨트',
        },
      },
      {
        id: 'd',
        text: {
          en: 'A body camera',
          ko: '바디 카메라',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Permitted items include knee sleeves, gloves (not grips) and a weightlifting belt. The others are forbidden.',
      ko: '무릎 슬리브, 장갑(그립 제외), 웨이트 벨트는 허용돼요. 나머지는 금지예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '10.1 Clothing and accessories',
    page: 38,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'basics-penalty-window',
    season: '26/27',
    division: 'all',
    category: 'basics',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'Penalties can still be added to a result for up to 48 hours after the event ends.',
      ko: '대회가 끝난 뒤에도 최대 48시간까지는 패널티가 더해질 수 있다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['a'],
    explanation: {
      en: 'Results go out right away, but penalties may be added or changed for up to 48 hours.',
      ko: '결과는 바로 나오지만, 48시간 안에는 패널티가 붙거나 바뀔 수 있어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '4.3 Ranking system',
    page: 10,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-full-order',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'Which list shows the eight stations in the correct race order?',
      ko: '8개 스테이션의 순서가 올바른 것은 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'SkiErg, Sled Push, Sled Pull, Rowing, Burpee Broad Jumps, Farmers Carry, Sandbag Lunges, Wall Balls',
          ko: '스키에르그, 슬레드 푸시, 슬레드 풀, 로잉, 버피 브로드 점프, 파머스 캐리, 샌드백 런지, 월볼',
        },
      },
      {
        id: 'b',
        text: {
          en: 'SkiErg, Sled Pull, Sled Push, Burpee Broad Jumps, Rowing, Farmers Carry, Sandbag Lunges, Wall Balls',
          ko: '스키에르그, 슬레드 풀, 슬레드 푸시, 버피 브로드 점프, 로잉, 파머스 캐리, 샌드백 런지, 월볼',
        },
      },
      {
        id: 'c',
        text: {
          en: 'SkiErg, Sled Push, Sled Pull, Burpee Broad Jumps, Rowing, Farmers Carry, Sandbag Lunges, Wall Balls',
          ko: '스키에르그, 슬레드 푸시, 슬레드 풀, 버피 브로드 점프, 로잉, 파머스 캐리, 샌드백 런지, 월볼',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Rowing, Sled Push, Sled Pull, Burpee Broad Jumps, SkiErg, Farmers Carry, Sandbag Lunges, Wall Balls',
          ko: '로잉, 슬레드 푸시, 슬레드 풀, 버피 브로드 점프, 스키에르그, 파머스 캐리, 샌드백 런지, 월볼',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'The order is SkiErg, Sled Push, Sled Pull, Burpee Broad Jumps, Rowing, Farmers Carry, Sandbag Lunges, Wall Balls.',
      ko: '순서는 스키에르그, 슬레드 푸시, 슬레드 풀, 버피 브로드 점프, 로잉, 파머스 캐리, 샌드백 런지, 월볼이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '4.1 HYROX Divisions (workout table), 8.1 to 8.8',
    page: 8,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-sled-push-women-open',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What is the Sled Push weight (including the sled) for Women Open?',
      ko: '여자 오픈의 슬레드 푸시 무게는 슬레드 포함 몇 kg일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '78 kg',
          ko: '78kg',
        },
      },
      {
        id: 'b',
        text: {
          en: '102 kg',
          ko: '102kg',
        },
      },
      {
        id: 'c',
        text: {
          en: '152 kg',
          ko: '152kg',
        },
      },
      {
        id: 'd',
        text: {
          en: '202 kg',
          ko: '202kg',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Women Open push 102 kg including the sled, over 4 x 12.5 m.',
      ko: '여자 오픈은 슬레드 포함 102kg을 12.5m씩 4번, 모두 50m 밀어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.2 Sled Push',
    page: 27,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-sled-pull-men-open',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What is the Sled Pull weight (including the sled) for Men Open?',
      ko: '남자 오픈의 슬레드 풀 무게는 슬레드 포함 몇 kg일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '78 kg',
          ko: '78kg',
        },
      },
      {
        id: 'b',
        text: {
          en: '103 kg',
          ko: '103kg',
        },
      },
      {
        id: 'c',
        text: {
          en: '153 kg',
          ko: '153kg',
        },
      },
      {
        id: 'd',
        text: {
          en: '203 kg',
          ko: '203kg',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Men Open pull 103 kg including the sled. Men Pro pull 153 kg.',
      ko: '남자 오픈은 슬레드 포함 103kg을 당겨요. 남자 프로는 153kg이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.3 Sled Pull',
    page: 28,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-sled-push-women-pro',
    season: '26/27',
    division: 'pro',
    category: 'stations',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'Women Pro push the same sled weight as Men Open (152 kg including the sled).',
      ko: '여자 프로는 남자 오픈과 같은 무게(슬레드 포함 152kg)로 슬레드를 민다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['a'],
    explanation: {
      en: 'The rulebook groups Women Pro with Men for the sled push at 152 kg. Men Pro push 202 kg.',
      ko: '룰북은 여자 프로를 남자 오픈과 묶어서 152kg으로 정해요. 남자 프로는 202kg이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.2 Sled Push',
    page: 27,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-farmers-men-pro',
    season: '26/27',
    division: 'pro',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What kettlebells do Men Pro carry in the Farmers Carry (200 m)?',
      ko: '남자 프로가 파머스 캐리(200m)에서 드는 케틀벨은 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '2 x 40 kg',
          ko: '40kg 2개',
        },
      },
      {
        id: 'b',
        text: {
          en: '2 x 24 kg',
          ko: '24kg 2개',
        },
      },
      {
        id: 'c',
        text: {
          en: '2 x 16 kg',
          ko: '16kg 2개',
        },
      },
      {
        id: 'd',
        text: {
          en: '2 x 32 kg',
          ko: '32kg 2개',
        },
      },
    ],
    correctOptionIds: ['d'],
    explanation: {
      en: 'Men Pro carry two 32 kg (black) kettlebells. Men Open carry two 24 kg ones.',
      ko: '남자 프로는 32kg(검정) 케틀벨 2개를 들어요. 남자 오픈은 24kg 2개예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.6 Kettlebell Farmers Carry',
    page: 32,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-lunge-men-open',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'How heavy is the sandbag for Men Open in the 100 m Sandbag Lunge?',
      ko: '남자 오픈이 100m 샌드백 런지에서 드는 샌드백은 몇 kg일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '10 kg',
          ko: '10kg',
        },
      },
      {
        id: 'b',
        text: {
          en: '20 kg',
          ko: '20kg',
        },
      },
      {
        id: 'c',
        text: {
          en: '30 kg',
          ko: '30kg',
        },
      },
      {
        id: 'd',
        text: {
          en: '40 kg',
          ko: '40kg',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Men Open use a 20 kg (grey) sandbag. Women Open use 10 kg and Men Pro use 30 kg.',
      ko: '남자 오픈은 20kg(회색) 샌드백이에요. 여자 오픈은 10kg, 남자 프로는 30kg이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.7 Sandbag Lunge',
    page: 33,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-wall-ball-target-women',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'At what height is the wall ball target for Women Open?',
      ko: '여자 오픈의 월볼 타깃 높이는 몇 m일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '2.50 m',
          ko: '2.50m',
        },
      },
      {
        id: 'b',
        text: {
          en: '2.70 m',
          ko: '2.70m',
        },
      },
      {
        id: 'c',
        text: {
          en: '3.00 m',
          ko: '3.00m',
        },
      },
      {
        id: 'd',
        text: {
          en: '3.20 m',
          ko: '3.20m',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Women use a 2.70 m target and men use 3.00 m.',
      ko: '여자는 2.70m, 남자는 3.00m 타깃을 맞혀요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.8 Wall Balls',
    page: 35,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-wall-ball-men-open',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'Which set matches Men Open wall balls?',
      ko: '남자 오픈 월볼에 맞는 조합은 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '75 reps, 6 kg ball, 3.00 m target',
          ko: '75회, 6kg 공, 3.00m 타깃',
        },
      },
      {
        id: 'b',
        text: {
          en: '100 reps, 6 kg ball, 3.00 m target',
          ko: '100회, 6kg 공, 3.00m 타깃',
        },
      },
      {
        id: 'c',
        text: {
          en: '100 reps, 6 kg ball, 2.70 m target',
          ko: '100회, 6kg 공, 2.70m 타깃',
        },
      },
      {
        id: 'd',
        text: {
          en: '100 reps, 9 kg ball, 3.00 m target',
          ko: '100회, 9kg 공, 3.00m 타깃',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Men Open do 100 reps with a 6 kg ball at a 3.00 m target.',
      ko: '남자 오픈은 6kg 공으로 3.00m 타깃에 100회를 던져요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.8 Wall Balls',
    page: 35,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-wall-ball-women-pro',
    season: '26/27',
    division: 'pro',
    category: 'stations',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'Which ball weight and target height apply to Women Pro?',
      ko: '여자 프로에게 적용되는 공 무게와 타깃 높이는 무엇일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '6 kg ball, 3.00 m target',
          ko: '6kg 공, 3.00m 타깃',
        },
      },
      {
        id: 'b',
        text: {
          en: '6 kg ball, 2.70 m target',
          ko: '6kg 공, 2.70m 타깃',
        },
      },
      {
        id: 'c',
        text: {
          en: '9 kg ball, 3.00 m target',
          ko: '9kg 공, 3.00m 타깃',
        },
      },
      {
        id: 'd',
        text: {
          en: '4 kg ball, 2.70 m target',
          ko: '4kg 공, 2.70m 타깃',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: "Women Pro use the 6 kg ball like Men Open, but the women's 2.70 m target.",
      ko: '여자 프로는 남자 오픈과 같은 6kg 공을 쓰지만, 타깃은 여자 기준인 2.70m예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.8 Wall Balls',
    page: 35,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-bbj-foot-stagger',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'In the Burpee Broad Jump, how far may the front of one foot be ahead of the other at take-off and landing?',
      ko: '버피 브로드 점프에서 도약과 착지 때 두 발 앞끝의 차이는 최대 얼마까지 허용될까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '0 cm, feet must be level',
          ko: '0cm, 완전히 나란해야 함',
        },
      },
      {
        id: 'b',
        text: {
          en: '15 cm',
          ko: '15cm',
        },
      },
      {
        id: 'c',
        text: {
          en: '30 cm',
          ko: '30cm',
        },
      },
      {
        id: 'd',
        text: {
          en: '5 cm',
          ko: '5cm',
        },
      },
    ],
    correctOptionIds: ['d'],
    explanation: {
      en: 'Both feet must leave and land together, with at most 5 cm of difference. More than that is an infringement.',
      ko: '두 발은 함께 뜨고 함께 닿아야 하고, 차이는 최대 5cm까지예요. 넘으면 위반이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.4 Burpee Broad Jump',
    page: 29,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-bbj-hand-position',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'When starting a burpee after the first, where must the hands be placed?',
      ko: '첫 버피 이후 버피를 시작할 때 손은 어디에 짚어야 할까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Anywhere in front of the toes',
          ko: '발끝 앞이면 어디든',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Level with the heels',
          ko: '발뒤꿈치와 같은 선',
        },
      },
      {
        id: 'c',
        text: {
          en: 'At most 30 cm in front of the toes',
          ko: '발끝에서 앞으로 30cm 이내',
        },
      },
      {
        id: 'd',
        text: {
          en: 'At most 60 cm in front of the toes',
          ko: '발끝에서 앞으로 60cm 이내',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Hands go no more than 30 cm in front of the toes. Jumping or stepping out, the feet may not pass the fingertips.',
      ko: '손은 발끝에서 30cm보다 멀리 짚으면 안 돼요. 발이 손끝을 넘어서도 안 돼요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.4 Burpee Broad Jump',
    page: 29,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-sled-pull-standing',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 2,
    type: 'ox',
    question: {
      en: 'During the Sled Pull, a racer may pull from a seated or kneeling position.',
      ko: '슬레드 풀에서는 앉거나 무릎을 꿇은 자세로 당겨도 된다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'The racer must stay standing at all times while pulling.',
      ko: '당기는 동안에는 항상 서 있어야 해요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.3 Sled Pull',
    page: 28,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-wall-ball-bounce-catch',
    season: '26/27',
    division: 'singles',
    category: 'stations',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'After the ball hits the floor, a racer may catch it on the bounce and go straight into the next rep.',
      ko: '공이 바닥에 튕긴 뒤 바로 잡아서 곧장 다음 반복을 해도 된다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'After a floor bounce the racer must stand tall again before the next squat. Catching it on the bounce is not allowed.',
      ko: '바닥에 튕긴 뒤에는 다시 곧게 선 다음에 스쿼트를 시작해야 해요. 튕기는 공을 잡아 이어가면 안 돼요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.8 Wall Balls',
    page: 34,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'stations-bbj-distance',
    season: '26/27',
    division: 'all',
    category: 'stations',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'How far is the Burpee Broad Jump station?',
      ko: '버피 브로드 점프 스테이션은 모두 몇 m일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '50 m',
          ko: '50m',
        },
      },
      {
        id: 'b',
        text: {
          en: '80 m',
          ko: '80m',
        },
      },
      {
        id: 'c',
        text: {
          en: '100 m',
          ko: '100m',
        },
      },
      {
        id: 'd',
        text: {
          en: '200 m',
          ko: '200m',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Burpee Broad Jumps cover 80 m in every division.',
      ko: '버피 브로드 점프는 모든 디비전에서 80m예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.4 Burpee Broad Jump',
    page: 29,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-division-count',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'How many divisions does HYROX Doubles offer?',
      ko: 'HYROX 더블스에는 디비전이 몇 개 있을까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Three',
          ko: '3개',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Four',
          ko: '4개',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Five',
          ko: '5개',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Six',
          ko: '6개',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Five divisions: Women, Women Pro, Men, Men Pro and Mixed.',
      ko: '여자, 여자 프로, 남자, 남자 프로, 혼성까지 5개예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '4.1 HYROX Doubles divisions',
    page: 8,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-you-go-i-go',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'What does You Go I Go (YGIG) mean in Doubles?',
      ko: '더블스의 You Go I Go(YGIG)는 무슨 뜻일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'One partner works while the other rests, and they swap after a distance they choose',
          ko: '한 명이 하는 동안 다른 한 명이 쉬고, 정한 거리마다 서로 바꾼다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Partners swap only after the judge calls it',
          ko: '심판이 신호할 때만 교대한다',
        },
      },
      {
        id: 'c',
        text: {
          en: 'One partner does the whole station alone',
          ko: '한 명이 스테이션 전체를 혼자 한다',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Partners work at the same time on two machines',
          ko: '두 사람이 기구 두 개에서 동시에 운동한다',
        },
      },
    ],
    correctOptionIds: ['a'],
    explanation: {
      en: 'The rulebook example: one partner rows while the other waits, they swap after a self-chosen distance, and this repeats until the full distance is done.',
      ko: '한 명이 노를 젓고 다른 한 명은 쉬다가, 스스로 정한 거리마다 바꿔요. 전체 거리를 채울 때까지 반복해요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '7.2 Station rules and regulations (YGIG example)',
    page: 24,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-enter-station-together',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 2,
    type: 'ox',
    question: {
      en: 'In Doubles, the workout at a station can start as soon as one partner arrives.',
      ko: '더블스에서는 한 명만 스테이션에 도착해도 운동을 시작할 수 있다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Both partners must enter the station together, and the workout can only start once both are there. They also leave together.',
      ko: '두 사람이 함께 들어가야 하고, 둘 다 도착해야 시작할 수 있어요. 나갈 때도 함께 나가요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '7.3 Running (Attention)',
    page: 25,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-finish-time',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 2,
    type: 'choice',
    question: {
      en: "When is a Doubles team's official finish time recorded?",
      ko: '더블스 팀의 공식 완주 기록은 언제 정해질까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'When the first partner crosses the line',
          ko: '먼저 들어온 사람이 결승선을 지날 때',
        },
      },
      {
        id: 'b',
        text: {
          en: 'When the team stands on the Finisher Stage',
          ko: '팀이 피니셔 스테이지에 서는 순간',
        },
      },
      {
        id: 'c',
        text: {
          en: 'The later of the two timing chip reads',
          ko: '두 사람의 칩 기록 중 더 늦은 쪽',
        },
      },
      {
        id: 'd',
        text: {
          en: "The average of both partners' times",
          ko: '두 사람 기록의 평균',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'The time counts once both have crossed the line, and the later chip read decides it.',
      ko: '둘 다 결승선을 지나야 하고, 칩 기록이 더 늦은 쪽이 팀 기록이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '4.3 Ranking system',
    page: 10,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-resting-partner-stance',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 2,
    type: 'ox',
    question: {
      en: 'At a Doubles station, the resting partner may kneel or sit while waiting.',
      ko: '더블스에서 쉬는 파트너는 기다리는 동안 무릎을 꿇거나 앉아도 된다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'The resting partner must stay on their feet. Kneeling, sitting, lying down or any knee on the floor is not allowed.',
      ko: '쉬는 파트너도 서 있어야 해요. 무릎을 꿇거나 앉거나 눕는 것은 안 돼요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '7.2 Station rules and regulations, rule 10',
    page: 24,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-bbj-handover',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'In the Doubles Burpee Broad Jump, how does the resting partner start after a handover?',
      ko: '더블스 버피 브로드 점프에서 교대한 파트너는 어떻게 시작해야 할까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: "With hands where the partner's feet landed, toes and fingers in line",
          ko: '앞사람의 발이 닿은 자리에 손을 두고, 발끝과 손끝을 맞춘다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Standing, then doing a normal jump',
          ko: '선 채로 점프부터 한다',
        },
      },
      {
        id: 'c',
        text: {
          en: "Five steps ahead of the partner's landing spot",
          ko: '앞사람이 착지한 자리에서 다섯 걸음 앞에서',
        },
      },
      {
        id: 'd',
        text: {
          en: 'From the start line again',
          ko: '시작선에서 다시 시작한다',
        },
      },
    ],
    correctOptionIds: ['a'],
    explanation: {
      en: "The new partner places their hands at the spot where the other's feet landed. Not doing so counts as an infringement.",
      ko: '교대하는 파트너는 앞사람의 발이 닿은 자리에 손을 짚어요. 그렇게 하지 않으면 위반이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '8.4 Burpee Broad Jump, rule 13',
    page: 31,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-no-forward-pass',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'In the Doubles Farmers Carry and Sandbag Lunge, in which direction may the equipment be passed between partners?',
      ko: '더블스 파머스 캐리와 샌드백 런지에서 장비를 파트너에게 넘길 수 있는 방향은 어디일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Forward only',
          ko: '앞으로만',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Sideways or backwards, never forwards',
          ko: '옆이나 뒤로만, 앞으로는 안 됨',
        },
      },
      {
        id: 'c',
        text: {
          en: 'It must be set on the ground first',
          ko: '반드시 바닥에 내려놓고 넘겨야 함',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Any direction',
          ko: '어느 방향이든 괜찮음',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Handovers go sideways or backwards. Passing the kettlebells or sandbag forward is not allowed.',
      ko: '옆이나 뒤로 넘기는 것만 돼요. 케틀벨이나 샌드백을 앞으로 넘기면 안 돼요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '8.6 Kettlebell Farmers Carry, rule 5 and 8.7 Sandbag Lunge, rule 10',
    page: 33,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'doubles-wall-ball-flying-transition',
    season: '26/27',
    division: 'doubles',
    category: 'doubles',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'In Doubles wall balls, one partner may throw the ball and the other catch it mid-squat to switch without stopping.',
      ko: '더블스 월볼에서 한 명이 던진 공을 다른 한 명이 스쿼트 중에 받아 멈추지 않고 교대해도 된다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Such a flying transition is a no-rep. The ball must reach the floor or be handed over.',
      ko: '이런 공중 교대는 노렙이에요. 공을 바닥에 떨어뜨리거나 손으로 건네야 해요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '8.8 Wall Balls, rule 8',
    page: 36,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'relay-member-split',
    season: '26/27',
    division: 'relay',
    category: 'doubles',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'In HYROX Team Relay, how much of the race does each of the four members do?',
      ko: 'HYROX 팀 릴레이에서 네 명은 각자 얼마를 맡을까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '1 run and 1 station',
          ko: '달리기 1번과 스테이션 1개',
        },
      },
      {
        id: 'b',
        text: {
          en: '2 runs of 1 km and 2 stations',
          ko: '1km 달리기 2번과 스테이션 2개',
        },
      },
      {
        id: 'c',
        text: {
          en: '4 runs of 1 km and 4 stations',
          ko: '1km 달리기 4번과 스테이션 4개',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Any split the judges choose',
          ko: '심판이 정한 대로',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: "Each member runs 2 x 1 km and does 2 stations. Which ones is the team's choice.",
      ko: '각자 1km 달리기 2번과 스테이션 2개를 해요. 어느 구간을 맡을지는 팀이 정해요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookRelay_EN.pdf',
    section: '5.1 HYROX Relay Race',
    page: 10,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'relay-transition-handover',
    season: '26/27',
    division: 'relay',
    category: 'doubles',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'How is the handover done in the Relay Transition Zone?',
      ko: '릴레이 트랜지션 존에서 교대는 어떻게 할까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Passing a baton',
          ko: '바통을 넘긴다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Handing over the timing chip',
          ko: '타이밍 칩을 건넨다',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Touching the Roxzone arch',
          ko: '록스존 아치를 터치한다',
        },
      },
      {
        id: 'd',
        text: {
          en: 'A high-five between the two members',
          ko: '두 사람이 하이파이브를 한다',
        },
      },
    ],
    correctOptionIds: ['d'],
    explanation: {
      en: 'The finishing member enters the zone and high-fives the next member, who then starts running.',
      ko: '끝낸 사람이 트랜지션 존에 들어와 다음 사람과 하이파이브를 하고, 다음 사람이 달리기 시작해요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookRelay_EN.pdf',
    section: '5.3.1 Transition Zone',
    page: 13,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'relay-back-to-back-tz',
    season: '26/27',
    division: 'relay',
    category: 'doubles',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'A relay member who does two runs and stations back to back must still run through the Transition Zone after each workout.',
      ko: '릴레이에서 달리기와 스테이션을 연달아 두 번 하는 선수도 운동 하나가 끝날 때마다 트랜지션 존을 지나야 한다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['a'],
    explanation: {
      en: 'This lets the timing chip be read. Skipping it leads to an automatic penalty.',
      ko: '칩이 인식되게 하려는 규칙이에요. 지나지 않으면 자동으로 패널티가 붙어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookRelay_EN.pdf',
    section: '5.3.1 Transition Zone',
    page: 13,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'relay-wall-ball-reunion',
    season: '26/27',
    division: 'relay',
    category: 'doubles',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'In Relay, when may the other three members join RM4 at the wall ball station?',
      ko: '릴레이에서 나머지 세 명은 언제 월볼 스테이션에서 RM4와 합류할 수 있을까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Only after RM4 has finished the wall balls',
          ko: 'RM4가 월볼을 끝낸 뒤에만',
        },
      },
      {
        id: 'b',
        text: {
          en: 'They may not join RM4 at all',
          ko: '합류할 수 없다',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Only after RM4 has started the wall balls, then all four run to the finish together',
          ko: 'RM4가 월볼을 시작한 뒤에만, 그 후 네 명이 함께 결승선까지 달린다',
        },
      },
      {
        id: 'd',
        text: {
          en: 'As soon as RM4 leaves the Transition Zone',
          ko: 'RM4가 트랜지션 존을 떠나는 즉시',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Entry through the Relay Entry Point is allowed once RM4 has begun the 100 wall balls. After they finish, all four run to the finish together.',
      ko: 'RM4가 월볼 100개를 시작한 뒤에 릴레이 입장 지점으로 들어갈 수 있어요. 끝나면 네 명이 함께 달려 들어와요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookRelay_EN.pdf',
    section: '6.8.1 Relay team reunification at the Wall Ball station',
    page: 25,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-roxzone-arch',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What is the penalty for running into the Roxzone through the OUT arch?',
      ko: '록스존에 OUT 아치로 들어가면 패널티는 얼마일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'A warning only',
          ko: '경고만',
        },
      },
      {
        id: 'b',
        text: {
          en: '30 seconds',
          ko: '30초',
        },
      },
      {
        id: 'c',
        text: {
          en: '2 minutes',
          ko: '2분',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Disqualification',
          ko: '실격',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Entering via OUT or leaving via IN costs 2 minutes each time.',
      ko: 'OUT으로 들어가거나 IN으로 나오면 그때마다 2분이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.1.4 Confusion of Roxzone IN and OUT',
    page: 43,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-missed-lap',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'At a venue with a 3-lap run setup, what is the penalty for missing one run lap?',
      ko: '달리기가 3랩 구성인 대회장에서 한 랩을 빼먹으면 패널티는 얼마일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '3 minutes',
          ko: '3분',
        },
      },
      {
        id: 'b',
        text: {
          en: '5 minutes',
          ko: '5분',
        },
      },
      {
        id: 'c',
        text: {
          en: '7 minutes',
          ko: '7분',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Disqualification',
          ko: '실격',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'The penalty depends on the lap setup: 3 min for 4 laps, 5 min for 3 laps, 7 min for 2 laps, and DQ for a 1-lap setup.',
      ko: '랩 구성에 따라 달라요. 4랩은 3분, 3랩은 5분, 2랩은 7분, 1랩은 실격이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.1.1 Missing run laps and penalty table code 01',
    page: 45,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-wrong-station-order',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What happens if a racer does one station out of order?',
      ko: '스테이션 하나를 순서대로 하지 않으면 어떻게 될까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Immediate disqualification',
          ko: '바로 실격',
        },
      },
      {
        id: 'b',
        text: {
          en: 'No penalty',
          ko: '패널티 없음',
        },
      },
      {
        id: 'c',
        text: {
          en: '3 minute penalty',
          ko: '3분 패널티',
        },
      },
      {
        id: 'd',
        text: {
          en: '15 second penalty',
          ko: '15초 패널티',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'One out-of-order station costs 3 minutes. More than one means disqualification.',
      ko: '순서가 어긋난 스테이션이 하나면 3분이고, 둘 이상이면 실격이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.1.2 Completing the stations in the incorrect order',
    page: 43,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-missed-station',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 2,
    type: 'choice',
    question: {
      en: 'What is the consequence of skipping a whole station or a 1 km run?',
      ko: '스테이션 전체나 1km 달리기를 건너뛰면 어떻게 될까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '3 minute penalty',
          ko: '3분 패널티',
        },
      },
      {
        id: 'b',
        text: {
          en: '2 minute penalty',
          ko: '2분 패널티',
        },
      },
      {
        id: 'c',
        text: {
          en: 'Disqualification',
          ko: '실격',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Only a warning',
          ko: '경고만',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Missing an entire station, not finishing one in full, or missing a 1K run leads to disqualification.',
      ko: '스테이션을 통째로 빼먹거나 끝까지 못 하거나 1km 달리기를 빼먹으면 실격이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.1.3 Missed station / 1K run',
    page: 43,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-warning-then-15s',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 2,
    type: 'choice',
    question: {
      en: "In the Burpee Broad Jump, what happens on a racer's first and second infringement?",
      ko: '버피 브로드 점프에서 첫 번째와 두 번째 위반 때는 각각 어떻게 될까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'Two formal warnings',
          ko: '경고 두 번',
        },
      },
      {
        id: 'b',
        text: {
          en: 'Formal warning, then 15 seconds',
          ko: '공식 경고, 그다음 15초',
        },
      },
      {
        id: 'c',
        text: {
          en: '30 seconds each time',
          ko: '매번 30초',
        },
      },
      {
        id: 'd',
        text: {
          en: '15 seconds, then 30 seconds',
          ko: '15초, 그다음 30초',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'First infringement is a formal warning. The second and each one after add 15 seconds.',
      ko: '첫 위반은 공식 경고예요. 두 번째부터는 위반마다 15초가 더해져요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.4 Burpee Broad Jump penalty protocol',
    page: 30,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-kettlebell-return',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'What is the penalty for not returning the kettlebells upright to the correct box in the Farmers Carry?',
      ko: '파머스 캐리에서 케틀벨을 올바른 구역에 손잡이를 세워 돌려놓지 않으면 패널티는 얼마일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '15 seconds',
          ko: '15초',
        },
      },
      {
        id: 'b',
        text: {
          en: '30 seconds',
          ko: '30초',
        },
      },
      {
        id: 'c',
        text: {
          en: '2 minutes',
          ko: '2분',
        },
      },
      {
        id: 'd',
        text: {
          en: 'Disqualification',
          ko: '실격',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'It is 30 seconds. If the racer goes back and fixes it before leaving the Roxzone, no penalty applies.',
      ko: '30초예요. 록스존을 나가기 전에 돌아가서 고치면 패널티가 없어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.6 Farmers Carry penalty protocol',
    page: 32,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-sandbag-shoulders',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 3,
    type: 'choice',
    question: {
      en: 'What is the penalty each time the sandbag is taken off the shoulders to rest during lunges?',
      ko: '런지 중 쉬려고 샌드백을 어깨에서 내릴 때마다 패널티는 얼마일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '2 minutes',
          ko: '2분',
        },
      },
      {
        id: 'b',
        text: {
          en: '30 seconds',
          ko: '30초',
        },
      },
      {
        id: 'c',
        text: {
          en: '15 seconds',
          ko: '15초',
        },
      },
      {
        id: 'd',
        text: {
          en: '1 minute',
          ko: '1분',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'The bag must stay fully on both shoulders. Each infringement is 15 seconds.',
      ko: '샌드백은 두 어깨 위에 계속 있어야 해요. 위반마다 15초예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.7 Sandbag Lunge penalty protocol, item 5',
    page: 33,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-wall-ball-warning',
    season: '26/27',
    division: 'singles',
    category: 'penalties',
    difficulty: 2,
    type: 'ox',
    question: {
      en: 'At the wall ball station, a racer gets a formal warning before the first no-rep.',
      ko: '월볼에서는 첫 노렙 전에 공식 경고를 한 번 받는다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Wall balls give no warnings. Each throw is either a rep or a no-rep.',
      ko: '월볼은 경고가 없어요. 한 번 던질 때마다 정상 반복이거나 노렙이에요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '8.8 Wall Balls penalty protocol',
    page: 36,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-doubles-run-ahead',
    season: '26/27',
    division: 'doubles',
    category: 'penalties',
    difficulty: 1,
    type: 'choice',
    question: {
      en: 'In Doubles, what is the penalty if one partner runs ahead during a 1 km run?',
      ko: '더블스에서 1km 달리기 중 한 명이 앞서 달리면 패널티는 얼마일까요?',
    },
    options: [
      {
        id: 'a',
        text: {
          en: '15 seconds',
          ko: '15초',
        },
      },
      {
        id: 'b',
        text: {
          en: '30 seconds',
          ko: '30초',
        },
      },
      {
        id: 'c',
        text: {
          en: '1 minute',
          ko: '1분',
        },
      },
      {
        id: 'd',
        text: {
          en: '2 minutes',
          ko: '2분',
        },
      },
    ],
    correctOptionIds: ['c'],
    explanation: {
      en: 'Partners must run together between stations. Running ahead gives a 1 minute penalty.',
      ko: '스테이션 사이는 둘이 함께 달려야 해요. 앞서 달리면 1분 패널티예요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookDoubles_EN.pdf',
    section: '7.3 Running',
    page: 25,
    verifiedAt: '2026-12-09',
  },
  {
    id: 'penalties-who-can-dq',
    season: '26/27',
    division: 'all',
    category: 'penalties',
    difficulty: 3,
    type: 'ox',
    question: {
      en: 'Judges and Head Judges can disqualify a racer on the spot.',
      ko: '심판이나 헤드 저지는 현장에서 선수를 실격시킬 수 있다.',
    },
    options: [
      {
        id: 'a',
        text: {
          en: 'True',
          ko: '맞다',
        },
      },
      {
        id: 'b',
        text: {
          en: 'False',
          ko: '아니다',
        },
      },
    ],
    correctOptionIds: ['b'],
    explanation: {
      en: 'Judges can penalize in real time, but only Race Directors can disqualify a racer.',
      ko: '심판은 그 자리에서 패널티를 줄 수 있지만, 실격은 레이스 디렉터만 시킬 수 있어요.',
    },
    sourceUrl: 'https://maintain.hyrox.com/rulebooks/HYROX_RulebookSingles_EN.pdf',
    section: '12.2 Time penalties',
    page: 44,
    verifiedAt: '2026-12-09',
  },
];
