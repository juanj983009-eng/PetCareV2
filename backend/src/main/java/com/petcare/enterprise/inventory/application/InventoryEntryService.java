package com.petcare.enterprise.inventory.application;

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
import java.time.ZoneId;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InventoryEntryService implements InventoryEntryUseCase {

    private final BranchInventoryRepository branchRepository;
    private final InventoryEntryRepository entryRepository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final Clock clock;

    public InventoryEntryService(
            BranchInventoryRepository branchRepository,
            InventoryEntryRepository entryRepository,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            Clock clock) {
        this.branchRepository = branchRepository;
        this.entryRepository = entryRepository;
        this.audit = audit;
        this.auditWriter = auditWriter;
        this.clock = clock;
    }

    @Override
    @Transactional
    public InventoryEntryResult registerEntry(RegisterInventoryEntryCommand command) {
        Objects.requireNonNull(command, "command is required");
        InventoryMovement.validateQuantity(command.quantity());

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();

        UUID branchId = Objects.requireNonNull(command.branchId(), "branchId is required");
        UUID productId = Objects.requireNonNull(command.productId(), "productId is required");

        // 1. Validar sucursal y permisos de acceso por sucursal
        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);

        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);
        if (!branchRepository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        // 2. Validar producto y estado activo
        InventoryEntryRepository.ProductStockInfo product = entryRepository.findProduct(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);

        if (!product.active()) {
            throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
        }

        // 3. Validar requerimiento de lote antes de actualizar saldo
        String batchNumber = null;
        LocalDate expirationDate = null;
        if (product.requiresBatch()) {
            batchNumber = command.batchNumber() != null ? command.batchNumber().trim() : "";
            expirationDate = command.expirationDate();

            if (batchNumber.isEmpty() || expirationDate == null) {
                throw new BatchRequiredException("El producto requiere número de lote y fecha de vencimiento.");
            }
        }

        // 4. Actualizar o crear saldo de inventario (serializa concurrencia por producto y sucursal)
        InventoryEntryRepository.StockUpsertResult stockResult =
                entryRepository.upsertStock(tenantId, branchId, productId, command.quantity());

        // 5. Manejo de lotes (después del saldo para serializar dos primeras entradas concurrentes del mismo lote)
        UUID batchId = null;
        if (product.requiresBatch()) {
            ZoneId zone;
            try {
                zone = ZoneId.of(branch.timeZone());
            } catch (Exception ex) {
                zone = ZoneId.of("UTC");
            }
            LocalDate today = LocalDate.ofInstant(clock.instant(), zone);

            Optional<InventoryEntryRepository.BatchStockInfo> existingBatch =
                    entryRepository.findBatchForUpdate(tenantId, branchId, productId, batchNumber);

            if (existingBatch.isPresent()) {
                InventoryEntryRepository.BatchStockInfo batch = existingBatch.get();
                if ("RETIRADO".equalsIgnoreCase(batch.status())) {
                    throw new IncompatibleBatchException("El lote " + batchNumber + " se encuentra RETIRADO y no admite nuevas entradas.");
                }
                if (batch.expirationDate() != null && !batch.expirationDate().equals(expirationDate)) {
                    throw new IncompatibleBatchException(
                            "La fecha de vencimiento ingresada (" + expirationDate + ") no coincide con la fecha del lote existente (" + batch.expirationDate() + ").");
                }
                batchId = batch.id();
                entryRepository.updateBatchQuantity(batchId, command.quantity());
            } else {
                batchId = entryRepository.createBatch(
                        tenantId, branchId, productId, batchNumber, today, expirationDate, command.quantity());
            }
        }

        // 6. Registrar movimiento inmutable
        Instant timestamp = clock.instant();
        InventoryMovement movement = InventoryMovement.createEntry(
                tenantId,
                branchId,
                productId,
                batchId,
                command.quantity(),
                userId,
                command.notes(),
                timestamp);
        entryRepository.recordMovement(movement);

        // 7. Escribir auditoría en la misma transacción
        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                userId,
                branchId,
                "INVENTORY_MOVEMENT",
                movement.id(),
                "INVENTORY_ENTRY_REGISTERED",
                timestamp,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "movementId", movement.id().toString(),
                        "branchId", branchId.toString(),
                        "productId", productId.toString(),
                        "sku", product.sku(),
                        "name", product.name(),
                        "quantity", command.quantity().toPlainString(),
                        "previousStock", stockResult.previousStock().toPlainString(),
                        "newCurrentStock", stockResult.newStock().toPlainString(),
                        "batchId", batchId != null ? batchId.toString() : "",
                        "batchNumber", batchNumber != null ? batchNumber : ""
                )
        ));

        return new InventoryEntryResult(
                movement.id(),
                tenantId,
                branchId,
                productId,
                product.sku(),
                product.name(),
                batchId,
                batchNumber,
                expirationDate,
                command.quantity(),
                stockResult.previousStock(),
                stockResult.newStock(),
                timestamp,
                command.notes());
    }
}
