package com.petcare.enterprise.notifications.infrastructure.scheduling;

import com.petcare.enterprise.notifications.application.PreventiveNotificationRepository;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase;
import com.petcare.enterprise.notifications.application.PreventiveNotificationUseCase.SyncRemindersResult;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@Configuration
@EnableScheduling
@ConditionalOnProperty(prefix = "petcare.notifications", name = "scheduler-enabled", havingValue = "true")
public class PreventiveNotificationScheduler {

    private static final Logger log = LoggerFactory.getLogger(PreventiveNotificationScheduler.class);

    private final PreventiveNotificationRepository repository;
    private final PreventiveNotificationUseCase notifications;

    public PreventiveNotificationScheduler(
            PreventiveNotificationRepository repository,
            PreventiveNotificationUseCase notifications) {
        this.repository = Objects.requireNonNull(repository, "repository is required");
        this.notifications = Objects.requireNonNull(notifications, "notifications is required");
    }

    @Scheduled(cron = "${petcare.notifications.sync-cron:0 */15 * * * *}")
    public void runScheduledSync() {
        List<UUID> activeTenants = repository.findActiveTenantIds();
        for (UUID tenantId : activeTenants) {
            try {
                SyncRemindersResult result = notifications.syncTenantFromScheduler(tenantId);
                if (result.createdCount() > 0 || result.invalidatedCount() > 0 || result.overdueUpdatedCount() > 0) {
                    log.info("Scheduled preventive sync completed [tenantId={}, created={}, invalidated={}, overdueUpdated={}]",
                            tenantId, result.createdCount(), result.invalidatedCount(), result.overdueUpdatedCount());
                }
            } catch (Exception ex) {
                log.error("Scheduled preventive sync failed for tenant [tenantId={}]: {}", tenantId, ex.getMessage(), ex);
            }
        }
    }
}
