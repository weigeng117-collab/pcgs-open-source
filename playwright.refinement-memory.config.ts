import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
export default defineConfig(artifactConfig('refinement-memory',{testDir:'./e2e',testMatch:'refinement-memory.spec.ts',workers:1,reporter:[['list'],['json',{outputFile:'output/refinement-memory/report.json'}]],outputDir:'output/refinement-memory/run',use:{baseURL:'http://127.0.0.1:3106',channel:'chromium',viewport:{width:1440,height:900},trace:'off',video:'off',screenshot:'only-on-failure'}}));
