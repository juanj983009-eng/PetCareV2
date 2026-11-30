package com.petcare.enterprise.notifications.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.InvalidNotificationQueryException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.NotificationBranchForbiddenException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.NotificationNotFoundException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationExceptions.OwnerNotificationsNotAcceptedException;
import com.petcare.enterprise.notifications.application.PreventiveNotificationRepository.ActiveControlSource;
import com.petcare.enterprise.notifications.application.PreventiveNotificationRepository.ExistingReminderRow;
import com.petcare.enterprise.notifications.application.PreventiveNotificationRepository.OwnerConsentInfo;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.InternalReminderStatus;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.PreventiveControlStatus;
import com.petcare.enterprise.tenancy.application.TenantContext;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PreventiveNotificationService implements PreventiveNotificationUseCase {

    private static final int UPCOMING_WINDOW_DAYS = 14;
    private static final int MAX_PAGE_SIZE = 50;
    private static final ZoneId DEFAULT_ZONE = ZoneId.of("America/Lima");

    private final TenantContext tenantContext;
    private final AuditMetadataProvider auditMetadata;
    private final AuditLogWriter auditLogWriter;
    private final PreventiveNotificationRepository repository;
    private final Clock clock;

    public PreventiveNotificationService(
            TenantContext tenantContext,
            AuditMetadataProvider auditMetadata,
            AuditLogWriter auditLogWriter,
            PreventiveNotificationRepository repository,
            Clock clock) {
        this.tenantContext = Objects.requireNonNull(tenantContext, "tenantContext is required");
        this.auditMetadata = Objects.requireNonNull(auditMetadata, "auditMetadata is required");
        this.auditLogWriter = Objects.requireNonNull(auditLogWriter, "auditLogWriter is required");
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.clock = Objects.requireNonNull(clock, "clock is required");
    }

    @Override
    @Transactional(readOnly = true)
    public PatientPreventiveSummary getPatientPreventiveSummary(UUID patientId) {
        UUID tenantId = tenantContext.requireTenant().tenantId();
        UUID actorUserId = auditMetadata.requireTenantMetadata().actorUserId();
        if (!repository.patientExistsInTenant(tenantId, patientId)) {
            throw new NotificationNotFoundException("El paciente solicitado no está disponible.");
        }
        boolean isAdmin = repository.isAdministrator(tenantId, actorUserId);
        List<ActiveControlSource> sources = repository.findActiveSourcesForPatient(tenantId, patientId, actorUserId, isAdmin);

        List<PreventiveControlItem> items = sources.stream()
                .map(src -> {
                    LocalDate branchToday = LocalDate.now(clock.withZone(safeZone(src.branchTimeZone())));
                    PreventiveControlStatus status = PreventiveNotificationDomain.classifyDate(
                            src.dueDate(), branchToday, UPCOMING_WINDOW_DAYS);
                    boolean linked = src.linkedAppointmentId() != null
                            && ("PROGRAMADA".equals(src.linkedAppointmentStatus()) || "CONFIRMADA".equals(src.linkedAppointmentStatus()));
                    return new PreventiveControlItem(
                            src.sourceType(),
                            src.sourceId(),
                            src.branchId(),
                            src.branchName(),
                            src.branchTimeZone(),
                            src.dueDate(),
                            status,
                            linked,
                            linked ? src.linkedAppointmentId() : null,
                            linked ? src.linkedAppointmentStatus() : null,
                            src.label());
                })
                .sorted(Comparator.comparing(PreventiveControlItem::dueDate))
                .toList();

        long upcoming = items.stream().filter(i -> i.status() == PreventiveControlStatus.PROXIMO).count();
        long overdue = items.stream().filter(i -> i.status() == PreventiveControlStatus.VENCIDO).count();
        long linkedCount = items.stream().filter(PreventiveControlItem::linkedToAppointment).count();
        return new PatientPreventiveSummary(patientId, upcoming, overdue, linkedCount, items);
    }

    @Override
    @Transactional(readOnly = true)
    public InternalReminderPage listInternalReminders(UUID branchId, String status, int page, int size) {
        UUID tenantId = tenantContext.requireTenant().tenantId();
        UUID actorUserId = auditMetadata.requireTenantMetadata().actorUserId();
        boolean isAdmin = repository.isAdministrator(tenantId, actorUserId);
        if (branchId != null && !isAdmin && !repository.userHasBranchAccess(tenantId, actorUserId, branchId)) {
            throw new NotificationBranchForbiddenException();
        }
        String normalizedStatus = null;
        if (status != null && !status.isBlank()) {
            try {
                normalizedStatus = InternalReminderStatus.valueOf(status.trim().toUpperCase(Locale.ROOT)).name();
            } catch (IllegalArgumentException ex) {
                throw new InvalidNotificationQueryException("El estado de recordatorio indicado no es válido.");
            }
        }
        int safePage = Math.max(0, page);
        int safeSize = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
        return repository.findReminders(tenantId, branchId, normalizedStatus, actorUserId, isAdmin, safePage, safeSize);
    }

    @Override
    @Transactional
    public SyncRemindersResult syncInternalReminders(UUID branchId) {
        AuditMetadata meta = auditMetadata.requireTenantMetadata();
        UUID tenantId = meta.tenantId();
        UUID actorUserId = meta.actorUserId();
        boolean isAdmin = repository.isAdministrator(tenantId, actorUserId);
        if (branchId != null && !isAdmin && !repository.userHasBranchAccess(tenantId, actorUserId, branchId)) {
            throw new NotificationBranchForbiddenException();
        }
        SyncRemindersResult result = reconcileScope(tenantId, branchId, actorUserId, isAdmin);
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                meta.actorUserId(),
                branchId != null ? branchId : meta.branchId(),
                "INTERNAL_REMINDER",
                tenantId,
                "INTERNAL_REMINDER_SYNC",
                clock.instant(),
                null,
                meta.correlationId(),
                null,
                Map.of("trigger", "MANUAL", "created", result.createdCount(), "invalidated", result.invalidatedCount(), "overdueUpdated", result.overdueUpdatedCount())));
        return result;
    }

    @Override
    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public SyncRemindersResult syncTenantFromScheduler(UUID tenantId) {
        Objects.requireNonNull(tenantId, "tenantId is required");
        SyncRemindersResult result = reconcileScope(tenantId, null, null, true);
        if (result.createdCount() > 0 || result.invalidatedCount() > 0 || result.overdueUpdatedCount() > 0) {
            auditLogWriter.append(new AuditRecord(
                    UUID.randomUUID(),
                    tenantId,
                    null,
                    null,
                    "INTERNAL_REMINDER",
                    tenantId,
                    "INTERNAL_REMINDER_SYNC",
                    clock.instant(),
                    null,
                    UUID.randomUUID(),
                    null,
                    Map.of("trigger", "SCHEDULER", "created", result.createdCount(), "invalidated", result.invalidatedCount(), "overdueUpdated", result.overdueUpdatedCount())));
        }
        return result;
    }

    private SyncRemindersResult reconcileScope(UUID tenantId, UUID branchId, UUID actorUserId, boolean isAdmin) {
        repository.acquireTenantSyncLock(tenantId);

        List<ActiveControlSource> activeSources = repository.findActiveSourcesForScope(tenantId, branchId, actorUserId, isAdmin);
        Map<String, ActiveControlSource> activeBySource = new HashMap<>();
        for (ActiveControlSource src : activeSources) {
            activeBySource.put(src.sourceType().name() + ":" + src.sourceId(), src);
        }

        List<ExistingReminderRow> existing = repository.findNonClosedRemindersForScope(tenantId, branchId, actorUserId, isAdmin);
        int invalidatedCount = 0;
        int overdueUpdatedCount = 0;

        Map<UUID, LocalDate> branchTodayCache = new HashMap<>();
        for (ActiveControlSource src : activeSources) {
            branchTodayCache.computeIfAbsent(src.branchId(), id -> LocalDate.now(clock.withZone(safeZone(src.branchTimeZone()))));
        }

        for (ExistingReminderRow row : existing) {
            ActiveControlSource match = activeBySource.get(row.sourceType().name() + ":" + row.sourceId());
            if (match == null) {
                invalidatedCount += repository.invalidateReminder(tenantId, row.id(), "ORIGEN_CERRADO_O_ANULADO");
            } else if (!match.dueDate().equals(row.dueDate())) {
                invalidatedCount += repository.invalidateReminder(tenantId, row.id(), "FECHA_REPROGRAMADA");
            } else if ("PENDIENTE".equals(row.status())) {
                LocalDate today = branchTodayCache.getOrDefault(row.branchId(), LocalDate.now(clock.withZone(DEFAULT_ZONE)));
                if (row.dueDate().isBefore(today)) {
                    overdueUpdatedCount += repository.markReminderOverdue(tenantId, row.id());
                }
            }
        }

        int createdCount = 0;
        for (ActiveControlSource src : activeSources) {
            LocalDate today = branchTodayCache.get(src.branchId());
            PreventiveControlStatus classified = PreventiveNotificationDomain.classifyDate(
                    src.dueDate(), today, UPCOMING_WINDOW_DAYS);
            if (classified == PreventiveControlStatus.PROGRAMADO) {
                continue;
            }
            String initialStatus = classified == PreventiveControlStatus.VENCIDO ? "VENCIDO" : "PENDIENTE";
            String safeTitle = PreventiveNotificationDomain.safeOperationalTitle(src.sourceType(), src.patientName());
            UUID linkedAppt = (src.linkedAppointmentId() != null
                    && ("PROGRAMADA".equals(src.linkedAppointmentStatus()) || "CONFIRMADA".equals(src.linkedAppointmentStatus())))
                    ? src.linkedAppointmentId()
                    : null;
            boolean inserted = repository.insertReminderIdempotent(
                    tenantId,
                    UUID.randomUUID(),
                    src.branchId(),
                    src.patientId(),
                    src.sourceType(),
                    src.sourceId(),
                    src.dueDate(),
                    initialStatus,
                    linkedAppt,
                    safeTitle,
                    src.ownerNotificationsAccepted());
            if (inserted) {
                createdCount++;
            }
        }

        return new SyncRemindersResult(createdCount, invalidatedCount, overdueUpdatedCount);
    }

    @Override
    @Transactional
    public InternalReminderItem acknowledgeReminder(UUID reminderId) {
        AuditMetadata meta = auditMetadata.requireTenantMetadata();
        UUID tenantId = meta.tenantId();
        UUID actorUserId = meta.actorUserId();
        InternalReminderItem item = repository.findReminderById(tenantId, reminderId)
                .orElseThrow(() -> new NotificationNotFoundException("El aviso interno solicitado no está disponible."));
        boolean isAdmin = repository.isAdministrator(tenantId, actorUserId);
        if (!isAdmin && !repository.userHasBranchAccess(tenantId, actorUserId, item.branchId())) {
            throw new NotificationBranchForbiddenException();
        }
        repository.acknowledgeReminder(tenantId, reminderId, actorUserId);
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                meta.actorUserId(),
                item.branchId(),
                "INTERNAL_REMINDER",
                reminderId,
                "INTERNAL_REMINDER_ACKNOWLEDGED",
                clock.instant(),
                null,
                meta.correlationId(),
                null,
                Map.of("sourceType", item.sourceType().name())));
        return repository.findReminderById(tenantId, reminderId)
                .orElseThrow(() -> new NotificationNotFoundException("El aviso interno solicitado no está disponible."));
    }

    @Override
    @Transactional
    public OwnerDraftResult prepareOwnerDraft(UUID reminderId) {
        AuditMetadata meta = auditMetadata.requireTenantMetadata();
        UUID tenantId = meta.tenantId();
        UUID actorUserId = meta.actorUserId();
        InternalReminderItem item = repository.findReminderById(tenantId, reminderId)
                .orElseThrow(() -> new NotificationNotFoundException("El aviso interno solicitado no está disponible."));
        boolean isAdmin = repository.isAdministrator(tenantId, actorUserId);
        if (!isAdmin && !repository.userHasBranchAccess(tenantId, actorUserId, item.branchId())) {
            throw new NotificationBranchForbiddenException();
        }
        OwnerConsentInfo consent = repository.findOwnerConsentForReminder(tenantId, reminderId)
                .orElseThrow(() -> new NotificationNotFoundException("El propietario asociado al aviso no está disponible."));
        if (!consent.notificationsAccepted()) {
            throw new OwnerNotificationsNotAcceptedException();
        }
        String preview = "Recordatorio preventivo para " + consent.patientName() + " programado para " + item.dueDate() + ".";
        OwnerDraftResult result = repository.insertOrGetOwnerDraft(
                tenantId,
                UUID.randomUUID(),
                reminderId,
                consent.patientId(),
                consent.ownerId(),
                preview,
                actorUserId);
        auditLogWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                meta.actorUserId(),
                item.branchId(),
                "OWNER_NOTIFICATION_DRAFT",
                result.draftId(),
                "OWNER_NOTIFICATION_DRAFT_PREPARED",
                clock.instant(),
                null,
                meta.correlationId(),
                null,
                Map.of("reminderId", reminderId.toString())));
        return result;
    }

    private static ZoneId safeZone(String tz) {
        if (tz == null || tz.isBlank()) {
            return DEFAULT_ZONE;
        }
        try {
            return ZoneId.of(tz.trim());
        } catch (Exception ex) {
            return DEFAULT_ZONE;
        }
    }
}
