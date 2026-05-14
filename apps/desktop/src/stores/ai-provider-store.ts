import { create } from "zustand";
import { persist } from "zustand/middleware";

export type AIProvider = "claude" | "ollama" | "openai";

interface AIProviderState {
  provider: AIProvider;

  // Ollama
  ollamaBaseUrl: string;
  ollamaModel: string;

  // OpenAI-compatible (ChatGPT, Codex, Azure, local proxies)
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;

  // Actions
  setProvider: (p: AIProvider) => void;
  setOllamaBaseUrl: (url: string) => void;
  setOllamaModel: (model: string) => void;
  setOpenaiBaseUrl: (url: string) => void;
  setOpenaiApiKey: (key: string) => void;
  setOpenaiModel: (model: string) => void;

  /** True when the non-Claude provider has enough config to make requests. */
  isExternalProviderReady: () => boolean;
}

export const useAIProviderStore = create<AIProviderState>()(
  persist(
    (set, get) => ({
      provider: "claude",

      ollamaBaseUrl: "http://localhost:11434",
      ollamaModel: "",

      openaiBaseUrl: "https://api.openai.com/v1",
      openaiApiKey: "",
      openaiModel: "gpt-4o-mini",

      setProvider: (p) => set({ provider: p }),
      setOllamaBaseUrl: (url) => set({ ollamaBaseUrl: url }),
      setOllamaModel: (model) => set({ ollamaModel: model }),
      setOpenaiBaseUrl: (url) => set({ openaiBaseUrl: url }),
      setOpenaiApiKey: (key) => set({ openaiApiKey: key }),
      setOpenaiModel: (model) => set({ openaiModel: model }),

      isExternalProviderReady: () => {
        const { provider, ollamaModel, openaiApiKey } = get();
        if (provider === "ollama") return ollamaModel.length > 0;
        if (provider === "openai") return openaiApiKey.length > 0;
        return false;
      },
    }),
    {
      name: "claude-prism-ai-provider",
    },
  ),
);
