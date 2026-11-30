package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountRepository.NewPhysicalCountItemRecord;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountRepository.NewPhysicalCountRecord;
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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class PhysicalInventoryCountService implements PhysicalInventoryCountUseCase {

    private final BranchInventoryRepository branchRepository;
    private final InventoryEntryRepository entryRepository;
    private final InventoryConsumptionRepository consumptionRepository;
    private final InventoryMovementRepository movementRepository;
    private final PhysicalInventoryCountRepository countRepository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final Clock clock;

    public PhysicalInventoryCountService(
            BranchInventoryRepository branchRepository,
            InventoryEntryRepository entryRepository,
            InventoryConsumptionRepository consumptionRepository,
            InventoryMovementRepository movementRepository,
            PhysicalInventoryCountRepository countRepository,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            Clock clock) {
        this.branchRepository = branchRepository;
        this.entryRepository = entryRepository;
        this.consumptionRepository = consumptionRepository;
        this.movementRepository = movementRepository;
        this.countRepository = countRepository;
        this.audit = audit;
        this.auditWriter = auditWriter;
        this.clock = clock;
    }

    @Override
    @Transactional(readOnly = true)
    public PhysicalCountPage listCounts(UUID branchId, int page, int size) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();
        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);

        if (branchId != null) {
            branchRepository.findBranch(tenantId, branchId)
                    .orElseThrow(BranchNotFoundException::new);
            if (!branchRepository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
                throw new BranchAccessDeniedException();
            }
        }

        return countRepository.searchCounts(tenantId, userId, isAdmin, branchId, page, size);
    }

    @Override
    @Transactional(readOnly = true)
    public PhysicalCountDetail getCount(UUID countId) {
        Objects.requireNonNull(countId, "countId is required");
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();
        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);

        return countRepository.findById(tenantId, userId, isAdmin, countId)
                .orElseThrow(PhysicalInventoryCountNotFoundException::new);
    }

    @Override
    @Transactional
    public PhysicalCountDetail confirmCount(ConfirmPhysicalCountCommand command) {
        Objects.requireNonNull(command, "command is required");
        if (command.items() == null || command.items().isEmpty()) {
            throw new InvalidInventoryQuantityException("Debe incluir al menos un producto para confirmar el conteo físico.");
        }

        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();
        UUID branchId = Objects.requireNonNull(command.branchId(), "branchId is required");

        // Idempotencia ante doble clic o reintento con mismo clientRequestId
        if (command.clientRequestId() != null) {
            Optional<PhysicalCountDetail> existing =
                    countRepository.findByClientRequestId(tenantId, command.clientRequestId());
            if (existing.isPresent()) {
                return existing.get();
            }
        }

        branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);
        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);
        if (!branchRepository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        // Validar duplicados y cantidades antes de bloquear filas
        Set<String> seenKeys = new HashSet<>();
        for (ConfirmPhysicalCountItem item : command.items()) {
            if (item == null || item.productId() == null) {
                throw new InvalidInventoryQuantityException("Cada fila del conteo debe indicar el producto.");
            }
            validateNonNegativeQuantity(item.countedQuantity(), "La cantidad contada no puede ser negativa.");
            validateNonNegativeQuantity(item.expectedSystemQuantity(), "El saldo en sistema de referencia no puede ser negativo.");
            String key = item.productId() + ":" + (item.batchId() != null ? item.batchId() : "");
            if (!seenKeys.add(key)) {
                throw new InvalidInventoryQuantityException("No se permiten filas duplicadas para el mismo producto y lote en el conteo.");
            }
        }

        // Orden determinístico para evitar interbloqueos al adquirir locks FOR UPDATE
        List<ConfirmPhysicalCountItem> sortedItems = new ArrayList<>(command.items());
        sortedItems.sort(Comparator
                .comparing(ConfirmPhysicalCountItem::productId)
                .thenComparing(i -> i.batchId() != null ? i.batchId().toString() : ""));

        List<StalePhysicalCountException.ChangedBalanceItem> staleItems = new ArrayList<>();
        List<ResolvedCountLine> resolvedLines = new ArrayList<>(sortedItems.size());

        for (ConfirmPhysicalCountItem item : sortedItems) {
            InventoryEntryRepository.ProductStockInfo product = entryRepository.findProduct(tenantId, item.productId())
                    .orElseThrow(ProductNotFoundException::new);
            if (!product.active()) {
                throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
            }

            InventoryConsumptionRepository.StockBalanceInfo branchBalance =
                    consumptionRepository.lockStockForUpdate(tenantId, branchId, item.productId()).orElse(null);
            BigDecimal currentBranchStock = branchBalance != null ? branchBalance.currentStock() : BigDecimal.ZERO;

            BigDecimal currentSystemQty;
            String batchNumber = null;
            if (product.requiresBatch()) {
                if (item.batchId() == null) {
                    throw new BatchRequiredException("El producto " + product.name() + " requiere seleccionar un lote.");
                }
                InventoryEntryRepository.BatchStockInfo batch = consumptionRepository
                        .lockBatchForUpdate(tenantId, branchId, item.productId(), item.batchId())
                        .orElseThrow(() -> new BatchNotFoundException("El lote seleccionado no existe o no pertenece a la sede y producto."));
                if ("RETIRADO".equalsIgnoreCase(batch.status())) {
                    throw new InvalidBatchStateException("El lote " + batch.batchNumber() + " se encuentra RETIRADO.");
                }
                currentSystemQty = batch.availableQuantity();
                batchNumber = batch.batchNumber();
            } else {
                if (item.batchId() != null) {
                    throw new IncompatibleBatchException("El producto " + product.name() + " no controla lotes.");
                }
                currentSystemQty = currentBranchStock;
            }

            if (currentSystemQty.compareTo(item.expectedSystemQuantity()) != 0) {
                staleItems.add(new StalePhysicalCountException.ChangedBalanceItem(
                        item.productId(),
                        item.batchId(),
                        product.name(),
                        batchNumber,
                        item.expectedSystemQuantity(),
                        currentSystemQty));
            }

            BigDecimal diff = item.countedQuantity().subtract(currentSystemQty);
            resolvedLines.add(new ResolvedCountLine(
                    item,
                    product,
                    branchBalance != null,
                    currentBranchStock,
                    currentSystemQty,
                    diff));
        }

        if (!staleItems.isEmpty()) {
            throw new StalePhysicalCountException(staleItems);
        }

        int itemsWithDiff = (int) resolvedLines.stream()
                .filter(l -> l.difference().compareTo(BigDecimal.ZERO) != 0)
                .count();
        String normalizedReason = command.reason() != null ? command.reason().trim() : "";
        if (itemsWithDiff > 0 && normalizedReason.isEmpty()) {
            throw new InvalidInventoryQuantityException("El motivo es obligatorio cuando el conteo presenta diferencias.");
        }
        String storedReason = normalizedReason.isEmpty() ? null : normalizedReason;

        Instant now = clock.instant();
        UUID countId = UUID.randomUUID();
        countRepository.insertCountHeader(new NewPhysicalCountRecord(
                countId,
                tenantId,
                branchId,
                userId,
                command.clientRequestId(),
                storedReason,
                resolvedLines.size(),
                itemsWithDiff,
                now));

        List<NewPhysicalCountItemRecord> itemRecords = new ArrayList<>(resolvedLines.size());
        for (ResolvedCountLine line : resolvedLines) {
            UUID movementId = null;
            BigDecimal diff = line.difference();
            if (diff.compareTo(BigDecimal.ZERO) != 0) {
                int sign = diff.signum();
                BigDecimal absQty = diff.abs();

                if (sign < 0 && line.currentBranchStock().compareTo(absQty) < 0) {
                    throw new InsufficientStockException("El saldo total de la sede no puede quedar negativo para " + line.product().name());
                }

                if (line.product().requiresBatch()) {
                    movementRepository.adjustBatchQuantity(line.item().batchId(), diff, sign < 0);
                }
                if (!line.hasBranchRow()) {
                    entryRepository.upsertStock(tenantId, branchId, line.item().productId(), absQty);
                } else {
                    movementRepository.adjustBranchStock(tenantId, branchId, line.item().productId(), diff);
                }

                InventoryMovement movement = InventoryMovement.createPhysicalCountAdjustment(
                        tenantId,
                        branchId,
                        line.item().productId(),
                        line.item().batchId(),
                        sign,
                        absQty,
                        userId,
                        countId,
                        storedReason,
                        now);
                movementRepository.recordMovement(movement);
                movementId = movement.id();
            }

            itemRecords.add(new NewPhysicalCountItemRecord(
                    UUID.randomUUID(),
                    tenantId,
                    countId,
                    branchId,
                    line.item().productId(),
                    line.item().batchId(),
                    line.currentSystemQty(),
                    line.item().countedQuantity(),
                    diff,
                    movementId,
                    now));
        }

        countRepository.insertCountItems(itemRecords);

        auditWriter.append(new AuditRecord(
                UUID.randomUUID(),
                tenantId,
                userId,
                branchId,
                "PHYSICAL_INVENTORY_COUNT",
                countId,
                "PHYSICAL_INVENTORY_COUNT_CONFIRMED",
                now,
                null,
                metadata.correlationId(),
                null,
                Map.of(
                        "physicalCountId", countId.toString(),
                        "branchId", branchId.toString(),
                        "totalItems", String.valueOf(resolvedLines.size()),
                        "itemsWithDifference", String.valueOf(itemsWithDiff),
                        "reason", storedReason != null ? storedReason : ""
                )
        ));

        return countRepository.findById(tenantId, userId, isAdmin, countId)
                .orElseThrow(PhysicalInventoryCountNotFoundException::new);
    }

    private static void validateNonNegativeQuantity(BigDecimal qty, String message) {
        if (qty == null || qty.compareTo(BigDecimal.ZERO) < 0) {
            throw new InvalidInventoryQuantityException(message);
        }
        if (qty.compareTo(InventoryMovement.MAX_QUANTITY) > 0) {
            throw new InvalidInventoryQuantityException("La cantidad excede el máximo permitido.");
        }
        if (qty.scale() > 3) {
            throw new InvalidInventoryQuantityException("La cantidad no puede tener más de 3 decimales.");
        }
    }

    private record ResolvedCountLine(
            ConfirmPhysicalCountItem item,
            InventoryEntryRepository.ProductStockInfo product,
            boolean hasBranchRow,
            BigDecimal currentBranchStock,
            BigDecimal currentSystemQty,
            BigDecimal difference) {
    }
}
