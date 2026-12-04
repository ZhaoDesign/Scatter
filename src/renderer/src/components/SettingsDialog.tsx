import { useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import * as RadixDialog from "@radix-ui/react-dialog";
import * as RadixDropdownMenu from "@radix-ui/react-dropdown-menu";
import {
  defaultAppSettings,
  type AppSettings,
  type AssistantProvider,
  type GeminiApiKeyErrorCode,
  type GeminiApiKeyStatus,
  type LanguagePreference,
  type ModelCallProvider,
  type ModelCallModelOption,
  type ViggleApiKeyStatus,
  type PixverseAccountSwitchError,
  type PixverseAuthStatus,
  type ThemePreference
} from "../../../shared/types";
import { useI18n } from "../lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "./ui/dropdown-menu";
import { IconButton } from "./ui/icon-button";
import { Icon } from "./ui/icon";
import { KitButton } from "./ui/kit-button";
import { SelectTrigger } from "./ui/select";
import { Switch } from "./ui/switch";

interface GeminiCopy {
  title: string;
  description: string;
  statusNotConfigured: string;
  statusConfigured: string;
  statusConfiguredDate: (date: string) => string;
  statusChecking: string;
  statusEncryptionUnavailable: string;
  encryptionHint: string;
  keyPlaceholder: string;
  keyAriaLabel: string;
  save: string;
  saving: string;
  clear: string;
  clearing: string;
  error: Record<GeminiApiKeyErrorCode, string>;
}

// TODO(i18n): 本轮改动范围不含 translations.ts；这些词条必须迁入
// src/renderer/src/lib/translations.ts 的 zh/en 双词典，遵守 AGENTS.md 双语约定。
const geminiStrings: Record<LanguagePreference, GeminiCopy> = {
  zh: {
    title: "Gemini API",
    description: "密钥只保存在本机加密存储中，不写入设置文件、日志或项目目录。",
    statusNotConfigured: "未配置密钥",
    statusConfigured: "已配置",
    statusConfiguredDate: (date) => `已配置 · ${date}`,
    statusChecking: "检查中…",
    statusEncryptionUnavailable: "加密存储不可用",
    encryptionHint: "当前系统钥匙串不可用，无法安全保存密钥。请先启用系统密钥链后重试。",
    keyPlaceholder: "粘贴 Gemini API 密钥",
    keyAriaLabel: "Gemini API 密钥",
    save: "保存密钥",
    saving: "保存中…",
    clear: "清除密钥",
    clearing: "清除中…",
    error: {
      "encryption-unavailable": "系统加密存储不可用，密钥未保存。",
      "invalid-key": "密钥格式不正确，请检查后重试。",
      "storage-failed": "保存密钥失败，请重试。",
      "removal-failed": "清除密钥失败，请重试。"
    }
  },
  en: {
    title: "Gemini API",
    description: "The key is stored only in this machine's encrypted keystore — never in settings files, logs or the project folder.",
    statusNotConfigured: "No key",
    statusConfigured: "Configured",
    statusConfiguredDate: (date) => `Configured · ${date}`,
    statusChecking: "Checking…",
    statusEncryptionUnavailable: "Keystore unavailable",
    encryptionHint: "The system keystore is unavailable, so the key cannot be stored securely. Enable your keychain and try again.",
    keyPlaceholder: "Paste your Gemini API key",
    keyAriaLabel: "Gemini API key",
    save: "Save key",
    saving: "Saving…",
    clear: "Remove key",
    clearing: "Removing…",
    error: {
      "encryption-unavailable": "System keystore is unavailable; the key was not saved.",
      "invalid-key": "The key format looks invalid. Please check it and try again.",
      "storage-failed": "Failed to save the key. Please try again.",
      "removal-failed": "Failed to remove the key. Please try again."
    }
  }
};

export type SettingsValues = AppSettings;

interface SettingsDialogProps extends SettingsValues {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPreview: (values: SettingsValues) => void;
  onSave: (values: SettingsValues) => Promise<void>;
  showTranslucentBackground?: boolean;
}

interface SettingsOption<TValue extends string> {
  label: string;
  value: TValue;
}

function SettingsSelect<TValue extends string>({
  ariaLabel,
  onChange,
  options,
  value
}: {
  ariaLabel: string;
  onChange: (value: TValue) => void;
  options: Array<SettingsOption<TValue>>;
  value: TValue;
}): ReactElement {
  const selected = options.find((option) => option.value === value) ?? options[0];

  return (
    <RadixDropdownMenu.Root>
      <RadixDropdownMenu.Trigger asChild>
        <SelectTrigger className="settings-dialog-select" filled label={selected.label} size="sm" aria-label={ariaLabel} />
      </RadixDropdownMenu.Trigger>
      <RadixDropdownMenu.Portal>
        <RadixDropdownMenu.Content className="settings-dialog-select-popover" sideOffset={6} align="end">
          <DropdownMenu className="settings-dialog-select-menu" role="menu">
            {options.map((option) => (
              <RadixDropdownMenu.Item key={option.value} asChild>
                <DropdownMenuItem
                  label={option.label}
                  selected={option.value === value}
                  role="menuitemradio"
                  aria-checked={option.value === value}
                  onClick={() => onChange(option.value)}
                />
              </RadixDropdownMenu.Item>
            ))}
          </DropdownMenu>
        </RadixDropdownMenu.Content>
      </RadixDropdownMenu.Portal>
    </RadixDropdownMenu.Root>
  );
}

function imageModelProvider(label: string): { id: string; name: string; mark: string } {
  const normalized = label.toLocaleLowerCase();
  if (/gpt|openai/.test(normalized)) return { id: "openai", name: "OpenAI", mark: "O" };
  if (/nano|gemini|imagen/.test(normalized)) return { id: "google", name: "Google", mark: "G" };
  if (/qwen|tongyi/.test(normalized)) return { id: "alibaba", name: "Alibaba", mark: "Q" };
  if (/seedream/.test(normalized)) return { id: "bytedance", name: "ByteDance", mark: "S" };
  if (/kling/.test(normalized)) return { id: "kling", name: "Kling", mark: "K" };
  if (/pixverse/.test(normalized)) return { id: "pixverse", name: "PixVerse", mark: "P" };
  return { id: "other", name: "Other models", mark: "AI" };
}

function ImageModelPicker({
  options,
  value,
  onChange,
  ariaLabel,
  currentLabel,
  allLabel
}: {
  options: Array<SettingsOption<string>>;
  value: string;
  onChange: (value: string) => void;
  ariaLabel: string;
  currentLabel: string;
  allLabel: string;
}): ReactElement {
  const selected = options.find((option) => option.value === value) ?? options[0];
  const selectedProvider = imageModelProvider(selected?.label || value);
  const grouped = new Map<string, { provider: ReturnType<typeof imageModelProvider>; models: Array<SettingsOption<string>> }>();
  for (const option of options) {
    const provider = imageModelProvider(option.label);
    const group = grouped.get(provider.id) || { provider, models: [] };
    group.models.push(option);
    grouped.set(provider.id, group);
  }
  const renderOption = (option: SettingsOption<string>): ReactElement => {
    const provider = imageModelProvider(option.label);
    const isSelected = option.value === value;
    return <RadixDropdownMenu.Item key={option.value} className={`settings-image-model-option ${isSelected ? "is-selected" : ""}`} onSelect={() => onChange(option.value)}>
      <span className="settings-image-model-mark" data-provider={provider.id} aria-hidden="true">{provider.mark}</span>
      <span className="settings-image-model-option-copy"><strong title={option.label}>{option.label}</strong><small>{provider.name}</small></span>
      {isSelected ? <Icon className="settings-image-model-check" name="check-md" size={16} /> : null}
    </RadixDropdownMenu.Item>;
  };

  return <RadixDropdownMenu.Root>
    <RadixDropdownMenu.Trigger asChild>
      <button className="settings-image-model-trigger" type="button" aria-label={ariaLabel}>
        <span className="settings-image-model-mark" data-provider={selectedProvider.id} aria-hidden="true">{selectedProvider.mark}</span>
        <span title={selected?.label || value}>{selected?.label || value}</span>
        <Icon name="chevron-down" size={15} />
      </button>
    </RadixDropdownMenu.Trigger>
    <RadixDropdownMenu.Portal>
      <RadixDropdownMenu.Content className="settings-image-model-menu" sideOffset={6} align="end">
        {selected ? <section className="settings-image-model-group"><h4>{currentLabel}</h4>{renderOption(selected)}</section> : null}
        <section className="settings-image-model-group">
          <h4>{allLabel}</h4>
          {[...grouped.values()].sort((a, b) => a.provider.name.localeCompare(b.provider.name)).map((group) => <div className="settings-image-model-provider" key={group.provider.id}>
            <div className="settings-image-model-provider-heading"><span className="settings-image-model-mark" data-provider={group.provider.id} aria-hidden="true">{group.provider.mark}</span><strong>{group.provider.name}</strong></div>
            {group.models.map(renderOption)}
          </div>)}
        </section>
      </RadixDropdownMenu.Content>
    </RadixDropdownMenu.Portal>
  </RadixDropdownMenu.Root>;
}

export function SettingsDialog({
  assistantProvider,
  assistantProviderOnboardingCompleted,
  modelCallDefaultProvider,
  modelCallDefaultModel,
  modelCallDefaultBaseUrl,
  language,
  onOpenChange,
  onPreview,
  onSave,
  open,
  pixverseImageDefaultModel,
  pixverseHiddenModels,
  showTranslucentBackground = true,
  themePreference,
  translucentBackground
}: SettingsDialogProps): ReactElement {
  const { language: i18nLanguage, t } = useI18n();
  const geminiCopy = geminiStrings[i18nLanguage];
  const [draftThemePreference, setDraftThemePreference] = useState(themePreference);
  const [draftLanguage, setDraftLanguage] = useState(language);
  const [draftTranslucentBackground, setDraftTranslucentBackground] = useState(translucentBackground);
  const [draftAssistantProvider, setDraftAssistantProvider] = useState(assistantProvider);
  const [draftModelCallDefaultProvider, setDraftModelCallDefaultProvider] = useState<ModelCallProvider>(modelCallDefaultProvider);
  const [draftModelCallDefaultModel, setDraftModelCallDefaultModel] = useState(modelCallDefaultModel);
  const [draftModelCallDefaultBaseUrl, setDraftModelCallDefaultBaseUrl] = useState(modelCallDefaultBaseUrl);
  const [defaultModelOptions, setDefaultModelOptions] = useState<ModelCallModelOption[]>([]);
  const [isLoadingDefaultModelOptions, setIsLoadingDefaultModelOptions] = useState(false);
  const [activeCategory, setActiveCategory] = useState<"general" | "imageModels" | "aiModels" | "integrations">("general");
  const [draftPixverseImageDefaultModel, setDraftPixverseImageDefaultModel] = useState(pixverseImageDefaultModel);
  const [draftPixverseHiddenModels, setDraftPixverseHiddenModels] = useState(pixverseHiddenModels);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [pixverseAuthStatus, setPixverseAuthStatus] = useState<PixverseAuthStatus | null>(null);
  const [isCheckingPixverse, setIsCheckingPixverse] = useState(false);
  const [isSwitchingPixverse, setIsSwitchingPixverse] = useState(false);
  const [pixverseError, setPixverseError] = useState<string | null>(null);
  const [pixverseImageModels, setPixverseImageModels] = useState<Array<SettingsOption<string>>>([]);
  const [pixverseCliModels, setPixverseCliModels] = useState<Array<SettingsOption<string>>>([]);
  const [isLoadingPixverseModels, setIsLoadingPixverseModels] = useState(false);
  // Key material is held only as a transient input buffer. It is never added to
  // `saveValues`, never previewed and cleared whenever the dialog closes.
  const [geminiKeyStatus, setGeminiKeyStatus] = useState<GeminiApiKeyStatus | null>(null);
  const [draftGeminiKey, setDraftGeminiKey] = useState("");
  const [isCheckingGeminiKey, setIsCheckingGeminiKey] = useState(false);
  const [isSavingGeminiKey, setIsSavingGeminiKey] = useState(false);
  const [isClearingGeminiKey, setIsClearingGeminiKey] = useState(false);
  const [geminiKeyError, setGeminiKeyError] = useState<string | null>(null);
  const [compatibleKeyStatus, setCompatibleKeyStatus] = useState<GeminiApiKeyStatus | null>(null);
  const [draftCompatibleKey, setDraftCompatibleKey] = useState("");
  const [isSavingCompatibleKey, setIsSavingCompatibleKey] = useState(false);
  const [compatibleKeyError, setCompatibleKeyError] = useState<string | null>(null);
  const [anthropicKeyStatus, setAnthropicKeyStatus] = useState<GeminiApiKeyStatus | null>(null);
  const [draftAnthropicKey, setDraftAnthropicKey] = useState("");
  const [isSavingAnthropicKey, setIsSavingAnthropicKey] = useState(false);
  const [anthropicKeyError, setAnthropicKeyError] = useState<string | null>(null);
  const [viggleKeyStatus, setViggleKeyStatus] = useState<ViggleApiKeyStatus | null>(null);
  const [draftViggleKey, setDraftViggleKey] = useState("");
  const [isCheckingViggleKey, setIsCheckingViggleKey] = useState(false);
  const [isSavingViggleKey, setIsSavingViggleKey] = useState(false);
  const [isClearingViggleKey, setIsClearingViggleKey] = useState(false);
  const [viggleKeyError, setViggleKeyError] = useState<string | null>(null);
  const [viggleBalance, setViggleBalance] = useState<number | null>(null);
  const [isCheckingViggleBalance, setIsCheckingViggleBalance] = useState(false);
  const [githubTokenStatus, setGithubTokenStatus] = useState<GeminiApiKeyStatus | null>(null);
  const [draftGithubToken, setDraftGithubToken] = useState("");
  const [isSavingGithubToken, setIsSavingGithubToken] = useState(false);
  const [isClearingGithubToken, setIsClearingGithubToken] = useState(false);
  const [githubTokenError, setGithubTokenError] = useState<string | null>(null);
  const hasInitializedDraftForOpenRef = useRef(false);
  const themeOptions: Array<SettingsOption<ThemePreference>> = [
    { label: t("settings.theme.system"), value: "system" },
    { label: t("settings.theme.light"), value: "light" },
    { label: t("settings.theme.dark"), value: "dark" }
  ];
  const languageOptions: Array<SettingsOption<LanguagePreference>> = [
    { label: t("settings.language.zh"), value: "zh" },
    { label: t("settings.language.en"), value: "en" }
  ];
  const assistantProviderOptions: Array<SettingsOption<AssistantProvider>> = [
    { label: t("settings.assistantProvider.codex"), value: "codex" },
    { label: t("settings.assistantProvider.claudeCli"), value: "claude-cli" }
  ];
  const modelCallProviderOptions: Array<SettingsOption<ModelCallProvider>> = [
    { label: t("workflow.modelCallProvider.codex"), value: "codex" },
    { label: t("workflow.modelCallProvider.gemini"), value: "gemini" },
    { label: t("workflow.modelCallProvider.compatible"), value: "openai-compatible" },
    { label: t("workflow.modelCallProvider.anthropic"), value: "anthropic" }
  ];

  useEffect(() => {
    if (!open) {
      hasInitializedDraftForOpenRef.current = false;
      // Never leave pasted key material in renderer memory after closing.
      setDraftGeminiKey("");
      setGeminiKeyError(null);
      setDraftCompatibleKey("");
      setCompatibleKeyError(null);
      setDraftAnthropicKey("");
      setAnthropicKeyError(null);
      setDraftViggleKey("");
      setViggleKeyError(null);
      setDraftGithubToken("");
      setGithubTokenError(null);
      return;
    }
    if (hasInitializedDraftForOpenRef.current) return;
    hasInitializedDraftForOpenRef.current = true;
    setDraftThemePreference(themePreference);
    setDraftLanguage(language);
    setDraftTranslucentBackground(translucentBackground);
    setDraftAssistantProvider(assistantProvider);
    setDraftModelCallDefaultProvider(modelCallDefaultProvider);
    setDraftModelCallDefaultModel(modelCallDefaultModel);
    setDraftModelCallDefaultBaseUrl(modelCallDefaultBaseUrl);
    setActiveCategory("general");
    setDraftPixverseImageDefaultModel(pixverseImageDefaultModel);
    setDraftPixverseHiddenModels(pixverseHiddenModels);
    setSaveError(null);
  }, [assistantProvider, language, modelCallDefaultBaseUrl, modelCallDefaultModel, modelCallDefaultProvider, open, pixverseHiddenModels, pixverseImageDefaultModel, themePreference, translucentBackground]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setIsLoadingDefaultModelOptions(true);
    void window.scatter.getModelCallCatalog({
      provider: draftModelCallDefaultProvider,
      baseUrl: draftModelCallDefaultBaseUrl
    }).then((result) => {
      if (active) setDefaultModelOptions(result.models);
    }).catch(() => {
      if (active) setDefaultModelOptions([]);
    }).finally(() => {
      if (active) setIsLoadingDefaultModelOptions(false);
    });
    return () => {
      active = false;
    };
  }, [open, draftModelCallDefaultBaseUrl, draftModelCallDefaultProvider, geminiKeyStatus?.configured, compatibleKeyStatus?.configured, anthropicKeyStatus?.configured]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setIsCheckingPixverse(true);
    setPixverseError(null);
    void window.scatter.getPixverseAuthStatus()
      .then((status) => {
        if (active) setPixverseAuthStatus(status);
      })
      .catch(() => {
        if (active) setPixverseAuthStatus({ availability: "error", authenticated: false });
      })
      .finally(() => {
        if (active) setIsCheckingPixverse(false);
      });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setIsLoadingPixverseModels(true);
    void Promise.all(["image", "video", "reference"] as const).then(async (modes) => {
      const results = await Promise.all(modes.map(async (mode) => {
        try {
          return (await window.scatter.getPixverseCapabilities(mode)).capabilities?.models || [];
        } catch {
          return [];
        }
      }));
      if (!active) return;
      setPixverseImageModels(results[0].map((model) => ({ label: model.displayName, value: model.id })));
      const uniqueModels = new Map<string, SettingsOption<string>>();
      for (const models of results) {
        for (const model of models) {
          if (!uniqueModels.has(model.id)) uniqueModels.set(model.id, { label: model.displayName, value: model.id });
        }
      }
      setPixverseCliModels([...uniqueModels.values()].sort((a, b) => a.label.localeCompare(b.label)));
    }).catch(() => {
      if (active) {
        setPixverseImageModels([]);
        setPixverseCliModels([]);
      }
    }).finally(() => {
      if (active) setIsLoadingPixverseModels(false);
    });
    return () => {
      active = false;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void refreshGeminiKeyStatus();
    void refreshCompatibleKeyStatus();
    void refreshAnthropicKeyStatus();
    void refreshViggleKeyStatus();
    void refreshGithubTokenStatus();
  }, [open]);

  const pixverseImageModelOptions = useMemo(() => {
    const options = [...pixverseImageModels];
    if (!options.some((option) => option.value === draftPixverseImageDefaultModel)) {
      options.unshift({
        value: draftPixverseImageDefaultModel,
        label: draftPixverseImageDefaultModel === "gemini-nano-banana-2.1" ? "Nano Banana 2.1" : draftPixverseImageDefaultModel
      });
    }
    return options;
  }, [draftPixverseImageDefaultModel, pixverseImageModels]);

  const saveValues = useMemo(
    () => ({
      themePreference: draftThemePreference,
      language: draftLanguage,
      translucentBackground: draftTranslucentBackground,
      assistantProvider: draftAssistantProvider,
      assistantProviderOnboardingCompleted,
      modelCallDefaultProvider: draftModelCallDefaultProvider,
      modelCallDefaultModel: draftModelCallDefaultModel.trim(),
      modelCallDefaultBaseUrl: draftModelCallDefaultBaseUrl.trim(),
      pixverseImageDefaultModel: draftPixverseImageDefaultModel,
      pixverseHiddenModels: draftPixverseHiddenModels
    }),
    [assistantProviderOnboardingCompleted, draftAssistantProvider, draftLanguage, draftModelCallDefaultBaseUrl, draftModelCallDefaultModel, draftModelCallDefaultProvider, draftPixverseHiddenModels, draftPixverseImageDefaultModel, draftThemePreference, draftTranslucentBackground]
  );

  useEffect(() => {
    if (!open) return;
    onPreview(saveValues);
  }, [onPreview, open, saveValues]);

  async function save(): Promise<void> {
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSave(saveValues);
      onOpenChange(false);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : t("settings.saveFailed"));
    } finally {
      setIsSaving(false);
    }
  }

  function pixverseErrorLabel(error: PixverseAccountSwitchError): string {
    switch (error) {
      case "cli-not-found": return t("settings.pixverse.error.cliNotFound");
      case "status-failed": return t("settings.pixverse.error.statusFailed");
      case "logout-failed": return t("settings.pixverse.error.logoutFailed");
      case "login-failed": return t("settings.pixverse.error.loginFailed");
      case "login-incomplete": return t("settings.pixverse.error.loginIncomplete");
    }
  }

  async function refreshPixverseStatus(): Promise<void> {
    setIsCheckingPixverse(true);
    setPixverseError(null);
    try {
      setPixverseAuthStatus(await window.scatter.getPixverseAuthStatus());
    } catch {
      setPixverseAuthStatus({ availability: "error", authenticated: false });
    } finally {
      setIsCheckingPixverse(false);
    }
  }

  async function switchPixverseAccount(): Promise<void> {
    setIsSwitchingPixverse(true);
    setPixverseError(null);
    try {
      const result = await window.scatter.switchPixverseAccount();
      setPixverseAuthStatus(result.status);
      if (!result.ok && result.error) setPixverseError(pixverseErrorLabel(result.error));
    } catch {
      setPixverseError(t("settings.pixverse.error.loginFailed"));
    } finally {
      setIsSwitchingPixverse(false);
    }
  }

  async function refreshGeminiKeyStatus(): Promise<void> {
    setIsCheckingGeminiKey(true);
    try {
      setGeminiKeyStatus(await window.scatter.getGeminiApiKeyStatus());
    } catch {
      setGeminiKeyStatus({ configured: false, encryptionAvailable: false });
    } finally {
      setIsCheckingGeminiKey(false);
    }
  }

  async function refreshCompatibleKeyStatus(): Promise<void> {
    try {
      setCompatibleKeyStatus(await window.scatter.getModelProviderKeyStatus("openai-compatible"));
    } catch {
      setCompatibleKeyStatus({ configured: false, encryptionAvailable: false });
    }
  }

  async function refreshAnthropicKeyStatus(): Promise<void> {
    try {
      setAnthropicKeyStatus(await window.scatter.getModelProviderKeyStatus("anthropic"));
    } catch {
      setAnthropicKeyStatus({ configured: false, encryptionAvailable: false });
    }
  }

  async function saveCompatibleKey(): Promise<void> {
    if (!draftCompatibleKey.trim()) return;
    setIsSavingCompatibleKey(true);
    setCompatibleKeyError(null);
    try {
      const result = await window.scatter.setModelProviderApiKey("openai-compatible", draftCompatibleKey.trim());
      setCompatibleKeyStatus(result.status);
      if (result.ok) setDraftCompatibleKey("");
      else setCompatibleKeyError(result.error || t("settings.saveFailed"));
    } catch {
      setCompatibleKeyError(t("settings.saveFailed"));
    } finally {
      setIsSavingCompatibleKey(false);
    }
  }

  async function clearCompatibleKey(): Promise<void> {
    setIsSavingCompatibleKey(true);
    setCompatibleKeyError(null);
    try {
      const result = await window.scatter.clearModelProviderApiKey("openai-compatible");
      setCompatibleKeyStatus(result.status);
      if (!result.ok) setCompatibleKeyError(result.error || t("settings.saveFailed"));
    } catch {
      setCompatibleKeyError(t("settings.saveFailed"));
    } finally {
      setIsSavingCompatibleKey(false);
    }
  }

  async function saveAnthropicKey(): Promise<void> {
    if (!draftAnthropicKey.trim()) return;
    setIsSavingAnthropicKey(true);
    setAnthropicKeyError(null);
    try {
      const result = await window.scatter.setModelProviderApiKey("anthropic", draftAnthropicKey.trim());
      setAnthropicKeyStatus(result.status);
      if (result.ok) setDraftAnthropicKey("");
      else setAnthropicKeyError(result.error || t("settings.saveFailed"));
    } catch {
      setAnthropicKeyError(t("settings.saveFailed"));
    } finally {
      setIsSavingAnthropicKey(false);
    }
  }

  async function clearAnthropicKey(): Promise<void> {
    setIsSavingAnthropicKey(true);
    setAnthropicKeyError(null);
    try {
      const result = await window.scatter.clearModelProviderApiKey("anthropic");
      setAnthropicKeyStatus(result.status);
      if (!result.ok) setAnthropicKeyError(result.error || t("settings.saveFailed"));
    } catch {
      setAnthropicKeyError(t("settings.saveFailed"));
    } finally {
      setIsSavingAnthropicKey(false);
    }
  }

  async function saveGeminiKey(): Promise<void> {
    const key = draftGeminiKey.trim();
    if (!key) {
      setGeminiKeyError(geminiCopy.error["invalid-key"]);
      return;
    }

    setIsSavingGeminiKey(true);
    setGeminiKeyError(null);
    try {
      const result = await window.scatter.setGeminiApiKey(key);
      setGeminiKeyStatus(result.status);
      if (result.ok) {
        // Drop the pasted value the moment the encrypted copy is on disk.
        setDraftGeminiKey("");
      } else if (result.error) {
        setGeminiKeyError(geminiCopy.error[result.error]);
      }
    } catch {
      setGeminiKeyError(geminiCopy.error["storage-failed"]);
    } finally {
      setIsSavingGeminiKey(false);
    }
  }

  async function clearGeminiKey(): Promise<void> {
    setIsClearingGeminiKey(true);
    setGeminiKeyError(null);
    try {
      const result = await window.scatter.clearGeminiApiKey();
      setGeminiKeyStatus(result.status);
      if (result.ok) setDraftGeminiKey("");
      else if (result.error) setGeminiKeyError(geminiCopy.error[result.error]);
    } catch {
      setGeminiKeyError(geminiCopy.error["removal-failed"]);
    } finally {
      setIsClearingGeminiKey(false);
    }
  }

  async function refreshViggleKeyStatus(): Promise<void> {
    setIsCheckingViggleKey(true);
    try {
      setViggleKeyStatus(await window.scatter.getViggleApiKeyStatus());
    } catch {
      setViggleKeyStatus({ configured: false, encryptionAvailable: false });
    } finally {
      setIsCheckingViggleKey(false);
    }
  }

  async function saveViggleKey(): Promise<void> {
    const key = draftViggleKey.trim();
    if (!key) {
      setViggleKeyError(geminiCopy.error["invalid-key"]);
      return;
    }
    setIsSavingViggleKey(true);
    setViggleKeyError(null);
    try {
      const result = await window.scatter.setViggleApiKey(key);
      setViggleKeyStatus(result.status);
      if (result.ok) setDraftViggleKey("");
      else if (result.error) setViggleKeyError(geminiCopy.error[result.error]);
    } catch {
      setViggleKeyError(geminiCopy.error["storage-failed"]);
    } finally {
      setIsSavingViggleKey(false);
    }
  }

  async function clearViggleKey(): Promise<void> {
    setIsClearingViggleKey(true);
    setViggleKeyError(null);
    try {
      const result = await window.scatter.clearViggleApiKey();
      setViggleKeyStatus(result.status);
      if (result.ok) { setDraftViggleKey(""); setViggleBalance(null); }
      else if (result.error) setViggleKeyError(geminiCopy.error[result.error]);
    } catch {
      setViggleKeyError(geminiCopy.error["removal-failed"]);
    } finally {
      setIsClearingViggleKey(false);
    }
  }

  async function checkViggleBalance(): Promise<void> {
    setIsCheckingViggleBalance(true);
    try {
      const result = await window.scatter.getViggleCredits();
      setViggleBalance(result.ok ? result.balance ?? null : null);
    } catch {
      setViggleBalance(null);
    } finally {
      setIsCheckingViggleBalance(false);
    }
  }

  async function refreshGithubTokenStatus(): Promise<void> {
    try {
      setGithubTokenStatus(await window.scatter.getGitHubGistTokenStatus());
    } catch {
      setGithubTokenStatus({ configured: false, encryptionAvailable: false });
    }
  }

  async function saveGithubToken(): Promise<void> {
    if (!draftGithubToken.trim()) return;
    setIsSavingGithubToken(true);
    setGithubTokenError(null);
    try {
      const result = await window.scatter.setGitHubGistToken(draftGithubToken.trim());
      setGithubTokenStatus(result.status);
      if (result.ok) setDraftGithubToken("");
      else setGithubTokenError(result.error === "invalid-key" ? t("settings.github.error.invalid") : t("settings.github.error.save"));
    } catch {
      setGithubTokenError(t("settings.github.error.save"));
    } finally {
      setIsSavingGithubToken(false);
    }
  }

  async function clearGithubToken(): Promise<void> {
    setIsClearingGithubToken(true);
    setGithubTokenError(null);
    try {
      const result = await window.scatter.clearGitHubGistToken();
      setGithubTokenStatus(result.status);
      if (result.ok) setDraftGithubToken("");
      else setGithubTokenError(t("settings.github.error.clear"));
    } catch {
      setGithubTokenError(t("settings.github.error.clear"));
    } finally {
      setIsClearingGithubToken(false);
    }
  }

  const viggleKeyUpdatedAt =
    viggleKeyStatus?.configured && viggleKeyStatus.updatedAt
      ? new Date(viggleKeyStatus.updatedAt).toLocaleDateString(i18nLanguage === "zh" ? "zh-CN" : "en-US")
      : null;
  const viggleStatusTone = isCheckingViggleKey || !viggleKeyStatus
    ? "is-neutral"
    : !viggleKeyStatus.encryptionAvailable
      ? "is-warning"
      : viggleKeyStatus.configured
        ? "is-positive"
        : "is-neutral";
  const viggleStatusLabel = isCheckingViggleKey
    ? geminiCopy.statusChecking
    : !viggleKeyStatus
      ? geminiCopy.statusNotConfigured
      : !viggleKeyStatus.encryptionAvailable
        ? geminiCopy.statusEncryptionUnavailable
        : viggleKeyStatus.configured
          ? viggleKeyUpdatedAt
            ? geminiCopy.statusConfiguredDate(viggleKeyUpdatedAt)
            : geminiCopy.statusConfigured
          : geminiCopy.statusNotConfigured;
  const canSaveViggleKey =
    draftViggleKey.trim().length > 0 &&
    viggleKeyStatus?.encryptionAvailable !== false &&
    !isSavingViggleKey &&
    !isCheckingViggleKey &&
    !isClearingViggleKey;

  const pixverseStatusLabel = isSwitchingPixverse
    ? t("settings.pixverse.switching")
    : isCheckingPixverse
    ? t("settings.pixverse.checking")
    : pixverseAuthStatus?.availability === "missing"
      ? t("settings.pixverse.cliMissing")
      : pixverseAuthStatus?.availability === "error"
        ? t("settings.pixverse.statusError")
        : pixverseAuthStatus?.authenticated
          ? t("settings.pixverse.loggedIn")
          : t("settings.pixverse.loggedOut");
  const pixverseStatusTone = pixverseAuthStatus?.availability === "missing" || pixverseAuthStatus?.availability === "error"
    ? "is-warning"
    : pixverseAuthStatus?.authenticated
      ? "is-positive"
      : "is-neutral";

  const geminiKeyUpdatedAt =
    geminiKeyStatus?.configured && geminiKeyStatus.updatedAt
      ? new Date(geminiKeyStatus.updatedAt).toLocaleDateString(i18nLanguage === "zh" ? "zh-CN" : "en-US")
      : null;
  const geminiStatusTone = isCheckingGeminiKey || !geminiKeyStatus
    ? "is-neutral"
    : !geminiKeyStatus.encryptionAvailable
      ? "is-warning"
      : geminiKeyStatus.configured
        ? "is-positive"
        : "is-neutral";
  const geminiStatusLabel = isCheckingGeminiKey
    ? geminiCopy.statusChecking
    : !geminiKeyStatus
      ? geminiCopy.statusNotConfigured
      : !geminiKeyStatus.encryptionAvailable
        ? geminiCopy.statusEncryptionUnavailable
        : geminiKeyStatus.configured
          ? geminiKeyUpdatedAt
            ? geminiCopy.statusConfiguredDate(geminiKeyUpdatedAt)
            : geminiCopy.statusConfigured
          : geminiCopy.statusNotConfigured;
  const canSaveGeminiKey =
    draftGeminiKey.trim().length > 0 &&
    geminiKeyStatus?.encryptionAvailable !== false &&
    !isSavingGeminiKey &&
    !isCheckingGeminiKey &&
    !isClearingGeminiKey;

  return (
    <RadixDialog.Root open={open} onOpenChange={onOpenChange}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="settings-dialog-overlay" />
        <RadixDialog.Content className="settings-dialog-content app-settings-dialog" aria-describedby={undefined}>
          <header className="settings-dialog-header">
            <RadixDialog.Title className="settings-dialog-title">{t("settings.title")}</RadixDialog.Title>
            <RadixDialog.Close asChild>
              <IconButton className="settings-dialog-close" filled={false} icon="x" size="sm" aria-label={t("settings.close")} />
            </RadixDialog.Close>
          </header>

          <div className="settings-dialog-body app-settings-dialog-body">
            <nav className="settings-category-nav" aria-label={t("settings.title")}>
              {([
                ["general", "settings.category.general"],
                ["imageModels", "settings.category.imageModels"],
                ["aiModels", "settings.category.aiModels"],
                ["integrations", "settings.category.integrations"]
              ] as const).map(([category, label]) => (
                <button className={`settings-category-button ${activeCategory === category ? "is-selected" : ""}`} type="button" key={category} aria-current={activeCategory === category ? "page" : undefined} onClick={() => setActiveCategory(category)}>
                  {t(label)}
                </button>
              ))}
            </nav>
            <div className="settings-category-content">
            <div className="settings-category-panel" hidden={activeCategory !== "general"}>
            <div className="settings-dialog-row">
              <span className="settings-dialog-row-label">{t("settings.theme")}</span>
              <SettingsSelect ariaLabel={t("settings.theme")} options={themeOptions} value={draftThemePreference} onChange={setDraftThemePreference} />
            </div>
            <div className="settings-dialog-row">
              <span className="settings-dialog-row-label">{t("settings.language")}</span>
              <SettingsSelect ariaLabel={t("settings.language")} options={languageOptions} value={draftLanguage} onChange={setDraftLanguage} />
            </div>
            <div className="settings-dialog-row">
              <span className="settings-dialog-row-label">{t("settings.assistantProvider")}</span>
              <SettingsSelect
                ariaLabel={t("settings.assistantProvider")}
                options={assistantProviderOptions}
                value={draftAssistantProvider}
                onChange={setDraftAssistantProvider}
              />
            </div>
            {showTranslucentBackground ? (
              <div className="settings-dialog-row">
                <span className="settings-dialog-row-label">{t("settings.translucentBackground")}</span>
                <Switch checked={draftTranslucentBackground} onCheckedChange={setDraftTranslucentBackground} />
              </div>
            ) : null}
            </div>

            <section className="settings-dialog-pixverse" hidden={activeCategory !== "imageModels"} aria-labelledby="settings-dialog-pixverse-title">
              <div className="settings-dialog-pixverse-heading">
                <h3 id="settings-dialog-pixverse-title">{t("settings.pixverse.title")}</h3>
                <span className={`settings-dialog-pixverse-status ${pixverseStatusTone}`} role="status">
                  {pixverseStatusLabel}
                </span>
              </div>
              <p className="settings-dialog-pixverse-description">{t("settings.pixverse.description")}</p>
              <div className="settings-dialog-row settings-dialog-pixverse-default-model">
                <span className="settings-dialog-row-label">{t("settings.pixverse.defaultImageModel")}</span>
                <ImageModelPicker
                  ariaLabel={t("settings.pixverse.defaultImageModel")}
                  options={pixverseImageModelOptions}
                  value={draftPixverseImageDefaultModel}
                  onChange={setDraftPixverseImageDefaultModel}
                  currentLabel={t("settings.pixverse.imageModelCurrent")}
                  allLabel={t("settings.pixverse.imageModelAll")}
                />
              </div>
              <p className="settings-dialog-pixverse-description">
                {isLoadingPixverseModels
                  ? t("settings.pixverse.modelsLoading")
                  : pixverseImageModels.length
                    ? t("settings.pixverse.defaultImageModelHint")
                    : t("settings.pixverse.modelsUnavailable")}
              </p>
              <div className="settings-dialog-model-visibility">
                <div className="settings-dialog-model-visibility-heading">
                  <span>{t("settings.pixverse.modelVisibilityTitle")}</span>
                  <span className="settings-dialog-model-visibility-count">{draftPixverseHiddenModels.length ? t("settings.pixverse.modelsHidden", { count: draftPixverseHiddenModels.length }) : t("settings.pixverse.allModelsVisible")}</span>
                </div>
                <p className="settings-dialog-pixverse-description">{t("settings.pixverse.modelVisibilityHint")}</p>
                {isLoadingPixverseModels ? <p className="settings-dialog-pixverse-description">{t("settings.pixverse.modelsLoading")}</p> : pixverseCliModels.length ? (
                  <div className="settings-dialog-model-list">
                    {pixverseCliModels.map((model) => {
                      const visible = !draftPixverseHiddenModels.includes(model.value);
                      return (
                        <div className="settings-dialog-model-row" key={model.value}>
                          <span className="settings-dialog-model-name" title={model.label}>{model.label}</span>
                          <Switch
                            checked={visible}
                            label={visible ? t("settings.pixverse.modelVisible") : t("settings.pixverse.modelHidden")}
                            onCheckedChange={(checked) => setDraftPixverseHiddenModels((current) => checked
                              ? current.filter((id) => id !== model.value)
                              : [...new Set([...current, model.value])])}
                          />
                        </div>
                      );
                    })}
                  </div>
                ) : <p className="settings-dialog-pixverse-description">{t("settings.pixverse.modelsUnavailable")}</p>}
              </div>
              <div className="settings-dialog-pixverse-controls">
                <span className="settings-dialog-pixverse-account">
                  {pixverseAuthStatus?.authenticated && pixverseAuthStatus.accountLabel
                    ? t("settings.pixverse.account", { name: pixverseAuthStatus.accountLabel })
                    : ""}
                </span>
                <div className="settings-dialog-pixverse-actions">
                  <KitButton
                    filled={false}
                    size="sm"
                    disabled={isCheckingPixverse || isSwitchingPixverse}
                    onClick={() => void refreshPixverseStatus()}
                  >
                    {t("settings.pixverse.refresh")}
                  </KitButton>
                  {pixverseAuthStatus?.availability === "available" ? (
                    <KitButton
                      filled
                      size="sm"
                      disabled={isCheckingPixverse || isSwitchingPixverse}
                      onClick={() => void switchPixverseAccount()}
                    >
                      {isSwitchingPixverse
                        ? t("settings.pixverse.switching")
                        : pixverseAuthStatus.authenticated
                          ? t("settings.pixverse.switch")
                          : t("settings.pixverse.login")}
                    </KitButton>
                  ) : null}
                </div>
              </div>
              {pixverseError ? <p className="settings-dialog-pixverse-error" role="alert">{pixverseError}</p> : null}
            </section>

            <section className="settings-dialog-pixverse" hidden={activeCategory !== "aiModels"} aria-labelledby="settings-dialog-gemini-title">
              <div className="settings-model-api-overview">
                <h3>{t("settings.modelApi.compatibleTitle")}</h3>
                <p>{t("settings.modelApi.compatibleDescription")}</p>
              </div>
              <section className="settings-model-api-key settings-model-api-defaults" aria-label={t("settings.modelApi.defaultTitle")}>
                <div className="settings-dialog-pixverse-heading">
                  <h3>{t("settings.modelApi.defaultTitle")}</h3>
                </div>
                <p className="settings-dialog-pixverse-description">{t("settings.modelApi.defaultHint")}</p>
                <div className="settings-dialog-row">
                  <span className="settings-dialog-row-label">{t("settings.modelApi.defaultProvider")}</span>
                  <SettingsSelect
                    ariaLabel={t("settings.modelApi.defaultProvider")}
                    options={modelCallProviderOptions}
                    value={draftModelCallDefaultProvider}
                    onChange={(value) => {
                      setDraftModelCallDefaultProvider(value);
                      setDraftModelCallDefaultModel("");
                      setDraftModelCallDefaultBaseUrl(value === "anthropic" ? "https://api.anthropic.com/v1" : value === "openai-compatible" ? "https://api.openai.com/v1" : "");
                    }}
                  />
                </div>
                {draftModelCallDefaultProvider === "openai-compatible" || draftModelCallDefaultProvider === "anthropic" ? (
                  <label className="settings-model-api-default-control">
                    <span>{t("workflow.modelCallBaseUrl")}</span>
                    <input
                      className="settings-dialog-api-key-input"
                      type="url"
                      value={draftModelCallDefaultBaseUrl}
                      onChange={(event) => setDraftModelCallDefaultBaseUrl(event.currentTarget.value)}
                      placeholder={draftModelCallDefaultProvider === "anthropic" ? "https://api.anthropic.com/v1" : "https://api.openai.com/v1"}
                    />
                  </label>
                ) : null}
                <label className="settings-model-api-default-control">
                  <span>{t("settings.modelApi.defaultModel")}</span>
                  <input
                    className="settings-dialog-api-key-input"
                    type="text"
                    list="settings-model-call-default-options"
                    value={draftModelCallDefaultModel}
                    onChange={(event) => setDraftModelCallDefaultModel(event.currentTarget.value)}
                    placeholder={isLoadingDefaultModelOptions ? t("workflow.modelCallModelsLoading") : t("settings.modelApi.defaultModelPlaceholder")}
                    autoComplete="off"
                    spellCheck={false}
                  />
                  <datalist id="settings-model-call-default-options">
                    {defaultModelOptions.map((model) => <option key={model.id} value={model.id}>{model.displayName}</option>)}
                  </datalist>
                </label>
                <p className="settings-dialog-pixverse-description">
                  {isLoadingDefaultModelOptions ? t("workflow.modelCallModelsLoading") : defaultModelOptions.length ? t("settings.modelApi.defaultModelHint") : t("settings.modelApi.defaultModelManualHint")}
                </p>
              </section>
              <section className="settings-model-api-key" aria-label={t("workflow.modelCallApiKey")}>
                <div className="settings-dialog-pixverse-heading">
                  <h3>{t("workflow.modelCallApiKey")}</h3>
                  <span className={`settings-dialog-pixverse-status ${compatibleKeyStatus?.configured ? "is-positive" : "is-neutral"}`}>
                    {compatibleKeyStatus?.configured ? t("workflow.modelCallKeyConfigured") : t("workflow.modelCallKeyMissing")}
                  </span>
                </div>
                <p className="settings-dialog-pixverse-description">{t("settings.modelApi.compatibleDescription")}</p>
                <input className="settings-dialog-api-key-input" type="password" autoComplete="new-password" value={draftCompatibleKey} onChange={(event) => setDraftCompatibleKey(event.currentTarget.value)} placeholder={compatibleKeyStatus?.configured ? t("workflow.modelCallKeySavedPlaceholder") : t("workflow.modelCallKeyPlaceholder")} aria-label={t("workflow.modelCallApiKey")} />
                {compatibleKeyStatus && !compatibleKeyStatus.encryptionAvailable ? <p className="settings-dialog-pixverse-description">{geminiCopy.encryptionHint}</p> : null}
                <div className="settings-dialog-pixverse-actions">
                  <KitButton filled={false} size="sm" disabled={!compatibleKeyStatus?.configured || isSavingCompatibleKey} onClick={() => void clearCompatibleKey()}>{t("workflow.modelCallKeyClear")}</KitButton>
                  <KitButton filled size="sm" disabled={!draftCompatibleKey.trim() || !compatibleKeyStatus?.encryptionAvailable || isSavingCompatibleKey} onClick={() => void saveCompatibleKey()}>{isSavingCompatibleKey ? t("settings.saving") : t("settings.save")}</KitButton>
                </div>
                {compatibleKeyError ? <p className="settings-dialog-pixverse-error" role="alert">{compatibleKeyError}</p> : null}
              </section>
              <section className="settings-model-api-key" aria-label={t("settings.modelApi.anthropicTitle")}>
                <div className="settings-dialog-pixverse-heading">
                  <h3>{t("settings.modelApi.anthropicTitle")}</h3>
                  <span className={`settings-dialog-pixverse-status ${anthropicKeyStatus?.configured ? "is-positive" : "is-neutral"}`}>
                    {anthropicKeyStatus?.configured ? t("workflow.modelCallKeyConfigured") : t("workflow.modelCallKeyMissing")}
                  </span>
                </div>
                <p className="settings-dialog-pixverse-description">{t("settings.modelApi.anthropicDescription")}</p>
                <input className="settings-dialog-api-key-input" type="password" autoComplete="new-password" value={draftAnthropicKey} onChange={(event) => setDraftAnthropicKey(event.currentTarget.value)} placeholder={anthropicKeyStatus?.configured ? t("workflow.modelCallKeySavedPlaceholder") : t("workflow.modelCallKeyPlaceholder")} aria-label={t("settings.modelApi.anthropicTitle")} />
                {anthropicKeyStatus && !anthropicKeyStatus.encryptionAvailable ? <p className="settings-dialog-pixverse-description">{geminiCopy.encryptionHint}</p> : null}
                <div className="settings-dialog-pixverse-actions">
                  <KitButton filled={false} size="sm" disabled={!anthropicKeyStatus?.configured || isSavingAnthropicKey} onClick={() => void clearAnthropicKey()}>{t("workflow.modelCallKeyClear")}</KitButton>
                  <KitButton filled size="sm" disabled={!draftAnthropicKey.trim() || !anthropicKeyStatus?.encryptionAvailable || isSavingAnthropicKey} onClick={() => void saveAnthropicKey()}>{isSavingAnthropicKey ? t("settings.saving") : t("settings.save")}</KitButton>
                </div>
                {anthropicKeyError ? <p className="settings-dialog-pixverse-error" role="alert">{anthropicKeyError}</p> : null}
              </section>
              <div className="settings-dialog-pixverse-heading">
                <h3 id="settings-dialog-gemini-title">{geminiCopy.title}</h3>
                <span className={`settings-dialog-pixverse-status ${geminiStatusTone}`} role="status">
                  {geminiStatusLabel}
                </span>
              </div>
              <p className="settings-dialog-pixverse-description">{geminiCopy.description}</p>
              <input
                id="settings-dialog-gemini-key-input"
                className="settings-dialog-api-key-input"
                type="password"
                value={draftGeminiKey}
                onChange={(event) => setDraftGeminiKey(event.target.value)}
                placeholder={geminiKeyStatus?.configured ? t("workflow.modelCallKeySavedPlaceholder") : geminiCopy.keyPlaceholder}
                aria-label={geminiCopy.keyAriaLabel}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={isSavingGeminiKey || isClearingGeminiKey}
              />
              {geminiKeyStatus && !geminiKeyStatus.encryptionAvailable ? (
                <p className="settings-dialog-pixverse-description">{geminiCopy.encryptionHint}</p>
              ) : null}
              <div className="settings-dialog-pixverse-controls">
                <span className="settings-dialog-pixverse-account" />
                <div className="settings-dialog-pixverse-actions">
                  <KitButton
                    filled={false}
                    size="sm"
                    disabled={!geminiKeyStatus?.configured || isSavingGeminiKey || isClearingGeminiKey}
                    onClick={() => void clearGeminiKey()}
                  >
                    {isClearingGeminiKey ? geminiCopy.clearing : geminiCopy.clear}
                  </KitButton>
                  <KitButton
                    filled
                    size="sm"
                    disabled={!canSaveGeminiKey}
                    onClick={() => void saveGeminiKey()}
                  >
                    {isSavingGeminiKey ? geminiCopy.saving : geminiCopy.save}
                  </KitButton>
                </div>
              </div>
              {geminiKeyError ? <p className="settings-dialog-pixverse-error" role="alert">{geminiKeyError}</p> : null}
            </section>

            <section className="settings-dialog-pixverse" hidden={activeCategory !== "integrations"} aria-labelledby="settings-dialog-viggle-title">
              <div className="settings-dialog-pixverse-heading">
                <h3 id="settings-dialog-viggle-title">{t("settings.viggle.title")}</h3>
                <span className={`settings-dialog-pixverse-status ${viggleStatusTone}`} role="status">
                  {viggleStatusLabel}
                </span>
              </div>
              <p className="settings-dialog-pixverse-description">{t("settings.viggle.description")}</p>
              <input
                id="settings-dialog-viggle-key-input"
                className="settings-dialog-api-key-input"
                type="password"
                value={draftViggleKey}
                onChange={(event) => setDraftViggleKey(event.target.value)}
                placeholder="sk-…"
                aria-label={t("settings.viggle.title")}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={isSavingViggleKey || isClearingViggleKey}
              />
              {viggleKeyStatus && !viggleKeyStatus.encryptionAvailable ? (
                <p className="settings-dialog-pixverse-description">{geminiCopy.encryptionHint}</p>
              ) : null}
              <div className="settings-dialog-pixverse-controls">
                <span className="settings-dialog-pixverse-account">
                  {viggleBalance !== null ? t("settings.viggle.balance", { credits: viggleBalance }) : t("settings.viggle.balanceUnknown")}
                </span>
                <div className="settings-dialog-pixverse-actions">
                  <KitButton
                    filled={false}
                    size="sm"
                    disabled={!viggleKeyStatus?.configured || isCheckingViggleBalance}
                    onClick={() => void checkViggleBalance()}
                  >
                    {t("settings.viggle.checkBalance")}
                  </KitButton>
                  <KitButton
                    filled={false}
                    size="sm"
                    disabled={!viggleKeyStatus?.configured || isSavingViggleKey || isClearingViggleKey}
                    onClick={() => void clearViggleKey()}
                  >
                    {isClearingViggleKey ? geminiCopy.clearing : geminiCopy.clear}
                  </KitButton>
                  <KitButton
                    filled
                    size="sm"
                    disabled={!canSaveViggleKey}
                    onClick={() => void saveViggleKey()}
                  >
                    {isSavingViggleKey ? geminiCopy.saving : geminiCopy.save}
                  </KitButton>
                </div>
              </div>
              {viggleKeyError ? <p className="settings-dialog-pixverse-error" role="alert">{viggleKeyError}</p> : null}
            </section>
            <section className="settings-dialog-pixverse settings-github-integration" hidden={activeCategory !== "integrations"} aria-labelledby="settings-dialog-github-title">
              <div className="settings-dialog-pixverse-heading">
                <h3 id="settings-dialog-github-title">{t("settings.github.title")}</h3>
                <span className={`settings-dialog-pixverse-status ${githubTokenStatus?.configured ? "is-positive" : "is-neutral"}`} role="status">
                  {githubTokenStatus?.configured ? geminiCopy.statusConfigured : geminiCopy.statusNotConfigured}
                </span>
              </div>
              <p className="settings-dialog-pixverse-description">{t("settings.github.description")}</p>
              <p className="settings-dialog-pixverse-description">{t("settings.github.permission")}</p>
              <input
                className="settings-dialog-api-key-input"
                type="password"
                value={draftGithubToken}
                onChange={(event) => setDraftGithubToken(event.currentTarget.value)}
                placeholder={t("settings.github.placeholder")}
                aria-label={t("settings.github.title")}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                disabled={isSavingGithubToken || isClearingGithubToken}
              />
              {githubTokenStatus && !githubTokenStatus.encryptionAvailable ? <p className="settings-dialog-pixverse-description">{geminiCopy.encryptionHint}</p> : null}
              <div className="settings-dialog-pixverse-actions">
                <KitButton filled={false} size="sm" disabled={!githubTokenStatus?.configured || isSavingGithubToken || isClearingGithubToken} onClick={() => void clearGithubToken()}>
                  {t("settings.github.clear")}
                </KitButton>
                <KitButton filled size="sm" disabled={!draftGithubToken.trim() || !githubTokenStatus?.encryptionAvailable || isSavingGithubToken || isClearingGithubToken} onClick={() => void saveGithubToken()}>
                  {isSavingGithubToken ? geminiCopy.saving : t("settings.github.save")}
                </KitButton>
              </div>
              {githubTokenError ? <p className="settings-dialog-pixverse-error" role="alert">{githubTokenError}</p> : null}
            </section>
            </div>
          </div>

          <footer className="settings-dialog-footer">
            {saveError ? <p className="settings-dialog-error">{saveError}</p> : null}
            <div className="settings-dialog-actions">
              <KitButton
                filled={false}
                size="md"
                disabled={isSaving}
                onClick={() => {
                  setDraftThemePreference(defaultAppSettings.themePreference);
                  setDraftLanguage(defaultAppSettings.language);
                  setDraftTranslucentBackground(defaultAppSettings.translucentBackground);
                  setDraftAssistantProvider(defaultAppSettings.assistantProvider);
                  setDraftModelCallDefaultProvider(defaultAppSettings.modelCallDefaultProvider);
                  setDraftModelCallDefaultModel(defaultAppSettings.modelCallDefaultModel);
                  setDraftModelCallDefaultBaseUrl(defaultAppSettings.modelCallDefaultBaseUrl);
                  setDraftPixverseImageDefaultModel(defaultAppSettings.pixverseImageDefaultModel);
                  setDraftPixverseHiddenModels(defaultAppSettings.pixverseHiddenModels);
                }}
              >
                {t("settings.restoreDefaults")}
              </KitButton>
              <KitButton
                filled
                size="md"
                disabled={isSaving}
                onClick={() => void save()}
              >
                {isSaving ? t("settings.saving") : t("settings.save")}
              </KitButton>
            </div>
          </footer>
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
