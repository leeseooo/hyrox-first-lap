// 음악 묶음 진입점: 키 설정을 읽고, 컨트롤러와 패널을 이어 main.js 에 넘긴다(main.js 는 이 파일 하나만 부른다).
// 장면 규칙: 월드(집, 동네, 박스 안 걷기)에서는 패널이 보이고, 운동 장면(gym)에 들어가면 멈춘다.

import { createMusicController } from './music-controller.js';
import { createMusicPanel } from './music-panel.js';
import { createSearch, loadMusicConfig } from './music-search.js';
import { createYoutubePlayer } from './youtube-player.js';

export async function createMusic({ storage = null } = {}) {
  const config = await loadMusicConfig(); // 키가 없으면 null: 링크 재생만 된다
  const search = createSearch({ apiKey: config?.apiKey });
  const stage = document.createElement('div');
  const controller = createMusicController({
    storage,
    search,
    makePlayer: (handlers) => createYoutubePlayer({ container: stage, ...handlers }),
  });
  const panel = createMusicPanel({ controller, stage });
  return {
    controller,
    panel,
    setScene: (scene) => controller.setScene(scene),
  };
}
