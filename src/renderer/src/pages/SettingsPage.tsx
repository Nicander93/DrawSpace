import {
  ArrowLeft,
  Check,
  Type,
  FolderOpen,
  HardDrive,
  Moon,
  Sun,
  Monitor,
  Settings2,
  Sparkles
} from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { WindowControls } from "../components/WindowControls";
import { useWorkspaceStore } from "../stores/workspaceStore";
import { useAppCloseHandler } from "../features/lifecycle/AppCloseContext";
import { useTheme } from "../features/theme/ThemeContext";
import { AiSettingsPanel } from "../features/ai/components/AiSettingsPanel";
type SettingsCategory = "general" | "ai";

export function SettingsPage() {
  const navigate = useNavigate();
  const { workspace, chooseWorkspace } = useWorkspaceStore();
  const { preference, fontSize, setPreference, setFontSize } = useTheme();
  const [activeCategory, setActiveCategory] = useState<SettingsCategory>("general");
  useAppCloseHandler((request) =>
    window.desktopApi.lifecycle.respondToClose({ requestId: request.requestId, decision: "proceed" })
  );

  return (
    <div className="settings-page">
      <header className="settings-titlebar">
        <button type="button" onClick={() => navigate("/")}>
          <ArrowLeft size={18} />
          返回工作区
        </button>
        <span>设置</span>
        <div className="settings-titlebar__drag-region" />
        <WindowControls />
      </header>
      <main>
        <aside>
          <div className="settings-nav__header">
            <strong>设置</strong>
            <small>DrawSpace 工作区</small>
          </div>
          <nav className="settings-nav" aria-label="设置分类">
            <button
              className={activeCategory === "general" ? "is-active" : ""}
              type="button"
              aria-current={activeCategory === "general" ? "page" : undefined}
              onClick={() => setActiveCategory("general")}
            >
              <Settings2 size={17} />
              常规
            </button>
            <button
              className={activeCategory === "ai" ? "is-active" : ""}
              type="button"
              aria-current={activeCategory === "ai" ? "page" : undefined}
              onClick={() => setActiveCategory("ai")}
            >
              <Sparkles size={17} />
              AI
            </button>
          </nav>
        </aside>
        <div className="settings-content">
          {activeCategory === "ai" && <section className="settings-section--ai">
            <h2>AI</h2>
            <p>通过本地或兼容 OpenAI API 的模型，将自然语言转换为可编辑 Mermaid 图表。</p>
            <AiSettingsPanel />
          </section>}

          {activeCategory === "general" && <>
          <section>
            <h2>外观</h2>
            <p>选择适合你的画布工作区主题。</p>
            <div className="theme-options">
              {([
                { value: "light" as const, label: "浅色", icon: Sun },
                { value: "dark" as const, label: "深色", icon: Moon },
                { value: "system" as const, label: "跟随系统", icon: Monitor }
              ]).map(({ value, label, icon: Icon }) => (
                <button
                  type="button"
                  key={value}
                  className={preference === value ? "is-active" : ""}
                  onClick={() => setPreference(value)}
                >
                  <Icon size={21} />
                  <span>{label}</span>
                  {preference === value && <Check size={16} />}
                </button>
              ))}
            </div>
          </section>

          <section>
            <div className="settings-section-heading">
              <div>
                <h2>字体大小</h2>
                <p>调整 DrawSpace 界面的显示大小，设置会自动保存。</p>
              </div>
              <output className="font-size-value" htmlFor="font-size">{fontSize}%</output>
            </div>
            <div className="font-size-control">
              <Type size={16} aria-hidden="true" />
              <input
                id="font-size"
                type="range"
                min="80"
                max="130"
                step="1"
                value={fontSize}
                aria-label="字体大小"
                aria-valuetext={`${fontSize}%`}
                onChange={(event) => setFontSize(Number(event.target.value))}
              />
              <Type size={22} aria-hidden="true" />
            </div>
            <div className="font-size-range-labels" aria-hidden="true">
              <span>小</span>
              <span>默认</span>
              <span>大</span>
            </div>
          </section>

          <section>
            <h2>当前工作区</h2>
            <p>切换前会先结束当前编辑会话，然后重新扫描新目录。</p>
            <div className="current-workspace">
              <span><HardDrive size={22} /></span>
              <div>
                <strong>{workspace?.name}</strong>
                <small>{workspace?.rootPath}</small>
              </div>
              <i>已连接</i>
            </div>
            <div className="settings-actions">
              <button
                className="button"
                type="button"
                onClick={() => void chooseWorkspace()}
              >
                <FolderOpen size={16} />
                切换工作区
              </button>
            </div>
          </section>

          <section>
            <h2>隐私</h2>
            <div className="privacy-note">
              AI 会话历史、Mermaid 和截图附件保存在本机 userData 目录。只有用户明确发送的输入、选区摘要和截图会发送给配置的模型服务，不会发送整个画布、文件路径或工作区内容。数据是否离开本机取决于你配置的模型服务地址。
            </div>
          </section>
          </>}
        </div>
      </main>
    </div>
  );
}
