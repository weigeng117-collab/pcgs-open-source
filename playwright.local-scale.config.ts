import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
export default defineConfig(artifactConfig('local-scale',{testDir:'./e2e',testMatch:'local-scale.spec.ts',workers:1,reporter:[['list'],['json',{outputFile:'output/local-scale/report.json'}]],outputDir:'output/local-scale/run',use:{baseURL:'http://127.0.0.1:3104',channel:'chromium',viewport:{width:1440,height:900},trace:'retain-on-failure',screenshot:'only-on-failure'}}));
