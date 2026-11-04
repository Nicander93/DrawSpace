import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { AiConnectionInput, AiConnectionSettings, AiSettings } from "@shared/types";
import { aiConnectionInputSchema, aiConnectionUpdateSchema, aiSettingsSchema } from "@shared/schemas";
import type { AppLogger } from "../AppLogger";
import type { AiRequestSettings } from "./OpenAiCompatibleClient";

export const DEFAULT_AI_SETTINGS: AiSettings = {
  baseUrl: "http://127.0.0.1:1234/v1",
  model: "ornith-1.0-9b",
  temperature: 0.2,
  timeoutMs: 120_000
};

const storedConnectionSchema = aiConnectionInputSchema.omit({ apiKey: true }).extend({
  encryptedApiKey: z.string().optional()
});
const storedSettingsSchema = z.object({
  activeId: z.string().uuid(),
  connections: z.array(storedConnectionSchema).min(1)
}).refine(({ activeId, connections }) =>
  connections.some(({ id }) => id === activeId) &&
  new Set(connections.map(({ id }) => id)).size === connections.length
);

type StoredConnection = z.infer<typeof storedConnectionSchema>;
type StoredSettings = z.infer<typeof storedSettingsSchema>;

interface CredentialStorage {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

export class AiSettingsService {
  private readonly settingsPath: string;
  private pendingWrite: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly userDataPath: string,
    private readonly logger?: AppLogger,
    private readonly credentials?: CredentialStorage
  ) {
    this.settingsPath = join(userDataPath, "ai-settings.json");
  }

  async get(): Promise<AiRequestSettings> {
    const settings = await this.read();
    const active = settings.connections.find(({ id }) => id === settings.activeId);
    if (!active) throw new Error("找不到当前 AI 连接");
    return this.resolveKey(active, active.encryptedApiKey);
  }

  async getSettings(): Promise<AiConnectionSettings> {
    return this.toPublic(await this.read());
  }

  async resolveConnection(input: AiConnectionInput): Promise<AiRequestSettings> {
    const { apiKey, ...connection } = input;
    if (apiKey !== undefined) return { ...aiSettingsSchema.parse(connection), apiKey: apiKey || undefined };
    const settings = await this.read();
    return this.resolveKey(connection, this.savedKeyForAddress(settings, connection));
  }

  async save(input: unknown): Promise<AiConnectionSettings> {
    const update = aiConnectionUpdateSchema.parse(input);
    const write = this.pendingWrite.then(async () => {
      const settings = await this.read();
      if (update.action === "save") {
        const { apiKey, ...connection } = update.connection;
        const encryptedApiKey = apiKey === undefined
          ? this.savedKeyForAddress(settings, connection)
          : apiKey ? this.encrypt(apiKey) : undefined;
        const index = settings.connections.findIndex(({ id }) => id === connection.id);
        const saved = { ...connection, encryptedApiKey };
        if (index === -1) settings.connections.push(saved);
        else settings.connections[index] = saved;
      } else {
        if (!settings.connections.some(({ id }) => id === update.id)) throw new Error("找不到此 AI 连接");
        if (update.action === "activate") {
          settings.activeId = update.id;
        } else {
          if (settings.activeId === update.id) throw new Error("请先切换到其他连接，再删除当前连接");
          settings.connections = settings.connections.filter(({ id }) => id !== update.id);
        }
      }
      await this.persist(settings);
      return this.toPublic(settings);
    });
    this.pendingWrite = write.catch(() => undefined);
    return write;
  }

  private async read(): Promise<StoredSettings> {
    let value: unknown;
    try {
      value = JSON.parse(await readFile(this.settingsPath, "utf8"));
    } catch (error) {
      this.logger?.warn("ai.settings.read.failed", error instanceof Error ? { message: error.message } : undefined);
    }
    const stored = storedSettingsSchema.safeParse(value);
    if (stored.success) return stored.data;

    // Fixed IDs let the legacy settings be edited before the first write.
    const activeId = "00000000-0000-4000-8000-000000000001";
    const legacy = aiSettingsSchema.extend({ visionModel: z.string().trim().min(1).max(200).optional().catch(undefined) })
      .safeParse({ ...DEFAULT_AI_SETTINGS, ...(value && typeof value === "object" ? value : {}) });
    const { visionModel, ...settings } = legacy.success ? legacy.data : { ...DEFAULT_AI_SETTINGS, visionModel: undefined };
    const connections: StoredConnection[] = [{ ...settings, id: activeId, name: value ? "原有连接" : "本地模型" }];
    if (visionModel && visionModel !== settings.model) {
      connections.push({
        ...settings, model: visionModel, id: "00000000-0000-4000-8000-000000000002", name: "原视觉模型"
      });
    }
    return { activeId, connections };
  }

  private async persist(settings: StoredSettings): Promise<void> {
    await mkdir(this.userDataPath, { recursive: true });
    const temporaryPath = `${this.settingsPath}.tmp`;
    try {
      await writeFile(temporaryPath, JSON.stringify(settings, null, 2), "utf8");
      await rename(temporaryPath, this.settingsPath);
    } finally {
      await unlink(temporaryPath).catch(() => undefined);
    }
  }

  private toPublic({ activeId, connections }: StoredSettings): AiConnectionSettings {
    return {
      activeId,
      connections: connections.map(({ encryptedApiKey, ...connection }) => ({
        ...connection, hasApiKey: Boolean(encryptedApiKey)
      }))
    };
  }

  private savedKeyForAddress(settings: StoredSettings, connection: AiConnectionInput): string | undefined {
    return settings.connections.find(({ id, baseUrl }) =>
      id === connection.id && baseUrl === connection.baseUrl
    )?.encryptedApiKey;
  }

  private resolveKey(connection: AiSettings, encryptedApiKey?: string): AiRequestSettings {
    const settings = aiSettingsSchema.parse(connection);
    if (!encryptedApiKey) return settings;
    try {
      if (!this.credentials?.isEncryptionAvailable() || this.credentials.getSelectedStorageBackend?.() === "basic_text") throw new Error();
      return { ...settings, apiKey: this.credentials.decryptString(Buffer.from(encryptedApiKey, "base64")) };
    } catch {
      throw new Error("无法读取已保存的 API Key，请在 AI 设置中重新填写");
    }
  }

  private encrypt(apiKey: string): string {
    if (!this.credentials?.isEncryptionAvailable() || this.credentials.getSelectedStorageBackend?.() === "basic_text") throw new Error("系统凭据加密不可用，无法保存 API Key");
    return this.credentials.encryptString(apiKey).toString("base64");
  }
}
