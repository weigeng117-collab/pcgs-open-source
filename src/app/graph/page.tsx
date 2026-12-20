import type { Metadata } from "next";
import { GraphClient } from "./graph-client";
export const metadata:Metadata={title:"基础图谱 · 个人认知系统",description:"一千节点模拟数据的基础三维绘制与选择；静态测试坐标，非语义布局。",icons:{icon:"data:,"}};
export default function GraphPage(){return <GraphClient/>;}
