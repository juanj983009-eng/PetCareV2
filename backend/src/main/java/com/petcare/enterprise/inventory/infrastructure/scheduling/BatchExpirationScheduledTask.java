package com.petcare.enterprise.inventory.infrastructure.scheduling;

import com.petcare.enterprise.inventory.application.ExpiredBatchProcessor;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name = "petcare.inventory.scheduling.enabled", matchIfMissing = true)
public class BatchExpirationScheduledTask {

    private static final Logger log = LoggerFactory.getLogger(BatchExpirationScheduledTask.class);

    private final ExpiredBatchProcessor processor;

    public BatchExpirationScheduledTask(ExpiredBatchProcessor processor) {
        this.processor = processor;
    }

    @Scheduled(cron = "${petcare.inventory.expiration-check.cron:0 0 * * * *}")
    public void runExpirationCheck() {
        log.info("Starting scheduled batch expiration check");
        int count = processor.processAllActiveBranches();
        log.info("Finished scheduled batch expiration check; marked {} batches as expired", count);
    }
}
