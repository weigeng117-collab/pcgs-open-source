import type {Metadata} from "next";
import Atlas from "./workspace";
export const metadata:Metadata={title:"个人认知图谱 · 连续空间",description:"在本地记录知识、保留原始依据，并在连续的三维空间中探索关联。"};
export default function Page(){return <Atlas/>;}
