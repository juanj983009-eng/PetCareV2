package com.petcare.enterprise.notifications.application;

import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderItem;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderPage;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.OwnerDraftResult;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.ReminderSourceType;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;

public interface PreventiveNotificationRepository {

    boolean patientExistsInTenant(UUID tenantId, UUID patientId);

    List<UUID> findActiveTenantIds();

    void acquireTenantSyncLock(UUID tenantId);

    boolean isAdministrator(UUID tenantId, UUID userId);

    boolean userHasBranchAccess(UUID tenantId, UUID userId, UUID branchId);

    List<ActiveControlSource> findActiveSourcesForPatient(UUID tenantId, UUID patientId, UUID actorUserId, boolean isAdmin);

    List<ActiveControlSource> findActiveSourcesForScope(UUID tenantId, UUID branchId, UUID actorUserId, boolean isAdmin);

    List<ExistingReminderRow> findNonClosedRemindersForScope(UUID tenantId, UUID branchId, UUID actorUserId, boolean isAdmin);

    boolean insertReminderIdempotent(
            UUID tenantId,
            UUID id,
            UUID branchId,
            UUID patientId,
            ReminderSourceType sourceType,
            UUID sourceId,
            LocalDate dueDate,
            String initialStatus,
            UUID linkedAppointmentId,
            String summaryTitle,
            boolean ownerNotificationsAccepted);

    int invalidateReminder(UUID tenantId, UUID reminderId, String reason);

    int markReminderOverdue(UUID tenantId, UUID reminderId);

    InternalReminderPage findReminders(UUID tenantId, UUID branchId, String status, UUID actorUserId, boolean isAdmin, int page, int size);

    Optional<InternalReminderItem> findReminderById(UUID tenantId, UUID reminderId);

    int acknowledgeReminder(UUID tenantId, UUID reminderId, UUID actorUserId);

    Optional<OwnerConsentInfo> findOwnerConsentForReminder(UUID tenantId, UUID reminderId);

    OwnerDraftResult insertOrGetOwnerDraft(UUID tenantId, UUID draftId, UUID reminderId, UUID patientId, UUID ownerId, String preview, UUID preparedBy);

    record ActiveControlSource(
            ReminderSourceType sourceType,
            UUID sourceId,
            UUID branchId,
            String branchName,
            String branchTimeZone,
            UUID patientId,
            String patientName,
            boolean ownerNotificationsAccepted,
            LocalDate dueDate,
            UUID linkedAppointmentId,
            String linkedAppointmentStatus,
            String label) {
    }

    record ExistingReminderRow(
            UUID id,
            UUID branchId,
            ReminderSourceType sourceType,
            UUID sourceId,
            LocalDate dueDate,
            String status) {
    }

    record OwnerConsentInfo(
            UUID patientId,
            UUID ownerId,
            String patientName,
            boolean notificationsAccepted) {
    }
}
