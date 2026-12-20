import Link from "next/link";

export default function NotFound() {
  return (
    <main>
      <h1>页面未找到</h1>
      <p>这个地址暂时没有对应的页面。</p>
      <Link href="/">返回首页</Link>
    </main>
  );
}
