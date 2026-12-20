import {defineConfig} from '@playwright/test';
import {artifactConfig} from './scripts/playwright-artifacts';
export default defineConfig(artifactConfig('backend-load',{
 testDir:'./e2e',testMatch:'backend-load.spec.ts',workers:1,timeout:600000,
 use:{baseURL:'http://127.0.0.1:3127',channel:'chromium',viewport:{width:1440,height:900}},
 // No server API is fabricated. The test serves only its harness, then exercises real IndexedDB modules.
}));
