import {defineConfig} from '@playwright/test';
import {artifactConfig} from './scripts/playwright-artifacts';
export default defineConfig(artifactConfig('v3-regression',{
 testDir:'./e2e',testMatch:['foundation.spec.ts','journal.spec.ts'],grep:/honest M0|journal draft, immutable/,
 workers:1,timeout:90000,use:{baseURL:'http://127.0.0.1:3115',channel:'chromium'},
 projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}},{name:'mobile-simulated',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:'node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3115',url:'http://127.0.0.1:3115',reuseExistingServer:false},
}));
