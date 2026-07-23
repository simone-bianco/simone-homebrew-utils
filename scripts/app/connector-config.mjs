import {
    CORE_ID,
    CONNECTOR_HOSTNAME,
    CONNECTOR_PORT,
    CONNECTOR_TOKEN,
} from "../core/constants.js";

const { HandlebarsApplicationMixin, ApplicationV2 } = foundry.applications.api;

/**
 * Reads the current connector settings from Foundry storage.
 *
 * @returns {{ hostname: string, port: string, token: string }}
 */
function readConnectorSettings() {
    return {
        hostname: game.settings.get(CORE_ID, CONNECTOR_HOSTNAME) ?? "",
        port: game.settings.get(CORE_ID, CONNECTOR_PORT) ?? "",
        token: game.settings.get(CORE_ID, CONNECTOR_TOKEN) ?? "",
    };
}

/**
 * Builds the base URL from hostname and optional port.
 *
 * @param {string} hostname
 * @param {string} port
 * @returns {string}
 */
function isLocalOrPrivateHostname(hostname) {
    const normalized = hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (normalized === "localhost" || normalized === "::1" || normalized.endsWith(".local")) return true;
    if (/^127\./.test(normalized) || /^10\./.test(normalized) || /^192\.168\./.test(normalized)) return true;
    const match = normalized.match(/^172\.(\d{1,3})\./);
    return match ? Number(match[1]) >= 16 && Number(match[1]) <= 31 : false;
}

export function buildBaseUrl(hostname, port) {
    const trimmed = hostname.trim();
    if (!trimmed) return "";
    const schemeMatch = trimmed.match(/^([a-z][a-z0-9+.-]*):/i);
    const isHostWithPort = /^[a-z0-9.-]+:\d+(?:\/.*)?$/i.test(trimmed);
    const supportedScheme = schemeMatch && ["http", "https"].includes(schemeMatch[1].toLowerCase());
    if (schemeMatch && !supportedScheme && !isHostWithPort) {
        throw new Error("Only HTTP and HTTPS connector URLs are supported.");
    }
    const hasScheme = Boolean(supportedScheme);
    const hostOnly = hasScheme ? new URL(trimmed).hostname : trimmed.split("/")[0].split(":")[0];
    const scheme = hasScheme ? "" : (isLocalOrPrivateHostname(hostOnly) ? "http://" : "https://");
    const url = new URL(`${scheme}${trimmed}`);
    if (!["http:", "https:"].includes(url.protocol)) throw new Error("Only HTTP and HTTPS connector URLs are supported.");
    if (url.username || url.password) throw new Error("Connector URLs must not include credentials.");
    if (url.protocol === "http:" && !isLocalOrPrivateHostname(url.hostname)) throw new Error("Remote connector hosts require HTTPS.");
    const normalizedPort = port?.trim() ?? "";
    if (normalizedPort) {
        const portNumber = Number(normalizedPort);
        if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) throw new Error("Connector port must be an integer from 1 to 65535.");
        url.port = normalizedPort;
    }
    return url.origin;
}

export function resolveConnectorToken({ enteredToken = "", storedToken = "", clearToken = false } = {}) {
    const clearRequested = clearToken === true || clearToken === "true" || clearToken === "on" || clearToken === 1;
    if (clearRequested) return "";
    const entered = String(enteredToken ?? "").trim();
    return entered || String(storedToken ?? "");
}

/**
 * Settings form for the Simone Tools Connector.
 *
 * Provides hostname, port, and bearer token fields, a "Test Connection"
 * button that calls the /health endpoint, and a Save button that persists
 * the settings via `game.settings.set`.
 */
export class ConnectorConfig extends HandlebarsApplicationMixin(ApplicationV2) {

    /** @override */
    static DEFAULT_OPTIONS = {
        tag: "form",
        id: "simone-connector-config",
        window: {
            title: "Simone Tools Connector",
            contentClasses: ["standard-form"],
            icon: "fa-solid fa-plug",
            resizable: false,
        },
        position: {
            width: 480,
            height: "auto",
        },
        form: {
            closeOnSubmit: true,
            handler: ConnectorConfig.#onSubmit,
        },
    };

    /** @override */
    static PARTS = {
        content: {
            root: true,
            template: "modules/simone-homebrew/templates/connector-config.hbs",
        },
    };

