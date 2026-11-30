package com.petcare.enterprise.notifications.presentation;

import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderItem;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.InternalReminderPage;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.OwnerDraftResult;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.PatientPreventiveSummary;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.SyncRemindersResult;
import java.util.Objects;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/v1")
class PreventiveNotificationController {

    private final PreventiveNotificationUseCase notifications;

    PreventiveNotificationController(PreventiveNotificationUseCase notifications) {
        this.notifications = Objects.requireNonNull(notifications, "notifications is required");
    }

    @GetMapping("/patients/{patientId}/preventive-summary")
    ResponseEntity<PatientPreventiveSummary> patientPreventiveSummary(@PathVariable("patientId") UUID patientId) {
        return ResponseEntity.ok(notifications.getPatientPreventiveSummary(patientId));
    }

    @GetMapping("/notifications/internal")
    ResponseEntity<InternalReminderPage> listInternalReminders(
            @RequestParam(name = "branchId", required = false) UUID branchId,
            @RequestParam(name = "status", required = false) String status,
            @RequestParam(name = "page", defaultValue = "0") int page,
            @RequestParam(name = "size", defaultValue = "20") int size) {
        return ResponseEntity.ok(notifications.listInternalReminders(branchId, status, page, size));
    }

    @PostMapping("/notifications/internal/sync")
    ResponseEntity<SyncRemindersResult> syncInternalReminders(
            @RequestParam(name = "branchId", required = false) UUID branchId) {
        return ResponseEntity.ok(notifications.syncInternalReminders(branchId));
    }

    @PostMapping("/notifications/internal/{reminderId}/acknowledge")
    ResponseEntity<InternalReminderItem> acknowledgeReminder(@PathVariable("reminderId") UUID reminderId) {
        return ResponseEntity.ok(notifications.acknowledgeReminder(reminderId));
    }

    @PostMapping("/notifications/internal/{reminderId}/prepare-owner-draft")
    ResponseEntity<OwnerDraftResult> prepareOwnerDraft(@PathVariable("reminderId") UUID reminderId) {
        return ResponseEntity.ok(notifications.prepareOwnerDraft(reminderId));
    }
}
