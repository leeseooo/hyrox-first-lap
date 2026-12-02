import { chromium } from 'playwright-core';
const b = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
});
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto('http://localhost:5174/?art=v2');
await p.waitForFunction(() => window.__three?.roxzone?.ready, null, { timeout: 60000 });
console.log(
  JSON.stringify(
    await p.evaluate(() => {
      const r = window.__three.roxzone;
      const tri = (o) => {
        let t = 0,
          d = 0;
        o.traverse((n) => {
          if (n.isMesh) {
            t +=
              (n.geometry.index ? n.geometry.index.count : n.geometry.attributes.position.count) /
              3;
            d++;
          }
        });
        return [t, d];
      };
      const added = r.meshes.map(tri).reduce((a, [t, d]) => [a[0] + t, a[1] + d], [0, 0]);
      let ht = 0,
        hd = 0,
        names = [];
      r.hall.children.forEach((c) => {
        if (!c.visible) {
          const [t, d] = tri(c);
          ht += t;
          hd += d;
          names.push(c.name || c.type);
        }
      });
      return {
        added,
        hidden: [ht, hd],
        hiddenCount: r.hidden,
        names,
        textures: r.meshes.map((m) => m.material.map?.image?.width),
      };
    }),
  ),
);
await b.close();
