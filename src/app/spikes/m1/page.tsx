import type { Metadata } from "next";
import { M1SpikeClient } from "./spike-client";

export const metadata: Metadata = {
  title: "M1 渲染与局部布局实验｜个人认知图谱",
  description: "验证三维渲染、稳定布局、局部力学与可中断相机的独立实验入口。",
};

export default function M1SpikePage() {
  return <M1SpikeClient />;
}
