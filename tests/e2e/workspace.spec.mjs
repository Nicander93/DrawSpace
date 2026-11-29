import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { _electron as electron, expect, test } from "@playwright/test";

test("创建、保存、回收站、冲突和异常恢复主流程", async () => {
  const workspacePath = await mkdtemp(resolve(tmpdir(), "drawspace-e2e-"));
  const profilePath = await mkdtemp(resolve(tmpdir(), "drawspace-profile-e2e-"));
  const args = [".", `--user-data-dir=${profilePath}`, "--disable-gpu", "--disable-crash-reporter", "--no-sandbox"];
  let application;

  try {
    application = await electron.launch({
      args,
      env: {
        ...process.env,
        DRAWSPACE_E2E_WORKSPACE: workspacePath
      }
    });
    let page = await application.firstWindow();
    await expect(page.locator(".workspace-page")).toBeVisible();

    await page.getByRole("button", { name: "新建画布" }).first().click();
    await expect(page.locator(".editor-canvas")).toBeVisible();

    await page.locator('input[data-testid="toolbar-rectangle"]').click({ force: true });
    const box = await page.locator(".excalidraw__canvas").first().boundingBox();
    if (!box) throw new Error("canvas is not visible");
    await page.mouse.move(box.x + box.width / 2 - 80, box.y + box.height / 2 - 50);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 80, box.y + box.height / 2 + 50);
    await page.mouse.up();
    await page.keyboard.press("Control+s");
    await expect(page.locator(".editor-workspace__save-status--saved")).toBeVisible();
    const documentId = await page.evaluate(() => location.hash.split("/").at(-1));
    await page.locator(".editor-workspace__back").press("Enter");
    await expect(page.locator(".workspace-page")).toBeVisible();
    await page.getByRole("button", { name: "全部画布", exact: true }).click();
    const documentContent = await page.evaluate((id) => window.desktopApi.documents.open(id), documentId);
    expect(documentContent.sceneData.elements).toHaveLength(1);

    const copiedDocument = await page.evaluate((id) => window.desktopApi.documents.copy(id), documentId);
    const card = page.locator(".document-card").filter({
      has: page.getByRole("heading", { name: documentContent.document.name, exact: true })
    });
    const copiedCard = page.locator(".document-card").filter({
      has: page.getByRole("heading", { name: copiedDocument.name, exact: true })
    });
    await card.click({ button: "right" });
    await page.getByRole("button", { name: "移入回收站", exact: true }).click();
    await expect(card).toHaveCount(0);
    await copiedCard.click({ button: "right" });
    await page.getByRole("button", { name: "移入回收站", exact: true }).click();
    await expect(page.locator(".toast--undo")).toContainText("已将 2 个画布移入回收站");
    await page.locator(".toast--undo").getByRole("button", { name: "撤销", exact: true }).click();
    await expect(card).toBeVisible();
    await expect(copiedCard).toBeVisible();
    await card.click({ button: "right" });
    await page.getByRole("button", { name: "移入回收站", exact: true }).click();
    await page.getByRole("button", { name: "回收站" }).click();
    await expect(card).toBeVisible();
    await page.getByRole("button", { name: "清空回收站", exact: true }).click();
    const confirmation = page.getByRole("dialog", { name: "清空回收站" });
    await expect(confirmation).toContainText("无法撤销");
    await confirmation.getByRole("button", { name: "取消" }).click();
    await expect(card).toBeVisible();
    const originalPath = resolve(workspacePath, documentContent.document.relativePath);
    const replacement = JSON.stringify({ ...documentContent.sceneData, elements: [] });
    await writeFile(originalPath, replacement, "utf8");
    await card.click({ button: "right" });
    await page.getByRole("button", { name: "恢复", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: "已保留两份" })).toBeVisible();

    const reopened = await page.evaluate(async (documentId) => {
      return window.desktopApi.documents.open(documentId);
    }, documentContent.document.id);
    expect(reopened.document.relativePath).not.toBe(documentContent.document.relativePath);
    expect(await readFile(originalPath, "utf8")).toBe(replacement);
    const absolutePath = resolve(workspacePath, reopened.document.relativePath);
    const externalScene = JSON.parse(await readFile(absolutePath, "utf8"));
    externalScene.elements = [{ id: "external-change" }];
    await writeFile(absolutePath, JSON.stringify(externalScene), "utf8");
    const conflictResult = await page.evaluate(
      async ({ reopened }) =>
        window.desktopApi.documents.save({
          documentId: reopened.document.id,
          expectedVersion: reopened.version,
          sceneData: {
            ...reopened.sceneData,
            elements: [{ id: "local-change" }]
          }
        }),
      { reopened }
    );
    expect(conflictResult.status).toBe("conflict");
    expect(JSON.parse(await readFile(absolutePath, "utf8")).elements).toEqual([
      { id: "external-change" }
    ]);

    await page.evaluate(async ({ reopened }) => {
      await window.desktopApi.recovery.save({
        documentId: reopened.document.id,
        sourcePath: reopened.document.relativePath,
        savedAt: Date.now() + 10_000,
        sourceModifiedAt: reopened.document.modifiedAt,
        sceneData: {
          ...reopened.sceneData,
          elements: [{ id: "recoverable-change" }]
        },
        sessionId: reopened.sessionId
      });
    }, { reopened });

    await application.evaluate(({ app }) => app.exit(0));
    application = await electron.launch({
      args,
      env: {
        ...process.env,
        DRAWSPACE_E2E_WORKSPACE: workspacePath
      }
    });
    page = await application.firstWindow();
    await expect(page.getByText("找到了未保存的画布")).toBeVisible();
  } finally {
    await application?.evaluate(({ app }) => app.exit(0)).catch(() => undefined);
    await rm(workspacePath, { recursive: true, force: true });
    await rm(profilePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
