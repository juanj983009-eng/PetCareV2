package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import java.time.Clock;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class BranchInventoryService implements BranchInventoryUseCase {

    private final BranchInventoryRepository repository;
    private final AuditMetadataProvider audit;
    private final Clock clock;

    public BranchInventoryService(
            BranchInventoryRepository repository,
            AuditMetadataProvider audit,
            Clock clock) {
        this.repository = repository;
        this.audit = audit;
        this.clock = clock;
    }

    @Override
    @Transactional(readOnly = true)
    public BranchStockPage searchStocks(BranchStockSearch search) {
        Objects.requireNonNull(search, "search query is required");
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();

        UUID branchId = Objects.requireNonNull(search.branchId(), "branchId is required");

        InventoryBranchOption branch = repository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);

        boolean isAdmin = repository.isAdministrator(tenantId, userId);
        if (!repository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);

        return repository.queryStocks(tenantId, branchId, search, today);
    }

    @Override
    @Transactional(readOnly = true)
    public List<InventoryBranchOption> listAccessibleBranches() {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();

        boolean isAdmin = repository.isAdministrator(tenantId, userId);
        return repository.findAccessibleBranches(tenantId, userId, isAdmin);
    }

    @Override
    @Transactional(readOnly = true)
    public BranchAlertsSummary getBranchAlertsSummary(UUID branchId) {
        Objects.requireNonNull(branchId, "branchId is required");
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();

        InventoryBranchOption branch = repository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);

        boolean isAdmin = repository.isAdministrator(tenantId, userId);
        if (!repository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);

        return repository.queryAlertsSummary(tenantId, branchId, branch.name(), today);
    }
}
