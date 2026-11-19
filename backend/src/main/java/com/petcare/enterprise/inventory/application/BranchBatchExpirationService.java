package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditRecord;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BranchBatchExpirationService {

    private static final Logger log = LoggerFactory.getLogger(BranchBatchExpirationService.class);

    private final BranchInventoryRepository repository;
    private final AuditLogWriter auditWriter;
    private final Clock clock;

    public BranchBatchExpirationService(
            BranchInventoryRepository repository,
            AuditLogWriter auditWriter,
            Clock clock) {
        this.repository = repository;
        this.auditWriter = auditWriter;
        this.clock = clock;
    }

    @Transactional(propagation = Propagation.REQUIRES_NEW)
    public int processBranch(UUID tenantId, UUID branchId, String timeZone) {
        Objects.requireNonNull(tenantId, "tenantId is required");
        Objects.requireNonNull(branchId, "branchId is required");

        ZoneId zone;
        try {
            zone = timeZone != null ? ZoneId.of(timeZone) : ZoneId.of("UTC");
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }

        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        Instant now = clock.instant();

        List<ExpiredBatchCandidate> candidates = repository.findExpiredActiveBatchesForUpdate(tenantId, branchId, today);
        if (candidates.isEmpty()) {
            return 0;
        }

        List<UUID> batchIds = candidates.stream().map(ExpiredBatchCandidate::id).toList();
        repository.markBatchesAsExpired(tenantId, branchId, batchIds);

        UUID technicalCorrelationId = UUID.randomUUID();
        for (ExpiredBatchCandidate candidate : candidates) {
            auditWriter.append(new AuditRecord(
                    UUID.randomUUID(),
                    tenantId,
                    null,
                    branchId,
                    "PRODUCT_BATCH",
                    candidate.id(),
                    "PRODUCT_BATCH_EXPIRED",
                    now,
                    null,
                    technicalCorrelationId,
                    Map.of("status", "ACTIVO"),
                    Map.of(
                            "status", "VENCIDO",
                            "batchNumber", candidate.batchNumber(),
                            "productId", candidate.productId().toString(),
                            "expirationDate", candidate.expirationDate().toString(),
                            "availableQuantity", candidate.availableQuantity().toPlainString()
                    )
            ));
        }

        log.info("Marked {} batches as VENCIDO for tenant {} branch {}", candidates.size(), tenantId, branchId);
        return candidates.size();
    }
}
