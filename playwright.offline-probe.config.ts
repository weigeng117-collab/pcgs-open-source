import {defineConfig} from '@playwright/test';
import {artifactConfig} from './scripts/playwright-artifacts';
const port=Number(process.env.PCGS_PROBE_TEST_PORT||3113);
if(!Number.isInteger(port)||port<1024||port>65534)throw Error('Invalid isolated probe test port');
const baseURL=`http://127.0.0.1:${port}`;
export default defineConfig(artifactConfig('offline-probe',{
 testDir:'./e2e',testMatch:'offline-probe.spec.ts',workers:1,timeout:30000,
 use:{baseURL,channel:'chromium'},
 projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}},{name:'mobile-simulated',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:`node scripts/offline-probe-server.mjs --port ${port}`,url:baseURL+'/offline-check/index.html',reuseExistingServer:false},
}));
