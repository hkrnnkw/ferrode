// 一時的な計測。原因が分かったら消す
import { done, seek, side, spark, test } from './magnet.ts';
import { W } from './kit.ts';
test('fps', async ({ openMagnet }) => {
  test.setTimeout(150_000);
  const p = await openMagnet(1280, 860, 'light');
  const fps = (name: string) =>
    p
      .evaluate(async n => {
        const t0 = performance.now();
        let k = 0,
          worst = 0,
          last = t0;
        await new Promise<void>(r => {
          const f = () => {
            const t = performance.now();
            worst = Math.max(worst, t - last);
            last = t;
            k++;
            if (t - t0 > 5000) r();
            else requestAnimationFrame(f);
          };
          requestAnimationFrame(f);
        });
        const g = document.createElement('canvas').getContext('webgl');
        const e = g?.getExtension('WEBGL_debug_renderer_info');
        const gpu = g && e ? String(g.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'no webgl';
        return `FPS ${n}: ${((k * 1000) / (performance.now() - t0)).toFixed(1)} worst ${worst.toFixed(0)}ms ${gpu}`;
      }, name)
      .then(s => console.log(s));
  await fps('score');
  await p.keyboard.press('Control+Enter');
  await W(p, 500);
  await fps('score playing');
  await p.keyboard.press('Control+.');
  await spark(p, 'bass').click({ timeout: 60000 });
  await W(p, 500);
  await fps('magnet');
  await side(p, 'left').click({ timeout: 60000 });
  await seek(p).click({ timeout: 60000 });
  await done(p);
  await fps('magnet tags');
  const t0 = Date.now();
  await p.screenshot();
  console.log(`FPS shot ${Date.now() - t0}ms`);
  await p.keyboard.press('Control+Enter');
  await W(p, 500);
  await fps('magnet playing');
});
