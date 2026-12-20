import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
export default defineConfig(artifactConfig('free-flight',{testDir:'./e2e',testMatch:'free-flight.spec.ts',workers:1,timeout:120000,reporter:[['list'],['json',{outputFile:'output/free-flight/report.json'}]],outputDir:'output/free-flight/run',use:{baseURL:process.env.PCGS_TEST_URL??'http://127.0.0.1:3104',channel:'chromium',viewport:{width:1440,height:900},video:{mode:'on',size:{width:1440,height:900}},trace:'on',screenshot:'only-on-failure'}}));
