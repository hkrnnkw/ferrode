import { defineConfig } from '@playwright/test';

/** この番号でもう何かが動いていれば、それを調べる。dist/ を調べるときは、先に別のサーバーで出しておく */
const port = process.env.FERRODE_PORT ?? '4399';
const ci = !!process.env.CI;

export default defineConfig({
  testDir: 'checks',
  fullyParallel: true,
  workers: 3,
  timeout: 90_000,
  expect: { timeout: 8000 },
  // 一度失敗して二度目に通ったものは、flaky として結果に残る
  retries: ci ? 1 : 0,
  forbidOnly: ci,
  reporter: ci ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  webServer: {
    command: `node bin/ferrode.ts serve ${port}`,
    url: `http://localhost:${port}/`,
    reuseExistingServer: true,
  },
  use: {
    baseURL: `http://localhost:${port}/`,
    actionTimeout: 10_000,
    screenshot: 'only-on-failure',
    trace: 'on-first-retry',
    launchOptions: {
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        // 画面の合成まで SwiftShader に任せると、Intel の CPU では 1 枚撮るのに 10 秒を超えることがある。WebGL の描画には効かない
        '--disable-gpu-compositing',
        // claude.ai のページのふりをするときの名前。手元の名前だと、Claude に頼むボタンが出ない
        '--host-resolver-rules=MAP ferrode.test 127.0.0.1',
        `--unsafely-treat-insecure-origin-as-secure=http://ferrode.test:${port}`,
      ],
    },
  },
});
