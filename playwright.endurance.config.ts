import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
export default defineConfig(artifactConfig('endurance',{testDir:'./e2e',testMatch:'endurance.spec.ts',workers:1,reporter:[['list'],['json',{outputFile:'output/endurance/report.json'}]],outputDir:'output/endurance/run',use:{baseURL:'http://127.0.0.1:3104',channel:'chromium',viewport:{width:1920,height:1080},deviceScaleFactor:1,video:'off',trace:'off',screenshot:'only-on-failure'}}));
