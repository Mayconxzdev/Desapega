import path from 'node:path';

export function appConfig(overrides = {}) {
  return {
    host: overrides.host ?? process.env.DESAPEGA_HOST ?? '127.0.0.1',
    port: Number(overrides.port ?? process.env.DESAPEGA_PORT ?? 4177),
    dataDir: path.resolve(overrides.dataDir ?? process.env.DESAPEGA_DATA_DIR ?? './data'),
    browser: overrides.browser ?? process.env.DESAPEGA_BROWSER ?? 'chromium',
    livePublishingEnabled: false, // hard fail: homologação e conformidade ainda pendentes
  };
}
