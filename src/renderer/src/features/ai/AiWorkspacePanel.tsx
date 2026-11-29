import {
  AlertCircle,
  History,
  PanelLeftClose,
  Settings2,
  Sparkles,
  Star,
  X
} from "lucide-react";
import { useEffect, useReducer, useRef, useState } from "react";
import type { AiImageUpload, AiSessionDetail, AiSessionSummary, CanvasDocument } from "@shared/types";
import type { AiCanvasBridge } from "./AiCanvasBridge";
import { useAiWorkspaceStore } from "../../stores/aiWorkspaceStore";
import { useWorkspaceStore } from "../../stores/workspaceStore";
import { Modal } from "../../components/Modal";
import { AiComposer, type AiComposerHandle } from "./components/AiComposer";
import { AiSessionSidebar } from "./components/AiSessionSidebar";
import { AiSettingsPanel } from "./components/AiSettingsPanel";
import { AiTurnMessage } from "./components/AiTurnMessage";
import { aiComposerReducer, initialAiComposerState } from "./model/composerReducer";
import type { PendingImage } from "./model/composerReducer";
import "./ai-workspace.css";

interface AiWorkspacePanelProps {
  open: boolean;
  workspaceId?: string;
  activeDocument?: CanvasDocument | null;
  activeBridge?: AiCanvasBridge;
  onClose: () => void;
}

const SUGGESTIONS = [
  "生成一张用户登录流程图",
  "解释当前图表的核心逻辑",
  "优化现有图表的结构和布局"
] as const;

const getError = (error: unknown, fallback: string): string =>
  error instanceof Error ? error.message : fallback;

