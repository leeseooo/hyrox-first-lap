// 옆 사람이 렙을 외치는 소리. 브라우저 음성 합성을 쓰고, 없으면 조용히 넘어간다. M 으로 끈다.

let muted = false;

export function setMuted(v) {
  muted = !!v;
  if (muted && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

export function isMuted() {
  return muted;
}

export function speak(text, tone = 'rep') {
  if (
    muted ||
    typeof speechSynthesis === 'undefined' ||
    typeof SpeechSynthesisUtterance === 'undefined'
  )
    return;
  try {
    speechSynthesis.cancel(); // 앞의 외침이 안 끝났으면 끊고 새 숫자를 바로 외친다
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    u.rate = tone === 'rep' ? 1.25 : 1.05;
    u.pitch = tone === 'bad' ? 0.7 : 0.85;
    u.volume = tone === 'rep' ? 0.8 : 1;
    speechSynthesis.speak(u);
  } catch {
    // 음성이 막힌 환경은 글자만 보인다
  }
}
