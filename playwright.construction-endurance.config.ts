import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
import base from './playwright.construction.config';
export default defineConfig(artifactConfig('construction-endurance',{...base,testMatch:['endurance.spec.ts'],projects:[{name:'desktop',use:{viewport:{width:1440,height:900}}}],outputDir:'output/construction-endurance/run',reporter:[['list'],['json',{outputFile:'output/construction-endurance/report.json'}]]}));
