import { useEffect, useState } from "react";
import type { AiConnectionInput, AiConnectionSettings, AiConnectionUpdate } from "@shared/types";
import { aiConnectionInputSchema } from "@shared/schemas";

export function AiSettingsPanel() {
  const [settings, setSettings] = useState<AiConnectionSettings | null>(null);
  const [draft, setDraft] = useState<AiConnectionInput | null>(null);
  const [busy, setBusy] = useState<"testing" | "saving" | null>(null);
  const [notice, setNotice] = useState<{ success: boolean; message: string } | null>(null);

  useEffect(() => {
    void window.desktopApi.ai.getSettings().then((next) => {
      setSettings(next);
      setDraft(next.connections.find(({ id }) => id === next.activeId) ?? null);
    }).catch((error: unknown) => {
      setNotice({ success: false, message: error instanceof Error ? error.message : "读取 AI 设置失败" });
    });
  }, []);

  if (!settings || !draft) {
    return <p role="status">{notice?.message ?? "正在加载 AI 设置…"}</p>;
  }

  const saved = settings.connections.find(({ id }) => id === draft.id);
  const hasSavedKey = Boolean(saved?.hasApiKey && saved.baseUrl === draft.baseUrl.trim());
  const dirty = !saved || draft.name !== saved.name || draft.baseUrl !== saved.baseUrl ||
    draft.model !== saved.model || draft.temperature !== saved.temperature ||
    draft.timeoutMs !== saved.timeoutMs || draft.apiKey !== undefined;

  function selectConnection(id: string) {
    const connection = settings?.connections.find((item) => item.id === id);
    if (connection) setDraft(connection);
    setNotice(null);
  }

  function updateDraft(values: Partial<AiConnectionInput>) {
    setDraft((current) => current ? { ...current, ...values } : current);
    setNotice(null);
  }

  async function save(update: AiConnectionUpdate) {
    setBusy("saving");
    setNotice(null);
    try {
      const next = await window.desktopApi.ai.saveSettings(update);
      setSettings(next);
      const id = update.action === "save" ? update.connection.id : next.activeId;
      setDraft(next.connections.find((connection) => connection.id === id) ?? null);
      const message = { save: "连接已保存", activate: "已切换当前连接", delete: "连接已删除" }[update.action];
      setNotice({ success: true, message });
    } catch (error) {
      setNotice({ success: false, message: error instanceof Error ? error.message : "更新连接失败" });
    } finally {
      setBusy(null);
    }
  }

  async function submitDraft(action: "save" | "test") {
    const parsed = aiConnectionInputSchema.safeParse(draft);
    if (!parsed.success) {
      setNotice({ success: false, message: parsed.error.issues[0]?.message ?? "AI 连接配置不正确" });
      return;
    }
    if (action === "save") {
      await save({ action, connection: parsed.data });
      return;
    }
    setBusy("testing");
    setNotice(null);
    try {
      setNotice(await window.desktopApi.ai.testConnection(parsed.data));
    } catch (error) {
      setNotice({ success: false, message: error instanceof Error ? error.message : "连接测试失败" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="ai-settings-panel">
      <fieldset className="ai-settings-panel__form" disabled={busy !== null}>
        <label className="field">
          <span>已保存的连接</span>
          <select value={saved?.id ?? ""} onChange={(event) => selectConnection(event.target.value)}>
            {!saved && <option value="" disabled>新连接（未保存）</option>}
            {settings.connections.map(({ id, name }) => (
              <option key={id} value={id}>{name}{id === settings.activeId ? "（当前）" : ""}</option>
            ))}
          </select>
        </label>
        <div className="ai-settings-panel__actions">
          <button className="button button--compact" type="button" onClick={() => {
            setDraft({ id: crypto.randomUUID(), name: "", baseUrl: "", model: "", temperature: 0.2, timeoutMs: 120_000 });
            setNotice(null);
          }}>新建连接</button>
          {saved && saved.id !== settings.activeId && (
            <>
              <button className="button button--compact" type="button" disabled={dirty}
                onClick={() => void save({ action: "activate", id: saved.id })}>设为当前</button>
              <button className="button button--compact" type="button" disabled={dirty}
                onClick={() => void save({ action: "delete", id: saved.id })}>删除连接</button>
            </>
          )}
        </div>
        <label className="field">
          <span>连接名称</span>
          <input value={draft.name} onChange={(event) => updateDraft({ name: event.target.value })} placeholder="例如：本地 LM Studio" />
        </label>
        <label className="field">
          <span>模型服务地址</span>
          <input value={draft.baseUrl} onChange={(event) => updateDraft({ baseUrl: event.target.value })} placeholder="http://127.0.0.1:1234/v1" />
          <small>填写支持 OpenAI Chat Completions 的基础地址。</small>
        </label>
        <label className="field">
          <span>API Key</span>
          <input type="password" autoComplete="off" value={draft.apiKey ?? ""}
            placeholder={hasSavedKey && draft.apiKey === undefined ? "已保存，留空继续使用" : "按服务要求填写"}
            onChange={(event) => updateDraft({ apiKey: event.target.value || undefined })} />
          <small>{saved?.hasApiKey && !hasSavedKey ? "地址已修改，请重新填写 API Key。" : "本地免鉴权服务可留空。"}</small>
        </label>
        {hasSavedKey && (
          <div className="ai-settings-panel__actions">
            <button className="button button--compact" type="button"
              onClick={() => updateDraft({ apiKey: draft.apiKey === "" ? undefined : "" })}>
              {draft.apiKey === "" ? "保留已保存的 Key" : "清除已保存的 Key"}
            </button>
          </div>
        )}
        <label className="field">
          <span>模型名称</span>
          <input value={draft.model} onChange={(event) => updateDraft({ model: event.target.value })} placeholder="例如：ornith-1.0-9b" />
          <small>文本和图片共用此模型。发送图片时请选择支持图片输入的模型。</small>
        </label>
        <details className="ai-settings-panel__advanced">
          <summary>高级设置</summary>
          <div className="ai-settings-panel__advanced-fields">
            <label className="field">
              <span>Temperature</span>
              <input type="number" min="0" max="2" step="0.1" value={draft.temperature}
                onChange={(event) => updateDraft({ temperature: Number(event.target.value) })} />
            </label>
            <label className="field">
              <span>超时（毫秒）</span>
              <input type="number" min="5000" max="300000" step="1000" value={draft.timeoutMs}
                onChange={(event) => updateDraft({ timeoutMs: Number(event.target.value) })} />
            </label>
          </div>
        </details>
        <div className="ai-settings-panel__actions">
          <button className="button button--compact" type="button" onClick={() => void submitDraft("test")}>
            {busy === "testing" ? "测试中…" : "测试连接"}
          </button>
          <button className="button button--primary button--compact" type="button" onClick={() => void submitDraft("save")}>
            {busy === "saving" ? "保存中…" : "保存"}
          </button>
        </div>
      </fieldset>
      {notice && <p role="status" className={`ai-settings-panel__status is-${notice.success ? "success" : "error"}`}>{notice.message}</p>}
    </div>
  );
}
