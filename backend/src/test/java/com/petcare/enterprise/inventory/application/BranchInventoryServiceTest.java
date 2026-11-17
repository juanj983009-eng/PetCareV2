package com.petcare.enterprise.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.BranchStockSearch;
import com.petcare.enterprise.inventory.domain.BranchStock;
import com.petcare.enterprise.inventory.domain.BranchStockStatus;
import com.petcare.enterprise.inventory.domain.InventoryExpirationStatus;
import com.petcare.enterprise.inventory.domain.InventoryStockStatus;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class BranchInventoryServiceTest {

    private BranchInventoryRepository repository;
    private AuditMetadataProvider auditMetadataProvider;
    private Clock clock;
    private BranchInventoryService service;

    private final UUID tenantId = UUID.randomUUID();
    private final UUID userId = UUID.randomUUID();
    private final UUID branchId = UUID.randomUUID();
    private final UUID correlationId = UUID.randomUUID();
    private final Instant now = Instant.parse("2026-11-15T12:00:00Z");

    @BeforeEach
    void setUp() {
        repository = mock(BranchInventoryRepository.class);
        auditMetadataProvider = mock(AuditMetadataProvider.class);
        clock = Clock.fixed(now, ZoneOffset.UTC);

        when(auditMetadataProvider.requireTenantMetadata())
                .thenReturn(new AuditMetadata(tenantId, userId, branchId, correlationId));

        service = new BranchInventoryService(repository, auditMetadataProvider, clock);
    }

    @Test
    void listAccessibleBranchesReturnsBranchesFromRepository() {
        when(repository.isAdministrator(tenantId, userId)).thenReturn(false);
        List<InventoryBranchOption> branches = List.of(
                new InventoryBranchOption(branchId, "Sede Central", "America/Lima", true));
        when(repository.findAccessibleBranches(tenantId, userId, false)).thenReturn(branches);

        List<InventoryBranchOption> result = service.listAccessibleBranches();

        assertThat(result).hasSize(1);
        assertThat(result.get(0).name()).isEqualTo("Sede Central");
        verify(repository).findAccessibleBranches(tenantId, userId, false);
    }

    @Test
    void searchStocksThrowsBranchNotFoundWhenBranchNotInTenant() {
        BranchStockSearch search = new BranchStockSearch(branchId, null, null, 0, 20);
        when(repository.findBranch(tenantId, branchId)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> service.searchStocks(search))
                .isInstanceOf(BranchNotFoundException.class);
    }

    @Test
    void searchStocksThrowsBranchAccessDeniedWhenUserNotAssigned() {
        BranchStockSearch search = new BranchStockSearch(branchId, null, null, 0, 20);
        InventoryBranchOption branch = new InventoryBranchOption(branchId, "Sede Norte", "America/Lima", true);
        when(repository.findBranch(tenantId, branchId)).thenReturn(Optional.of(branch));
        when(repository.isAdministrator(tenantId, userId)).thenReturn(false);
        when(repository.hasBranchAccess(tenantId, userId, branchId, false)).thenReturn(false);

        assertThatThrownBy(() -> service.searchStocks(search))
                .isInstanceOf(BranchAccessDeniedException.class);
    }

    @Test
    void searchStocksDelegatesToRepositoryWhenAuthorized() {
        BranchStockSearch search = new BranchStockSearch(branchId, "AMOX", BranchStockStatus.BAJO, 0, 20);
        InventoryBranchOption branch = new InventoryBranchOption(branchId, "Sede Central", "America/Lima", true);
        when(repository.findBranch(tenantId, branchId)).thenReturn(Optional.of(branch));
        when(repository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(repository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);

        LocalDate today = LocalDate.ofInstant(now, ZoneId.of("America/Lima"));
        InventorySummary summary = new InventorySummary(1, 0, 1, 0, 0, 0, 0, 0);
        BranchStock item = BranchStock.create(
                UUID.randomUUID(),
                "SKU-AMOX",
                "Amoxicilina",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                true,
                new BigDecimal("5.00"),
                new BigDecimal("10.00"),
                null,
                null,
                today);
        BranchStockPage page = new BranchStockPage(List.of(item), 0, 20, 1, 1, summary);

        when(repository.queryStocks(tenantId, branchId, search, today)).thenReturn(page);

        BranchStockPage result = service.searchStocks(search);

        assertThat(result.content()).hasSize(1);
        assertThat(result.summary().lowStock()).isEqualTo(1);
        verify(repository).queryStocks(tenantId, branchId, search, today);
    }
}
