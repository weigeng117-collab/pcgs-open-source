import {defineConfig} from '@playwright/test';
import {artifactConfig} from './scripts/playwright-artifacts';
export default defineConfig(artifactConfig('repair-integration',{
 testDir:'./e2e',testMatch:['library-navigation.spec.ts','chatgpt-import.spec.ts','sync-recovery.spec.ts','search-resume.spec.ts','navigation-interaction.spec.ts'],workers:1,timeout:60000,
 use:{baseURL:'http://127.0.0.1:3145',channel:'chromium'},
 projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}},{name:'phone-simulated',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}],
 webServer:{command:'node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3145',url:'http://127.0.0.1:3145',reuseExistingServer:false},
}));
