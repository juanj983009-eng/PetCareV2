import { ApiRequestError } from "./api-client.js";
import { getLocale, tr } from "./i18n.js";

const NOTIFICATION_READ = "NOTIFICATION_READ";
const NOTIFICATION_MANAGE = "NOTIFICATION_MANAGE";

const STATUS_META = Object.freeze({
  PENDIENTE: { label: "Pendiente", cls: "pc-notice-status pc-notice-status--pendiente" },
  VENCIDO: { label: "Vencido", cls: "pc-notice-status pc-notice-status--vencido" },
  ATENDIDO: { label: "Atendido", cls: "pc-notice-status pc-notice-status--atendido" },
  ANULADO: { label: "Anulado", cls: "pc-notice-status pc-notice-status--anulado" }
});

function formatLocalShortDate(isoDate) {
  const raw = String(isoDate || "").trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(raw);
  if (!match) return raw || "—";
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0);
  try {
    return new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "short", year: "numeric" }).format(date);
  } catch {
    return raw;
  }
}

export function createInternalNotificationsController({ document, client }) {
  const btn = document.querySelector("#sidebar-notifications-button");
  const dlg = document.querySelector("#internal-notifications-dialog");
  const closeBtn = document.querySelector("#internal-notifications-close-button");
  const syncBtn = document.querySelector("#internal-notifications-sync-button");
  const list = document.querySelector("#internal-notifications-list");
  const empty = document.querySelector("#internal-notifications-empty");
  const errBox = document.querySelector("#internal-notifications-error");

  let canRead = false;
  let canManage = false;
  let loading = false;

  btn?.addEventListener("click", () => {
    if (!canRead || !dlg) return;
    if (typeof dlg.showModal === "function" && !dlg.open) dlg.showModal();
    else dlg.setAttribute("open", "");
    loadReminders();
  });

  closeBtn?.addEventListener("click", () => {
    if (!dlg) return;
    if (typeof dlg.close === "function" && dlg.open) dlg.close();
    else dlg.removeAttribute("open");
  });

  syncBtn?.addEventListener("click", async () => {
    if (!canManage || loading) return;
    loading = true;
    syncBtn.disabled = true;
    syncBtn.setAttribute("aria-busy", "true");
    const labelEl = syncBtn.querySelector(".pc-sync-label");
    if (labelEl) labelEl.textContent = tr("Sincronizando…");
    try {
      await client.requestJson("/api/v1/notifications/internal/sync", { method: "POST" });
      await loadReminders();
    } catch (error) {
      showError(error);
    } finally {
      loading = false;
      syncBtn.disabled = false;
      syncBtn.removeAttribute("aria-busy");
      if (labelEl) labelEl.textContent = tr("Sincronizar");
    }
  });

  async function loadReminders() {
    if (!list) return;
    if (errBox) errBox.hidden = true;
    list.replaceChildren();
    try {
      const page = await client.requestJson("/api/v1/notifications/internal?page=0&size=20");
      const items = Array.isArray(page?.content) ? page.content : [];
      if (empty) empty.hidden = items.length > 0;
      list.hidden = items.length === 0;
      for (const item of items) {
        const card = document.createElement("div");
        card.className = "pc-internal-notice-row border rounded-3 p-2 px-3 bg-white d-flex flex-column flex-sm-row justify-content-between align-items-sm-center gap-2";
        const info = document.createElement("div");
        info.className = "min-w-0 flex-grow-1";
        const title = document.createElement("div");
        title.className = "fw-semibold text-body pc-internal-notice-title";
        title.textContent = item.summaryTitle;
        const meta = document.createElement("div");
        meta.className = "text-secondary pc-internal-notice-meta";
        const dateText = formatLocalShortDate(item.dueDate);
        meta.textContent = `${item.branchName || "Sede"} · ${dateText}${item.linkedAppointmentId ? " · Con cita vinculada" : ""}`;
        info.append(title, meta);

        const actions = document.createElement("div");
        actions.className = "d-flex align-items-center gap-2 flex-wrap flex-shrink-0";
        const badge = document.createElement("span");
        const stMeta = STATUS_META[item.status] ?? { label: item.status, cls: "pc-notice-status" };
        badge.className = stMeta.cls;
        badge.textContent = tr(stMeta.label);
        actions.append(badge);

        if (canManage && (item.status === "PENDIENTE" || item.status === "VENCIDO")) {
          const ackBtn = document.createElement("button");
          ackBtn.type = "button";
          ackBtn.className = "btn btn-primary btn-sm";
          ackBtn.textContent = tr("Atender");
          ackBtn.addEventListener("click", async () => {
            ackBtn.disabled = true;
            try {
              await client.requestJson(`/api/v1/notifications/internal/${encodeURIComponent(item.id)}/acknowledge`, { method: "POST" });
              await loadReminders();
            } catch (error) {
              showError(error);
            }
          });
          actions.append(ackBtn);
        }
        card.append(info, actions);
        list.append(card);
      }
    } catch (error) {
      showError(error);
    }
  }

  function showError(error) {
    if (!errBox) return;
    errBox.textContent = error instanceof ApiRequestError
      ? error.message
      : "No fue posible consultar los avisos internos.";
    errBox.hidden = false;
  }

  return Object.freeze({
    sessionReady(identity) {
      const auths = new Set(identity?.authorities ?? []);
      canRead = auths.has(NOTIFICATION_READ);
      canManage = auths.has(NOTIFICATION_MANAGE);
      if (btn) {
        btn.hidden = !canRead;
        btn.disabled = !canRead;
        btn.setAttribute("aria-label", "Avisos internos");
        btn.title = "Avisos internos";
      }
      if (syncBtn) syncBtn.hidden = !canManage;
    },
    sessionEnded() {
      canRead = false;
      canManage = false;
      if (btn) {
        btn.hidden = true;
        btn.disabled = true;
      }
      if (list) list.replaceChildren();
    }
  });
}