export function AiWorkspacePanel({
  open,
  workspaceId,
  activeDocument,
  activeBridge,
  onClose
}: AiWorkspacePanelProps) {
  const [sessions, setSessions] = useState<AiSessionSummary[]>([]);
  const activeSessionId = useAiWorkspaceStore((state) =>
    workspaceId ? state.activeSessionIdByWorkspace[workspaceId] : undefined
  );
  const setActiveSession = useAiWorkspaceStore((state) => state.setActiveSession);
  const selectionSnapshot = useAiWorkspaceStore((state) =>
    activeDocument?.id ? state.canvasSnapshots[activeDocument.id] : undefined
  );
  const panelView = useAiWorkspaceStore((state) => state.panelView);
  const setPanelView = useAiWorkspaceStore((state) => state.setPanelView);
  const consumePendingIntent = useAiWorkspaceStore((state) => state.consumePendingIntent);
  const pendingIntent = useAiWorkspaceStore((state) => state.pendingIntent);
  const [detail, setDetail] = useState<AiSessionDetail | null>(null);
  const [composer, dispatchComposer] = useReducer(aiComposerReducer, initialAiComposerState);
  const { draft, submitting: busy, context } = composer;
  const {
    baseTurnId: selectedBaseTurnId,
    useSelection: pendingSelection,
    includeSelectionAppearance: pendingSelectionImage,
    images: pendingImages
  } = context;
  const [panelError, setPanelError] = useState<string | null>(null);
  const [renamingSessionId, setRenamingSessionId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [deletingSession, setDeletingSession] = useState<AiSessionSummary | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const pendingDrafts = useRef(new Map<string, { value: string; timer: number }>());
  const draftValues = useRef(new Map<string, string>());
  const detailRequest = useRef(0);
  const composerRef = useRef<AiComposerHandle>(null);
  const focusComposerOnLoad = useRef(false);
  const historyToggleRef = useRef<HTMLButtonElement>(null);

  const refreshSessions = async (): Promise<void> => {
    if (!workspaceId) return;
    const next = await window.desktopApi.ai.listSessions(workspaceId);
    if (useWorkspaceStore.getState().workspace?.id !== workspaceId) return;
    setSessions(next);
    const persisted = useAiWorkspaceStore.getState().activeSessionIdByWorkspace[workspaceId];
    const selected = next.find((session) => session.id === persisted)?.id ?? next[0]?.id;
    if (selected && selected !== activeSessionId) {
      setActiveSession(workspaceId, selected);
    }
    if (!selected) {
      const created = await window.desktopApi.ai.createSession({
        workspaceId,
        sourceDocumentId: activeDocument?.id
      });
      if (useWorkspaceStore.getState().workspace?.id !== workspaceId) return;
      setSessions([created]);
      setActiveSession(workspaceId, created.id);
    }
  };

  const isCurrentSession = (sessionId: string): boolean =>
    Boolean(workspaceId &&
      useWorkspaceStore.getState().workspace?.id === workspaceId &&
      useAiWorkspaceStore.getState().activeSessionIdByWorkspace[workspaceId] === sessionId);

  const refreshDetail = async (sessionId = activeSessionId, restoreDraft = false): Promise<void> => {
    if (!sessionId || !isCurrentSession(sessionId)) return;
    const request = ++detailRequest.current;
    try {
      const next = await window.desktopApi.ai.getSession(sessionId);
      if (request !== detailRequest.current || !isCurrentSession(sessionId)) return;
      setDetail(next);
      if (restoreDraft) {
        dispatchComposer({ type: "set-draft", value: draftValues.current.get(sessionId) ?? next.draftPrompt });
      }
    } catch (error) {
      if (request === detailRequest.current && isCurrentSession(sessionId)) throw error;
    }
  };

  useEffect(() => {
    if (!open || !workspaceId) return;
    void refreshSessions().catch((reason) =>
      setPanelError(getError(reason, "无法读取 AI 对话"))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspaceId]);

  useEffect(() => {
    if (!open || panelView !== "chat") setHistoryOpen(false);
  }, [open, panelView]);

  useEffect(() => {
    if (!open || !historyOpen || panelView !== "chat") return;
    const closeHistoryOnEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setHistoryOpen(false);
        window.setTimeout(() => historyToggleRef.current?.focus(), 0);
      }
    };
    window.addEventListener("keydown", closeHistoryOnEscape);
    return () => window.removeEventListener("keydown", closeHistoryOnEscape);
  }, [historyOpen, open, panelView]);

  useEffect(() => {
    setDetail(null);
    setPanelError(null);
    dispatchComposer({ type: "reset-after-send" });
    if (!activeSessionId || !workspaceId) return;
    void refreshDetail(activeSessionId, true).catch((reason) =>
      setPanelError(getError(reason, "无法读取当前对话"))
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, workspaceId]);

  useEffect(
    () =>
      window.desktopApi.ai.onTurnUpdated((turn) => {
        if (turn.sessionId !== activeSessionId) return;
        setDetail((current) => {
          if (current?.id !== turn.sessionId) return current;
          const exists = current.turns.some((item) => item.id === turn.id);
          return {
            ...current,
            turns: exists
              ? current.turns.map((item) => (item.id === turn.id ? turn : item))
              : [...current.turns, turn]
          };
        });
        if (workspaceId) {
          void window.desktopApi.ai.listSessions(workspaceId).then((next) => {
            if (useWorkspaceStore.getState().workspace?.id === workspaceId) setSessions(next);
          }).catch(() => undefined);
        }
      }),
    [activeSessionId, workspaceId]
  );

  useEffect(
    () => () => {
      context.images.forEach((image) => URL.revokeObjectURL(image.previewUrl));
    },
    [context.images]
  );

  useEffect(() => {
    const drafts = pendingDrafts.current;
    return () => {
      drafts.forEach(({ value, timer }, sessionId) => {
        window.clearTimeout(timer);
        void window.desktopApi.ai.updateSession({ sessionId, draftPrompt: value }).catch(() => undefined);
      });
    };
  }, []);

  useEffect(() => {
    if (!open || !pendingIntent || !detail || detail.id !== activeSessionId) return;
    const intent = consumePendingIntent();
    if (intent === "upload") {
      window.setTimeout(() => composerRef.current?.openFilePicker(), 0);
    } else if (intent === "explain-selection") {
      dispatchComposer({ type: "use-selection", enabled: true });
      updateDraft(draft || "请解释当前选中图表的内容与逻辑");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSessionId, detail, open, pendingIntent]);

  const updateDraft = (value: string): void => {
    dispatchComposer({ type: "set-draft", value });
    if (!activeSessionId) return;
    draftValues.current.set(activeSessionId, value);
    const previous = pendingDrafts.current.get(activeSessionId);
    if (previous) window.clearTimeout(previous.timer);
    const timer = window.setTimeout(() => {
      void window.desktopApi.ai
        .updateSession({ sessionId: activeSessionId, draftPrompt: value })
        .then(() => {
          if (pendingDrafts.current.get(activeSessionId)?.timer === timer) pendingDrafts.current.delete(activeSessionId);
        })
        .catch(() => undefined);
    }, 350);
    pendingDrafts.current.set(activeSessionId, { value, timer });
  };

  const createSession = async (): Promise<void> => {
    if (!workspaceId) return;
    try {
      const created = await window.desktopApi.ai.createSession({
        workspaceId,
        sourceDocumentId: activeDocument?.id
      });
      setSessions((items) => [created, ...items]);
      setActiveSession(workspaceId, created.id);
      setPanelError(null);
    } catch (reason) {
      setPanelError(getError(reason, "新建对话失败"));
    }
  };

  const renameSession = async (session: AiSessionSummary): Promise<void> => {
    const title = renameDraft.trim();
    if (!title || title === session.title) {
      setRenamingSessionId(null);
      return;
    }
    try {
      const updated = await window.desktopApi.ai.updateSession({
        sessionId: session.id,
        title
      });
      setSessions((items) =>
        items.map((item) => (item.id === updated.id ? updated : item))
      );
      setDetail((current) => current?.id === updated.id ? { ...current, ...updated } : current);
    } catch (reason) {
      setPanelError(getError(reason, "重命名失败"));
    } finally {
      setRenamingSessionId(null);
    }
  };

  const deleteSession = async (session: AiSessionSummary): Promise<void> => {
    try {
      await window.desktopApi.ai.deleteSession(session.id);
      const pendingDraft = pendingDrafts.current.get(session.id);
      if (pendingDraft) window.clearTimeout(pendingDraft.timer);
      pendingDrafts.current.delete(session.id);
      draftValues.current.delete(session.id);
      const remaining = sessions.filter((item) => item.id !== session.id);
      setSessions(remaining);
      if (workspaceId && isCurrentSession(session.id)) {
        setActiveSession(workspaceId, remaining[0]?.id);
        setDetail(null);
        if (remaining.length === 0) await refreshSessions();
      }
    } catch (reason) {
      setPanelError(getError(reason, "删除对话失败"));
    } finally {
      setDeletingSession(null);
    }
  };

  const addFiles = async (files: FileList | File[]): Promise<void> => {
    const file = Array.from(files)[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      setPanelError("只支持 PNG、JPEG 或 WEBP 图片");
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPanelError("单张图片不能超过 8 MB");
      return;
    }
    const data = await file.arrayBuffer();
    const previewUrl = URL.createObjectURL(file);
    context.images.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    dispatchComposer({
      type: "add-image",
      image: {
        fileName: file.name || "image",
        mimeType: file.type as PendingImage["mimeType"],
        data,
        previewUrl
      }
    });
    setPanelError(null);
  };

  const removeImage = (image: PendingImage): void => {
    URL.revokeObjectURL(image.previewUrl);
    dispatchComposer({ type: "remove-image", image });
  };

  const send = async (): Promise<void> => {
    const prompt = draft.trim();
    if (!activeSessionId || detail?.id !== activeSessionId || !prompt || busy) return;
    const selection = pendingSelection ? activeBridge?.getSelectionContext() : undefined;
    if (pendingSelection && !selection) {
      setPanelError("当前没有可参考的选区");
      return;
    }
    dispatchComposer({ type: "set-submitting", value: true });
    setPanelError(null);
    let submitted = false;
    try {
      let selectionImage: AiImageUpload | undefined;
      if (pendingSelectionImage && activeBridge?.exportSelectionPreview) {
        try {
          selectionImage = await activeBridge.exportSelectionPreview();
        } catch {
          setPanelError("选区图片导出失败，将仅发送结构摘要");
        }
      }
      const images = pendingImages.length
        ? pendingImages.map((image) => ({
            fileName: image.fileName,
            mimeType: image.mimeType,
            data: image.data
          }))
        : selectionImage
          ? [selectionImage]
          : undefined;
      const mode = selectedBaseTurnId
        ? "revise"
        : images
          ? "reference_image"
          : pendingSelection
            ? "extend_selection"
            : "create";
      const pendingDraft = pendingDrafts.current.get(activeSessionId);
      if (pendingDraft) {
        window.clearTimeout(pendingDraft.timer);
        pendingDrafts.current.delete(activeSessionId);
      }
      await window.desktopApi.ai.generateTurn({
        sessionId: activeSessionId,
        prompt,
        mode,
        baseTurnId: selectedBaseTurnId,
        selection,
        images
      });
      submitted = true;
      draftValues.current.delete(activeSessionId);
      if (isCurrentSession(activeSessionId)) {
        dispatchComposer({ type: "reset-after-send" });
        pendingImages.forEach((image) => URL.revokeObjectURL(image.previewUrl));
      }
      await refreshSessions();
      await refreshDetail(activeSessionId);
    } catch (reason) {
      if (!submitted) {
        draftValues.current.set(activeSessionId, draft);
        await window.desktopApi.ai.updateSession({ sessionId: activeSessionId, draftPrompt: draft }).catch(() => undefined);
      }
      if (isCurrentSession(activeSessionId)) {
        setPanelError(getError(reason, submitted ? "无法刷新 AI 对话" : "AI 图表生成失败"));
      }
      await refreshDetail(activeSessionId).catch(() => undefined);
    } finally {
      dispatchComposer({ type: "set-submitting", value: false });
    }
  };

  const repair = async (turnId: string, prompt: string, parseError?: string): Promise<void> => {
    if (!activeSessionId || detail?.id !== activeSessionId || !parseError || busy) return;
    dispatchComposer({ type: "set-submitting", value: true });
    setPanelError(null);
    try {
      await window.desktopApi.ai.repairTurn({
        sessionId: activeSessionId,
        turnId,
        prompt,
        parseError
      });
      await refreshSessions();
      await refreshDetail(activeSessionId);
    } catch (reason) {
      if (isCurrentSession(activeSessionId)) setPanelError(getError(reason, "AI 修复失败"));
    } finally {
      dispatchComposer({ type: "set-submitting", value: false });
    }
  };

  const currentDetail = detail?.id === activeSessionId ? detail : null;
  useEffect(() => {
    if (!currentDetail || !focusComposerOnLoad.current) return;
    focusComposerOnLoad.current = false;
    composerRef.current?.focus();
  }, [currentDetail]);
  const isGenerating = Boolean(currentDetail?.turns.some((turn) => turn.status === "generating"));
  const selectionAvailable = Boolean(selectionSnapshot?.hasSelection);
  const showChat = panelView === "chat";

  return (
    <aside className={`ai-workspace-panel ${open ? "is-open" : "is-closed"}`} aria-hidden={!open} inert={!open}>
      <header className="ai-workspace-panel__header">
        <div className="ai-workspace-panel__identity">
          <span className="ai-workspace-panel__mark">
            <Sparkles size={17} />
          </span>
          <div>
            <strong>AI 图表助手</strong>
            <span>{activeDocument ? `当前画布：${activeDocument.name}` : "描述想法，生成可编辑图表"}</span>
          </div>
        </div>
        <div className="ai-workspace-panel__actions">
          {showChat && (
            <button
              ref={historyToggleRef}
              className={`ai-history-toggle ${historyOpen ? "is-active" : ""}`}
              type="button"
              aria-label={historyOpen ? "收起历史对话" : "历史对话"}
              aria-controls="ai-conversation-history"
              aria-expanded={historyOpen}
              title={historyOpen ? "收起历史对话" : "查看历史对话"}
              onClick={() => setHistoryOpen((value) => !value)}
            >
              {historyOpen ? <PanelLeftClose size={16} /> : <History size={16} />}
              <span>{historyOpen ? "收起" : "历史"}</span>
            </button>
          )}
          <button
            className={`editor-icon-button ${panelView === "settings" ? "is-active" : ""}`}
            type="button"
            aria-label="AI 设置"
            aria-pressed={panelView === "settings"}
            title="AI 设置"
            onClick={() => setPanelView(panelView === "settings" ? "chat" : "settings")}
          >
            <Settings2 size={17} />
          </button>
          <button className="editor-icon-button" type="button" aria-label="关闭 AI 面板" onClick={onClose}>
            <X size={18} />
          </button>
        </div>
      </header>
      {showChat ? (
        <div className={`ai-workspace-panel__body ${historyOpen ? "has-history" : "no-history"}`}>
          <button
            className="ai-history-backdrop"
            type="button"
            aria-label="关闭历史对话"
            aria-hidden={!historyOpen}
            inert={!historyOpen}
            tabIndex={-1}
            onClick={() => {
              setHistoryOpen(false);
              window.setTimeout(() => historyToggleRef.current?.focus(), 0);
            }}
          />
          <AiSessionSidebar
            open={historyOpen}
            sessions={sessions}
            activeSessionId={activeSessionId}
            renamingSessionId={renamingSessionId}
            renameDraft={renameDraft}
            onClose={() => {
              setHistoryOpen(false);
              window.setTimeout(() => historyToggleRef.current?.focus(), 0);
            }}
            onSelect={(sessionId) => {
              if (workspaceId) setActiveSession(workspaceId, sessionId);
              setHistoryOpen(false);
              if (sessionId === currentDetail?.id) composerRef.current?.focus();
              else focusComposerOnLoad.current = true;
            }}
            onStartRename={(session) => {
              setRenamingSessionId(session.id);
              setRenameDraft(session.title);
            }}
            onRenameDraftChange={setRenameDraft}
            onRename={(session) => void renameSession(session)}
            onCancelRename={() => setRenamingSessionId(null)}
            onDelete={setDeletingSession}
            onCreate={() => {
              setHistoryOpen(false);
              focusComposerOnLoad.current = true;
              void createSession();
            }}
          />
          <section className="ai-conversation-view">
            <div className="ai-turn-list">
              {!currentDetail ? (
                <div className="ai-empty-state">
                  <p role="status">{panelError ? "无法显示对话" : "正在读取对话…"}</p>
                  {panelError && (
                    <button className="button button--compact" type="button" onClick={() => {
                      setPanelError(null);
                      const retry = activeSessionId ? refreshDetail(activeSessionId, true) : refreshSessions();
                      void retry.catch((error) => setPanelError(getError(error, "无法读取对话")));
                    }}>重试</button>
                  )}
                </div>
              ) : currentDetail.turns.length ? (
                currentDetail.turns.map((turn) => (
                  <AiTurnMessage
                    key={turn.id}
                    turn={turn}
                    activeBridge={activeBridge}
                    activeDocumentId={activeDocument?.id}
                    onBase={() => dispatchComposer({ type: "use-base-turn", turnId: turn.id })}
                    onRepair={(parseError) => void repair(turn.id, turn.prompt, parseError)}
                    onRefresh={() => refreshDetail()}
                  />
                ))
              ) : (
                <div className="ai-empty-state">
                  <div className="ai-empty-state__avatar" aria-hidden="true">
                    <Sparkles size={22} />
                  </div>
                  <p className="ai-empty-state__greeting">可以从这些开始</p>
                  <div className="ai-empty-state__suggestions">
                    {SUGGESTIONS.map((text) => (
                      <button
                        key={text}
                        type="button"
                        className="ai-suggestion-chip"
                        onClick={() => updateDraft(text)}
                      >
                        <Star size={13} />
                        <span>{text}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <AiComposer
              ref={composerRef}
              draft={draft}
              busy={busy || isGenerating}
              hasDetail={Boolean(currentDetail)}
              selectionAvailable={selectionAvailable}
              pendingSelection={pendingSelection}
              pendingSelectionImage={pendingSelectionImage}
              selectedBaseTurnId={selectedBaseTurnId}
              pendingImages={pendingImages}
              onDraftChange={updateDraft}
              onSend={() => void send()}
              onAddFiles={(files) => void addFiles(files)}
              onToggleSelection={() =>
                dispatchComposer({ type: "use-selection", enabled: !pendingSelection })
              }
              onToggleSelectionImage={() => {
                if (pendingImages.length > 0) {
                  setPanelError("当前一次生成仅支持一张图片");
                  return;
                }
                dispatchComposer({
                  type: "include-selection-appearance",
                  enabled: !pendingSelectionImage
                });
              }}
              onClearBase={() => dispatchComposer({ type: "use-base-turn" })}
              onClearSelection={() => dispatchComposer({ type: "use-selection", enabled: false })}
              onRemoveImage={removeImage}
            />
            {panelError && (
              <div className="ai-panel-error ai-panel-error--global" role="alert">
                <AlertCircle size={15} />
                <span>{panelError}</span>
                <button type="button" aria-label="关闭错误提示" onClick={() => setPanelError(null)}>
                  <X size={14} />
                </button>
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="ai-workspace-panel__body no-history">
          <AiSettingsPanel />
        </div>
      )}
      {deletingSession && (
        <Modal
          title="删除对话"
          onClose={() => setDeletingSession(null)}
          footer={
            <>
              <button className="button" type="button" onClick={() => setDeletingSession(null)}>
                取消
              </button>
              <button
                className="button button--danger"
                type="button"
                onClick={() => void deleteSession(deletingSession)}
              >
                删除
              </button>
            </>
          }
        >
          <p className="ai-confirm-copy">
            确定删除“{deletingSession.title}”及其中的生成记录吗？
          </p>
        </Modal>
      )}
    </aside>
  );
}
