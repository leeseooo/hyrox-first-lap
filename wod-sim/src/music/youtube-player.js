// 공식 YouTube IFrame Player API 어댑터. 소리만 뽑거나 내려받지 않고, 플레이어 화면(iframe)을 패널에 그대로 보인다.
// 스크립트(https://www.youtube.com/iframe_api)는 처음 재생을 누를 때 한 번만 불러온다(쿠키 없는 youtube-nocookie 주소로 띄운다).
// 이 파일은 브라우저에서만 돈다. 시험은 컨트롤러에 가짜 어댑터를 넣는다.

const API_SRC = 'https://www.youtube.com/iframe_api';
const HOST = 'https://www.youtube-nocookie.com';
const LOAD_TIMEOUT_MS = 15000;

const STATE_NAMES = {
  '-1': 'unstarted',
  0: 'ended',
  1: 'playing',
  2: 'paused',
  3: 'buffering',
  5: 'cued',
};

let apiPromise = null;
// 유튜브 스크립트를 한 번만 불러 window.YT 를 돌려준다. 실패하면 다음 시도에서 다시 불러본다.
export function loadYoutubeApi(doc = document, win = window) {
  if (win.YT?.Player) return Promise.resolve(win.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const timer = win.setTimeout(() => {
      apiPromise = null;
      reject(new Error('youtube api timeout'));
    }, LOAD_TIMEOUT_MS);
    const prev = win.onYouTubeIframeAPIReady;
    win.onYouTubeIframeAPIReady = () => {
      win.clearTimeout(timer);
      if (typeof prev === 'function') prev();
      resolve(win.YT);
    };
    const tag = doc.createElement('script');
    tag.src = API_SRC;
    tag.async = true;
    tag.onerror = () => {
      win.clearTimeout(timer);
      apiPromise = null;
      reject(new Error('youtube api load failed'));
    };
    doc.head.appendChild(tag);
  });
  return apiPromise;
}

// container: 플레이어 iframe 이 들어갈 자리(빈 div). 어댑터는 컨트롤러가 요구하는 모양이다.
export function createYoutubePlayer({ container, onState, onError, loadApi = loadYoutubeApi }) {
  let yt = null; // 준비된 YT.Player
  let building = null; // 만드는 중 Promise
  let pending = null; // 준비되기 전에 받은 { id, autoplay }
  let volume = 60;
  let host = null; // YT.Player 가 iframe 으로 바꿔 끼울 자리

  function build() {
    if (building) return building;
    building = loadApi().then(
      (YT) =>
        new Promise((resolve) => {
          host = document.createElement('div');
          container.appendChild(host);
          const first = pending;
          new YT.Player(host, {
            host: HOST,
            width: '100%',
            height: '100%',
            videoId: first?.id,
            playerVars: {
              autoplay: first?.autoplay ? 1 : 0,
              controls: 1,
              playsinline: 1,
              rel: 0,
              modestbranding: 1,
              enablejsapi: 1,
              origin: window.location.origin,
            },
            events: {
              onReady: (e) => {
                yt = e.target;
                yt.setVolume(volume);
                // 만드는 사이에 다른 곡이나 멈춤을 눌렀다면 그쪽을 따른다
                if (pending && pending.id !== first?.id) {
                  if (pending.autoplay) yt.loadVideoById(pending.id);
                  else yt.cueVideoById(pending.id);
                } else if (pending && !pending.autoplay && first?.autoplay) yt.pauseVideo();
                pending = null;
                resolve();
              },
              onStateChange: (e) => onState?.(STATE_NAMES[e.data] ?? 'unstarted'),
              onError: (e) => onError?.(e.data),
            },
          });
        }),
      (err) => {
        building = null;
        throw err;
      },
    );
    return building;
  }

  return {
    async load(id) {
      if (yt) {
        yt.loadVideoById(id);
        return;
      }
      pending = { id, autoplay: true };
      await build();
    },
    play() {
      if (yt) yt.playVideo();
      else if (pending) pending.autoplay = true;
    },
    pause() {
      if (yt) yt.pauseVideo();
      else if (pending) pending.autoplay = false;
    },
    setVolume(v) {
      volume = v;
      yt?.setVolume(v);
    },
    title() {
      try {
        return yt?.getVideoData?.().title ?? '';
      } catch {
        return '';
      }
    },
  };
}
