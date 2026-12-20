import type {Metadata} from 'next';
export const metadata:Metadata={title:'PCGS · 随身记录',manifest:'/journal-manifest.webmanifest',appleWebApp:{capable:true,title:'PCGS 记录',statusBarStyle:'black-translucent'},icons:{apple:'/journal-icon.svg'}};
import Journal from './journal';
export default function Page(){return <Journal/>;}
