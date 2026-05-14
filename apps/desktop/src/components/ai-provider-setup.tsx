import { useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  CheckCircle2Icon,
  LoaderIcon,
  AlertCircleIcon,
  RefreshCwIcon,
  KeyIcon,
  ServerIcon,
  BotIcon,
  ExternalLinkIcon,
} from "lucide-react";
import { open as shellOpen } from "@tauri-apps/plugin-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAIProviderStore, type AIProvider } from "@/stores/ai-provider-store";
import { ClaudeSetup } from "./claude-setup";
import { cn } from "@/lib/utils";

// ─── Provider tab button ───

function ProviderTab({
  id,
  label,
  active,
  onClick,
}: {
  id: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors",
        active
          ? "bg-background text-foreground shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
    >
      {label}
    </button>
  );
}

// ─── Ollama setup ───

function OllamaSetup() {
  const ollamaBaseUrl = useAIProviderStore((s) => s.ollamaBaseUrl);
  const ollamaModel = useAIProviderStore((s) => s.ollamaModel);
  const setOllamaBaseUrl = useAIProviderStore((s) => s.setOllamaBaseUrl);
  const setOllamaModel = useAIProviderStore((s) => s.setOllamaModel);

  const [models, setModels] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchModels = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke<string[]>("list_ollama_models", {
        baseUrl: ollamaBaseUrl,
      });
      setModels(result);
      if (result.length > 0 && !ollamaModel) {
        setOllamaModel(result[0]);
      }
    } catch (e: any) {
      setError(String(e));
      setModels([]);
    } finally {
      setLoading(false);
    }
  };

  const isReady = ollamaModel.length > 0 && !error;

  return (
    <div className="flex w-full flex-col gap-3 rounded-xl border border-border bg-muted/30 px-5 py-4">
      <div className="flex items-center gap-2">
        <ServerIcon className="size-5 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium text-sm">Ollama (Local LLM)</p>
          <p className="text-muted-foreground text-xs">
            Run models locally with Ollama
          </p>
        </div>
        {isReady && (
          <CheckCircle2Icon className="ml-auto size-4 shrink-0 text-green-600" />
        )}
      </div>

      <div className="space-y-2">
        <div className="flex gap-2">
          <div className="flex-1">
            <Label className="mb-1 block text-xs text-muted-foreground">
              Ollama URL
            </Label>
            <Input
              value={ollamaBaseUrl}
              onChange={(e) => setOllamaBaseUrl(e.target.value)}
              placeholder="http://localhost:11434"
              className="h-8 font-mono text-xs"
            />
          </div>
          <div className="flex items-end">
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1.5"
              onClick={fetchModels}
              disabled={loading}
            >
              {loading ? (
                <LoaderIcon className="size-3 animate-spin" />
              ) : (
                <RefreshCwIcon className="size-3" />
              )}
              Connect
            </Button>
          </div>
        </div>

        {error && (
          <p className="flex items-center gap-1.5 text-destructive text-xs">
            <AlertCircleIcon className="size-3 shrink-0" />
            {error}
          </p>
        )}

        {models.length > 0 && (
          <div>
            <Label className="mb-1 block text-xs text-muted-foreground">
              Model
            </Label>
            <Select value={ollamaModel} onValueChange={setOllamaModel}>
              <SelectTrigger className="h-8 text-xs">
                <SelectValue placeholder="Select a model" />
              </SelectTrigger>
              <SelectContent>
                {models.map((m) => (
                  <SelectItem key={m} value={m} className="text-xs">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {models.length === 0 && !loading && !error && (
          <p className="text-muted-foreground text-xs">
            Click Connect to fetch available models.
          </p>
        )}
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="gap-2 text-muted-foreground self-start"
        onClick={() => shellOpen("https://ollama.com/download")}
      >
        <ExternalLinkIcon className="size-3.5" />
        Install Ollama
      </Button>
    </div>
  );
}

// ─── OpenAI / Codex setup ───

const OPENAI_MODELS = [
  "gpt-4o",
  "gpt-4o-mini",
  "o1",
  "o1-mini",
  "o3-mini",
  "gpt-4-turbo",
  "gpt-3.5-turbo",
];

function OpenAISetup() {
  const openaiBaseUrl = useAIProviderStore((s) => s.openaiBaseUrl);
  const openaiApiKey = useAIProviderStore((s) => s.openaiApiKey);
  const openaiModel = useAIProviderStore((s) => s.openaiModel);
  const setOpenaiBaseUrl = useAIProviderStore((s) => s.setOpenaiBaseUrl);
  const setOpenaiApiKey = useAIProviderStore((s) => s.setOpenaiApiKey);
  const setOpenaiModel = useAIProviderStore((s) => s.setOpenaiModel);

  const [showKey, setShowKey] = useState(false);
  const isReady = openaiApiKey.length > 0;

  return (
    <div className="flex w-full flex-col gap-3 rounded-xl border border-border bg-muted/30 px-5 py-4">
      <div className="flex items-center gap-2">
        <BotIcon className="size-5 shrink-0 text-muted-foreground" />
        <div>
          <p className="font-medium text-sm">ChatGPT / Codex (OpenAI API)</p>
          <p className="text-muted-foreground text-xs">
            Use GPT-4o, o1, or any OpenAI-compatible endpoint
          </p>
        </div>
        {isReady && (
          <CheckCircle2Icon className="ml-auto size-4 shrink-0 text-green-600" />
        )}
      </div>

      <div className="space-y-2">
        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">
            API Key
          </Label>
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Input
                type={showKey ? "text" : "password"}
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder="sk-..."
                className="h-8 font-mono text-xs pr-8"
              />
              <button
                type="button"
                onClick={() => setShowKey((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs"
              >
                {showKey ? "hide" : "show"}
              </button>
            </div>
          </div>
        </div>

        <div>
          <Label className="mb-1 block text-xs text-muted-foreground">
            Model
          </Label>
          <Select value={openaiModel} onValueChange={setOpenaiModel}>
            <SelectTrigger className="h-8 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {OPENAI_MODELS.map((m) => (
                <SelectItem key={m} value={m} className="text-xs">
                  {m}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <details className="group">
          <summary className="cursor-pointer text-muted-foreground text-xs hover:text-foreground list-none flex items-center gap-1">
            <span className="group-open:hidden">▶</span>
            <span className="hidden group-open:inline">▼</span>
            Custom base URL (for Azure, local proxy, or Codex)
          </summary>
          <div className="mt-2">
            <Input
              value={openaiBaseUrl}
              onChange={(e) => setOpenaiBaseUrl(e.target.value)}
              placeholder="https://api.openai.com/v1"
              className="h-8 font-mono text-xs"
            />
          </div>
        </details>
      </div>

      <Button
        variant="ghost"
        size="sm"
        className="gap-2 text-muted-foreground self-start"
        onClick={() => shellOpen("https://platform.openai.com/api-keys")}
      >
        <KeyIcon className="size-3.5" />
        Get API Key
      </Button>
    </div>
  );
}

// ─── Main component ───

export function AIProviderSetup() {
  const provider = useAIProviderStore((s) => s.provider);
  const setProvider = useAIProviderStore((s) => s.setProvider);

  const tabs: { id: AIProvider; label: string }[] = [
    { id: "claude", label: "Claude" },
    { id: "ollama", label: "Ollama" },
    { id: "openai", label: "ChatGPT / Codex" },
  ];

  return (
    <div className="flex w-full flex-col gap-3">
      {/* Provider selector */}
      <div className="flex w-full rounded-lg border border-border bg-muted/50 p-1 gap-1">
        {tabs.map((t) => (
          <ProviderTab
            key={t.id}
            id={t.id}
            label={t.label}
            active={provider === t.id}
            onClick={() => setProvider(t.id)}
          />
        ))}
      </div>

      {/* Per-provider setup */}
      {provider === "claude" && <ClaudeSetup />}
      {provider === "ollama" && <OllamaSetup />}
      {provider === "openai" && <OpenAISetup />}
    </div>
  );
}
