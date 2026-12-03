// 점검 스크립트용: 새 브라우저는 저장된 프로필이 없어 캐릭터 만들기 화면이 먼저 뜬다. 만든 것으로 쳐서 건너뛴다.
// 이미 저장된 프로필이 있으면 건드리지 않는다. 사용: await skipCreator(page); await page.goto(url);
export const skipCreator = (page) =>
  page.addInitScript(() => {
    try {
      if (!localStorage.getItem('wod-sim.profile')) {
        localStorage.setItem('wod-sim.profile', JSON.stringify({ created: true }));
      }
    } catch {}
  });
