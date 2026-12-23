import type { IcarusHookControl, PiApi, PiBridgeConfig, PiContext } from "./types.js";
import {
  chooseBooleanPackageSettingScope,
  inspectBooleanPackageSetting,
  inspectBooleanPackageSettingScope,
  type SettingsScope,
  writeBooleanPackageSetting,
} from "./settings.js";

export interface ConfigSettingSchema {
  type: "boolean" | "number" | "string";
  default: boolean | number | string;
  aliases?: string[];
  description: string;
}

export interface RuntimeEnvSchema {
  default?: string;
  description: string;
}

export const CONFIG_SCHEMA = {
  key: "piIcarusHook",
  aliases: ["pi-icarus-hook", "icarusHook"],
  locations: [".pi/settings.json", "${PI_CODING_AGENT_DIR:-~/.pi/agent}/settings.json"],
  settings: {
    platform: {
      type: "string",
      default: "pi",
      description: "Platform label passed to Icarus hooks.",
    },
    hooks: {
      type: "boolean",
      default: true,
      aliases: ["bindHooks"],
      description: "Register Pi lifecycle hooks that call Icarus before/after turns.",
    },
    tools: {
      type: "boolean",
      default: true,
      aliases: ["registerTools"],
      description: "Register normal Fabric tools plus the read-only icarus_hook_config introspection tool.",
    },
    adminTools: {
      type: "boolean",
      default: false,
      aliases: ["registerAdminTools"],
      description: "Register admin/training Fabric tools. Keep disabled unless explicitly needed.",
    },
    timeoutMs: {
      type: "number",
      default: 30000,
      aliases: ["callTimeoutMs"],
      description: "Timeout in milliseconds for each call into the persistent Icarus worker.",
    },
    classifier: {
      type: "string",
      default: "default",
      description: "Automatic context filter: none disables; default prefers loopback-local classifiers, then lowest catalog input+output price, then native classifiers over chat adapters, then registry order; provider/model-id selects exactly. Remote selections send prompt/context to that provider.",
    },
    classifierTimeoutMs: {
      type: "number",
      default: 5000,
      description: "Total classifier discovery/request deadline in milliseconds; failure preserves original context.",
    },
    injectSoul: {
      type: "boolean",
      default: true,
      description: "Include Hermes SOUL.md in new Pi sessions' Icarus startup context.",
    },
    contextDisplay: {
      type: "boolean",
      default: true,
      aliases: ["hiddenDisplay"],
      description: "Show injected Icarus context in the Pi UI instead of hiding it.",
    },
    footerStatus: {
      type: "string",
      default: "🪽 Icarus",
      aliases: ["statusLabel"],
      description: "Footer status text shown while ambient Icarus memory hooks are active.",
    },
  } satisfies Record<string, ConfigSettingSchema>,
  runtimeEnv: {
    ICARUS_DIR: {
      default: "~/.hermes/plugins/icarus",
      description: "Local Icarus Python package directory.",
    },
    ICARUS_PYTHON: {
      default: "python3",
      description: "Python executable used to start the persistent Icarus worker.",
    },
    HERMES_HOME: {
      default: "~/.hermes when present",
      description: "Hermes home used for Icarus state files.",
    },
    FABRIC_DIR: {
      default: "~/fabric",
      description: "Shared Fabric markdown directory.",
    },
    HERMES_AGENT_NAME: {
      description: "Agent identity passed to Icarus; FABRIC_AGENT is also accepted.",
    },
    FABRIC_PROJECT_ID: {
      default: "current directory name",
      description: "Project id passed to Icarus writes and retrieval.",
    },
    STATE_DB_PATH: {
      description: "Explicit Hermes session SQLite path; HERMES_STATE_DB is also accepted.",
    },
  } satisfies Record<string, RuntimeEnvSchema>,
} as const;

export function configSnippet(config: PiBridgeConfig): Record<string, unknown> {
  return {
    [CONFIG_SCHEMA.key]: {
      platform: config.platform,
      hooks: config.bindHooks,
      tools: config.registerTools,
      adminTools: config.registerAdminTools,
      timeoutMs: config.callTimeoutMs,
      classifier: config.classifier ?? "default",
      classifierTimeoutMs: config.classifierTimeoutMs ?? 5000,
      injectSoul: config.injectSoul ?? true,
      contextDisplay: config.hiddenDisplay,
      footerStatus: config.footerStatus,
    },
  };
}

