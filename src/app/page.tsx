import { CONTRACT_VERSION } from "@/contracts";
import { moduleCatalog } from "@/modules/master/module-catalog";

export default function FoundationPage() {
  return (
    <main>
      <section className="hero" aria-labelledby="project-title">
        <p className="eyebrow">版本 0.1 · 阶段零：工程基础</p>
        <h1 id="project-title">个人认知图谱</h1>
        <p className="lede">个人多尺度连续三维认知图谱</p>
        <div className="status" data-testid="foundation-status">
          <span className="statusDot" aria-hidden="true" />
          工程基础已就绪 · 接口契约版本 {CONTRACT_VERSION}
        </div>
      </section>

      <section className="principle" aria-labelledby="principle-title">
        <p id="principle-title">项目核心原则</p>
        <blockquote>领域是社群，节点是身份，视角是临时投影。</blockquote>
      </section>

      <section aria-labelledby="modules-title">
        <div className="sectionHeading">
          <h2 id="modules-title">模块职责</h2>
          <p>当前阶段已建立工程基础与职责边界，产品功能将在后续阶段逐步实现。</p>
        </div>
        <ol className="moduleGrid">
          {moduleCatalog.map((module) => (
            <li key={module.id}>
              <span>{module.id}</span>
              <h3>{module.name}</h3>
              <p>{module.responsibility}</p>
            </li>
          ))}
        </ol>
      </section>

      <footer>
        <span>一张统一图谱</span>
        <span>优先采用网页图形渲染</span>
        <span>人工智能可选</span>
        <span>接口契约先行</span>
      </footer>
    </main>
  );
}
