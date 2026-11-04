import type { AiSettings } from "@shared/types";
import type { AppLogger } from "../AppLogger";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Array<{ type: "text"; text: string } | { type: "image_url"; image_url: { url: string } }>;
}

const trimTrailingSlash = (value: string): string => value.replace(/\/+$/, "");
const chatCompletionsUrl = (baseUrl: string): string => `${trimTrailingSlash(baseUrl)}/chat/completions`;
export type AiRequestSettings = AiSettings & { apiKey?: string };

export class OpenAiCompatibleClient {
  constructor(private readonly logger?: AppLogger) {}

  async complete(settings: AiRequestSettings, messages: ChatMessage[]): Promise<string> {
    if (!settings.model.trim()) throw new Error("请先配置模型名称");
    const data = await this.requestJson(settings, chatCompletionsUrl(settings.baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model: settings.model, messages, temperature: settings.temperature, stream: false })
    });
    const content = data && typeof data === "object" && Array.isArray((data as { choices?: unknown }).choices)
      ? (data as { choices: unknown[] }).choices[0]
      : undefined;
    const text = content && typeof content === "object" && (content as { message?: unknown }).message && typeof (content as { message: { content?: unknown } }).message.content === "string"
      ? (content as { message: { content: string } }).message.content.trim()
      : "";
    if (!text) throw new Error("模型没有返回有效内容");
    return text;
  }

  private async requestJson(settings: AiRequestSettings, url: string, init: RequestInit): Promise<unknown> {
    const headers = new Headers(init.headers);
    if (settings.apiKey) {
      const target = new URL(url);
      if (target.protocol !== "https:" && !["localhost", "127.0.0.1", "[::1]"].includes(target.hostname)) {
        throw new Error("远程模型服务使用 API Key 时必须配置 HTTPS 地址");
      }
      headers.set("Authorization", `Bearer ${settings.apiKey}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await fetch(url, { ...init, headers, redirect: settings.apiKey ? "error" : "follow", signal: controller.signal });
      if (!response.ok) {
        const detail = await this.readErrorMessage(response);
        const safeDetail = settings.apiKey ? detail?.replaceAll(settings.apiKey, "[已隐藏]") : detail;
        throw new Error(this.httpError(response.status, safeDetail));
      }
      try {
        return await response.json();
      } catch {
        throw new Error("模型服务返回的数据不是有效 JSON");
      }
    } catch (error) {
      const message = this.mapError(error);
      this.logger?.warn("ai.connection.failed", { message });
      throw new Error(message);
    } finally {
      clearTimeout(timer);
    }
  }

  private async readErrorMessage(response: Response): Promise<string | undefined> {
    try {
      const body = (await response.text()).trim();
      if (!body) return undefined;
      try {
        const parsed: unknown = JSON.parse(body);
        if (parsed && typeof parsed === "object") {
          const error = (parsed as { error?: unknown }).error;
          if (error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string") {
            return (error as { message: string }).message.trim() || undefined;
          }
          for (const key of ["message", "detail"] as const) {
            const value = (parsed as Record<string, unknown>)[key];
            if (typeof value === "string" && value.trim()) return value.trim();
          }
        }
      } catch {
        return body;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private httpError(status: number, detail?: string): string {
    if (detail && /does not support image|image input is not supported|does not support vision|image_url is only supported/i.test(detail)) {
      return "当前模型不支持图片输入，请在 AI 设置中切换到支持图片的连接";
    }
    if (status === 401 || status === 403) return "模型服务拒绝访问，请检查 API Key 和模型权限";
    if (status === 404) return "模型接口地址不正确";
    if (status === 429) return "模型服务请求受限，请检查使用额度或稍后重试";
    if (status >= 500) return "模型服务内部错误";
    if (detail) return `模型服务请求失败：${detail}`;
    return `模型服务请求失败（HTTP ${status}）`;
  }

  private mapError(error: unknown): string {
    if (error instanceof Error && error.message.startsWith("模型")) return error.message;
    if (error instanceof Error && error.name === "AbortError") return "模型响应超时";
    if (error instanceof TypeError || (error instanceof Error && /fetch|connect|ECONNREFUSED/i.test(error.message))) {
      return "无法连接模型服务，请检查服务地址和网络";
    }
    return error instanceof Error ? error.message : "模型服务请求失败";
  }
}
