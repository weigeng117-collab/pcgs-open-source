import {artifactConfig} from './scripts/playwright-artifacts';
import {defineConfig} from '@playwright/test';
import base from './playwright.construction.config';
// Repeat only the two complete flows for legible, uncut delivery recordings.
// These are not counted as additional functional coverage or performance runs.
export default defineConfig(artifactConfig('construction-walkthrough',{...base,testMatch:['closed-loop.spec.ts','journal.spec.ts'],grep:/user closed loop:|journal draft, immutable versions/,timeout:120000,outputDir:'output/construction-walkthrough/run',reporter:[['list'],['json',{outputFile:'output/construction-walkthrough/report.json'}]],use:{...base.use,launchOptions:{slowMo:100}},projects:[{name:'desktop',use:{viewport:{width:1440,height:900},video:{mode:'on',size:{width:1440,height:900}}}},{name:'mobile-simulated',use:{viewport:{width:390,height:844},isMobile:true,hasTouch:true,video:{mode:'on',size:{width:390,height:844}}}}]}));
