package com.petcare.enterprise.notifications.application;

import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.InternalReminderStatus;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.PreventiveControlStatus;
import com.petcare.enterprise.notifications.domain.PreventiveNotificationDomain.ReminderSourceType;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

public interface PreventiveNotificationUseCase {

    PatientPreventiveSummary getPatientPreventiveSummary(UUID patientId);

    InternalReminderPage listInternalReminders(UUID branchId, String status, int page, int size);

    SyncRemindersResult syncInternalReminders(UUID branchId);

    SyncRemindersResult syncTenantFromScheduler(UUID tenantId);

    InternalReminderItem acknowledgeReminder(UUID reminderId);

    OwnerDraftResult prepareOwnerDraft(UUID reminderId);

    record PreventiveControlItem(
            ReminderSourceType sourceType,
            UUID sourceId,
            UUID branchId,
            String branchName,
            String branchTimeZone,
            LocalDate dueDate,
            PreventiveControlStatus status,
            boolean linkedToAppointment,
            UUID linkedAppointmentId,
            String linkedAppointmentStatus,
            String label) {
    }

    record PatientPreventiveSummary(
            UUID patientId,
            long upcomingCount,
            long overdueCount,
            long linkedAppointmentCount,
            List<PreventiveControlItem> items) {
    }

    record InternalReminderItem(
            UUID id,
            UUID branchId,
            String branchName,
            String branchTimeZone,
            UUID patientId,
            String patientName,
            ReminderSourceType sourceType,
            UUID sourceId,
            LocalDate dueDate,
            InternalReminderStatus status,
            UUID linkedAppointmentId,
            String summaryTitle,
            boolean ownerNotificationsAccepted,
            String invalidatedReason,
            UUID acknowledgedBy,
            Instant acknowledgedAt,
            Instant createdAt,
            Instant updatedAt) {
    }

    record InternalReminderPage(
            List<InternalReminderItem> content,
            int page,
            int size,
            long totalElements,
            int totalPages,
            long pendingCount,
            long overdueCount) {
    }

    record SyncRemindersResult(
            int createdCount,
            int invalidatedCount,
            int overdueUpdatedCount) {
    }

    record OwnerDraftResult(
            UUID draftId,
            UUID reminderId,
            UUID patientId,
            UUID ownerId,
            String status,
            String channelPlaceholder,
            String messagePreview,
            Instant createdAt) {
    }
}