export function configInspection(config: PiBridgeConfig): Record<string, unknown> {
  return {
    package: "pi-icarus-hook",
    schema: CONFIG_SCHEMA,
    effective: {
      icarusDir: config.icarusDir,
      python: config.python,
      fabricDir: config.fabricDir,
      agent: config.agent,
      projectId: config.projectId,
      platform: config.platform,
      hermesHome: config.hermesHome ?? null,
      stateDbPath: config.stateDbPath ?? null,
      hooks: config.bindHooks,
      tools: config.registerTools,
      adminTools: config.registerAdminTools,
      injectSoul: config.injectSoul ?? true,
      contextDisplay: config.hiddenDisplay,
      footerStatus: config.footerStatus,
      timeoutMs: config.callTimeoutMs,
      classifier: config.classifier ?? "default",
      classifierTimeoutMs: config.classifierTimeoutMs ?? 5000,
    },
    settingsSnippet: configSnippet(config),
    note: "Pi behavior keys belong in Pi settings; runtime paths and identity can still come from environment variables.",
  };
}

function jsonResult(value: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }], details: value };
}

function notify(ctx: unknown, message: string, level = "info"): void {
  const piContext = ctx && typeof ctx === "object" ? ctx as PiContext : {};
  piContext.ui?.notify?.(message, level);
}

function hookStatusMessage(hookControl: IcarusHookControl | undefined): string {
  if (!hookControl) return "Icarus hooks are not registered because hooks are disabled in Pi settings.";
  return hookControl.isEnabled()
    ? "Icarus memory hooks are on. This conversation can load and save Icarus memory."
    : "Icarus memory hooks are off for this Pi session. This conversation will not load or save Icarus memory.";
}

function contextVisibilityMessage(hookControl: IcarusHookControl): string {
  return hookControl.isContextVisible()
    ? "Icarus injected context is visible in this Pi session."
    : "Icarus injected context is hidden in this Pi session.";
}

function visibilityLabel(value: boolean): string {
  return value ? "visible" : "hidden";
}

function scopeLabel(source: string): string {
  return source === "built-in" ? "built-in default" : `${source} settings`;
}

function cwdFromContext(ctx: unknown): string {
  const piContext = ctx && typeof ctx === "object" ? ctx as PiContext : {};
  return piContext.cwd || process.cwd();
}

function parseScope(value: string | undefined): SettingsScope | undefined {
  if (value === "global" || value === "user") return "global";
  if (value === "project" || value === "local") return "project";
  return undefined;
}

function parseVisibility(value: string): boolean | undefined {
  if (["on", "show", "visible", "enable"].includes(value)) return true;
  if (["off", "hide", "hidden", "disable"].includes(value)) return false;
  return undefined;
}

const COMMAND_USAGE = "Usage: /icarus [status|toggle|on|enable|off|disable|config|schema] or /icarus context [status|toggle|show|visible|hide|hidden|on|off|enable|disable] or /icarus context default [status|toggle|show|visible|hide|hidden|on|off|enable|disable] [global|user|project|local].";

function isDefaultAction(value: string): boolean {
  return value === "status" || value === "toggle" || parseVisibility(value) !== undefined;
}

function validDefaultArguments(args: string[]): boolean {
  if (args.length === 0) return true;
  if (args.length === 1) return isDefaultAction(args[0]) || parseScope(args[0]) !== undefined;
  return args.length === 2 && isDefaultAction(args[0]) && parseScope(args[1]) !== undefined;
}

function isValidCommand(parts: string[]): boolean {
  const [command = "", subcommand, ...extra] = parts;
  if (command === "" || ["status", "toggle", "on", "enable", "off", "disable", "config", "schema"].includes(command)) {
    return parts.length <= 1;
  }
  if (command !== "context") return false;
  if (subcommand === undefined) return true;
  if (subcommand === "default") return validDefaultArguments(extra);
  return parts.length === 2 && (subcommand === "status" || subcommand === "toggle" || parseVisibility(subcommand) !== undefined);
}

