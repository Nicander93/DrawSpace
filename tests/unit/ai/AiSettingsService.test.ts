import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { AiSettingsService, DEFAULT_AI_SETTINGS } from "@main/services/ai/AiSettingsService";

describe("AiSettingsService", () => {
  it("文件不存在时使用本地默认连接", async () => {
    const service = new AiSettingsService(await mkdtemp(join(tmpdir(), "drawspace-ai-")));
    expect(await service.get()).toEqual(DEFAULT_AI_SETTINGS);
    expect((await service.getSettings()).connections).toHaveLength(1);
  });

  it("将原视觉模型迁移为独立连接并保留原来的当前模型", async () => {
    const directory = await mkdtemp(join(tmpdir(), "drawspace-ai-"));
    await writeFile(join(directory, "ai-settings.json"), JSON.stringify({
      ...DEFAULT_AI_SETTINGS, model: "text", visionModel: "image"
    }));
    const service = new AiSettingsService(directory);
    const settings = await service.getSettings();
    expect(settings.connections.map(({ model }) => model)).toEqual(["text", "image"]);
    expect((await service.get()).model).toBe("text");
    await service.save({ action: "activate", id: settings.connections[1]?.id });
    expect((await new AiSettingsService(directory).get()).model).toBe("image");
  });

  it("保存多条连接、独立启用，并仅对原地址复用加密 Key", async () => {
    const directory = await mkdtemp(join(tmpdir(), "drawspace-ai-"));
    const credentials = {
      isEncryptionAvailable: () => true,
      encryptString: () => Buffer.from("encrypted"),
      decryptString: () => "test-secret"
    };
    const service = new AiSettingsService(directory, undefined, credentials);
    const connection = {
      ...DEFAULT_AI_SETTINGS, id: "00000000-0000-4000-8000-000000000003",
      name: "云端", baseUrl: "https://example.com/v1", model: "cloud"
    };
    const saved = await service.save({ action: "save", connection: { ...connection, apiKey: "test-secret" } });
    expect(saved.connections).toContainEqual({ ...connection, hasApiKey: true });
    expect((await service.get()).model).toBe(DEFAULT_AI_SETTINGS.model);
    expect((await service.resolveConnection(connection)).apiKey).toBe("test-secret");
    expect((await service.resolveConnection({ ...connection, baseUrl: "https://other.example/v1" })).apiKey).toBeUndefined();
    const path = join(directory, "ai-settings.json");
    expect(await readFile(path, "utf8")).not.toContain("test-secret");
    await expect(readFile(`${path}.tmp`)).rejects.toThrow();

    await service.save({ action: "activate", id: connection.id });
    const reloaded = new AiSettingsService(directory, undefined, credentials);
    expect(await reloaded.get()).toMatchObject({ model: "cloud", apiKey: "test-secret" });
    await reloaded.save({ action: "save", connection: { ...connection, apiKey: "" } });
    expect((await reloaded.get()).apiKey).toBeUndefined();
  });

  it("无效 JSON 返回默认值，无效连接不能保存", async () => {
    const directory = await mkdtemp(join(tmpdir(), "drawspace-ai-"));
    const service = new AiSettingsService(directory);
    await writeFile(join(directory, "ai-settings.json"), "{");
    expect(await service.get()).toEqual(DEFAULT_AI_SETTINGS);
    const [connection] = (await service.getSettings()).connections;
    await expect(service.save({ action: "save", connection: { ...connection, model: "" } })).rejects.toThrow();
  });
});
