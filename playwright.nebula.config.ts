import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
export default defineConfig(artifactConfig('nebula',{testDir:'./e2e',testMatch:'nebula.spec.ts',workers:1,timeout:90000,reporter:[['list'],['json',{outputFile:'output/nebula/report.json'}]],outputDir:'output/nebula/run',use:{baseURL:'http://127.0.0.1:3106',channel:'chromium',viewport:{width:1440,height:900},video:{mode:'on',size:{width:1440,height:900}},screenshot:'only-on-failure'}}));