async function contextDefaultMessage(parts: string[], hookControl: IcarusHookControl, ctx: unknown): Promise<string | undefined> {
  const cwd = cwdFromContext(ctx);
  const action = parts[2] || "status";
  const requestedScope = parseScope(parts[3]) ?? parseScope(action);
  const projectTrusted = (ctx as PiContext | undefined)?.isProjectTrusted?.() === true;
  if (requestedScope === "project" && !projectTrusted) {
    return "Project settings are unavailable because Pi has not granted project trust. No settings were read or changed.";
  }
  const inspectEffective = () => projectTrusted
    ? inspectBooleanPackageSetting("contextDisplay", CONFIG_SCHEMA.settings.contextDisplay.default, cwd)
    : inspectBooleanPackageSettingScope("global", "contextDisplay", CONFIG_SCHEMA.settings.contextDisplay.default, cwd);

  if (action === "status" || requestedScope && parts.length === 3) {
    const setting = requestedScope
      ? await inspectBooleanPackageSettingScope(requestedScope, "contextDisplay", CONFIG_SCHEMA.settings.contextDisplay.default, cwd)
      : await inspectEffective();
    const path = setting.path ? ` (${setting.path})` : "";
    return `Icarus injected context is ${visibilityLabel(hookControl.isContextVisible())} in this Pi session. Startup default is ${visibilityLabel(setting.value)} from ${scopeLabel(setting.source)}${path}.`;
  }

  const scope = projectTrusted ? await chooseBooleanPackageSettingScope("contextDisplay", cwd, requestedScope) : "global";
  const visible = action === "toggle"
    ? !(await inspectBooleanPackageSettingScope(scope, "contextDisplay", CONFIG_SCHEMA.settings.contextDisplay.default, cwd)).value
    : parseVisibility(action);
  if (visible === undefined) return undefined;
  const result = await writeBooleanPackageSetting(scope, cwd, "contextDisplay", visible);
  const overrideNote = scope === "global" ? " Project settings may override this global default." : "";
  return `Icarus injected context default saved as ${visibilityLabel(visible)} in ${result.scope} settings (${result.path}) for future Pi sessions.${overrideNote} Current session is still ${visibilityLabel(hookControl.isContextVisible())}; use /icarus context ${visible ? "show" : "hide"} to change it now.`;
}

function handleContextVisibility(command: string, hookControl: IcarusHookControl): string | undefined {
  if (["", "toggle"].includes(command)) {
    hookControl.toggleContextVisible();
    return contextVisibilityMessage(hookControl);
  }
  if (["status"].includes(command)) return contextVisibilityMessage(hookControl);
  if (["on", "show", "visible", "enable"].includes(command)) {
    hookControl.setContextVisible(true);
    return contextVisibilityMessage(hookControl);
  }
  if (["off", "hide", "hidden", "disable"].includes(command)) {
    hookControl.setContextVisible(false);
    return contextVisibilityMessage(hookControl);
  }
  return undefined;
}

export function registerConfigIntrospection(pi: PiApi, config: PiBridgeConfig, registerTool: boolean, hookControl?: IcarusHookControl): void {
  pi.registerCommand?.("icarus", {
    description: "Control Icarus memory hooks and injected context display",
    handler: async (args: unknown, ctx: unknown) => {
      const parts = typeof args === "string" ? args.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
      const command = parts[0] || "";
      if (!isValidCommand(parts)) {
        // Reject malformed scopes here so they cannot fall through to automatic scope selection and write settings.
        notify(ctx, COMMAND_USAGE, "warning");
        return;
      }
      if (command === "context") {
        if (!hookControl) {
          const message = hookStatusMessage(hookControl);
          notify(ctx, message, "warning");
          return;
        }

        const message = parts[1] === "default"
          ? await contextDefaultMessage(parts, hookControl, ctx)
          : handleContextVisibility(parts[1] || "", hookControl);
        if (message) {
          notify(ctx, message, "info");
          return;
        }
      }

      if (["", "status", "toggle", "on", "enable", "off", "disable"].includes(command)) {
        if (!hookControl) {
          const message = hookStatusMessage(hookControl);
          notify(ctx, message, command === "status" || command === "off" || command === "disable" ? "info" : "warning");
          return;
        }

        if (command === "" || command === "toggle") hookControl.toggle(ctx);
        else if (command === "on" || command === "enable") hookControl.setEnabled(true, ctx);
        else if (command === "off" || command === "disable") hookControl.setEnabled(false, ctx);

        const message = hookStatusMessage(hookControl);
        notify(ctx, message, "info");
        return;
      }

      const payload = command === "schema" ? CONFIG_SCHEMA : configInspection(config);
      const text = JSON.stringify(payload, null, 2);
      notify(ctx, text, "info");
    },
  });

  if (!registerTool) return;
  pi.registerTool({
    name: "icarus_hook_config",
    label: "Icarus Hook Config",
    description: "Read pi-icarus-hook's configuration schema and current effective config. This is read-only; do not edit settings without explicit user approval.",
    promptSnippet: "Use icarus_hook_config to inspect how pi-icarus-hook is configured and which Pi settings keys are supported.",
    parameters: {
      type: "object",
      properties: {
        schemaOnly: { type: "boolean", description: "Return only the configuration schema." },
      },
      additionalProperties: false,
    },
    async execute(_toolCallId: string, params: Record<string, unknown>) {
      return jsonResult(params.schemaOnly ? CONFIG_SCHEMA : configInspection(config));
    },
  });
}
