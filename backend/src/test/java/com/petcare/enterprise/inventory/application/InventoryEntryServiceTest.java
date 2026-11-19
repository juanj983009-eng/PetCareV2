package com.petcare.enterprise.inventory.application;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.domain.BatchRequiredException;
import com.petcare.enterprise.inventory.domain.IncompatibleBatchException;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import com.petcare.enterprise.inventory.domain.ProductInactiveException;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class InventoryEntryServiceTest {

    private BranchInventoryRepository branchRepository;
    private InventoryEntryRepository entryRepository;
    private AuditMetadataProvider auditProvider;
    private AuditLogWriter auditWriter;
    private Clock clock;
    private InventoryEntryService service;

    private final UUID tenantId = UUID.randomUUID();
    private final UUID userId = UUID.randomUUID();
    private final UUID branchId = UUID.randomUUID();
    private final UUID productId = UUID.randomUUID();
    private final Instant now = Instant.parse("2026-11-16T12:00:00Z");

    @BeforeEach
    void setUp() {
        branchRepository = mock(BranchInventoryRepository.class);
        entryRepository = mock(InventoryEntryRepository.class);
        auditProvider = mock(AuditMetadataProvider.class);
        auditWriter = mock(AuditLogWriter.class);
        clock = Clock.fixed(now, ZoneOffset.UTC);

        when(auditProvider.requireTenantMetadata()).thenReturn(
                new AuditMetadata(tenantId, userId, branchId, UUID.randomUUID()));

        service = new InventoryEntryService(branchRepository, entryRepository, auditProvider, auditWriter, clock);
    }

    @Test
    void rejectsWhenBranchNotFound() {
        when(branchRepository.findBranch(tenantId, branchId)).thenReturn(Optional.empty());

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), null, null, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(BranchNotFoundException.class);

        verify(entryRepository, never()).upsertStock(any(), any(), any(), any());
    }

    @Test
    void rejectsWhenUserHasNoBranchAccess() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(false);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, false)).thenReturn(false);

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), null, null, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(BranchAccessDeniedException.class);

        verify(entryRepository, never()).upsertStock(any(), any(), any(), any());
    }

    @Test
    void rejectsWhenProductNotFound() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId)).thenReturn(Optional.empty());

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), null, null, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(ProductNotFoundException.class);
    }

    @Test
    void rejectsWhenProductIsInactive() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-INACT", "Producto Inactivo", false, false, "Unidad")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), null, null, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(ProductInactiveException.class);
    }

    @Test
    void rejectsWhenRequiresBatchAndBatchInfoMissing() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-BATCH", "Med Lote", true, true, "Unidad")));

        // Missing batch number
        RegisterInventoryEntryCommand cmdNoBatch = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), "", LocalDate.now().plusDays(30), "Nota");
        assertThatThrownBy(() -> service.registerEntry(cmdNoBatch))
                .isInstanceOf(BatchRequiredException.class);

        // Missing expiration date
        RegisterInventoryEntryCommand cmdNoExp = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), "LOT-1", null, "Nota");
        assertThatThrownBy(() -> service.registerEntry(cmdNoExp))
                .isInstanceOf(BatchRequiredException.class);
    }

    @Test
    void rejectsWhenExistingBatchHasDifferentExpirationDate() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-BATCH", "Med Lote", true, true, "Unidad")));

        when(entryRepository.upsertStock(tenantId, branchId, productId, new BigDecimal("10.000")))
                .thenReturn(new InventoryEntryRepository.StockUpsertResult(
                        UUID.randomUUID(), BigDecimal.ZERO, new BigDecimal("10.000")));

        LocalDate existingExp = LocalDate.of(2027, 1, 15);
        LocalDate incomingExp = LocalDate.of(2027, 6, 20);

        UUID batchId = UUID.randomUUID();
        when(entryRepository.findBatchForUpdate(tenantId, branchId, productId, "LOT-123"))
                .thenReturn(Optional.of(new InventoryEntryRepository.BatchStockInfo(
                        batchId, tenantId, branchId, productId, "LOT-123", existingExp,
                        new BigDecimal("20.000"), new BigDecimal("20.000"), "ACTIVO")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), "LOT-123", incomingExp, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(IncompatibleBatchException.class);

        verify(entryRepository, never()).updateBatchQuantity(any(), any());
        verify(entryRepository, never()).createBatch(any(), any(), any(), any(), any(), any(), any());
        verify(entryRepository, never()).recordMovement(any());
        verify(auditWriter, never()).append(any());
    }

    @Test
    void rejectsWhenExistingBatchIsRetirado() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-BATCH", "Med Lote", true, true, "Unidad")));

        when(entryRepository.upsertStock(tenantId, branchId, productId, new BigDecimal("10.000")))
                .thenReturn(new InventoryEntryRepository.StockUpsertResult(
                        UUID.randomUUID(), BigDecimal.ZERO, new BigDecimal("10.000")));

        LocalDate exp = LocalDate.of(2027, 1, 15);
        UUID batchId = UUID.randomUUID();
        when(entryRepository.findBatchForUpdate(tenantId, branchId, productId, "LOT-RET"))
                .thenReturn(Optional.of(new InventoryEntryRepository.BatchStockInfo(
                        batchId, tenantId, branchId, productId, "LOT-RET", exp,
                        new BigDecimal("20.000"), BigDecimal.ZERO, "RETIRADO")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("10.000"), "LOT-RET", exp, "Nota");

        assertThatThrownBy(() -> service.registerEntry(command))
                .isInstanceOf(IncompatibleBatchException.class);

        verify(entryRepository, never()).updateBatchQuantity(any(), any());
        verify(entryRepository, never()).createBatch(any(), any(), any(), any(), any(), any(), any());
        verify(entryRepository, never()).recordMovement(any());
        verify(auditWriter, never()).append(any());
    }

    @Test
    void registersEntryForProductWithoutBatchSuccessfully() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-NOBATCH", "Gasa", true, false, "Unidad")));

        when(entryRepository.upsertStock(tenantId, branchId, productId, new BigDecimal("5.000")))
                .thenReturn(new InventoryEntryRepository.StockUpsertResult(
                        UUID.randomUUID(), BigDecimal.ZERO, new BigDecimal("5.000")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("5.000"), null, null, "Compra de gasas");

        InventoryEntryResult result = service.registerEntry(command);

        assertThat(result.productSku()).isEqualTo("SKU-NOBATCH");
        assertThat(result.quantity()).isEqualByComparingTo("5.000");
        assertThat(result.previousStock()).isEqualByComparingTo("0.000");
        assertThat(result.newCurrentStock()).isEqualByComparingTo("5.000");
        assertThat(result.batchId()).isNull();

        verify(entryRepository).recordMovement(any(InventoryMovement.class));
        verify(auditWriter).append(any(AuditRecord.class));
    }

    @Test
    void registersEntryWithNewBatchSuccessfully() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-BATCH", "Amoxicilina", true, true, "Frasco")));

        when(entryRepository.findBatchForUpdate(tenantId, branchId, productId, "LOT-NEW"))
                .thenReturn(Optional.empty());

        UUID newBatchId = UUID.randomUUID();
        LocalDate expDate = LocalDate.of(2027, 5, 20);
        when(entryRepository.createBatch(eq(tenantId), eq(branchId), eq(productId), eq("LOT-NEW"), any(), eq(expDate), eq(new BigDecimal("12.000"))))
                .thenReturn(newBatchId);

        when(entryRepository.upsertStock(tenantId, branchId, productId, new BigDecimal("12.000")))
                .thenReturn(new InventoryEntryRepository.StockUpsertResult(
                        UUID.randomUUID(), new BigDecimal("8.000"), new BigDecimal("20.000")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("12.000"), "LOT-NEW", expDate, "Entrada lote nuevo");

        InventoryEntryResult result = service.registerEntry(command);

        assertThat(result.batchId()).isEqualTo(newBatchId);
        assertThat(result.batchNumber()).isEqualTo("LOT-NEW");
        assertThat(result.expirationDate()).isEqualTo(expDate);
        assertThat(result.previousStock()).isEqualByComparingTo("8.000");
        assertThat(result.newCurrentStock()).isEqualByComparingTo("20.000");

        verify(entryRepository).recordMovement(any(InventoryMovement.class));
        verify(auditWriter).append(any(AuditRecord.class));
    }

    @Test
    void registersAdditionalEntryForExistingCompatibleBatch() {
        when(branchRepository.findBranch(tenantId, branchId))
                .thenReturn(Optional.of(new InventoryBranchOption(branchId, "Sede Central", "UTC", true)));
        when(branchRepository.isAdministrator(tenantId, userId)).thenReturn(true);
        when(branchRepository.hasBranchAccess(tenantId, userId, branchId, true)).thenReturn(true);
        when(entryRepository.findProduct(tenantId, productId))
                .thenReturn(Optional.of(new InventoryEntryRepository.ProductStockInfo(
                        productId, tenantId, "SKU-BATCH", "Amoxicilina", true, true, "Frasco")));

        UUID existingBatchId = UUID.randomUUID();
        LocalDate expDate = LocalDate.of(2027, 5, 20);
        when(entryRepository.findBatchForUpdate(tenantId, branchId, productId, "LOT-EXIST"))
                .thenReturn(Optional.of(new InventoryEntryRepository.BatchStockInfo(
                        existingBatchId, tenantId, branchId, productId, "LOT-EXIST", expDate,
                        new BigDecimal("10.000"), new BigDecimal("10.000"), "ACTIVO")));

        when(entryRepository.upsertStock(tenantId, branchId, productId, new BigDecimal("15.000")))
                .thenReturn(new InventoryEntryRepository.StockUpsertResult(
                        UUID.randomUUID(), new BigDecimal("10.000"), new BigDecimal("25.000")));

        RegisterInventoryEntryCommand command = new RegisterInventoryEntryCommand(
                branchId, productId, new BigDecimal("15.000"), "LOT-EXIST", expDate, "Entrada adicional");

        InventoryEntryResult result = service.registerEntry(command);

        assertThat(result.batchId()).isEqualTo(existingBatchId);
        assertThat(result.previousStock()).isEqualByComparingTo("10.000");
        assertThat(result.newCurrentStock()).isEqualByComparingTo("25.000");

        verify(entryRepository).updateBatchQuantity(existingBatchId, new BigDecimal("15.000"));
        verify(entryRepository).recordMovement(any(InventoryMovement.class));
        verify(auditWriter).append(any(AuditRecord.class));
    }
}
