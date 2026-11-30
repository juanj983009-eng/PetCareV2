/**
 * PetCare Enterprise — Notificaciones temporales unificadas (Toast)
 * Reglas:
 * - Esquina inferior derecha en escritorio; márgenes laterales en móvil.
 * - Sin desplazamiento del layout ni robo de foco.
 * - Cierre automático a los 4 s con pausa en hover/focus y botón de cierre.
 * - Anuncio accesible mediante región aria-live sin mover el foco.
 */

import { tr } from "./i18n.js";

const DEFAULT_DURATION_MS = 4000;

const VARIANT_META = Object.freeze({
  success: {
    label: "Éxito",
    role: "status",
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/></svg>'
  },
  info: {
    label: "Información",
    role: "status",
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg>'
  },
  warning: {
    label: "Advertencia",
    role: "status",
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>'
  },
  danger: {
    label: "Error",
    role: "alert",
    icon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>'
  }
});

function normalizeVariant(variant) {
  const key = String(variant || "success").toLowerCase();
  if (key === "error") return "danger";
  return VARIANT_META[key] ? key : "info";
}

function ensureToastRegion(doc) {
  if (!doc?.body) return null;
  let region = doc.querySelector("#pc-toast-region");
  if (!region) {
    region = doc.createElement("div");
    region.id = "pc-toast-region";
    region.className = "pc-toast-region";
    region.setAttribute("aria-live", "polite");
    region.setAttribute("aria-atomic", "false");
    doc.body.append(region);
  }
  return region;
}

export function showToast({
  variant = "success",
  message = "",
  durationMs = DEFAULT_DURATION_MS,
  document = globalThis.document
} = {}) {
  const text = tr(String(message || "").trim());
  if (!text || !document?.body) return null;

  const region = ensureToastRegion(document);
  if (!region) return null;

  const normalized = normalizeVariant(variant);
  const meta = VARIANT_META[normalized];

  // Evita notificaciones duplicadas simultáneas con el mismo texto y variante
  const existing = Array.from(region.querySelectorAll(".pc-toast")).find(
    (el) => el.dataset.variant === normalized && el.dataset.message === text
  );
  if (existing) {
    existing.remove();
  }

  const toast = document.createElement("div");
  toast.className = `pc-toast pc-toast--${normalized}`;
  toast.dataset.variant = normalized;
  toast.dataset.message = text;
  toast.setAttribute("role", meta.role);
  toast.setAttribute("aria-atomic", "true");

  const iconEl = document.createElement("span");
  iconEl.className = "pc-toast__icon";
  iconEl.innerHTML = meta.icon;

  const bodyEl = document.createElement("div");
  bodyEl.className = "pc-toast__message";
  bodyEl.textContent = text;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "pc-toast__close";
  closeBtn.setAttribute("aria-label", tr("Cerrar notificación"));
  closeBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>';

  toast.append(iconEl, bodyEl, closeBtn);
  region.append(toast);

  let remainingMs = Math.max(1000, Number(durationMs) || DEFAULT_DURATION_MS);
  let timerId = null;
  let startedAt = 0;
  let paused = false;
  let dismissed = false;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
    toast.classList.add("is-leaving");
    setTimeout(() => {
      toast.remove();
    }, 150);
  };

  const startTimer = () => {
    if (dismissed || paused || timerId !== null) return;
    startedAt = Date.now();
    timerId = setTimeout(dismiss, remainingMs);
  };

  const pauseTimer = () => {
    if (dismissed || paused) return;
    paused = true;
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
      remainingMs = Math.max(250, remainingMs - (Date.now() - startedAt));
    }
  };

  const resumeTimer = () => {
    if (dismissed || !paused) return;
    if (toast.matches?.(":hover") || toast.contains(document.activeElement)) return;
    paused = false;
    startTimer();
  };

  closeBtn.addEventListener("click", dismiss);
  toast.addEventListener("mouseenter", pauseTimer);
  toast.addEventListener("mouseleave", resumeTimer);
  toast.addEventListener("focusin", pauseTimer);
  toast.addEventListener("focusout", () => {
    setTimeout(resumeTimer, 0);
  });

  startTimer();
  return { dismiss, element: toast };
}

export function notifySuccess(message, options = {}) {
  return showToast({ ...options, variant: "success", message });
}

export function notifyInfo(message, options = {}) {
  return showToast({ ...options, variant: "info", message });
}

export function notifyWarning(message, options = {}) {
  return showToast({ ...options, variant: "warning", message });
}

export function notifyError(message, options = {}) {
  return showToast({ ...options, variant: "danger", message });
}
