import {
  DEFAULT_LLM_ENDPOINTS,
  DEFAULT_LLM_MODELS,
  type RuntimeSettings,
} from "../config.js";

export interface LlmProvider {
  readonly name: string;
  readonly model: string;
  completeJson(systemPrompt: string, userPrompt: string): Promise<string>;
}

function resolveEndpoint(baseUrl: string, suffix: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, "");
  if (!clean) return suffix;
  if (clean.endsWith(suffix)) return clean;
  return `${clean}${suffix}`;
}

/**
 * Extracts a valid JSON object string from an LLM response that may include
 * markdown code fences or leading/trailing prose.
 */
export function extractJsonObject(raw: string): Record<string, unknown> {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : trimmed).trim();

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fallback: locate outermost { ... }
  }

  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sliced = candidate.slice(firstBrace, lastBrace + 1);
    const parsed = JSON.parse(sliced);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  }

  throw new Error("LLM 응답에서 유효한 JSON 객체를 파싱할 수 없습니다.");
}

export class GeminiLlmProvider implements LlmProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl = DEFAULT_LLM_ENDPOINTS.gemini,
  ) {
    this.apiKey = apiKey;
    this.model = model || DEFAULT_LLM_MODELS.gemini;
    this.baseUrl = (baseUrl || DEFAULT_LLM_ENDPOINTS.gemini).replace(/\/+$/, "");
  }

  async completeJson(systemPrompt: string, userPrompt: string): Promise<string> {
    const modelPath = this.model.startsWith("models/")
      ? this.model
      : `models/${this.model}`;

    const res = await fetch(
      `${this.baseUrl}/${modelPath}:generateContent?key=${encodeURIComponent(this.apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: systemPrompt }],
          },
          contents: [
            {
              role: "user",
              parts: [{ text: userPrompt }],
            },
          ],
          generationConfig: {
            temperature: 0.2,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(45000),
      },
    );

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Gemini LLM failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("") ?? "";
    if (!text.trim()) {
      throw new Error("Gemini LLM returned empty content");
    }
    return text;
  }
}

export class OpenAILlmProvider implements LlmProvider {
  readonly name: string;
  readonly model: string;
  private readonly apiKey: string;
  private readonly endpoint: string;

  constructor(
    apiKey: string,
    model: string,
    baseUrl = DEFAULT_LLM_ENDPOINTS.openai,
    providerLabel = "openai",
  ) {
    this.name = providerLabel;
    this.apiKey = apiKey;
    this.model = model || DEFAULT_LLM_MODELS.openai;
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_LLM_ENDPOINTS.openai,
      "/chat/completions",
    );
  }

  private async callApi(
    systemPrompt: string,
    userPrompt: string,
    useJsonFormat: boolean,
  ): Promise<Response> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (this.apiKey) {
      headers.Authorization = `Bearer ${this.apiKey}`;
    }

    const body: Record<string, unknown> = {
      model: this.model,
      temperature: 0.2,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    };
    if (useJsonFormat) {
      body.response_format = { type: "json_object" };
    }

    return fetch(this.endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000),
    });
  }

  async completeJson(systemPrompt: string, userPrompt: string): Promise<string> {
    let res = await this.callApi(systemPrompt, userPrompt, true);
    if (!res.ok && res.status === 400) {
      const errText = await res.text().catch(() => "");
      if (errText.toLowerCase().includes("response_format")) {
        res = await this.callApi(systemPrompt, userPrompt, false);
      } else {
        throw new Error(
          `${this.name} LLM failed (${res.status}): ${errText.slice(0, 300)}`,
        );
      }
    }

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `${this.name} LLM failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = data.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) {
      throw new Error(`${this.name} LLM returned empty content`);
    }
    return text;
  }
}

export class OllamaLlmProvider implements LlmProvider {
  readonly name = "ollama";
  readonly model: string;
  private readonly endpoint: string;

  constructor(baseUrl: string, model: string) {
    this.endpoint = resolveEndpoint(
      baseUrl || DEFAULT_LLM_ENDPOINTS.ollama,
      "/api/chat",
    );
    this.model = model || DEFAULT_LLM_MODELS.ollama;
  }

  async completeJson(systemPrompt: string, userPrompt: string): Promise<string> {
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        stream: false,
        format: "json",
        options: { temperature: 0.2 },
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
      signal: AbortSignal.timeout(90000),
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => "");
      throw new Error(
        `Ollama LLM failed (${res.status}): ${errBody.slice(0, 300)}`,
      );
    }

    const data = (await res.json()) as {
      message?: { content?: string };
    };
    const text = data.message?.content ?? "";
    if (!text.trim()) {
      throw new Error("Ollama LLM returned empty content");
    }
    return text;
  }
}

export function createLlmProviderFromSettings(
  settings: RuntimeSettings,
  options: { strict?: boolean } = {},
): LlmProvider | null {
  const { llmProvider, llmApiKey, llmModel, llmBaseUrl } = settings;

  const missingKey = (label: string) => {
    if (options.strict) {
      throw new Error(`${label} API 키가 설정되지 않았습니다.`);
    }
    return null;
  };

  switch (llmProvider) {
    case "gemini":
      if (!llmApiKey) return missingKey("Gemini LLM");
      return new GeminiLlmProvider(llmApiKey, llmModel, llmBaseUrl);
    case "openai":
      if (!llmApiKey) return missingKey("OpenAI LLM");
      return new OpenAILlmProvider(llmApiKey, llmModel, llmBaseUrl, "openai");
    case "ollama":
      return new OllamaLlmProvider(llmBaseUrl, llmModel);
    case "custom":
      if (!llmBaseUrl) {
        if (options.strict) {
          throw new Error("Custom LLM Endpoint URL을 입력해주세요.");
        }
        return null;
      }
      return new OpenAILlmProvider(llmApiKey, llmModel, llmBaseUrl, "custom");
    case "none":
    default:
      if (options.strict) {
        throw new Error("자동 정리 LLM이 비활성화(Disabled) 상태입니다.");
      }
      return null;
  }
}
