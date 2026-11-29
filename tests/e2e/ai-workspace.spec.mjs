import { Buffer } from "node:buffer";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

test("AI workspace saves and switches named connections and uses one model for text and images", async () => {
  const workspacePath = await mkdtemp(resolve(tmpdir(), "drawspace-ai-workspace-"));
  const userDataPath = await mkdtemp(resolve(tmpdir(), "drawspace-ai-user-data-"));
  const requests = [];
  const modelServer = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    requests.push({ path: request.url, authorization: request.headers.authorization, body: JSON.parse(body) });
    response.writeHead(200, { "Content-Type": "application/json" });
    response.end(JSON.stringify({
      choices: [{ message: { content: "flowchart LR\nA[输入] --> B[处理] --> C[输出]" } }]
    }));
  });
  await new Promise((resolveListen) => modelServer.listen(0, "127.0.0.1", resolveListen));
  const address = modelServer.address();
  const modelBaseUrl = `http://127.0.0.1:${address.port}/v1`;
  let application;

  try {
    application = await electron.launch({
      args: [
        ".",
        `--user-data-dir=${userDataPath}`,
        "--disable-gpu",
        "--disable-crash-reporter",
        "--no-sandbox"
      ],
      env: { ...process.env, DRAWSPACE_E2E_WORKSPACE: workspacePath }
    });
    const page = await application.firstWindow();
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.locator(".workspace-page")).toBeVisible();
    await page.evaluate(async (baseUrl) => {
      const current = await window.desktopApi.ai.getSettings();
      await window.desktopApi.ai.saveSettings({
        action: "save", connection: { ...current.connections[0], baseUrl, model: "e2e-text-model" }
      });
    }, modelBaseUrl);

    const documentId = await page.evaluate(async () => {
      const created = await window.desktopApi.documents.create();
      const workspaceId = created.document.workspaceId;
      await window.desktopApi.ai.createSession({ workspaceId, title: "另一个对话" });
      await window.desktopApi.ai.createSession({ workspaceId, title: "草稿验证" });
      return created.document.id;
    });
    await page.evaluate((id) => {
      location.hash = `#/editor/${id}`;
    }, documentId);
    await expect(page.locator(".editor-workspace")).toBeVisible();

    await page.getByRole("button", { name: "打开 AI 菜单" }).click();
    await page.getByRole("menuitem", { name: /AI 助手/ }).click();
    await expect(page.locator(".ai-workspace-panel")).toBeVisible();
    await expect(page.getByText("AI 图表助手", { exact: true })).toBeVisible();
    await expect(page.getByPlaceholder("描述你想要的图表…")).toBeVisible();

    const historyToggle = page.getByRole("button", { name: "历史对话", exact: true });
    await expect(historyToggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#ai-conversation-history")).toBeHidden();
    await historyToggle.click();
    const historyDrawer = page.getByRole("navigation", { name: "历史对话" });
    await expect(historyDrawer).toBeVisible();
    const activeHistoryToggle = page.getByRole("button", { name: "收起历史对话" }).first();
    await expect(activeHistoryToggle).toHaveAttribute(
      "aria-expanded",
      "true"
    );
    const activeHistoryToggleBox = await activeHistoryToggle.boundingBox();
    expect(activeHistoryToggleBox?.y).toBeGreaterThan(44);
    await expect(historyDrawer.getByRole("button", { name: "收起历史对话" })).toBeFocused();
    await page.waitForTimeout(220);
    if (process.env.DRAWSPACE_AI_HISTORY_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_AI_HISTORY_SCREENSHOT, fullPage: true });
    }
    await historyDrawer.getByRole("button", { name: "收起历史对话" }).click();
    await expect(historyDrawer).toHaveCount(0);
    await expect(historyToggle).toBeFocused();

    await historyToggle.click();
    await historyDrawer.locator(".ai-session-item > button").first().click();
    await expect(historyDrawer).toHaveCount(0);
    await expect(page.getByPlaceholder("描述你想要的图表…")).toBeFocused();

    const chatInput = page.getByPlaceholder("描述你想要的图表…");
    await historyToggle.click();
    await historyDrawer.getByRole("button", { name: /草稿验证/ }).click();
    await chatInput.fill("切换回来后还在的草稿");
    await historyToggle.click();
    await historyDrawer.getByRole("button", { name: /另一个对话/ }).click();
    await expect(chatInput).toHaveValue("");
    await historyToggle.click();
    await historyDrawer.getByRole("button", { name: /草稿验证/ }).click();
    await expect(chatInput).toHaveValue("切换回来后还在的草稿");

    await expect(page.getByRole("button", { name: "上传截图生成图表" })).toBeEnabled();

    if (process.env.DRAWSPACE_AI_EMPTY_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_AI_EMPTY_SCREENSHOT, fullPage: true });
    }

    await page.getByRole("button", { name: "AI 设置" }).click();
    const connections = page.getByLabel("已保存的连接");
    await expect(connections).toBeVisible();
    const originalConnectionId = await connections.inputValue();
    await page.getByRole("button", { name: "新建连接" }).click();
    await page.getByLabel("连接名称").fill("云端测试");
    await page.getByLabel("模型服务地址").fill(modelBaseUrl);
    await page.getByLabel(/^API Key/).fill("e2e-key");
    await page.getByLabel("模型名称").fill("e2e-unified-model");
    await connections.selectOption(originalConnectionId);
    await connections.selectOption("");
    await expect(page.getByLabel("连接名称")).toHaveValue("云端测试");
    await expect(page.getByLabel("模型名称")).toHaveValue("e2e-unified-model");
    await page.getByRole("button", { name: "测试连接" }).click();
    await expect(page.getByRole("status")).toHaveText(/连接成功/);
    await page.getByRole("button", { name: "保存", exact: true }).click();
    await expect(page.getByRole("status")).toHaveText("连接已保存");
    expect(await page.evaluate(async () => {
      const { activeId, connections } = await window.desktopApi.ai.getSettings();
      return connections.find(({ id }) => id === activeId)?.model;
    })).toBe("e2e-text-model");
    await page.getByRole("button", { name: "设为当前" }).click();
    await expect(page.getByRole("status")).toHaveText("已切换当前连接");
    await expect(page.getByLabel(/^API Key/)).toHaveValue("");
    const activeConnectionId = await connections.inputValue();
    await connections.selectOption(originalConnectionId);
    await page.getByRole("button", { name: "删除连接", exact: true }).click();
    const deleteConnection = page.getByRole("dialog", { name: "删除 AI 连接" });
    await expect(deleteConnection).toContainText("历史对话仍会保留");
    await deleteConnection.getByRole("button", { name: "取消" }).click();
    await expect(connections).toHaveValue(originalConnectionId);
    await connections.selectOption(activeConnectionId);
    if (process.env.DRAWSPACE_AI_SETTINGS_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_AI_SETTINGS_SCREENSHOT, fullPage: true });
    }

    await page.getByRole("button", { name: "AI 设置" }).click();
    const composer = page.getByPlaceholder("描述你想要的图表…");
    await composer.fill("生成一个输入、处理和输出的流程图");
    await page.getByRole("button", { name: "发送", exact: true }).click();
    await expect(page.getByText("已为你生成图表预览如下：", { exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Mermaid 图表预览" })).toBeVisible();
    await expect(page.getByRole("button", { name: "放入画布" })).toBeVisible();
    await page.locator('.ai-composer input[type="file"]').setInputFiles({
      name: "reference.png",
      mimeType: "image/png",
      buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a2FoAAAAASUVORK5CYII=", "base64")
    });
    await composer.fill("根据截图生成流程图");
    await page.getByRole("button", { name: "发送", exact: true }).click();
    await expect(page.getByRole("img", { name: "Mermaid 图表预览" })).toHaveCount(2);
    expect(requests).toHaveLength(3);
    for (const request of requests) {
      expect(request.path).toBe("/v1/chat/completions");
      expect(request.authorization).toBe("Bearer e2e-key");
      expect(request.body.model).toBe("e2e-unified-model");
    }
    expect(JSON.stringify(requests[2].body.messages)).toContain("data:image/png;base64,");
    if (process.env.DRAWSPACE_AI_RESULT_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_AI_RESULT_SCREENSHOT, fullPage: true });
    }

    await page.getByRole("button", { name: "工作区", exact: true }).click();
    await expect(page.locator(".workspace-page")).toBeVisible();
    await page.getByRole("button", { name: "设置", exact: true }).click();
    await expect(page.locator(".settings-page")).toBeVisible();
    await page.getByRole("button", { name: "AI", exact: true }).click();
    await expect(page.getByLabel("已保存的连接").locator("option:checked")).toHaveText("云端测试（当前）");
    if (process.env.DRAWSPACE_SETTINGS_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_SETTINGS_SCREENSHOT, fullPage: true });
    }
    await page.getByRole("button", { name: "常规", exact: true }).click();
    await expect(page.getByRole("heading", { name: "外观", exact: true })).toBeVisible();
    if (process.env.DRAWSPACE_SETTINGS_GENERAL_SCREENSHOT) {
      await page.screenshot({ path: process.env.DRAWSPACE_SETTINGS_GENERAL_SCREENSHOT, fullPage: true });
    }
  } finally {
    await application?.close();
    await new Promise((resolveClose) => modelServer.close(resolveClose));
    await rm(workspacePath, { recursive: true, force: true });
    await rm(userDataPath, { recursive: true, force: true });
  }
});