    /* ------------------------------------------------------------------ */

    /** @inheritDoc */
    async _prepareContext(options) {
        const settings = readConnectorSettings();
        return {
            ...(await super._prepareContext(options)),
            hostname: settings.hostname,
            port: settings.port,
            token: "",
            hasStoredToken: Boolean(settings.token),
        };
    }

    /* ------------------------------------------------------------------ */

    /** @inheritDoc */
    _onRender(context, options) {
        super._onRender(context, options);

        // Guard against double-listener attachment on re-render
        if (this.#listenersAttached) return;
        this.#listenersAttached = true;

        // Attach Test Connection button handler (event delegation)
        this.element.addEventListener("click", (event) => {
            const btn = event.target.closest("[data-action='test-connection']");
            if (!btn) return;
            event.preventDefault();
            this.#handleTestConnection();
        });
    }

    /* ------------------------------------------------------------------ */

    /**
     * Reads the form values, calls /health, and shows the result as a
     * notification and inline status message.
     */
    async #handleTestConnection() {
        const form = this.element;
        const fd = new FormData(form);
        const hostname = fd.get("hostname")?.trim() ?? "";
        const port = fd.get("port")?.trim() ?? "";
        const token = resolveConnectorToken({
            enteredToken: fd.get("token"),
            storedToken: game.settings.get(CORE_ID, CONNECTOR_TOKEN),
            clearToken: fd.get("clearToken") !== null,
        });

        if (!hostname) {
            ui.notifications.warn("Hostname is required to test the connection.");
            return;
        }

        let baseUrl;
        try {
            baseUrl = buildBaseUrl(hostname, port);
        } catch (error) {
            ui.notifications.warn(error?.message ?? "Invalid connector URL.");
            return;
        }
        const statusEl = form.querySelector("[data-testid='connector-status']");
        const statusMsg = statusEl?.querySelector(".status-message");

        const setStatus = (message, isError = false) => {
            if (!statusEl || !statusMsg) return;
            statusEl.style.display = "";
            statusMsg.textContent = message;
            statusMsg.style.color = isError ? "var(--color-level-error, #c00)" : "var(--color-level-success, #0a0)";
        };

        setStatus("Testing connection...");

        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 5000);
        try {
            const headers = { "Accept": "application/json" };
            if (token) {
                headers["Authorization"] = `Bearer ${token}`;
            }

            const response = await fetch(`${baseUrl}/health`, {
                method: "GET",
                headers,
                signal: controller.signal,
            });

            if (response.ok) {
                setStatus("Connected successfully", false);
                ui.notifications.info(`Simone Tools Connector: connected to ${baseUrl}`);
            } else {
                setStatus(`Server returned ${response.status}`, true);
                ui.notifications.warn(`Simone Tools Connector: server at ${baseUrl} returned ${response.status}`);
            }
        } catch (error) {
            const msg = error?.name === "AbortError" ? "Connection timed out." : (error?.message ?? String(error));
            setStatus(`Connection failed: ${msg}`, true);
            ui.notifications.error(`Simone Tools Connector: could not reach ${baseUrl} — ${msg}`);
        } finally {
            clearTimeout(timeoutId);
        }
    }

    /* ------------------------------------------------------------------ */

    /**
     * Form submission handler — persists the entered values as module settings.
     *
     * @type {ApplicationFormSubmission}
     */
    static async #onSubmit(event, form, formData) {
        const data = formData.object;
        const hostname = data.hostname?.trim() ?? "";
        const port = data.port?.trim() ?? "";
        const token = resolveConnectorToken({
            enteredToken: data.token,
            storedToken: game.settings.get(CORE_ID, CONNECTOR_TOKEN),
            clearToken: data.clearToken,
        });

        await Promise.all([
            game.settings.set(CORE_ID, CONNECTOR_HOSTNAME, hostname),
            game.settings.set(CORE_ID, CONNECTOR_PORT, port),
            game.settings.set(CORE_ID, CONNECTOR_TOKEN, token),
        ]);

        ui.notifications.info("Simone Tools Connector settings saved.");
    }

    /* ------------------------------------------------------------------ */

    /** @inheritDoc */
    _onClose(options) {
        this.#listenersAttached = false;
        super._onClose(options);
    }

    /* ------------------------------------------------------------------ */

    /** @type {boolean} */
    #listenersAttached = false;
}
