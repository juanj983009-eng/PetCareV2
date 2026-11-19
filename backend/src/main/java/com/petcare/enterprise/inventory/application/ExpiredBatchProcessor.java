package com.petcare.enterprise.inventory.application;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

@Service
public class ExpiredBatchProcessor {

    private static final Logger log = LoggerFactory.getLogger(ExpiredBatchProcessor.class);

    private final BranchInventoryRepository repository;
    private final BranchBatchExpirationService branchExpirationService;

    public ExpiredBatchProcessor(
            BranchInventoryRepository repository,
            BranchBatchExpirationService branchExpirationService) {
        this.repository = repository;
        this.branchExpirationService = branchExpirationService;
    }

    public int processAllActiveBranches() {
        List<BranchTenantInfo> branches = repository.findAllActiveBranches();
        int totalUpdated = 0;
        for (BranchTenantInfo branch : branches) {
            try {
                int count = branchExpirationService.processBranch(
                        branch.tenantId(),
                        branch.branchId(),
                        branch.timeZone());
                totalUpdated += count;
            } catch (Exception ex) {
                log.error("Failed to process batch expiration for tenant {} branch {}: {}",
                        branch.tenantId(), branch.branchId(), ex.getMessage(), ex);
            }
        }
        return totalUpdated;
    }
}
