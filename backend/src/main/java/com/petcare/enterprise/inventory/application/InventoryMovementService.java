package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.domain.BatchNotFoundException;
import com.petcare.enterprise.inventory.domain.BatchRequiredException;
import com.petcare.enterprise.inventory.domain.IncompatibleBatchException;
import com.petcare.enterprise.inventory.domain.InsufficientStockException;
import com.petcare.enterprise.inventory.domain.InvalidBatchStateException;
import com.petcare.enterprise.inventory.domain.InvalidInventoryQuantityException;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import com.petcare.enterprise.inventory.domain.ProductInactiveException;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InventoryMovementService implements InventoryMovementUseCase {

    private final BranchInventoryRepository branchRepository;
    private final InventoryEntryRepository entryRepository;
    private final InventoryConsumptionRepository consumptionRepository;
    private final InventoryMovementRepository movementRepository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final Clock clock;

    public InventoryMovementService(
            BranchInventoryRepository branchRepository,
            InventoryEntryRepository entryRepository,
            InventoryConsumptionRepository consumptionRepository,
            InventoryMovementRepository movementRepository,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            Clock clock) {
        this.branchRepository = branchRepository;
        this.entryRepository = entryRepository;
        this.consumptionRepository = consumptionRepository;
        this.movementRepository = movementRepository;
        this.audit = audit;
        this.auditWriter = auditWriter;
        this.clock = clock;
    }

    @Override
    @Transactional(readOnly = true)
    public InventoryMovementPage listMovements(InventoryMovementQuery query) {
        Objects.requireNonNull(query, "query is required");
        if (query.startDate() != null && query.endDate() != null && query.endDate().isBefore(query.startDate())) {
            throw new InvalidInventoryQuantityException("La fecha final no puede ser anterior a la fecha inicial.");
        }

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();
        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);

        if (query.branchId() != null) {
            branchRepository.findBranch(tenantId, query.branchId())
                    .orElseThrow(BranchNotFoundException::new);
            if (!branchRepository.hasBranchAccess(tenantId, userId, query.branchId(), isAdmin)) {
                throw new BranchAccessDeniedException();
            }
        }

        return movementRepository.searchMovements(tenantId, userId, isAdmin, query);
    }

    @Override
    @Transactional
    public InventoryAdjustmentResult adjustStock(RegisterStockAdjustmentCommand command) {
        Objects.requireNonNull(command, "command is required");
        InventoryMovement.validateQuantity(command.quantity());

        if (command.direction() == null) {
            throw new InvalidInventoryQuantityException("El tipo de ajuste es obligatorio.");
        }
        String reason = command.reason() != null ? command.reason().trim() : "";
        if (reason.isEmpty()) {
            throw new InvalidInventoryQuantityException("El motivo del ajuste es obligatorio.");
        }

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();
        UUID branchId = Objects.requireNonNull(command.branchId(), "branchId is required");
        UUID productId = Objects.requireNonNull(command.productId(), "productId is required");

        branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);

        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);
        if (!branchRepository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        InventoryEntryRepository.ProductStockInfo product = entryRepository.findProduct(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);
        if (!product.active()) {
            throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
        }

        boolean isIncrease = command.direction() == AdjustmentDirection.INCREASE;
        int sign = isIncrease ? 1 : -1;
        BigDecimal signedDelta = isIncrease ? command.quantity() : command.quantity().negate();

        // Serializar concurrencia por sucursal + producto bloqueando branch_inventories FOR UPDATE
        InventoryConsumptionRepository.StockBalanceInfo currentBalance =
                consumptionRepository.lockStockForUpdate(tenantId, branchId, productId).orElse(null);
        BigDecimal previousStock = currentBalance != null ? currentBalance.currentStock() : BigDecimal.ZERO;

        if (!isIncrease && previousStock.compareTo(command.quantity()) < 0) {
            throw new InsufficientStockException(
                    "Stock insuficiente para " + product.name() + ". Saldo actual: " + previousStock.stripTrailingZeros().toPlainString());
        }

        UUID batchId = command.batchId();
        String batchNumber = null;
        if (product.requiresBatch()) {
            if (batchId == null) {
                throw new BatchRequiredException("El producto " + product.name() + " requiere seleccionar un lote para ajustar stock.");
            }
            InventoryEntryRepository.BatchStockInfo batch = consumptionRepository
                    .lockBatchForUpdate(tenantId, branchId, productId, batchId)
                    .orElseThrow(() -> new BatchNotFoundException("El lote seleccionado no existe o no pertenece a la sede y producto indicados."));

            if ("RETIRADO".equalsIgnoreCase(batch.status())) {
                throw new InvalidBatchStateException("El lote " + batch.batchNumber() + " se encuentra RETIRADO y no admite ajustes.");
            }
            if (!isIncrease && batch.availableQuantity().compareTo(command.quantity()) < 0) {
                throw new InsufficientStockException(
                        "Saldo insuficiente en el lote " + batch.batchNumber() + ". Disponible: " + batch.availableQuantity().stripTrailingZeros().toPlainString());
            }
            batchNumber = batch.batchNumber();
            movementRepository.adjustBatchQuantity(batch.id(), signedDelta, !isIncrease);
        } else if (batchId != null) {
            throw new IncompatibleBatchException("El producto " + product.name() + " no controla lotes.");
        }

        BigDecimal newStock;
        if (currentBalance == null) {
            InventoryEntryRepository.StockUpsertResult upsert =
                    entryRepository.upsertStock(tenantId, branchId, productId, command.quantity());
            previousStock = upsert.previousStock();
            newStock = upsert.newStock();
        } else {
            movementRepository.adjustBranchStock(tenantId, branchId, productId, signedDelta);
            newStock = previousStock.add(signedDelta);
        }

        Instant timestamp = clock.instant();
        InventoryMovement movement = InventoryMovement.createAdjustment(
                tenantId,
                branchId,
                productId,
                batchId,
                sign,
                command.quantity(),
                userId,
                reason,
                timestamp);
        movementRepository.recordMovement(movement);

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                userId,
                branchId,
                "INVENTORY_MOVEMENT",
                movement.id(),
                "INVENTORY_ADJUSTMENT_REGISTERED",
                timestamp,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "movementId", movement.id().toString(),
                        "branchId", branchId.toString(),
                        "productId", productId.toString(),
                        "sku", product.sku(),
                        "direction", command.direction().name(),
                        "quantity", command.quantity().toPlainString(),
                        "previousStock", previousStock.toPlainString(),
                        "newStock", newStock.toPlainString(),
                        "batchId", batchId != null ? batchId.toString() : "",
                        "reason", reason
                )
        ));

        return new InventoryAdjustmentResult(
                movement.id(),
                branchId,
                productId,
                product.sku(),
                product.name(),
                batchId,
                batchNumber,
                movement.type().name(),
                command.direction(),
                command.quantity(),
                previousStock,
                newStock,
                timestamp,
                reason);
    }
}
