import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
import base from './playwright.performance.config';
export default defineConfig(artifactConfig('navigation-profile',{...base,testMatch:'navigation-profile.spec.ts',reporter:[['list'],['json',{outputFile:'output/navigation-profile/report.json'}]],outputDir:'output/navigation-profile/run'}));
