import {defineConfig} from '@playwright/test';
import {artifactConfig} from './scripts/playwright-artifacts';
export default defineConfig(artifactConfig('backend-regression',{
 testDir:'./e2e',testMatch:['journal.spec.ts','foundation.spec.ts'],workers:1,timeout:120000,
 use:{baseURL:'http://127.0.0.1:3121',channel:'chromium'},
 projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}},{name:'mobile-simulated',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:'node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3121',url:'http://127.0.0.1:3121',reuseExistingServer:false},
}));
