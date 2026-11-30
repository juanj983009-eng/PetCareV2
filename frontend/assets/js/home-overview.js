import { applyDemoPatientPortrait } from "./demo-patient-portraits.js";
import { ApiRequestError } from "./api-client.js";
import { getLocale, tr } from "./i18n.js";

// Reads the existing, tenant-authorized schedule; never infers totals from a page.
export function createHomeOverview({ document, client, now = () => new Date(), onOpenBranchInventory = null }) {
  const panel = document.querySelector("#home-appointments-panel");
  if (!panel) return { sessionReady() {}, sessionEnded() {}, refresh() {}, destroy() {} };
  const get = id => document.querySelector(`#${id}`);
  let generation = 0;
  let permitted = false;
  let busy = false;
  const counts = { total: "totalElements", confirmed: "confirmedCount", waiting: "waitingCount", scheduled: "scheduledCount", noShow: "noShowCount" };
  const statuses = { PROGRAMADA: "Programada", CONFIRMADA: "Confirmada", EN_ESPERA: "En espera", EN_ATENCION: "En atención", FINALIZADA: "Finalizada", CANCELADA: "Cancelada", NO_ASISTIO: "No asistió" };
  const dateFormat = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit" });
  const formatTime = (isoDate) => {
    try {
      return new Intl.DateTimeFormat(getLocale(), { timeZone: "America/Lima", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(isoDate));
    } catch { return ""; }
  };

  let activityChart = null;
  let statusChart = null;
  let lastStatusData = null;
  let lastAnimatedStatusKey = null;
  let statusAnimationFrame = null;
  let currentActivityItems = null;
  let activityAnimationFrame = null;

  let selectedDate = null;
  let selectedStatus = null;
  let lastLoadedDayData = null;
  const dayBreakdownByDate = new Map();
  let lastStatusGeometry = null;
  let mediaGeneration = 0;
  let avatarObjectUrl = null;
  let coverObjectUrl = null;

  function applyAvatarImages(url) {
    const pairs = [
      [get("account-view-avatar-img"), get("account-view-avatar")],
      [get("topbar-avatar-img"), document.querySelector(".pc-topbar-initials")],
      [get("account-menu-avatar-img"), get("account-avatar-initials")]
    ];
    for (const [imgEl, initialsEl] of pairs) {
      if (imgEl) {
        if (url) {
          imgEl.src = url;
          imgEl.hidden = false;
        } else {
          imgEl.removeAttribute("src");
          imgEl.hidden = true;
        }
      }
      if (initialsEl) {
        initialsEl.hidden = Boolean(url);
      }
    }
  }

  function applyCustomCoverImage(url) {
    const imgEl = get("account-cover-custom-img");
    if (!imgEl) return;
    if (url) {
      imgEl.src = url;
      imgEl.hidden = false;
    } else {
      imgEl.removeAttribute("src");
      imgEl.hidden = true;
    }
  }

  function revokeMediaUrls() {
    if (avatarObjectUrl) {
      URL.revokeObjectURL(avatarObjectUrl);
      avatarObjectUrl = null;
    }
    if (coverObjectUrl) {
      URL.revokeObjectURL(coverObjectUrl);
      coverObjectUrl = null;
    }
  }

  async function syncAccountMedia(hasAvatar, hasCustomCover) {
    const seq = ++mediaGeneration;
    if (!hasAvatar) {
      if (avatarObjectUrl) {
        URL.revokeObjectURL(avatarObjectUrl);
        avatarObjectUrl = null;
      }
      applyAvatarImages(null);
    } else if (client?.requestBlob) {
      try {
        const { blob } = await client.requestBlob("/api/v1/auth/profile/avatar");
        if (seq !== mediaGeneration) return;
        const nextUrl = URL.createObjectURL(blob);
        if (avatarObjectUrl) URL.revokeObjectURL(avatarObjectUrl);
        avatarObjectUrl = nextUrl;
        applyAvatarImages(nextUrl);
      } catch {
        if (seq === mediaGeneration) applyAvatarImages(null);
      }
    }

    if (!hasCustomCover) {
      if (coverObjectUrl) {
        URL.revokeObjectURL(coverObjectUrl);
        coverObjectUrl = null;
      }
      applyCustomCoverImage(null);
    } else if (client?.requestBlob) {
      try {
        const { blob } = await client.requestBlob("/api/v1/auth/profile/cover/image");
        if (seq !== mediaGeneration) return;
        const nextUrl = URL.createObjectURL(blob);
        if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl);
        coverObjectUrl = nextUrl;
        applyCustomCoverImage(nextUrl);
      } catch {
        if (seq === mediaGeneration) applyCustomCoverImage(null);
      }
    }
  }

  function getTodayDateStr() {
    const parts = Object.fromEntries(dateFormat.formatToParts(now()).map(p => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function getEffectiveDate() {
    return selectedDate || getTodayDateStr();
  }

  function isEffectiveToday() {
    return getEffectiveDate() === getTodayDateStr();
  }

  function parseIsoDateNoon(isoDate) {
    const parts = String(isoDate).split("-").map(Number);
    return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
  }

  function formatDateDayMonth(isoDate) {
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone: "America/Lima",
      day: "numeric",
      month: "long"
    }).format(parseIsoDateNoon(isoDate));
  }

  function formatDateShortChip(isoDate) {
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone: "America/Lima",
      day: "numeric",
      month: "short"
    }).format(parseIsoDateNoon(isoDate));
  }

  function formatDateWeekdayLong(isoDate) {
    return new Intl.DateTimeFormat(getLocale(), {
      timeZone: "America/Lima",
      weekday: "long",
      day: "numeric",
      month: "long"
    }).format(parseIsoDateNoon(isoDate));
  }

  function cancelStatusAnimation() {
    if (statusAnimationFrame !== null) {
      cancelAnimationFrame(statusAnimationFrame);
      statusAnimationFrame = null;
    }
  }

  function cancelActivityAnimation() {
    if (activityAnimationFrame !== null) {
      cancelAnimationFrame(activityAnimationFrame);
      activityAnimationFrame = null;
    }
  }

  function destroyActivityChart() {
    cancelActivityAnimation();
    if (activityChart) {
      try { activityChart.destroy(); } catch (_) {}
      activityChart = null;
    }
    const canvas = get("home-chart-activity");
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
  }

  function destroyStatusChart() {
    cancelStatusAnimation();
    if (statusChart) {
      try { statusChart.destroy(); } catch (_) {}
      statusChart = null;
    }
    const canvas = get("home-chart-status");
    if (canvas) {
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    const legend = get("home-status-chart-legend");
    if (legend) {
      legend.replaceChildren();
    }
    lastStatusData = null;
    lastAnimatedStatusKey = null;
  }

  function destroyCharts() {
    destroyActivityChart();
    destroyStatusChart();
  }

  function renderStatusLegend(slices, allZero = false) {
    const statusBody = get("home-status-chart-body");
    if (!statusBody) return;
    let legendContainer = get("home-status-chart-legend");
    if (!legendContainer) {
      legendContainer = document.createElement("div");
      legendContainer.id = "home-status-chart-legend";
      legendContainer.className = "pc-status-chart-legend";
      const summaryBox = get("home-status-selection");
      if (summaryBox && summaryBox.parentElement === statusBody) {
        statusBody.insertBefore(legendContainer, summaryBox);
      } else {
        statusBody.append(legendContainer);
      }
    }
    legendContainer.replaceChildren();

    if (!Array.isArray(slices)) return;

    slices.forEach(slice => {
      const isSelected = !allZero && selectedStatus === slice.status;
      const item = document.createElement("button");
      item.type = "button";
      item.className = "pc-status-legend-item";
      item.dataset.status = slice.status;
      item.setAttribute("aria-pressed", isSelected ? "true" : "false");
      if (allZero || slice.count === 0) {
        item.classList.add("is-zero");
      }
      if (isSelected) {
        item.classList.add("is-selected");
      } else if (!allZero && selectedStatus) {
        item.classList.add("is-dimmed");
      }

      const dot = document.createElement("span");
      dot.className = "pc-status-legend-dot";
      dot.style.backgroundColor = allZero ? "#94A3B8" : slice.color;
      dot.setAttribute("aria-hidden", "true");

      const label = document.createElement("span");
      label.className = "pc-status-legend-label";
      label.textContent = slice.label;

      const count = document.createElement("span");
      count.className = "pc-status-legend-count";
      count.textContent = String(slice.count);

      if (isSelected) {
        const marker = document.createElement("span");
        marker.className = "pc-status-legend-marker";
        marker.setAttribute("aria-hidden", "true");
        marker.textContent = "✓";
        item.append(dot, marker, label, count);
      } else {
        item.append(dot, label, count);
      }
      item.addEventListener("click", () => toggleFilterStatus(slice.status));
      legendContainer.append(item);
    });
  }

  function drawStatusDonut(canvas, { scheduled, confirmed, waiting, inAttention, finished, totalAgenda }, progress = 1) {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(Math.round(rect.width || canvas.parentElement?.clientWidth || 220), 120);
    const height = Math.max(Math.round(rect.height || canvas.parentElement?.clientHeight || 112), 100);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const slices = [
      { status: "PROGRAMADA", label: "Programadas", count: scheduled, color: "#3B82F6" },
      { status: "CONFIRMADA", label: "Confirmadas", count: confirmed, color: "#10B981" },
      { status: "EN_ESPERA", label: "En espera", count: waiting, color: "#F59E0B" },
      { status: "EN_ATENCION", label: "En atención", count: inAttention, color: "#8B5CF6" },
      { status: "FINALIZADA", label: "Finalizadas", count: finished, color: "#64748B" }
    ];

    const cx = Math.round(width / 2);
    const cy = Math.round(height / 2);
    const R = Math.min(Math.round(width * 0.44), Math.round(height * 0.45), 50);
    const ringThickness = 13;
    const r = Math.max(R - ringThickness, 32);

    if (totalAgenda <= 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, R, 0, Math.PI * 2);
      ctx.arc(cx, cy, r, Math.PI * 2, 0, true);
      ctx.closePath();
      ctx.fillStyle = "#E2E8F0";
      ctx.fill();
      ctx.restore();

      lastStatusGeometry = { cx, cy, r, R, slices: [] };

      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#64748B";
      ctx.font = "bold 1.3rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText("0", cx, cy - 7);
      ctx.font = "500 0.72rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText("citas", cx, cy + 12);

      renderStatusLegend(slices, true);
      return;
    }

    const activeSlices = slices.filter(s => s.count > 0);
    const clampedProgress = Math.max(0, Math.min(1, progress));
    const startBase = -0.5 * Math.PI;
    const maxSweep = Math.PI * 2 * clampedProgress;
    const geometrySlices = [];
    const stripeLineColor = "rgba(255, 255, 255, 0.24)";

    if (clampedProgress > 0 && activeSlices.length === 1) {
      const onlySlice = activeSlices[0];
      const isSelected = selectedStatus === onlySlice.status;
      const outerR = isSelected ? R + 3 : R;
      ctx.save();
      ctx.globalAlpha = selectedStatus && !isSelected ? 0.34 : 1;
      ctx.beginPath();
      if (clampedProgress >= 1) {
        ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
        ctx.arc(cx, cy, r, Math.PI * 2, 0, true);
      } else {
        ctx.arc(cx, cy, outerR, startBase, startBase + maxSweep, false);
        ctx.arc(cx, cy, r, startBase + maxSweep, startBase, true);
      }
      ctx.closePath();
      ctx.fillStyle = isSelected
        ? onlySlice.color
        : createDiagonalStripePattern(ctx, onlySlice.color, stripeLineColor);
      ctx.fill();
      ctx.restore();
      geometrySlices.push({ status: onlySlice.status, startAngle: startBase, endAngle: startBase + Math.PI * 2 });
    } else if (clampedProgress > 0 && activeSlices.length > 1) {
      let currentAngle = startBase;
      const targetEnd = startBase + maxSweep;
      for (const slice of activeSlices) {
        const sliceAngle = (slice.count / totalAgenda) * Math.PI * 2;
        const fullEnd = currentAngle + sliceAngle;
        geometrySlices.push({ status: slice.status, startAngle: currentAngle, endAngle: fullEnd });
        if (currentAngle < targetEnd) {
          const drawEnd = Math.min(fullEnd, targetEnd);
          const isSelected = selectedStatus === slice.status;
          const outerR = isSelected ? R + 3 : R;
          const useSolid = isSelected || sliceAngle < 0.26;

          ctx.save();
          ctx.globalAlpha = selectedStatus && !isSelected ? 0.34 : 1;
          ctx.beginPath();
          ctx.arc(cx, cy, outerR, currentAngle, drawEnd, false);
          ctx.arc(cx, cy, r, drawEnd, currentAngle, true);
          ctx.closePath();
          ctx.fillStyle = useSolid
            ? slice.color
            : createDiagonalStripePattern(ctx, slice.color, stripeLineColor);
          ctx.fill();

          ctx.lineWidth = 2;
          ctx.strokeStyle = "#FFFFFF";
          ctx.stroke();
          ctx.restore();
        }
        currentAngle = fullEnd;
      }
    }

    lastStatusGeometry = { cx, cy, r, R, slices: geometrySlices };

    // Center cutout text
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const activeSelectedSlice = selectedStatus ? slices.find(s => s.status === selectedStatus) : null;
    if (activeSelectedSlice) {
      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 1.12rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(`${activeSelectedSlice.count} de ${totalAgenda}`, cx, cy - 8);

      ctx.fillStyle = "#64748B";
      ctx.font = "600 0.68rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(statuses[selectedStatus] || activeSelectedSlice.label, cx, cy + 11);
    } else {
      ctx.fillStyle = "#0F172A";
      ctx.font = "bold 1.3rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(String(totalAgenda), cx, cy - 7);

      ctx.fillStyle = "#64748B";
      ctx.font = "500 0.72rem 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif";
      ctx.fillText(totalAgenda === 1 ? "cita" : "citas", cx, cy + 12);
    }

    renderStatusLegend(slices);
  }

  function animateStatusDonut(canvas, data) {
    cancelStatusAnimation();
    const prefersReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || typeof requestAnimationFrame !== "function") {
      drawStatusDonut(canvas, data, 1);
      return;
    }

    const durationMs = 300;
    const startTime = performance.now();
    drawStatusDonut(canvas, data, 0);

    const step = (nowTs) => {
      if (!lastStatusData || get("home-status-chart-body")?.hidden) {
        statusAnimationFrame = null;
        return;
      }
      const t = Math.min(1, (nowTs - startTime) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      drawStatusDonut(canvas, data, eased);
      if (t < 1) {
        statusAnimationFrame = requestAnimationFrame(step);
      } else {
        statusAnimationFrame = null;
      }
    };

    statusAnimationFrame = requestAnimationFrame(step);
  }

  function readChartThemeTokens(canvas) {
    const styles = typeof getComputedStyle === "function" ? getComputedStyle(canvas) : null;
    const pick = (name, fallback) => styles?.getPropertyValue(name)?.trim() || fallback;
    return {
      primary: pick("--pc-primary", "#2450F5"),
      primarySoft: pick("--pc-primary-soft", "#E8EEFF"),
      primarySubtle: pick("--pc-primary-subtle", "#F3F6FF"),
      success: pick("--pc-success", "#20C977"),
      successSoft: pick("--pc-success-soft", "#E8F9F0"),
      text: pick("--pc-text", "#17233C"),
      textMuted: pick("--pc-text-muted", "#667085"),
      border: pick("--pc-border", "#E5EAF4"),
      surfaceMuted: pick("--pc-surface-muted", "#F8FAFD")
    };
  }

  function createDiagonalStripePattern(ctx, bgColor, lineColor) {
    const tile = document.createElement("canvas");
    const size = 8;
    tile.width = size;
    tile.height = size;
    const tctx = tile.getContext("2d");
    if (!tctx) return bgColor;

    tctx.fillStyle = bgColor;
    tctx.fillRect(0, 0, size, size);

    tctx.strokeStyle = lineColor;
    tctx.lineWidth = 1.35;
    tctx.beginPath();
    tctx.moveTo(-2, size - 2);
    tctx.lineTo(size - 2, -2);
    tctx.moveTo(0, size);
    tctx.lineTo(size, 0);
    tctx.moveTo(2, size + 2);
    tctx.lineTo(size + 2, 2);
    tctx.stroke();

    return ctx.createPattern(tile, "repeat") || bgColor;
  }

  function drawActivityBarChart(canvas, items, selectedDate, barProgresses = null) {
    if (!canvas || !Array.isArray(items) || items.length === 0) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(Math.round(rect.width || canvas.parentElement?.clientWidth || 300), 200);
    const height = Math.max(Math.round(rect.height || canvas.parentElement?.clientHeight || 126), 110);
    const dpr = window.devicePixelRatio || 1;

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, width, height);

    const tokens = readChartThemeTokens(canvas);
    const stripePattern = createDiagonalStripePattern(ctx, tokens.primarySoft, tokens.primary);
    const completedStripePattern = createDiagonalStripePattern(ctx, tokens.successSoft, tokens.success);
    const statusStripeCache = new Map();
    const getStatusStripe = (color) => {
      if (!statusStripeCache.has(color)) {
        statusStripeCache.set(color, createDiagonalStripePattern(ctx, color, "rgba(255, 255, 255, 0.28)"));
      }
      return statusStripeCache.get(color);
    };

    const maxTotal = Math.max(...items.map(it => it.totalCount), 1);
    const bottomMargin = 18;
    const trackY = 4;
    const chartHeight = height - bottomMargin - trackY - 2;

    const paddingX = 6;
    const availWidth = width - (paddingX * 2);
    const slotWidth = availWidth / items.length;
    const barWidth = Math.min(Math.max(Math.floor(slotWidth - 10), 18), 32);

    ctx.strokeStyle = tokens.border;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(paddingX, trackY + chartHeight + 0.5);
    ctx.lineTo(width - paddingX, trackY + chartHeight + 0.5);
    ctx.stroke();

    const weekday3 = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];

    items.forEach((item, idx) => {
      const centerX = Math.round(paddingX + idx * slotWidth + slotWidth / 2);
      const x = Math.round(centerX - barWidth / 2);
      const isSelected = item.date === selectedDate;
      const isPreview = item.date === hoveredActivityDate || item.date === focusedActivityDate;
      const isToday = idx === items.length - 1;
      const progress = Array.isArray(barProgresses) ? Math.max(0, Math.min(1, barProgresses[idx] ?? 1)) : 1;

      const parts = item.date.split("-").map(Number);
      const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
      const wDay = d.getUTCDay();
      const dayNum = parts[2];
      const dayLabel = isToday ? "Hoy" : (slotWidth < 38 ? `${dayNum}` : `${weekday3[wDay]} ${dayNum}`);

      ctx.fillStyle = (isSelected || isPreview) ? tokens.primarySubtle : tokens.surfaceMuted;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x, trackY, barWidth, chartHeight, 5);
      else ctx.rect(x, trackY, barWidth, chartHeight);
      ctx.fill();

      if (item.totalCount === 0) {
        ctx.strokeStyle = tokens.border;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (progress > 0) {
        const targetTotalH = Math.max(Math.round((item.totalCount / maxTotal) * chartHeight), 6);
        const hTotal = Math.max(Math.round(targetTotalH * progress), progress > 0.05 ? 3 : 0);
        const yBottom = trackY + chartHeight;
        const statusSegs = getActivityStatusSegments(item);

        if (statusSegs) {
          let cursorY = yBottom;
          const totalUnits = statusSegs.reduce((acc, s) => acc + s.count, 0);
          statusSegs.forEach((seg, segIdx) => {
            const isLast = segIdx === statusSegs.length - 1;
            const segH = isLast
              ? Math.max(0, cursorY - (yBottom - hTotal))
              : Math.round((seg.count / totalUnits) * hTotal);
            if (segH <= 0) return;
            const yTop = cursorY - segH;
            const radii = statusSegs.length === 1
              ? [5, 5, 5, 5]
              : (segIdx === 0 ? [0, 0, 5, 5] : (isLast ? [5, 5, 0, 0] : [0, 0, 0, 0]));
            ctx.save();
            if (selectedStatus && selectedStatus !== seg.status) ctx.globalAlpha = 0.28;
            ctx.fillStyle = getStatusStripe(seg.color);
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, yTop, barWidth, segH, radii);
            else ctx.rect(x, yTop, barWidth, segH);
            ctx.fill();
            ctx.restore();
            cursorY = yTop;
          });
        } else {
          const otherH = Math.round((item.otherCount / item.totalCount) * hTotal);
          const compH = hTotal - otherH;

          if (otherH > 0) {
            ctx.save();
            if (selectedStatus === "FINALIZADA") ctx.globalAlpha = 0.28;
            ctx.fillStyle = stripePattern;
            const yOther = yBottom - otherH;
            const otherRadii = compH > 0 ? [0, 0, 5, 5] : [5, 5, 5, 5];
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, yOther, barWidth, otherH, otherRadii);
            else ctx.rect(x, yOther, barWidth, otherH);
            ctx.fill();
            ctx.restore();
          }

          if (compH > 0) {
            ctx.fillStyle = completedStripePattern;
            const yComp = yBottom - hTotal;
            const compRadii = otherH > 0 ? [5, 5, 0, 0] : [5, 5, 5, 5];
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(x, yComp, barWidth, compH, compRadii);
            else ctx.rect(x, yComp, barWidth, compH);
            ctx.fill();
          }
        }
      }

      if (isSelected) {
        ctx.strokeStyle = tokens.primary;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 1.5, trackY - 1.5, barWidth + 3, chartHeight + 3, 6);
        else ctx.strokeRect(x - 1.5, trackY - 1.5, barWidth + 3, chartHeight + 3);
        ctx.stroke();
      } else if (isPreview) {
        ctx.strokeStyle = tokens.primary;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x - 1.5, trackY - 1.5, barWidth + 3, chartHeight + 3, 5.5);
        else ctx.strokeRect(x - 1.5, trackY - 1.5, barWidth + 3, chartHeight + 3);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.font = isSelected ? "700 0.68rem 'Plus Jakarta Sans', system-ui, sans-serif" : "500 0.68rem 'Plus Jakarta Sans', system-ui, sans-serif";
      ctx.fillStyle = isSelected ? tokens.primary : (isToday ? tokens.text : tokens.textMuted);
      ctx.fillText(dayLabel, centerX, trackY + chartHeight + 6);
    });
  }

  function animateActivityBarChart(canvas, items, selectedDate) {
    cancelActivityAnimation();
    const prefersReducedMotion = typeof window.matchMedia === "function"
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (prefersReducedMotion || typeof requestAnimationFrame !== "function") {
      drawActivityBarChart(canvas, items, selectedDate, null);
      return;
    }

    const durationMs = 680;
    const staggerMs = 45;
    const startTime = performance.now();

    const step = (nowTs) => {
      if (!currentActivityItems || get("home-activity-body")?.hidden) {
        activityAnimationFrame = null;
        return;
      }
      const elapsed = nowTs - startTime;
      let allDone = true;
      const progresses = items.map((_, idx) => {
        const localElapsed = Math.max(0, elapsed - idx * staggerMs);
        const raw = Math.min(1, localElapsed / durationMs);
        if (raw < 1) allDone = false;
        return 1 - Math.pow(1 - raw, 3);
      });

      drawActivityBarChart(canvas, items, selectedActivityDate ?? selectedDate, progresses);

      if (!allDone) {
        activityAnimationFrame = requestAnimationFrame(step);
      } else {
        activityAnimationFrame = null;
      }
    };

    activityAnimationFrame = requestAnimationFrame(step);
  }

  function setCounts(data = null) {
    for (const [name, field] of Object.entries(counts)) {
      document.querySelectorAll(`[data-home-count="${name}"]`).forEach(el => { el.textContent = data ? new Intl.NumberFormat(getLocale()).format(data[field]) : "—"; });
    }
  }
  function clear() {
    destroyStatusChart();
    get("home-agenda-list")?.replaceChildren();
    const agendaList = get("home-agenda-list");
    if (agendaList) agendaList.hidden = true;
    const agendaEmpty = get("home-agenda-empty");
    if (agendaEmpty) agendaEmpty.hidden = true;
    const agendaTitle = get("home-agenda-title");
    if (agendaTitle) agendaTitle.textContent = "Agenda del día";
    const agendaError = get("home-agenda-error");
    if (agendaError) agendaError.hidden = true;
    const statusEmpty = get("home-status-chart-empty");
    if (statusEmpty) statusEmpty.hidden = true;
    const statusBody = get("home-status-chart-body");
    if (statusBody) statusBody.hidden = true;
    const statusLoading = get("home-status-chart-loading");
    if (statusLoading) statusLoading.hidden = true;
    const statusTotal = get("home-status-chart-total");
    if (statusTotal) statusTotal.textContent = "—";
    const statusSelection = get("home-status-selection");
    if (statusSelection) statusSelection.hidden = true;
    setCounts();
  }
  function openAgenda() { get("appointments-nav-button")?.click(); }
  const refreshFromHome = () => { if (permitted && !busy) refresh(); };
  get("home-open-agenda")?.addEventListener("click", openAgenda);
  get("home-agenda-retry")?.addEventListener("click", refreshFromHome);
  get("dashboard-nav-button")?.addEventListener("click", refreshFromHome);

  let activityGeneration = 0;
  let activityBusy = false;
  let selectedActivityDate = null;
  let hoveredActivityDate = null;
  let focusedActivityDate = null;

  function ensureActivityTooltip() {
    let tip = get("home-activity-tooltip");
    if (tip) return tip;
    const body = get("home-activity-body");
    if (!body) return null;
    body.classList.add("position-relative");
    tip = document.createElement("div");
    tip.id = "home-activity-tooltip";
    tip.className = "pc-activity-tooltip";
    tip.setAttribute("role", "tooltip");
    tip.hidden = true;
    body.append(tip);
    return tip;
  }

  function hideActivityTooltip() {
    hoveredActivityDate = null;
    focusedActivityDate = null;
    const tip = get("home-activity-tooltip");
    if (tip) {
      tip.hidden = true;
    }
    const barsContainer = get("home-activity-bars");
    if (barsContainer) {
      barsContainer.querySelectorAll(".pc-activity-bar-btn[aria-describedby]").forEach(btn => {
        btn.removeAttribute("aria-describedby");
      });
    }
  }

  function redrawActivityChartIfReady() {
    const canvas = get("home-chart-activity");
    if (canvas && typeof Chart === "undefined" && currentActivityItems && activityAnimationFrame === null && !get("home-activity-body")?.hidden) {
      drawActivityBarChart(canvas, currentActivityItems, selectedActivityDate || getEffectiveDate());
    }
  }

  function getActivityStatusSegments(item) {
    if (!item || item.totalCount <= 0) return null;
    const b = dayBreakdownByDate.get(item.date);
    if (!b || b.totalAgenda !== item.totalCount || b.finished !== item.completedCount) {
      return null;
    }
    const defs = [
      { status: "PROGRAMADA", label: "Programadas", singular: "programada", plural: "programadas", count: b.scheduled, color: "#3B82F6" },
      { status: "CONFIRMADA", label: "Confirmadas", singular: "confirmada", plural: "confirmadas", count: b.confirmed, color: "#10B981" },
      { status: "EN_ESPERA", label: "En espera", singular: "en espera", plural: "en espera", count: b.waiting, color: "#F59E0B" },
      { status: "EN_ATENCION", label: "En atención", singular: "en atención", plural: "en atención", count: b.inAttention, color: "#8B5CF6" },
      { status: "FINALIZADA", label: "Finalizadas", singular: "finalizada", plural: "finalizadas", count: b.finished, color: "#64748B" }
    ];
    const active = defs.filter(d => d.count > 0);
    return active.length > 0 ? active : null;
  }

  function showActivityTooltip(item, index) {
    if (!item || !Array.isArray(currentActivityItems) || currentActivityItems.length === 0) return;
    const tip = ensureActivityTooltip();
    const body = get("home-activity-body");
    if (!tip || !body || body.hidden) return;

    const isToday = index === currentActivityItems.length - 1;
    const formattedDate = formatDateWeekdayLong(item.date);
    const titleText = (isToday ? "Hoy · " : "") + formattedDate.charAt(0).toUpperCase() + formattedDate.slice(1);

    const dateEl = document.createElement("div");
    dateEl.className = "pc-activity-tooltip-date";
    dateEl.textContent = titleText;

    const createRow = (labelText, valueText, swatchClass = null, isTotal = false, customColor = null) => {
      const row = document.createElement("div");
      row.className = isTotal ? "pc-activity-tooltip-row pc-activity-tooltip-total" : "pc-activity-tooltip-row";
      const label = document.createElement("span");
      label.className = "pc-activity-tooltip-label";
      if (swatchClass || customColor) {
        const swatch = document.createElement("span");
        swatch.className = swatchClass ? `pc-activity-tooltip-swatch ${swatchClass}` : "pc-activity-tooltip-swatch";
        if (customColor) {
          swatch.style.background = `repeating-linear-gradient(-45deg, ${customColor}, ${customColor} 2px, rgba(255,255,255,0.42) 2px, rgba(255,255,255,0.42) 3.5px)`;
          swatch.style.border = `1px solid ${customColor}`;
        }
        swatch.setAttribute("aria-hidden", "true");
        label.append(swatch);
      }
      const labelNode = document.createElement("span");
      labelNode.textContent = labelText;
      label.append(labelNode);

      const val = document.createElement("span");
      val.className = "pc-activity-tooltip-value";
      val.textContent = String(valueText);
      row.append(label, val);
      return row;
    };

    const statusSegs = getActivityStatusSegments(item);
    const rows = statusSegs
      ? statusSegs.map(seg => createRow(seg.label, seg.count, null, false, seg.color))
      : [
          createRow("Finalizadas", item.completedCount, "pc-activity-tooltip-swatch--completed"),
          createRow("Otras citas", item.otherCount, "pc-activity-tooltip-swatch--other")
        ];

    tip.replaceChildren(
      dateEl,
      ...rows,
      createRow("Total", item.totalCount, null, true)
    );
    tip.hidden = false;

    const canvas = get("home-chart-activity");
    const bodyWidth = body.clientWidth || 300;
    const bodyHeight = body.clientHeight || 180;
    const tipWidth = tip.offsetWidth || 180;
    const tipHeight = tip.offsetHeight || 92;

    let left = 8;
    let top = 8;

    if (canvas) {
      const canvasRect = canvas.getBoundingClientRect();
      const bodyRect = body.getBoundingClientRect();
      const width = canvasRect.width || canvas.clientWidth || bodyWidth;
      const height = canvasRect.height || canvas.clientHeight || 126;
      const paddingX = 6;
      const availWidth = Math.max(width - paddingX * 2, 1);
      const slotWidth = availWidth / currentActivityItems.length;
      const barWidth = Math.min(Math.max(Math.floor(slotWidth - 10), 18), 32);
      const centerX = paddingX + index * slotWidth + slotWidth / 2;
      const canvasLeftInBody = canvasRect.width && bodyRect.width ? (canvasRect.left - bodyRect.left) : (canvas.offsetLeft || 16);
      const canvasTopInBody = canvasRect.height && bodyRect.height ? (canvasRect.top - bodyRect.top) : (canvas.offsetTop || 16);
      const barLeftInBody = canvasLeftInBody + centerX - barWidth / 2;
      const barRightInBody = canvasLeftInBody + centerX + barWidth / 2;
      const gap = 8;

      const preferLeft = index >= Math.ceil(currentActivityItems.length / 2);
      const rightCandidate = barRightInBody + gap;
      const leftCandidate = barLeftInBody - tipWidth - gap;

      if (preferLeft && leftCandidate >= 8) {
        left = leftCandidate;
      } else if (!preferLeft && rightCandidate + tipWidth <= bodyWidth - 8) {
        left = rightCandidate;
      } else if (leftCandidate >= 8) {
        left = leftCandidate;
      } else if (rightCandidate + tipWidth <= bodyWidth - 8) {
        left = rightCandidate;
      } else {
        left = Math.min(Math.max(8, canvasLeftInBody + centerX - tipWidth / 2), Math.max(8, bodyWidth - tipWidth - 8));
      }

      const maxTotal = Math.max(...currentActivityItems.map(it => it.totalCount), 1);
      const trackY = 8;
      const bottomMargin = 22;
      const chartHeight = Math.max(height - bottomMargin - trackY - 2, 40);
      const barH = item.totalCount > 0 ? Math.max(Math.round((item.totalCount / maxTotal) * chartHeight), 6) : 6;
      const barTopInBody = canvasTopInBody + trackY + chartHeight - barH;
      top = Math.min(Math.max(4, barTopInBody - 8), Math.max(4, bodyHeight - tipHeight - 4));
    }

    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function clearActivity() {
    destroyActivityChart();
    hideActivityTooltip();
    currentActivityItems = null;
    const bars = get("home-activity-bars");
    if (bars) bars.replaceChildren();
    const tableBody = get("home-activity-table-body");
    if (tableBody) tableBody.replaceChildren();
    const selection = get("home-activity-selection");
    if (selection) selection.hidden = true;
    const empty = get("home-activity-empty");
    if (empty) empty.hidden = true;
    const error = get("home-activity-error");
    if (error) error.hidden = true;
    const body = get("home-activity-body");
    if (body) body.hidden = true;
    selectedActivityDate = null;
  }

  function updateActivityScopeUI() {
    const subtitle = get("home-activity-subtitle");
    const scopeNote = get("home-activity-scope-note");
    if (scopeNote) {
      scopeNote.textContent = "";
      scopeNote.hidden = true;
    }
    if (!selectedStatus) {
      if (subtitle) subtitle.textContent = "Finalizadas vs. otras citas";
      return;
    }
    if (selectedStatus === "FINALIZADA") {
      if (subtitle) subtitle.textContent = "Destacando: Finalizadas";
    } else {
      if (subtitle) subtitle.textContent = "Finalizadas vs. otras citas";
    }
  }

  function selectActivityDay(item, { triggerFilter = false } = {}) {
    if (!item) return;
    selectedActivityDate = item.date;
    const barsContainer = get("home-activity-bars");
    if (barsContainer) {
      barsContainer.querySelectorAll(".pc-activity-bar-btn").forEach(btn => {
        const isMatch = btn.dataset.date === item.date;
        btn.classList.toggle("is-selected", isMatch);
        btn.setAttribute("aria-pressed", isMatch ? "true" : "false");
      });
    }
    const selection = get("home-activity-selection");
    const dateEl = get("home-activity-selected-date");
    const countsEl = get("home-activity-selected-counts");

    if (dateEl && countsEl && selection) {
      const isToday = item.date === getTodayDateStr();
      const formattedLong = formatDateWeekdayLong(item.date);
      const capWeekday = formattedLong ? formattedLong.charAt(0).toUpperCase() + formattedLong.slice(1) : formatDateDayMonth(item.date);
      dateEl.textContent = isToday ? `Hoy, ${formatDateDayMonth(item.date)}` : capWeekday;
      const statusSegs = getActivityStatusSegments(item);
      if (statusSegs) {
        const parts = statusSegs.map(seg => `${seg.count} ${seg.count === 1 ? seg.singular : seg.plural}`);
        countsEl.textContent = `${parts.join(" · ")} (${item.totalCount} en total)`;
      } else {
        const complStr = `${item.completedCount} finalizada${item.completedCount === 1 ? "" : "s"}`;
        const otherStr = `${item.otherCount} otra${item.otherCount === 1 ? "" : "s"}`;
        countsEl.textContent = item.totalCount > 0
          ? `${complStr} · ${otherStr} (${item.totalCount} en total)`
          : "Sin citas registradas";
      }
      selection.hidden = false;
    }
    const canvas = get("home-chart-activity");
    if (canvas && typeof Chart === "undefined" && currentActivityItems && activityAnimationFrame === null) {
      drawActivityBarChart(canvas, currentActivityItems, item.date);
    }
    if (triggerFilter) {
      setFilterDate(item.date);
    }
  }

  async function refreshActivity() {
    if (!permitted) return;
    const request = ++activityGeneration;
    activityBusy = true;
    clearActivity();
    const loading = get("home-activity-loading");
    if (loading) loading.hidden = false;
    const card = get("home-activity-card");
    if (card) card.setAttribute("aria-busy", "true");

    try {
      const data = await client.requestJson("/api/v1/appointments/activity");
      if (request !== activityGeneration || !permitted) return;
      if (!data || !Array.isArray(data.items) || data.items.length !== 7 ||
          data.items.some(it => !it || typeof it.date !== "string" || !Number.isSafeInteger(it.completedCount) || !Number.isSafeInteger(it.otherCount) || !Number.isSafeInteger(it.totalCount))) {
        throw new ApiRequestError({
          kind: "INVALID_RESPONSE",
          code: "INVALID_RESPONSE",
          message: "No fue posible interpretar la actividad de la clínica. Intenta nuevamente."
        });
      }

      const grandTotal = data.items.reduce((acc, it) => acc + it.totalCount, 0);
      const empty = get("home-activity-empty");
      const body = get("home-activity-body");

      if (grandTotal === 0) {
        if (empty) empty.hidden = false;
        if (body) body.hidden = true;
        destroyActivityChart();
        return;
      }

      if (empty) empty.hidden = true;
      if (body) body.hidden = false;

      const barsContainer = get("home-activity-bars");
      const tableBody = get("home-activity-table-body");
      if (barsContainer) barsContainer.replaceChildren();
      if (tableBody) tableBody.replaceChildren();

      const maxTotal = Math.max(...data.items.map(it => it.totalCount), 1);

      data.items.forEach((item, index) => {
        if (tableBody) {
          const tr = document.createElement("tr");
          const tdDate = document.createElement("td");
          tdDate.textContent = item.date;
          const tdComp = document.createElement("td");
          tdComp.textContent = String(item.completedCount);
          const tdOth = document.createElement("td");
          tdOth.textContent = String(item.otherCount);
          const tdTot = document.createElement("td");
          tdTot.textContent = String(item.totalCount);
          tr.append(tdDate, tdComp, tdOth, tdTot);
          tableBody.append(tr);
        }

        if (barsContainer) {
          const col = document.createElement("div");
          col.className = "pc-activity-bar-col";
          const isToday = index === 6;
          if (isToday) col.classList.add("is-today");

          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "pc-activity-bar-btn";
          btn.dataset.date = item.date;
          btn.setAttribute("role", "button");
          btn.setAttribute("aria-pressed", "false");

          const parts = item.date.split("-").map(Number);
          const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
          const dayShort = new Intl.DateTimeFormat(getLocale(), {
            timeZone: "America/Lima",
            weekday: "short",
            day: "numeric"
          }).format(d);

          btn.setAttribute("aria-label", `${dayShort}: ${item.completedCount} finalizadas, ${item.otherCount} otras citas, ${item.totalCount} en total`);

          const stack = document.createElement("div");
          stack.className = "pc-activity-bar-stack";

          if (item.totalCount === 0) {
            const zeroBar = document.createElement("div");
            zeroBar.className = "pc-activity-bar-zero";
            stack.append(zeroBar);
          } else {
            const heightPercent = Math.max(Math.round((item.totalCount / maxTotal) * 100), 8);
            stack.style.height = `${heightPercent}%`;

            const otherPercent = (item.otherCount / item.totalCount) * 100;
            const completedPercent = (item.completedCount / item.totalCount) * 100;

            if (item.otherCount > 0) {
              const segOther = document.createElement("div");
              segOther.className = "pc-activity-bar-segment pc-bar-other";
              segOther.style.height = `${otherPercent}%`;
              stack.append(segOther);
            }
            if (item.completedCount > 0) {
              const segComp = document.createElement("div");
              segComp.className = "pc-activity-bar-segment pc-bar-completed";
              segComp.style.height = `${completedPercent}%`;
              stack.append(segComp);
            }
          }

          btn.append(stack);

          const label = document.createElement("span");
          label.className = "pc-activity-bar-label";
          label.textContent = isToday ? "Hoy" : dayShort;
          col.append(btn, label);

          btn.addEventListener("click", () => selectActivityDay(item, { triggerFilter: true }));

          barsContainer.append(col);
        }
      });

      currentActivityItems = data.items;
      const initialItem = data.items.find(it => it.date === getEffectiveDate()) || data.items[6];
      selectActivityDay(initialItem);
      updateActivityScopeUI();

      const activityCanvas = get("home-chart-activity");
      if (typeof Chart !== "undefined") {
        if (activityCanvas) {
          destroyActivityChart();
          const ctx = activityCanvas.getContext("2d");
          const labels = data.items.map((it, idx) => {
            const parts = it.date.split("-").map(Number);
            const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12, 0, 0));
            const dayShort = new Intl.DateTimeFormat(getLocale(), {
              timeZone: "America/Lima",
              weekday: "short",
              day: "numeric"
            }).format(d);
            return idx === 6 ? "Hoy" : dayShort;
          });

          activityChart = new Chart(ctx, {
            type: "bar",
            data: {
              labels,
              datasets: [
                {
                  label: "Finalizadas",
                  data: data.items.map(it => it.completedCount),
                  backgroundColor: "#10b981",
                  borderRadius: 4,
                  maxBarThickness: 24
                },
                {
                  label: "Otras citas",
                  data: data.items.map(it => it.otherCount),
                  backgroundColor: "#3b82f6",
                  borderRadius: 4,
                  maxBarThickness: 24
                }
              ]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              animation: false,
              interaction: {
                mode: "index",
                intersect: false
              },
              plugins: {
                legend: { display: false },
                tooltip: {
                  callbacks: {
                    footer: (items) => {
                      const sum = items.reduce((acc, item) => acc + (item.parsed.y || 0), 0);
                      return `Total: ${sum}`;
                    }
                  }
                }
              },
              scales: {
                x: {
                  stacked: true,
                  grid: { display: false },
                  ticks: { font: { family: "'Plus Jakarta Sans', sans-serif", size: 10, weight: "500" } }
                },
                y: {
                  stacked: true,
                  beginAtZero: true,
                  ticks: { precision: 0, font: { family: "'Plus Jakarta Sans', sans-serif", size: 10 } },
                  grid: { color: "#f1f5f9" }
                }
              },
              onClick: (_evt, elements) => {
                if (elements && elements.length > 0) {
                  const index = elements[0].index;
                  if (data.items[index]) {
                    selectActivityDay(data.items[index], { triggerFilter: true });
                  }
                }
              }
            }
          });
        }
      } else if (activityCanvas) {
        animateActivityBarChart(activityCanvas, data.items, selectedActivityDate);
      }

    } catch (error) {
      if (request !== activityGeneration || !permitted) return;
      destroyActivityChart();
      const suffix = error instanceof ApiRequestError && error.correlationId ? ` Código de seguimiento: ${error.correlationId}` : "";
      const errorText = get("home-activity-error-text");
      if (errorText) {
        errorText.textContent = (error instanceof ApiRequestError ? error.message : "No fue posible consultar la actividad de la clínica.") + suffix;
      }
      const errorEl = get("home-activity-error");
      if (errorEl) errorEl.hidden = false;
    } finally {
      if (request === activityGeneration) {
        activityBusy = false;
        if (loading) loading.hidden = true;
        if (card) card.setAttribute("aria-busy", "false");
      }
    }
  }

  get("home-activity-retry")?.addEventListener("click", () => {
    if (permitted && !activityBusy) refreshActivity();
  });

  function renderActiveFilters() {
    const effectiveDate = getEffectiveDate();
    const isToday = isEffectiveToday();
    const longDate = formatDateDayMonth(effectiveDate);

    const summaryTitle = get("home-summary-title");
    if (summaryTitle) {
      summaryTitle.textContent = isToday ? "Resumen de hoy" : `Resumen del ${longDate}`;
    }
    const totalLabel = get("home-total-metric-label");
    if (totalLabel) {
      totalLabel.textContent = isToday ? "Citas de hoy" : "Citas del día";
    }
    const statusSubtitle = get("home-status-chart-subtitle");
    if (statusSubtitle) {
      statusSubtitle.textContent = isToday ? "Distribución de citas de hoy" : `Distribución del ${longDate}`;
    }

    document.querySelectorAll(".pc-metric-filter-btn[data-home-status-filter]").forEach(btn => {
      const target = btn.dataset.homeStatusFilter || "";
      const isActive = selectedStatus ? target === selectedStatus : target === "";
      btn.classList.toggle("is-active", isActive);
      btn.setAttribute("aria-pressed", isActive ? "true" : "false");
    });

    const bar = get("home-active-filters");
    if (!bar) return;
    bar.replaceChildren();

    if (isToday && !selectedStatus) {
      bar.hidden = true;
      return;
    }

    if (!isToday) {
      const dateChip = document.createElement("button");
      dateChip.type = "button";
      dateChip.className = "pc-filter-chip";
      const shortDate = formatDateShortChip(effectiveDate);
      dateChip.setAttribute("aria-label", `Quitar filtro de fecha (${shortDate})`);
      dateChip.textContent = shortDate;
      const closeX = document.createElement("span");
      closeX.setAttribute("aria-hidden", "true");
      closeX.textContent = "×";
      dateChip.append(closeX);
      dateChip.addEventListener("click", () => setFilterDate(null));
      bar.append(dateChip);
    } else {
      const todayChip = document.createElement("span");
      todayChip.className = "pc-filter-chip is-default";
      todayChip.textContent = "Hoy";
      bar.append(todayChip);
    }

    if (selectedStatus) {
      const statusLabel = statuses[selectedStatus] || selectedStatus;
      const statusChip = document.createElement("button");
      statusChip.type = "button";
      statusChip.className = "pc-filter-chip";
      statusChip.setAttribute("aria-label", `Quitar filtro de estado (${statusLabel})`);
      statusChip.textContent = statusLabel;
      const closeX = document.createElement("span");
      closeX.setAttribute("aria-hidden", "true");
      closeX.textContent = "×";
      statusChip.append(closeX);
      statusChip.addEventListener("click", () => toggleFilterStatus(selectedStatus));
      bar.append(statusChip);
    }

    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "pc-filter-reset-btn";
    resetBtn.textContent = "Restablecer";
    resetBtn.addEventListener("click", () => resetFilters());
    bar.append(resetBtn);

    bar.hidden = false;
  }

  function setFilterDate(dateStr) {
    const todayStr = getTodayDateStr();
    const normalized = !dateStr || dateStr === todayStr ? null : dateStr;
    if (selectedDate === normalized) {
      renderActiveFilters();
      return;
    }
    selectedDate = normalized;
    const effective = getEffectiveDate();
    if (Array.isArray(currentActivityItems)) {
      const match = currentActivityItems.find(it => it.date === effective);
      if (match) {
        selectActivityDay(match, { triggerFilter: false });
      }
    }
    renderActiveFilters();
    if (permitted) {
      refresh();
    }
  }

  function toggleFilterStatus(status) {
    const normalized = !status || selectedStatus === status ? null : status;
    selectedStatus = normalized;
    renderActiveFilters();
    updateActivityScopeUI();
    if (typeof Chart === "undefined") {
      const actCanvas = get("home-chart-activity");
      if (actCanvas && currentActivityItems && !get("home-activity-body")?.hidden) {
        drawActivityBarChart(actCanvas, currentActivityItems, selectedActivityDate || getEffectiveDate());
      }
    }
    if (lastLoadedDayData && lastLoadedDayData.date === getEffectiveDate()) {
      renderDayAgendaAndDonut();
    }
  }

  function resetFilters() {
    const dateChanged = selectedDate !== null;
    selectedDate = null;
    selectedStatus = null;
    const effective = getEffectiveDate();
    if (Array.isArray(currentActivityItems)) {
      const match = currentActivityItems.find(it => it.date === effective);
      if (match) {
        selectActivityDay(match, { triggerFilter: false });
      }
    }
    renderActiveFilters();
    updateActivityScopeUI();
    if (typeof Chart === "undefined") {
      const actCanvas = get("home-chart-activity");
      if (actCanvas && currentActivityItems && !get("home-activity-body")?.hidden) {
        drawActivityBarChart(actCanvas, currentActivityItems, selectedActivityDate || effective);
      }
    }
    if (permitted && (dateChanged || !lastLoadedDayData || lastLoadedDayData.date !== effective)) {
      refresh();
    } else if (lastLoadedDayData) {
      renderDayAgendaAndDonut();
    }
  }

  function renderDayAgendaAndDonut() {
    if (!lastLoadedDayData) return;
    const { date, data, allItems, countsByStatus } = lastLoadedDayData;
    const { scheduled, confirmed, waiting, inAttention, finished, totalAgenda } = countsByStatus;
    const isToday = date === getTodayDateStr();
    const longDate = formatDateDayMonth(date);

    setCounts(data);
    renderActiveFilters();

    const statusEmpty = get("home-status-chart-empty");
    const statusBody = get("home-status-chart-body");
    const statusLoading = get("home-status-chart-loading");
    const statusTotal = get("home-status-chart-total");

    if (statusLoading) statusLoading.hidden = true;
    if (statusTotal) statusTotal.textContent = totalAgenda > 0 ? `${totalAgenda} cita${totalAgenda === 1 ? "" : "s"}` : "0 citas";

    if (statusEmpty) statusEmpty.hidden = true;
    if (statusBody) statusBody.hidden = false;
    lastStatusData = { scheduled, confirmed, waiting, inAttention, finished, totalAgenda };

    if (typeof Chart !== "undefined") {
      if (totalAgenda === 0) {
        const canvas = get("home-chart-status");
        if (canvas) {
          destroyStatusChart();
          lastStatusData = { scheduled: 0, confirmed: 0, waiting: 0, inAttention: 0, finished: 0, totalAgenda: 0 };
          drawStatusDonut(canvas, lastStatusData, 1);
        }
      } else {
        const canvas = get("home-chart-status");
        if (canvas) {
          destroyStatusChart();
          lastStatusData = { scheduled, confirmed, waiting, inAttention, finished, totalAgenda };
          const ctx = canvas.getContext("2d");
          statusChart = new Chart(ctx, {
            type: "doughnut",
            data: {
              labels: ["Programadas", "Confirmadas", "En espera", "En atención", "Finalizadas"],
              datasets: [{
                data: [scheduled, confirmed, waiting, inAttention, finished],
                backgroundColor: [
                  "#3B82F6",
                  "#10B981",
                  "#F59E0B",
                  "#8B5CF6",
                  "#64748B"
                ],
                borderWidth: 2,
                borderColor: "#ffffff",
                hoverOffset: 4
              }]
            },
            options: {
              responsive: true,
              maintainAspectRatio: false,
              animation: false,
              cutout: "68%",
              onClick: (_evt, elements) => {
                if (elements && elements.length > 0) {
                  const statusOrder = ["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION", "FINALIZADA"];
                  const clickedStatus = statusOrder[elements[0].index];
                  if (clickedStatus) toggleFilterStatus(clickedStatus);
                }
              },
              plugins: {
                legend: {
                  position: "bottom",
                  labels: {
                    boxWidth: 8,
                    boxHeight: 8,
                    usePointStyle: true,
                    pointStyle: "circle",
                    padding: 8,
                    font: { family: "'Plus Jakarta Sans', sans-serif", size: 10, weight: "500" }
                  }
                },
                tooltip: {
                  callbacks: {
                    label: (context) => {
                      const val = context.raw || 0;
                      const pct = totalAgenda > 0 ? Math.round((val / totalAgenda) * 100) : 0;
                      return ` ${context.label}: ${val} (${pct}%)`;
                    }
                  }
                }
              }
            }
          });
        }
      }
    } else {
      const canvas = get("home-chart-status");
        if (canvas) {
          const statusKey = `${date}|${scheduled}|${confirmed}|${waiting}|${inAttention}|${finished}|${totalAgenda}`;
          if (totalAgenda === 0) {
            lastAnimatedStatusKey = statusKey;
            drawStatusDonut(canvas, lastStatusData, 1);
          } else if (lastAnimatedStatusKey !== statusKey) {
            lastAnimatedStatusKey = statusKey;
            animateStatusDonut(canvas, lastStatusData);
          } else {
            drawStatusDonut(canvas, lastStatusData, 1);
          }
        }
      }

      const statusSelection = get("home-status-selection");
      const statusSelectedDate = get("home-status-selected-date");
      const statusSelectedSummary = get("home-status-selected-summary");
      if (statusSelection && statusSelectedDate && statusSelectedSummary) {
        const rawWeekday = formatDateWeekdayLong(date);
        const capWeekday = rawWeekday ? rawWeekday.charAt(0).toUpperCase() + rawWeekday.slice(1) : longDate;
        statusSelectedDate.textContent = isToday ? `Hoy, ${longDate}` : capWeekday;

        if (totalAgenda === 0) {
          statusSelectedSummary.textContent = "Sin citas registradas";
        } else if (selectedStatus) {
          const countMap = {
            PROGRAMADA: scheduled,
            CONFIRMADA: confirmed,
            EN_ESPERA: waiting,
            EN_ATENCION: inAttention,
            FINALIZADA: finished
          };
          const selectedCount = countMap[selectedStatus] ?? 0;
          const statusPhraseMap = {
            PROGRAMADA: selectedCount === 1 ? "programada" : "programadas",
            CONFIRMADA: selectedCount === 1 ? "confirmada" : "confirmadas",
            EN_ESPERA: "en espera",
            EN_ATENCION: "en atención",
            FINALIZADA: selectedCount === 1 ? "finalizada" : "finalizadas"
          };
          const statusPhrase = statusPhraseMap[selectedStatus] || (statuses[selectedStatus] || "").toLowerCase();
          const pct = totalAgenda > 0 ? Math.round((selectedCount / totalAgenda) * 100) : 0;
          statusSelectedSummary.textContent = `${selectedCount} de ${totalAgenda} ${totalAgenda === 1 ? "cita" : "citas"} ${statusPhrase} (${pct}%)`.trim();
        } else {
          const parts = [];
          if (scheduled > 0) parts.push(`${scheduled} ${scheduled === 1 ? "programada" : "programadas"}`);
          if (confirmed > 0) parts.push(`${confirmed} ${confirmed === 1 ? "confirmada" : "confirmadas"}`);
          if (waiting > 0) parts.push(`${waiting} en espera`);
          if (inAttention > 0) parts.push(`${inAttention} en atención`);
          if (finished > 0) parts.push(`${finished} ${finished === 1 ? "finalizada" : "finalizadas"}`);
          statusSelectedSummary.textContent = parts.length > 0 ? parts.join(" · ") : "Sin citas registradas";
        }
        statusSelection.hidden = false;
      }

    const list = get("home-agenda-list");
    list?.replaceChildren();
    const defaultAllowed = isToday
      ? new Set(["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION"])
      : new Set(["PROGRAMADA", "CONFIRMADA", "EN_ESPERA", "EN_ATENCION", "FINALIZADA"]);

    const filteredAppointments = allItems
      .filter(item => selectedStatus ? item.status === selectedStatus : defaultAllowed.has(item.status))
      .sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt));
    const displayAppointments = filteredAppointments.slice(0, 4);

    for (const item of displayAppointments) {
      const row = document.createElement("li");
      const avatar = document.createElement("span");
      avatar.className = "pc-home-agenda-avatar";
      avatar.setAttribute("aria-hidden", "true");
      avatar.textContent = item.patientName.trim().slice(0, 1).toUpperCase() || "P";
      applyDemoPatientPortrait(avatar, item.patientId);
      const info = document.createElement("div");
      info.className = "pc-home-agenda-info";
      const name = document.createElement("strong");
      name.textContent = item.patientName;
      const state = document.createElement("span");
      state.textContent = statuses[item.status] || "Consultar estado";
      info.append(name, state);
      const time = document.createElement("time");
      time.className = "pc-home-agenda-time";
      time.dateTime = item.startsAt;
      time.textContent = formatTime(item.startsAt);
      row.append(avatar, info, time);
      list.append(row);
    }

    const hasAppointments = displayAppointments.length > 0;
    if (list) list.hidden = !hasAppointments;

    const agendaEmpty = get("home-agenda-empty");
    const agendaEmptyText = get("home-agenda-empty-text");
    if (agendaEmpty) agendaEmpty.hidden = hasAppointments;
    if (!hasAppointments && agendaEmptyText) {
      if (selectedStatus) {
        const statusLabel = statuses[selectedStatus] || selectedStatus;
        agendaEmptyText.textContent = isToday
          ? `No hay citas con estado «${statusLabel}» para hoy.`
          : `No hay citas con estado «${statusLabel}» el ${longDate}.`;
      } else {
        agendaEmptyText.textContent = isToday
          ? "No hay atenciones pendientes para hoy."
          : `Sin citas registradas para el ${longDate}.`;
      }
    }

    const agendaTitle = get("home-agenda-title");
    if (agendaTitle) {
      if (selectedStatus) {
        const statusLabel = statuses[selectedStatus] || selectedStatus;
        agendaTitle.textContent = isToday
          ? `Citas de hoy · ${statusLabel}`
          : `Citas del ${longDate} · ${statusLabel}`;
      } else if (isToday) {
        agendaTitle.textContent = hasAppointments ? "Próximas citas de hoy" : "Agenda del día";
      } else {
        agendaTitle.textContent = `Citas del ${longDate}`;
      }
    }
  }

  async function refresh() {
    if (!permitted) return;
    const request = ++generation;
    busy = true;
    clear();
    get("home-agenda-loading").hidden = false;
    const statusLoadingEl = get("home-status-chart-loading");
    if (statusLoadingEl) statusLoadingEl.hidden = false;
    panel.setAttribute("aria-busy", "true");
    const date = getEffectiveDate();
    const isToday = isEffectiveToday();
    renderActiveFilters();

    const todayLabel = get("home-today-label");
    if (todayLabel) {
      todayLabel.textContent = formatDateWeekdayLong(date);
    }
    try {
      const validatePage = (pageData) => {
        if (!pageData || !Array.isArray(pageData.content) || Object.values(counts).some(k => !Number.isSafeInteger(pageData[k]) || pageData[k] < 0) || pageData.content.some(item => !item || typeof item.patientName !== "string" || !Number.isFinite(Date.parse(item.startsAt)))) {
          throw new ApiRequestError({ kind: "INVALID_RESPONSE", code: "INVALID_RESPONSE", message: "No fue posible interpretar la agenda. Intenta nuevamente." });
        }
      };

      const data = await client.requestJson(`/api/v1/appointments?date=${encodeURIComponent(date)}&page=0&size=50&direction=asc`);
      if (request !== generation || !permitted) return;
      validatePage(data);

      let allItems = [...data.content];
      if (Number.isSafeInteger(data.totalPages) && data.totalPages > 1) {
        const remainingPages = await Promise.all(
          Array.from({ length: data.totalPages - 1 }, (_, idx) =>
            client.requestJson(`/api/v1/appointments?date=${encodeURIComponent(date)}&page=${idx + 1}&size=50&direction=asc`)
          )
        );
        if (request !== generation || !permitted) return;
        for (const extraPage of remainingPages) {
          validatePage(extraPage);
          allItems = allItems.concat(extraPage.content);
        }
      }

      // Gráfico Doughnut: Estado de agenda
      let scheduled = 0;
      let confirmed = 0;
      let waiting = 0;
      let inAttention = 0;
      let finished = 0;

      for (const it of allItems) {
        if (!it || !it.status) continue;
        if (it.status === "PROGRAMADA") scheduled++;
        else if (it.status === "CONFIRMADA") confirmed++;
        else if (it.status === "EN_ESPERA") waiting++;
        else if (it.status === "EN_ATENCION") inAttention++;
        else if (it.status === "FINALIZADA") finished++;
      }

      if (Number.isSafeInteger(data.scheduledCount) && data.scheduledCount > scheduled) scheduled = data.scheduledCount;
      if (Number.isSafeInteger(data.confirmedCount) && data.confirmedCount > confirmed) confirmed = data.confirmedCount;
      if (Number.isSafeInteger(data.waitingCount) && data.waitingCount > waiting) waiting = data.waitingCount;

      const totalAgenda = scheduled + confirmed + waiting + inAttention + finished;

      const countsByStatus = { scheduled, confirmed, waiting, inAttention, finished, totalAgenda };
      dayBreakdownByDate.set(date, countsByStatus);
      lastLoadedDayData = {
        date,
        data,
        allItems,
        countsByStatus
      };
      renderDayAgendaAndDonut();
      if (Array.isArray(currentActivityItems)) {
        const activeMatch = currentActivityItems.find(it => it.date === (selectedActivityDate || date));
        if (activeMatch && activeMatch.date === date) {
          selectActivityDay(activeMatch, { triggerFilter: false });
        }
        redrawActivityChartIfReady();
      }
    } catch (error) {
      if (request !== generation || !permitted) return;
      lastLoadedDayData = null;
      const statusLoading = get("home-status-chart-loading");
      if (statusLoading) statusLoading.hidden = true;
      const statusEmpty = get("home-status-chart-empty");
      if (statusEmpty) statusEmpty.hidden = false;
      const statusBody = get("home-status-chart-body");
      if (statusBody) statusBody.hidden = true;
      destroyStatusChart();
      const agendaTitle = get("home-agenda-title");
      if (agendaTitle) agendaTitle.textContent = isToday ? "Agenda del día" : `Citas del ${formatDateDayMonth(date)}`;
      const agendaEmpty = get("home-agenda-empty");
      if (agendaEmpty) agendaEmpty.hidden = true;
      const agendaList = get("home-agenda-list");
      if (agendaList) agendaList.hidden = true;
      const suffix = error instanceof ApiRequestError && error.correlationId ? ` Código de seguimiento: ${error.correlationId}` : "";
      get("home-agenda-error-text").textContent = (error instanceof ApiRequestError ? error.message : "No fue posible consultar la agenda de hoy.") + suffix;
      get("home-agenda-error").hidden = false;
    } finally {
      if (request === generation) {
        busy = false;
        get("home-agenda-loading").hidden = true;
        const statusLoading = get("home-status-chart-loading");
        if (statusLoading) statusLoading.hidden = true;
        panel.setAttribute("aria-busy", "false");
      }
    }
  }

  let alertsGeneration = 0;
  let alertsPermitted = false;
  let cachedAlertBranches = [];

  function clearAlerts() {
    const card = get("home-inventory-alerts-card");
    if (card) card.hidden = true;
    const loading = get("home-alerts-loading");
    if (loading) loading.hidden = true;
    const error = get("home-alerts-error");
    if (error) error.hidden = true;
    const empty = get("home-alerts-empty");
    if (empty) empty.hidden = true;
    const body = get("home-alerts-body");
    if (body) body.hidden = true;
    const select = get("home-alerts-branch-select");
    if (select) {
      select.innerHTML = '<option value="">Cargando sedes…</option>';
    }
    const stockBadge = get("home-alert-stock-badge");
    if (stockBadge) stockBadge.textContent = "0";
    const nearExpiryBadge = get("home-alert-near-expiry-badge");
    if (nearExpiryBadge) nearExpiryBadge.textContent = "0";
    const expiredBadge = get("home-alert-expired-badge");
    if (expiredBadge) expiredBadge.textContent = "0";
    const criticalCount = get("home-count-critical");
    if (criticalCount) criticalCount.textContent = "0";
    const lowCount = get("home-count-low");
    if (lowCount) lowCount.textContent = "0";
    const outCount = get("home-count-out");
    if (outCount) outCount.textContent = "0";
    const breakdown = get("home-alert-stock-breakdown");
    if (breakdown) breakdown.textContent = "0 críticos · 0 bajos · 0 agotados";
    cachedAlertBranches = [];
  }

  async function loadAlertsForBranch(branchId) {
    if (!branchId || !alertsPermitted) return;
    const currentGen = ++alertsGeneration;
    const loading = get("home-alerts-loading");
    const error = get("home-alerts-error");
    const empty = get("home-alerts-empty");
    const body = get("home-alerts-body");

    if (loading) loading.hidden = false;
    if (error) error.hidden = true;
    if (empty) empty.hidden = true;
    if (body) body.hidden = true;

    try {
      const data = await client.requestJson(`/api/v1/inventory/branches/${encodeURIComponent(branchId)}/alerts`);
      if (currentGen !== alertsGeneration || !alertsPermitted) return;

      if (loading) loading.hidden = true;

      const totalAlerts = Number(data.totalAlerts ?? 0);
      if (totalAlerts === 0) {
        if (empty) empty.hidden = false;
        if (body) body.hidden = true;
      } else {
        if (empty) empty.hidden = true;
        if (body) body.hidden = false;

        const stockBadge = get("home-alert-stock-badge");
        if (stockBadge) stockBadge.textContent = String(data.totalStockAlerts ?? 0);

        const criticalCount = get("home-count-critical");
        if (criticalCount) criticalCount.textContent = String(data.criticalStockProducts ?? 0);

        const lowCount = get("home-count-low");
        if (lowCount) lowCount.textContent = String(data.lowStockProducts ?? 0);

        const outCount = get("home-count-out");
        if (outCount) outCount.textContent = String(data.outOfStockProducts ?? 0);

        const nearExpiryBadge = get("home-alert-near-expiry-badge");
        if (nearExpiryBadge) nearExpiryBadge.textContent = String(data.nearExpiryBatches ?? 0);

        const expiredBadge = get("home-alert-expired-badge");
        if (expiredBadge) expiredBadge.textContent = String(data.expiredBatches ?? 0);
      }
    } catch (err) {
      if (currentGen !== alertsGeneration || !alertsPermitted) return;
      if (loading) loading.hidden = true;
      if (body) body.hidden = true;
      if (empty) empty.hidden = true;
      if (error) {
        error.hidden = false;
        const errText = get("home-alerts-error-text");
        if (errText) errText.textContent = err.message || "No se pudieron cargar las alertas de inventario.";
      }
    }
  }

  async function loadAlertBranches(preferredBranchId) {
    if (!alertsPermitted) return;
    const currentGen = ++alertsGeneration;
    const select = get("home-alerts-branch-select");
    const card = get("home-inventory-alerts-card");
    const loading = get("home-alerts-loading");
    const error = get("home-alerts-error");

    if (card) card.hidden = false;
    if (loading) loading.hidden = false;
    if (error) error.hidden = true;

    try {
      const branches = await client.requestJson("/api/v1/inventory/branches");
      if (currentGen !== alertsGeneration || !alertsPermitted) return;

      cachedAlertBranches = Array.isArray(branches) ? branches : [];
      if (!select) return;

      select.replaceChildren();
      if (cachedAlertBranches.length === 0) {
        const opt = document.createElement("option");
        opt.value = "";
        opt.textContent = "Sin sedes asignadas";
        select.appendChild(opt);
        if (loading) loading.hidden = true;
        const empty = get("home-alerts-empty");
        if (empty) {
          empty.textContent = "Sin sedes asignadas para consultar alertas.";
          empty.hidden = false;
        }
        return;
      }

      let selectedId = null;
      for (const b of cachedAlertBranches) {
        const opt = document.createElement("option");
        opt.value = b.id;
        opt.textContent = b.name;
        select.appendChild(opt);
        if (preferredBranchId && b.id === preferredBranchId) {
          selectedId = b.id;
        }
      }

      if (!selectedId && cachedAlertBranches.length > 0) {
        selectedId = cachedAlertBranches[0].id;
      }

      select.value = selectedId;
      await loadAlertsForBranch(selectedId);
    } catch (err) {
      if (currentGen !== alertsGeneration || !alertsPermitted) return;
      if (loading) loading.hidden = true;
      if (error) {
        error.hidden = false;
        const errText = get("home-alerts-error-text");
        if (errText) errText.textContent = err.message || "No fue posible consultar las sedes de inventario.";
      }
    }
  }

  function openAlertsTarget(status) {
    const select = get("home-alerts-branch-select");
    const branchId = select ? select.value : "";
    if (onOpenBranchInventory) {
      onOpenBranchInventory(branchId, status);
      return;
    }
    const navBtn = get("products-nav-button");
    if (navBtn) navBtn.click();
    const tabBtn = get("tab-branch-stocks");
    if (tabBtn) tabBtn.click();
    const branchFilter = get("stock-branch-filter");
    const statusFilter = get("stock-status-filter");
    if (branchFilter && branchId) {
      branchFilter.value = branchId;
    }
    if (statusFilter) {
      statusFilter.value = status || "";
    }
    if (branchFilter) {
      branchFilter.dispatchEvent(new Event("change"));
    }
  }

  const onAlertsRetry = () => {
    const select = get("home-alerts-branch-select");
    if (select && select.value) {
      loadAlertsForBranch(select.value);
    } else {
      loadAlertBranches(null);
    }
  };

  const onAlertsBranchChange = () => {
    const select = get("home-alerts-branch-select");
    if (select) loadAlertsForBranch(select.value);
  };

  const onStockAlertClick = () => openAlertsTarget("ALERTA_STOCK");
  const onCriticalSublinkClick = () => openAlertsTarget("CRITICO");
  const onLowSublinkClick = () => openAlertsTarget("BAJO");
  const onOutSublinkClick = () => openAlertsTarget("AGOTADO");
  const onNearExpiryAlertClick = () => openAlertsTarget("PROXIMO_A_VENCER");
  const onExpiredAlertClick = () => openAlertsTarget("VENCIDO");

  get("home-alerts-retry")?.addEventListener("click", onAlertsRetry);
  get("home-alerts-branch-select")?.addEventListener("change", onAlertsBranchChange);
  get("home-alert-link-stock")?.addEventListener("click", onStockAlertClick);
  get("home-alert-sublink-critical")?.addEventListener("click", onCriticalSublinkClick);
  get("home-alert-sublink-low")?.addEventListener("click", onLowSublinkClick);
  get("home-alert-sublink-out")?.addEventListener("click", onOutSublinkClick);
  get("home-alert-link-near-expiry")?.addEventListener("click", onNearExpiryAlertClick);
  get("home-alert-link-expired")?.addEventListener("click", onExpiredAlertClick);

  function sessionEnded() {
    destroyCharts();
    ++generation;
    ++activityGeneration;
    ++alertsGeneration;
    permitted = false;
    busy = false;
    activityBusy = false;
    alertsPermitted = false;
    selectedDate = null;
    selectedStatus = null;
    lastLoadedDayData = null;
    dayBreakdownByDate.clear();
    lastStatusGeometry = null;
    renderActiveFilters();
    updateActivityScopeUI();
    clear();
    clearActivity();
    clearAlerts();
    get("home-agenda-loading").hidden = true;
    panel.setAttribute("aria-busy", "false");
    for (const id of ["home-appointments-panel", "home-daily-summary", "home-agenda-metrics", "home-activity-card", "home-status-chart-card", "home-inventory-alerts-card"]) {
      const el = get(id);
      if (el) el.hidden = true;
    }
    const sidebarClinic = get("home-sidebar-clinic");
    if (sidebarClinic) {
      sidebarClinic.textContent = "PetCare Enterprise";
      sidebarClinic.title = "PetCare Enterprise";
    }
    clearProfile();
  }
  function sessionReady(identity) {
    sessionEnded();
    showWorkspace("summary");
    renderProfile(identity?.profile);
    const clinicName = identity?.profile?.clinicName || get("header-clinic-name")?.textContent || "PetCare Enterprise";
    const sidebarClinic = get("home-sidebar-clinic");
    if (sidebarClinic) {
      sidebarClinic.textContent = clinicName;
      sidebarClinic.title = clinicName;
    }
    permitted = identity?.authorities?.includes("APPOINTMENT_READ") === true;
    for (const id of ["home-appointments-panel", "home-daily-summary", "home-agenda-metrics", "home-activity-card", "home-status-chart-card"]) {
      const el = get(id);
      if (el) el.hidden = !permitted;
    }
    if (permitted) {
      refresh();
      refreshActivity();
    }
    alertsPermitted = identity?.authorities?.includes("INVENTORY_READ") === true;
    const alertsCard = get("home-inventory-alerts-card");
    if (alertsCard) alertsCard.hidden = !alertsPermitted;
    if (alertsPermitted) {
      loadAlertBranches(identity?.profile?.branchId);
    }
  }

  function getInitials(name) {
    if (!name || typeof name !== "string") return "U";
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return "U";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function renderProfile(profile) {
    for (const viewId of []) {
      const view = get(viewId);
      if (!view) continue;
      let card = view.querySelector(".pc-shared-module-profile");
      if (!card) {
        card = document.createElement("section");
        card.className = "pc-shared-profile pc-shared-module-profile";
        card.setAttribute("aria-label", "Perfil de la sesión");
        card.innerHTML = '<div class="pc-agenda-profile-header"><span class="pc-agenda-profile-avatar" data-profile="avatar" aria-hidden="true"></span><div><span class="pc-shared-profile-caption">Mi perfil</span><strong data-profile="name"></strong><span data-profile="email"></span></div></div><div class="pc-agenda-profile-row"><span>Roles</span><strong data-profile="roles"></strong></div><div class="pc-agenda-profile-row"><span>Clínica</span><strong data-profile="clinic"></strong></div><div class="pc-agenda-profile-row"><span>Sede</span><strong data-profile="branch"></strong></div>';
        const rail = ["patient-profile-view", "consultation-evaluation-view"].includes(viewId) ? null : view.querySelector(".pc-context-column");
        if (["roles-view"].includes(viewId)) {
          const context = document.createElement("aside");
          context.className = "pc-directory-context";
          context.setAttribute("aria-label", "Perfil y orientación del módulo");
          const help = document.createElement("section");
          help.className = "pc-directory-help";
          const guidance = {
            "roles-view": ["Roles y permisos", "Consulta los permisos asignados a cada rol desplegando su detalle.", "Configura los permisos según las funciones del equipo.", "La asignación de roles determina las acciones disponibles para cada usuario."]
          }[viewId];
          const title = document.createElement("h3");
          const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
          icon.setAttribute("viewBox", "0 0 24 24");
          icon.setAttribute("fill", "none");
          icon.setAttribute("stroke", "currentColor");
          icon.setAttribute("stroke-width", "1.8");
          icon.setAttribute("stroke-linecap", "round");
          icon.setAttribute("aria-hidden", "true");
          const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
          path.setAttribute("d", "M12 8h.01M12 11v6M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z");
          icon.append(path);
          title.append(icon, document.createTextNode(guidance[0]));
          help.append(title);
          for (const text of guidance.slice(1)) {
            const paragraph = document.createElement("p");
            paragraph.textContent = text;
            help.append(paragraph);
          }
          context.append(card, help);
          view.prepend(context);
        } else if (rail) rail.prepend(card); else view.prepend(card);
      }
      card.hidden = !profile;
      if (!profile) continue;
      const values = { avatar: getInitials(profile.displayName), name: profile.displayName || "Usuario",
        email: profile.email || "", roles: Array.isArray(profile.roles) && profile.roles.length ? profile.roles.join(", ") : "Sin roles asignados",
        clinic: profile.clinicName || "No disponible", branch: profile.branchName || "Sin sede asignada" };
      for (const [key, value] of Object.entries(values)) card.querySelector('[data-profile="' + key + '"]').textContent = value;
    }
    const agendaCard = get("agenda-user-profile");
    if (agendaCard) {
      agendaCard.hidden = !profile;
      if (profile) {
        const values = {
          "agenda-profile-avatar": getInitials(profile.displayName),
          "agenda-profile-name": profile.displayName || "Usuario",
          "agenda-profile-email": profile.email || "",
          "agenda-profile-roles": Array.isArray(profile.roles) && profile.roles.length ? profile.roles.join(", ") : "Sin roles asignados",
          "agenda-profile-clinic": profile.clinicName || "No disponible",
          "agenda-profile-branch": profile.branchName || "Sin sede asignada"
        };
        for (const [id, value] of Object.entries(values)) {
          const field = get(id);
          if (field) field.textContent = value;
        }
      }
    }
    const card = get("home-user-profile-card");
    if (!card) return;
    if (!profile) {
      card.hidden = true;
      return;
    }
    const avatar = get("home-profile-avatar");
    const name = get("home-profile-name");
    const email = get("home-profile-email");
    const rolesContainer = get("home-profile-roles");
    const clinic = get("home-profile-clinic");
    const branch = get("home-profile-branch");
    const details = get("home-profile-details");

    if (avatar) avatar.textContent = getInitials(profile.displayName);
    if (name) name.textContent = profile.displayName || "Usuario";
    if (email) email.textContent = profile.email || "";

    if (rolesContainer) {
      const roles = Array.isArray(profile.roles) ? profile.roles : [];
      rolesContainer.replaceChildren();
      if (!roles.length) rolesContainer.textContent = "Sin roles asignados";
      roles.forEach((role, index) => {
        if (index) rolesContainer.append(document.createTextNode(", "));
        const item = document.createElement("span");
        item.className = "pc-home-profile-role-badge";
        item.textContent = role;
        rolesContainer.append(item);
      });
    }

    if (clinic) clinic.textContent = profile.clinicName || "";
    if (branch) {
      branch.textContent = profile.branchName ? profile.branchName : "Sin sede asignada";
      if (!profile.branchName) {
        branch.classList.add("pc-home-profile-branch-unassigned");
      } else {
        branch.classList.remove("pc-home-profile-branch-unassigned");
      }
    }

    if (details) details.open = true;
    card.hidden = false;

    const topbarName = document.querySelector(".pc-topbar-user-name");
    const topbarInitials = document.querySelector(".pc-topbar-initials");
    const topbarRole = document.querySelector(".pc-topbar-user-role");
    const clinicBadge = document.querySelector(".pc-clinic-display-name");

    if (topbarName) topbarName.textContent = profile.displayName || "Usuario";
    if (topbarInitials) topbarInitials.textContent = getInitials(profile.displayName);
    if (topbarRole) topbarRole.textContent = Array.isArray(profile.roles) && profile.roles.length ? profile.roles[0] : (profile.branchName || "Clínica veterinaria");
    if (clinicBadge) clinicBadge.textContent = profile.clinicName || "PetCare Enterprise";
    const accountAvatarInitials = get("account-avatar-initials");
    if (accountAvatarInitials) accountAvatarInitials.textContent = getInitials(profile.displayName);

    const accountFields = {
      name: profile.displayName,
      email: profile.email,
      clinic: profile.clinicName,
      branch: profile.branchName
    };
    for (const [key, value] of Object.entries(accountFields)) {
      const field = get("account-" + key);
      if (field) field.textContent = value || "—";
    }

    const accountRolesEl = get("account-roles");
    if (accountRolesEl) {
      const roleList = Array.isArray(profile.roles) ? profile.roles.filter(Boolean) : [];
      if (roleList.length > 0) {
        accountRolesEl.replaceChildren(...roleList.map((roleLabel) => {
          const pill = document.createElement("span");
          pill.className = "pc-account-role-tag";
          pill.textContent = roleLabel;
          return pill;
        }));
      } else {
        const emptyRole = document.createElement("span");
        emptyRole.className = "text-secondary";
        emptyRole.textContent = "—";
        accountRolesEl.replaceChildren(emptyRole);
      }
    }

    const accountViewEl = get("account-view");
    const coverPreset = profile.coverPreset || "azul-petcare";
    const hasAvatar = Boolean(profile.hasAvatar);
    const hasCustomCover = Boolean(profile.hasCustomCover);
    if (accountViewEl) {
      accountViewEl.dataset.firstName = profile.firstName || "";
      accountViewEl.dataset.lastName = profile.lastName || "";
      accountViewEl.dataset.coverPreset = coverPreset;
      accountViewEl.dataset.cover = coverPreset;
      accountViewEl.dataset.hasAvatar = String(hasAvatar);
      accountViewEl.dataset.hasCustomCover = String(hasCustomCover);
    }
    const coverBanner = get("account-cover-banner");
    if (coverBanner) coverBanner.dataset.cover = coverPreset;
    const coverResetBtn = get("account-cover-reset-btn");
    if (coverResetBtn) coverResetBtn.hidden = !hasCustomCover && coverPreset === "azul-petcare";
    syncAccountMedia(hasAvatar, hasCustomCover);
    const viewAvatar = get("account-view-avatar");
    const viewName = get("account-view-name");
    const viewEmail = get("account-view-email");
    const viewClinic = get("account-view-clinic");
    const viewBranch = get("account-view-branch");
    const heroBranch = get("account-hero-branch");
    const viewRoles = get("account-view-roles");

    if (viewAvatar) viewAvatar.textContent = getInitials(profile.displayName);
    if (viewName) viewName.textContent = profile.displayName || "Usuario";
    if (viewEmail) viewEmail.textContent = profile.email || "—";
    if (viewClinic) viewClinic.textContent = profile.clinicName || "—";
    if (viewBranch) {
      viewBranch.textContent = profile.branchName ? profile.branchName : "Sin sede asignada";
    }
    if (heroBranch) {
      heroBranch.textContent = profile.branchName ? profile.branchName : "Sin sede asignada";
    }
    if (viewRoles) {
      const roleList = Array.isArray(profile.roles) ? profile.roles.filter(Boolean) : [];
      if (roleList.length > 0) {
        viewRoles.replaceChildren(...roleList.map((roleLabel) => {
          const pill = document.createElement("span");
          pill.className = "pc-account-role-tag";
          pill.textContent = roleLabel;
          return pill;
        }));
      } else {
        const emptyRole = document.createElement("span");
        emptyRole.className = "text-secondary small";
        emptyRole.textContent = "Sin roles asignados";
        viewRoles.replaceChildren(emptyRole);
      }
    }
  }

  const accountToggle = get("account-toggle");
  const accountPanel = get("account-panel");

  function setAccountOpen(open) {
    if (!accountToggle || !accountPanel) return;
    accountPanel.hidden = !open;
    accountToggle.setAttribute("aria-expanded", String(open));
  }

  accountToggle?.addEventListener("click", () => setAccountOpen(accountPanel.hidden));
  document.addEventListener("click", (event) => {
    if (accountPanel && !accountPanel.hidden && !accountToggle.parentElement.contains(event.target)) {
      setAccountOpen(false);
    }
  });
  accountToggle?.parentElement.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !accountPanel.hidden) {
      setAccountOpen(false);
      accountToggle.focus({ preventScroll: true });
    }
  });
  get("account-logout")?.addEventListener("click", () => {
    setAccountOpen(false);
    get("logout-button")?.click();
  });

  function clearProfile() {
    setAccountOpen(false);
    const accountAvatarInitials = get("account-avatar-initials");
    if (accountAvatarInitials) accountAvatarInitials.textContent = "PC";
    const accountRolesEl = get("account-roles");
    if (accountRolesEl) accountRolesEl.replaceChildren();
    accountPanel?.querySelectorAll("#account-name, #account-email, #account-clinic, #account-branch").forEach((field) => {
      field.textContent = "";
    });
    const viewAvatar = get("account-view-avatar");
    if (viewAvatar) viewAvatar.textContent = "PC";
    const accountViewEl = get("account-view");
    if (accountViewEl) {
      delete accountViewEl.dataset.firstName;
      delete accountViewEl.dataset.lastName;
      delete accountViewEl.dataset.coverPreset;
      delete accountViewEl.dataset.cover;
      delete accountViewEl.dataset.hasAvatar;
      delete accountViewEl.dataset.hasCustomCover;
    }
    mediaGeneration++;
    revokeMediaUrls();
    applyAvatarImages(null);
    applyCustomCoverImage(null);
    const coverBanner = get("account-cover-banner");
    if (coverBanner) coverBanner.dataset.cover = "azul-petcare";
    const viewRoles = get("account-view-roles");
    if (viewRoles) viewRoles.replaceChildren();
    document.querySelectorAll("#account-view-name, #account-view-email, #account-view-clinic, #account-view-branch, #account-hero-branch").forEach((field) => {
      field.textContent = "";
    });
    document.querySelectorAll(".pc-shared-module-profile").forEach((card) => {
      card.hidden = true;
      card.querySelectorAll("[data-profile]").forEach((field) => { field.textContent = ""; });
    });
    const agendaCard = get("agenda-user-profile");
    if (agendaCard) {
      agendaCard.hidden = true;
      for (const id of ["agenda-profile-avatar", "agenda-profile-name", "agenda-profile-email", "agenda-profile-roles", "agenda-profile-clinic", "agenda-profile-branch"]) {
        const field = get(id);
        if (field) field.textContent = "";
      }
    }
    const card = get("home-user-profile-card");
    if (!card) return;
    card.hidden = true;
    const avatar = get("home-profile-avatar");
    const name = get("home-profile-name");
    const email = get("home-profile-email");
    const rolesContainer = get("home-profile-roles");
    const clinic = get("home-profile-clinic");
    const branch = get("home-profile-branch");

    if (avatar) avatar.textContent = "";
    if (name) name.textContent = "";
    if (email) email.textContent = "";
    if (rolesContainer) rolesContainer.replaceChildren();
    if (clinic) clinic.textContent = "";
    if (branch) {
      branch.textContent = "";
      branch.classList.remove("pc-home-profile-branch-unassigned");
    }

    const topbarName = document.querySelector(".pc-topbar-user-name");
    const topbarInitials = document.querySelector(".pc-topbar-initials");
    const topbarRole = document.querySelector(".pc-topbar-user-role");
    const clinicBadge = document.querySelector(".pc-clinic-display-name");

    if (topbarName) topbarName.textContent = "Usuario";
    if (topbarInitials) topbarInitials.textContent = "PC";
    if (topbarRole) topbarRole.textContent = "Clínica veterinaria";
    if (clinicBadge) clinicBadge.textContent = "PetCare Enterprise";
  }
  function destroy() {
    destroyCharts();
    sessionEnded();
    get("home-open-agenda")?.removeEventListener("click", openAgenda);
    get("home-agenda-retry")?.removeEventListener("click", refreshFromHome);
    get("dashboard-nav-button")?.removeEventListener("click", refreshFromHome);
    get("home-activity-retry")?.removeEventListener("click", refreshActivity);
    get("home-alerts-retry")?.removeEventListener("click", onAlertsRetry);
    get("home-alerts-branch-select")?.removeEventListener("change", onAlertsBranchChange);
    get("home-alert-link-stock")?.removeEventListener("click", onStockAlertClick);
    get("home-alert-sublink-critical")?.removeEventListener("click", onCriticalSublinkClick);
    get("home-alert-sublink-low")?.removeEventListener("click", onLowSublinkClick);
    get("home-alert-sublink-out")?.removeEventListener("click", onOutSublinkClick);
    get("home-alert-link-near-expiry")?.removeEventListener("click", onNearExpiryAlertClick);
    get("home-alert-link-expired")?.removeEventListener("click", onExpiredAlertClick);
    window.removeEventListener("resize", onWindowResize);
    activityChartResizeObserver?.disconnect();
    get("home-chart-activity")?.removeEventListener("click", onActivityCanvasClick);
    get("home-chart-activity")?.removeEventListener("mousemove", onActivityCanvasMouseMove);
    get("home-chart-activity")?.removeEventListener("mouseleave", onActivityCanvasMouseLeave);
    get("home-chart-activity")?.removeEventListener("touchstart", onActivityCanvasTouchStart);
    get("home-activity-bars")?.removeEventListener("focusin", onActivityBarsFocusIn);
    get("home-activity-bars")?.removeEventListener("focusout", onActivityBarsFocusOut);
    get("home-activity-bars")?.removeEventListener("keydown", onActivityBarsKeyDown);
    document.removeEventListener("pointerdown", onDocumentPointerDown);
    get("home-chart-status")?.removeEventListener("click", onStatusCanvasClick);
    document.querySelectorAll(".pc-metric-filter-btn[data-home-status-filter]").forEach(btn => {
      btn.removeEventListener("click", onMetricFilterClick);
    });
  }

  function onMetricFilterClick(evt) {
    const targetStatus = evt.currentTarget?.dataset?.homeStatusFilter || "";
    if (!targetStatus) {
      if (selectedStatus !== null) {
        toggleFilterStatus(selectedStatus);
      }
      return;
    }
    toggleFilterStatus(targetStatus);
  }

  function onStatusCanvasClick(evt) {
    if (!lastStatusGeometry || !Array.isArray(lastStatusGeometry.slices)) return;
    const canvas = get("home-chart-status");
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = evt.clientX - rect.left;
    const y = evt.clientY - rect.top;
    const dx = x - lastStatusGeometry.cx;
    const dy = y - lastStatusGeometry.cy;
    const dist = Math.hypot(dx, dy);
    if (dist < lastStatusGeometry.r - 4 || dist > lastStatusGeometry.R + 8) return;

    let angle = Math.atan2(dy, dx);
    if (angle < -0.5 * Math.PI) angle += Math.PI * 2;
    const hit = lastStatusGeometry.slices.find(s => angle >= s.startAngle && angle <= s.endAngle);
    if (hit) {
      toggleFilterStatus(hit.status);
    }
  }

  function onWindowResize() {
    if (typeof Chart === "undefined") {
      const statusCanvas = get("home-chart-status");
      if (statusCanvas && lastStatusData && !get("home-status-chart-body")?.hidden) {
        drawStatusDonut(statusCanvas, lastStatusData);
      }
      const actCanvas = get("home-chart-activity");
      if (actCanvas && currentActivityItems && !get("home-activity-body")?.hidden) {
        drawActivityBarChart(actCanvas, currentActivityItems, selectedActivityDate);
      }
    }
  }

  function findActivityBarHit(clientX) {
    if (!currentActivityItems || currentActivityItems.length === 0) return null;
    const canvas = get("home-chart-activity");
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width || canvas.clientWidth;
    if (!width) return null;
    const x = clientX - rect.left;
    const paddingX = 6;
    const slotWidth = (width - paddingX * 2) / currentActivityItems.length;
    if (slotWidth <= 0) return null;

    for (let idx = 0; idx < currentActivityItems.length; idx++) {
      const minX = paddingX + idx * slotWidth;
      const maxX = minX + slotWidth;
      if (x >= minX && x <= maxX) {
        return { item: currentActivityItems[idx], index: idx };
      }
    }
    return null;
  }

  function onActivityCanvasClick(evt) {
    const hit = findActivityBarHit(evt.clientX);
    if (!hit) return;
    hoveredActivityDate = hit.item.date;
    selectActivityDay(hit.item, { triggerFilter: true });
    showActivityTooltip(hit.item, hit.index);
  }

  function onActivityCanvasMouseMove(evt) {
    const hit = findActivityBarHit(evt.clientX);
    if (!hit) {
      if (hoveredActivityDate !== null) {
        hoveredActivityDate = null;
        if (!focusedActivityDate) hideActivityTooltip();
        redrawActivityChartIfReady();
      }
      return;
    }
    if (hoveredActivityDate !== hit.item.date || get("home-activity-tooltip")?.hidden) {
      hoveredActivityDate = hit.item.date;
      redrawActivityChartIfReady();
      showActivityTooltip(hit.item, hit.index);
    }
  }

  function onActivityCanvasMouseLeave() {
    if (hoveredActivityDate === null) return;
    hoveredActivityDate = null;
    if (!focusedActivityDate) {
      hideActivityTooltip();
    } else if (currentActivityItems) {
      const idx = currentActivityItems.findIndex(it => it.date === focusedActivityDate);
      if (idx >= 0) showActivityTooltip(currentActivityItems[idx], idx);
    }
    redrawActivityChartIfReady();
  }

  function onActivityCanvasTouchStart(evt) {
    const touch = evt.touches?.[0];
    if (!touch) return;
    const hit = findActivityBarHit(touch.clientX);
    if (!hit) return;
    hoveredActivityDate = hit.item.date;
    redrawActivityChartIfReady();
    showActivityTooltip(hit.item, hit.index);
  }

  function onActivityBarsFocusIn(evt) {
    const btn = evt.target?.closest?.(".pc-activity-bar-btn");
    if (!btn || !currentActivityItems) return;
    const idx = currentActivityItems.findIndex(it => it.date === btn.dataset.date);
    if (idx < 0) return;
    focusedActivityDate = currentActivityItems[idx].date;
    btn.setAttribute("aria-describedby", "home-activity-tooltip");
    redrawActivityChartIfReady();
    showActivityTooltip(currentActivityItems[idx], idx);
  }

  function onActivityBarsFocusOut(evt) {
    const btn = evt.target?.closest?.(".pc-activity-bar-btn");
    if (btn) btn.removeAttribute("aria-describedby");
    const barsContainer = get("home-activity-bars");
    if (evt.relatedTarget && barsContainer?.contains(evt.relatedTarget)) {
      return;
    }
    focusedActivityDate = null;
    if (!hoveredActivityDate) {
      hideActivityTooltip();
    }
    redrawActivityChartIfReady();
  }

  function onActivityBarsKeyDown(evt) {
    if (evt.key === "Escape") {
      hideActivityTooltip();
      redrawActivityChartIfReady();
    }
  }

  function onDocumentPointerDown(evt) {
    const card = get("home-activity-card");
    if (card && !card.contains(evt.target)) {
      hideActivityTooltip();
      redrawActivityChartIfReady();
    }
  }

  const activityChartResizeObserver = typeof ResizeObserver === "function"
    ? new ResizeObserver(() => redrawActivityChartIfReady())
    : null;
  const activityChartContainer = get("home-chart-activity")?.parentElement;
  if (activityChartContainer) {
    activityChartResizeObserver?.observe(activityChartContainer);
  }

  window.addEventListener("resize", onWindowResize);
  get("home-chart-activity")?.addEventListener("click", onActivityCanvasClick);
  get("home-chart-activity")?.addEventListener("mousemove", onActivityCanvasMouseMove);
  get("home-chart-activity")?.addEventListener("mouseleave", onActivityCanvasMouseLeave);
  get("home-chart-activity")?.addEventListener("touchstart", onActivityCanvasTouchStart, { passive: true });
  get("home-activity-bars")?.addEventListener("focusin", onActivityBarsFocusIn);
  get("home-activity-bars")?.addEventListener("focusout", onActivityBarsFocusOut);
  get("home-activity-bars")?.addEventListener("keydown", onActivityBarsKeyDown);
  document.addEventListener("pointerdown", onDocumentPointerDown);
  get("home-chart-status")?.addEventListener("click", onStatusCanvasClick);
  document.querySelectorAll(".pc-metric-filter-btn[data-home-status-filter]").forEach(btn => {
    btn.addEventListener("click", onMetricFilterClick);
  });
  function showWorkspace(page = "summary") {
    const home = get("dashboard-home");
    if (!home) return;
    home.dataset.homePage = page;
    get("editorial-body")?.scrollTo({ top: 0, behavior: "auto" });
  }
  return {
    sessionReady,
    sessionEnded,
    refresh,
    refreshActivity,
    destroy,
    showWorkspace
  };
}
