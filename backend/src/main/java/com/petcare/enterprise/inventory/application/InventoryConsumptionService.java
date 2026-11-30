package com.petcare.enterprise.inventory.application;

import com.petcare.enterprise.audit.application.AuditLogWriter;
import com.petcare.enterprise.audit.application.AuditMetadata;
import com.petcare.enterprise.audit.application.AuditMetadataProvider;
import com.petcare.enterprise.audit.application.AuditRecord;
import com.petcare.enterprise.inventory.domain.BatchExpiredException;
import com.petcare.enterprise.inventory.domain.BatchNotFoundException;
import com.petcare.enterprise.inventory.domain.BatchRequiredException;
import com.petcare.enterprise.inventory.domain.IncompatibleBatchException;
import com.petcare.enterprise.inventory.domain.InsufficientStockException;
import com.petcare.enterprise.inventory.domain.InvalidBatchStateException;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import com.petcare.enterprise.inventory.domain.InventoryMovementType;
import com.petcare.enterprise.inventory.domain.ProductInactiveException;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.UUID;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class InventoryConsumptionService implements InventoryConsumptionUseCase {

    private final BranchInventoryRepository branchRepository;
    private final InventoryConsumptionRepository consumptionRepository;
    private final AuditMetadataProvider audit;
    private final AuditLogWriter auditWriter;
    private final Clock clock;

    public InventoryConsumptionService(
            BranchInventoryRepository branchRepository,
            InventoryConsumptionRepository consumptionRepository,
            AuditMetadataProvider audit,
            AuditLogWriter auditWriter,
            Clock clock) {
        this.branchRepository = branchRepository;
        this.consumptionRepository = consumptionRepository;
        this.audit = audit;
        this.auditWriter = auditWriter;
        this.clock = clock;
    }

    @Override
    @Transactional
    public List<DispensationMovementResult> consumeForPrescription(ConsumePrescriptionStockCommand command) {
        Objects.requireNonNull(command, "command is required");
        List<ItemToConsume> itemsWithPrescriptionId = new ArrayList<>();
        if (command.items() != null) {
            for (ItemToConsume item : command.items()) {
                itemsWithPrescriptionId.add(new ItemToConsume(
                        command.prescriptionId(),
                        item.prescriptionItemId(),
                        item.productId(),
                        item.quantity(),
                        item.specifiedBatchId()));
            }
        }
        return consumeForConsultation(new ConsumeConsultationStockCommand(
                command.tenantId(),
                command.branchId(),
                command.consultationId(),
                command.actorUserId(),
                command.correlationId(),
                itemsWithPrescriptionId));
    }

    @Override
    @Transactional
    public List<DispensationMovementResult> consumeForConsultation(ConsumeConsultationStockCommand command) {
        Objects.requireNonNull(command, "command is required");
        if (command.items() == null || command.items().isEmpty()) {
            return Collections.emptyList();
        }

        UUID tenantId = Objects.requireNonNull(command.tenantId(), "tenantId is required");
        UUID branchId = Objects.requireNonNull(command.branchId(), "branchId is required");
        UUID actorUserId = Objects.requireNonNull(command.actorUserId(), "actorUserId is required");

        // 1. Validar sucursal y acceso
        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);
        boolean isAdmin = branchRepository.isAdministrator(tenantId, actorUserId);
        if (!branchRepository.hasBranchAccess(tenantId, actorUserId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        Instant timestamp = clock.instant();

        // 2. Agrupar cantidades totales requeridas por producto
        Map<UUID, BigDecimal> totalPerProduct = new HashMap<>();
        for (ItemToConsume item : command.items()) {
            InventoryMovement.validateQuantity(item.quantity());
            totalPerProduct.merge(item.productId(), item.quantity(), BigDecimal::add);
        }

        // 3. Orden determinista global de bloqueo por producto para evitar interbloqueos (deadlocks)
        List<UUID> sortedProductIds = new ArrayList<>(totalPerProduct.keySet());
        Collections.sort(sortedProductIds);

        Map<UUID, InventoryEntryRepository.ProductStockInfo> productInfos = new HashMap<>();

        for (UUID productId : sortedProductIds) {
            InventoryEntryRepository.ProductStockInfo product = consumptionRepository.findProduct(tenantId, productId)
                    .orElseThrow(ProductNotFoundException::new);
            if (!product.active()) {
                throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
            }
            productInfos.put(productId, product);

            InventoryConsumptionRepository.StockBalanceInfo stockBalance =
                    consumptionRepository.lockStockForUpdate(tenantId, branchId, productId)
                            .orElseThrow(() -> new InsufficientStockException(
                                    "No existen existencias registradas para el producto " + product.sku() + " en la sucursal."));

            BigDecimal needed = totalPerProduct.get(productId);
            if (stockBalance.currentStock().compareTo(needed) < 0) {
                throw new InsufficientStockException(
                        "Stock insuficiente para el producto " + product.sku() + ". Disponible: "
                                + stockBalance.currentStock() + ", Requerido: " + needed);
            }
        }

        // 4. Pre-bloquear lotes disponibles en orden determinista por producto y fecha de vencimiento (FEFO)
        List<DispensationMovementResult> results = new ArrayList<>();
        Map<UUID, BigDecimal> batchRemaining = new HashMap<>();
        Map<UUID, InventoryEntryRepository.BatchStockInfo> lockedBatches = new HashMap<>();
        Map<UUID, List<InventoryEntryRepository.BatchStockInfo>> candidateBatchesPerProduct = new HashMap<>();

        for (UUID productId : sortedProductIds) {
            InventoryEntryRepository.ProductStockInfo product = productInfos.get(productId);
            if (product.requiresBatch()) {
                List<InventoryEntryRepository.BatchStockInfo> candidates =
                        consumptionRepository.lockAvailableBatchesForUpdate(tenantId, branchId, productId);
                candidateBatchesPerProduct.put(productId, candidates);
                for (InventoryEntryRepository.BatchStockInfo b : candidates) {
                    lockedBatches.putIfAbsent(b.id(), b);
                    batchRemaining.putIfAbsent(b.id(), b.availableQuantity());
                }
            }
        }

        // 5. Procesar el consumo de cada ítem (lote específico o asignación FEFO)
        for (ItemToConsume item : command.items()) {
            InventoryEntryRepository.ProductStockInfo product = productInfos.get(item.productId());
            UUID presId = item.prescriptionId();

            if (product.requiresBatch()) {
                if (item.specifiedBatchId() != null) {
                    // Consumo de lote específico indicado por el veterinario
                    InventoryEntryRepository.BatchStockInfo batch = lockedBatches.get(item.specifiedBatchId());
                    if (batch == null) {
                        batch = consumptionRepository.lockBatchForUpdate(tenantId, branchId, item.productId(), item.specifiedBatchId())
                                .orElseThrow(() -> new BatchNotFoundException(
                                        "El lote especificado no existe o no corresponde a la sucursal y producto indicados."));
                        lockedBatches.put(batch.id(), batch);
                        batchRemaining.put(batch.id(), batch.availableQuantity());
                    }

                    if (!"ACTIVO".equalsIgnoreCase(batch.status())) {
                        throw new InvalidBatchStateException(
                                "El lote " + batch.batchNumber() + " no está disponible para dispensación (estado: " + batch.status() + ").");
                    }
                    if (batch.expirationDate() != null && batch.expirationDate().isBefore(today)) {
                        throw new BatchExpiredException(
                                "El lote " + batch.batchNumber() + " se encuentra vencido desde " + batch.expirationDate() + ".");
                    }

                    BigDecimal currentAvailable = batchRemaining.get(batch.id());
                    if (currentAvailable.compareTo(item.quantity()) < 0) {
                        throw new InsufficientStockException(
                                "Stock insuficiente en el lote " + batch.batchNumber() + ". Disponible: "
                                        + currentAvailable + ", Requerido: " + item.quantity());
                    }

                    batchRemaining.put(batch.id(), currentAvailable.subtract(item.quantity()));

                    InventoryMovement movement = InventoryMovement.createPrescriptionConsumption(
                            tenantId, branchId, item.productId(), batch.id(), item.quantity(), actorUserId,
                            presId, "Consumo por prescripción " + (presId != null ? presId : ""), timestamp);
                    consumptionRepository.recordMovement(movement);

                    results.add(new DispensationMovementResult(
                            UUID.randomUUID(), presId, item.prescriptionItemId(), branchId, item.productId(),
                            batch.id(), batch.batchNumber(), item.quantity(), movement.id(), timestamp));
                } else {
                    // Asignación FEFO automática (First-Expired, First-Out)
                    List<InventoryEntryRepository.BatchStockInfo> candidateBatches =
                            candidateBatchesPerProduct.getOrDefault(item.productId(), List.of());

                    BigDecimal remaining = item.quantity();
                    for (InventoryEntryRepository.BatchStockInfo batch : candidateBatches) {
                        if (remaining.compareTo(BigDecimal.ZERO) <= 0) {
                            break;
                        }
                        if (batch.expirationDate() != null && batch.expirationDate().isBefore(today)) {
                            continue; // Ignorar lotes vencidos
                        }
                        if (!"ACTIVO".equalsIgnoreCase(batch.status())) {
                            continue;
                        }

                        BigDecimal currentAvail = batchRemaining.get(batch.id());
                        if (currentAvail.compareTo(BigDecimal.ZERO) <= 0) {
                            continue;
                        }

                        BigDecimal deduct = currentAvail.min(remaining);
                        batchRemaining.put(batch.id(), currentAvail.subtract(deduct));

                        InventoryMovement movement = InventoryMovement.createPrescriptionConsumption(
                                tenantId, branchId, item.productId(), batch.id(), deduct, actorUserId,
                                presId, "Consumo por prescripción (FEFO) " + (presId != null ? presId : ""), timestamp);
                        consumptionRepository.recordMovement(movement);

                        results.add(new DispensationMovementResult(
                                UUID.randomUUID(), presId, item.prescriptionItemId(), branchId, item.productId(),
                                batch.id(), batch.batchNumber(), deduct, movement.id(), timestamp));

                        remaining = remaining.subtract(deduct);
                    }

                    if (remaining.compareTo(BigDecimal.ZERO) > 0) {
                        throw new InsufficientStockException(
                                "Stock insuficiente en lotes vigentes para cubrir " + item.quantity()
                                        + " del producto " + product.sku() + ". Faltante: " + remaining);
                    }
                }
            } else {
                // Producto sin lote
                if (item.specifiedBatchId() != null) {
                    throw new IncompatibleBatchException(
                            "El producto " + product.sku() + " no maneja lotes; no se debe especificar un lote.");
                }

                InventoryMovement movement = InventoryMovement.createPrescriptionConsumption(
                        tenantId, branchId, item.productId(), null, item.quantity(), actorUserId,
                        presId, "Consumo por prescripción " + (presId != null ? presId : ""), timestamp);
                consumptionRepository.recordMovement(movement);

                results.add(new DispensationMovementResult(
                        UUID.randomUUID(), presId, item.prescriptionItemId(), branchId, item.productId(),
                        null, null, item.quantity(), movement.id(), timestamp));
            }
        }

        // 5. Actualizar cantidades de los lotes modificados
        for (Map.Entry<UUID, BigDecimal> entry : batchRemaining.entrySet()) {
            UUID batchId = entry.getKey();
            BigDecimal remainingQty = entry.getValue();
            BigDecimal originalQty = lockedBatches.get(batchId).availableQuantity();
            if (remainingQty.compareTo(originalQty) != 0) {
                BigDecimal deducted = originalQty.subtract(remainingQty);
                String newStatus = remainingQty.compareTo(BigDecimal.ZERO) == 0 ? "AGOTADO" : "ACTIVO";
                consumptionRepository.decrementBatchQuantity(batchId, deducted, newStatus);
            }
        }

        // 6. Descontar saldo global en branch_inventories por producto
        for (Map.Entry<UUID, BigDecimal> entry : totalPerProduct.entrySet()) {
            consumptionRepository.decrementStock(tenantId, branchId, entry.getKey(), entry.getValue());
        }

        // 7. Auditoría transaccional para cada movimiento generado
        for (DispensationMovementResult res : results) {
            auditWriter.append(new AuditRecord(
                    UUID.randomUUID(),
                    tenantId,
                    actorUserId,
                    branchId,
                    "INVENTORY_MOVEMENT",
                    res.movementId(),
                    "INVENTORY_CONSUMPTION_CONFIRMED",
                    timestamp,
                    null,
                    command.correlationId(),
                    null,
                    Map.of(
                            "movementId", res.movementId().toString(),
                            "prescriptionId", res.prescriptionId() != null ? res.prescriptionId().toString() : "",
                            "prescriptionItemId", res.prescriptionItemId().toString(),
                            "productId", res.productId().toString(),
                            "quantity", res.quantity().toPlainString(),
                            "batchId", res.batchId() != null ? res.batchId().toString() : "",
                            "batchNumber", res.batchNumber() != null ? res.batchNumber() : ""
                    )
            ));
        }

        return results;
    }

    @Override
    @Transactional
    public List<ClinicalDispensationMovementResult> consumeForClinicalAdministration(ConsumeClinicalStockCommand command) {
        Objects.requireNonNull(command, "command is required");
        UUID tenantId = Objects.requireNonNull(command.tenantId(), "tenantId is required");
        UUID branchId = Objects.requireNonNull(command.branchId(), "branchId is required");
        UUID productId = Objects.requireNonNull(command.productId(), "productId is required");
        UUID sourceId = Objects.requireNonNull(command.sourceId(), "sourceId is required");
        UUID actorUserId = Objects.requireNonNull(command.actorUserId(), "actorUserId is required");
        InventoryMovement.validateQuantity(command.quantity());

        InventoryMovementType movementType = switch (String.valueOf(command.sourceType()).toUpperCase()) {
            case "VACCINATION" -> InventoryMovementType.CONSUMO_VACUNACION;
            case "DEWORMING" -> InventoryMovementType.CONSUMO_DESPARASITACION;
            case "PROCEDURE" -> InventoryMovementType.CONSUMO_PROCEDIMIENTO;
            default -> throw new IllegalArgumentException("Tipo de origen clínico no soportado: " + command.sourceType());
        };

        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);
        boolean isAdmin = branchRepository.isAdministrator(tenantId, actorUserId);
        if (!branchRepository.hasBranchAccess(tenantId, actorUserId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);
        Instant timestamp = clock.instant();

        InventoryEntryRepository.ProductStockInfo product = consumptionRepository.findProduct(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);
        if (!product.active()) {
            throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
        }

        InventoryConsumptionRepository.StockBalanceInfo stockBalance =
                consumptionRepository.lockStockForUpdate(tenantId, branchId, productId)
                        .orElseThrow(() -> new InsufficientStockException(
                                "No existen existencias registradas para el producto " + product.sku() + " en la sucursal."));
        if (stockBalance.currentStock().compareTo(command.quantity()) < 0) {
            throw new InsufficientStockException(
                    "Stock insuficiente para el producto " + product.sku() + ". Disponible: "
                            + stockBalance.currentStock() + ", Requerido: " + command.quantity());
        }

        List<ClinicalDispensationMovementResult> results = new ArrayList<>();
        if (product.requiresBatch()) {
            if (command.specifiedBatchId() != null) {
                InventoryEntryRepository.BatchStockInfo batch = consumptionRepository
                        .lockBatchForUpdate(tenantId, branchId, productId, command.specifiedBatchId())
                        .orElseThrow(() -> new BatchNotFoundException(
                                "El lote especificado no existe o no corresponde a la sucursal y producto indicados."));
                if (!"ACTIVO".equalsIgnoreCase(batch.status())) {
                    throw new InvalidBatchStateException(
                            "El lote " + batch.batchNumber() + " no está disponible para administración (estado: " + batch.status() + ").");
                }
                if (batch.expirationDate() != null && batch.expirationDate().isBefore(today)) {
                    throw new BatchExpiredException(
                            "El lote " + batch.batchNumber() + " se encuentra vencido desde " + batch.expirationDate() + ".");
                }
                if (batch.availableQuantity().compareTo(command.quantity()) < 0) {
                    throw new InsufficientStockException(
                            "Stock insuficiente en el lote " + batch.batchNumber() + ". Disponible: "
                                    + batch.availableQuantity() + ", Requerido: " + command.quantity());
                }
                BigDecimal remainingAfter = batch.availableQuantity().subtract(command.quantity());
                String newStatus = remainingAfter.compareTo(BigDecimal.ZERO) == 0 ? "AGOTADO" : "ACTIVO";
                consumptionRepository.decrementBatchQuantity(batch.id(), command.quantity(), newStatus);

                InventoryMovement movement = InventoryMovement.createClinicalConsumption(
                        tenantId, branchId, productId, batch.id(), movementType, command.quantity(), actorUserId,
                        command.sourceType(), sourceId, "Consumo clínico " + command.sourceType() + " " + sourceId, timestamp);
                consumptionRepository.recordMovement(movement);

                results.add(new ClinicalDispensationMovementResult(
                        UUID.randomUUID(), command.sourceType(), sourceId, branchId, productId,
                        batch.id(), batch.batchNumber(), batch.expirationDate(), command.quantity(), movement.id(), timestamp));
            } else {
                List<InventoryEntryRepository.BatchStockInfo> candidates =
                        consumptionRepository.lockAvailableBatchesForUpdate(tenantId, branchId, productId);
                BigDecimal remaining = command.quantity();
                for (InventoryEntryRepository.BatchStockInfo batch : candidates) {
                    if (remaining.compareTo(BigDecimal.ZERO) <= 0) break;
                    if (batch.expirationDate() != null && batch.expirationDate().isBefore(today)) continue;
                    if (!"ACTIVO".equalsIgnoreCase(batch.status())) continue;
                    if (batch.availableQuantity().compareTo(BigDecimal.ZERO) <= 0) continue;

                    BigDecimal deduct = batch.availableQuantity().min(remaining);
                    BigDecimal remainingAfter = batch.availableQuantity().subtract(deduct);
                    String newStatus = remainingAfter.compareTo(BigDecimal.ZERO) == 0 ? "AGOTADO" : "ACTIVO";
                    consumptionRepository.decrementBatchQuantity(batch.id(), deduct, newStatus);

                    InventoryMovement movement = InventoryMovement.createClinicalConsumption(
                            tenantId, branchId, productId, batch.id(), movementType, deduct, actorUserId,
                            command.sourceType(), sourceId, "Consumo clínico FEFO " + command.sourceType() + " " + sourceId, timestamp);
                    consumptionRepository.recordMovement(movement);

                    results.add(new ClinicalDispensationMovementResult(
                            UUID.randomUUID(), command.sourceType(), sourceId, branchId, productId,
                            batch.id(), batch.batchNumber(), batch.expirationDate(), deduct, movement.id(), timestamp));
                    remaining = remaining.subtract(deduct);
                }
                if (remaining.compareTo(BigDecimal.ZERO) > 0) {
                    throw new InsufficientStockException(
                            "Stock insuficiente en lotes vigentes para cubrir " + command.quantity()
                                    + " del producto " + product.sku() + ". Faltante: " + remaining);
                }
            }
        } else {
            if (command.specifiedBatchId() != null) {
                throw new IncompatibleBatchException(
                        "El producto " + product.sku() + " no maneja lotes; no se debe especificar un lote.");
            }
            InventoryMovement movement = InventoryMovement.createClinicalConsumption(
                    tenantId, branchId, productId, null, movementType, command.quantity(), actorUserId,
                    command.sourceType(), sourceId, "Consumo clínico " + command.sourceType() + " " + sourceId, timestamp);
            consumptionRepository.recordMovement(movement);

            results.add(new ClinicalDispensationMovementResult(
                    UUID.randomUUID(), command.sourceType(), sourceId, branchId, productId,
                    null, null, null, command.quantity(), movement.id(), timestamp));
        }

        consumptionRepository.decrementStock(tenantId, branchId, productId, command.quantity());

        for (ClinicalDispensationMovementResult res : results) {
            auditWriter.append(new AuditRecord(
                    UUID.randomUUID(),
                    tenantId,
                    actorUserId,
                    branchId,
                    "INVENTORY_MOVEMENT",
                    res.movementId(),
                    "INVENTORY_CONSUMPTION_CONFIRMED",
                    timestamp,
                    null,
                    command.correlationId(),
                    null,
                    Map.of(
                            "movementId", res.movementId().toString(),
                            "sourceType", res.sourceType(),
                            "sourceId", res.sourceId().toString(),
                            "productId", res.productId().toString(),
                            "quantity", res.quantity().toPlainString(),
                            "batchId", res.batchId() != null ? res.batchId().toString() : "",
                            "batchNumber", res.batchNumber() != null ? res.batchNumber() : ""
                    )
            ));
        }

        return results;
    }

    @Override
    @Transactional
    public List<ClinicalDispensationMovementResult> consumeForClinicalAdministrationBatch(ConsumeClinicalBatchCommand command) {
        Objects.requireNonNull(command, "command is required");
        if (command.items() == null || command.items().isEmpty()) {
            return List.of();
        }
        List<ClinicalMaterialRequest> sorted = new ArrayList<>(command.items());
        sorted.sort(java.util.Comparator.comparing(ClinicalMaterialRequest::productId));
        List<ClinicalDispensationMovementResult> allResults = new ArrayList<>();
        for (ClinicalMaterialRequest item : sorted) {
            allResults.addAll(consumeForClinicalAdministration(new ConsumeClinicalStockCommand(
                    command.tenantId(),
                    command.branchId(),
                    command.sourceType(),
                    command.sourceId(),
                    item.productId(),
                    item.quantity(),
                    item.specifiedBatchId(),
                    command.actorUserId(),
                    command.correlationId())));
        }
        return allResults;
    }

    @Override
    @Transactional(readOnly = true)
    public StockAvailabilitySummary checkAvailability(UUID branchId, UUID productId) {
        AuditMetadata metadata = audit.requireTenantMetadata();
        UUID tenantId = metadata.tenantId();
        UUID userId = metadata.actorUserId();

        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);
        boolean isAdmin = branchRepository.isAdministrator(tenantId, userId);
        if (!branchRepository.hasBranchAccess(tenantId, userId, branchId, isAdmin)) {
            throw new BranchAccessDeniedException();
        }

        return getAvailabilityInternal(tenantId, branch, productId);
    }

    @Override
    @Transactional(readOnly = true)
    public List<AvailableBatchSummary> findAvailableBatches(UUID branchId, UUID productId) {
        return checkAvailability(branchId, productId).availableBatches();
    }

    @Override
    @Transactional(readOnly = true)
    public StockAvailabilitySummary checkAvailability(UUID tenantId, UUID branchId, UUID productId) {
        Objects.requireNonNull(tenantId, "tenantId is required");
        Objects.requireNonNull(branchId, "branchId is required");
        Objects.requireNonNull(productId, "productId is required");

        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);

        return getAvailabilityInternal(tenantId, branch, productId);
    }

    private StockAvailabilitySummary getAvailabilityInternal(
            UUID tenantId, InventoryBranchOption branch, UUID productId) {
        InventoryEntryRepository.ProductStockInfo product = consumptionRepository.findProduct(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);

        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);

        BigDecimal currentStock = consumptionRepository.findCurrentStock(tenantId, branch.id(), productId)
                .orElse(BigDecimal.ZERO);

        List<AvailableBatchSummary> batches = Collections.emptyList();
        if (product.requiresBatch()) {
            batches = consumptionRepository.findAvailableBatches(tenantId, branch.id(), productId, today);
        }

        return new StockAvailabilitySummary(
                productId,
                branch.id(),
                product.sku(),
                product.name(),
                currentStock,
                product.requiresBatch(),
                batches);
    }

    @Override
    @Transactional(readOnly = true)
    public List<AvailableBatchSummary> findAvailableBatches(UUID tenantId, UUID branchId, UUID productId) {
        return checkAvailability(tenantId, branchId, productId).availableBatches();
    }

    @Override
    @Transactional(readOnly = true)
    public void validateItemPreAvailability(
            UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity, UUID specifiedBatchId) {
        if (productId == null) return;

        InventoryBranchOption branch = branchRepository.findBranch(tenantId, branchId)
                .orElseThrow(BranchNotFoundException::new);
        ZoneId zone;
        try {
            zone = ZoneId.of(branch.timeZone());
        } catch (Exception ex) {
            zone = ZoneId.of("UTC");
        }
        LocalDate today = LocalDate.ofInstant(clock.instant(), zone);

        InventoryEntryRepository.ProductStockInfo product = consumptionRepository.findProduct(tenantId, productId)
                .orElseThrow(ProductNotFoundException::new);

        if (!product.active()) {
            throw new ProductInactiveException("El producto " + product.sku() + " se encuentra inactivo.");
        }

        if (quantity == null || quantity.compareTo(BigDecimal.ZERO) <= 0) {
            throw new InsufficientStockException("La cantidad a dispensar debe ser mayor a cero.");
        }

        if (product.requiresBatch()) {
            if (specifiedBatchId != null) {
                // Validación informativa sin bloqueo de fila
                InventoryEntryRepository.BatchStockInfo batch =
                        consumptionRepository.findBatch(tenantId, branchId, productId, specifiedBatchId)
                                .orElseThrow(() -> new BatchNotFoundException(
                                        "El lote especificado no corresponde a la sucursal y producto seleccionados."));
                if (!"ACTIVO".equalsIgnoreCase(batch.status())) {
                    throw new InvalidBatchStateException("El lote " + batch.batchNumber() + " no está activo.");
                }
                if (batch.expirationDate() != null && batch.expirationDate().isBefore(today)) {
                    throw new BatchExpiredException("El lote " + batch.batchNumber() + " se encuentra vencido.");
                }
                if (batch.availableQuantity().compareTo(quantity) < 0) {
                    throw new InsufficientStockException(
                            "Stock insuficiente en el lote " + batch.batchNumber() + ". Disponible: "
                                    + batch.availableQuantity() + ", Requerido: " + quantity);
                }
            } else {
                // Validación informativa FEFO sin bloqueo de fila
                List<AvailableBatchSummary> batches = consumptionRepository.findAvailableBatches(tenantId, branchId, productId, today);
                BigDecimal totalAvailable = batches.stream()
                        .map(AvailableBatchSummary::availableQuantity)
                        .reduce(BigDecimal.ZERO, BigDecimal::add);
                if (totalAvailable.compareTo(quantity) < 0) {
                    throw new InsufficientStockException(
                            "Stock insuficiente en lotes vigentes para el producto " + product.sku()
                                    + ". Disponible: " + totalAvailable + ", Requerido: " + quantity);
                }
            }
        } else {
            if (specifiedBatchId != null) {
                throw new IncompatibleBatchException(
                        "El producto " + product.sku() + " no maneja lotes; no se debe especificar un lote.");
            }
            BigDecimal currentStock = consumptionRepository.findCurrentStock(tenantId, branchId, productId)
                    .orElse(BigDecimal.ZERO);
            if (currentStock.compareTo(quantity) < 0) {
                throw new InsufficientStockException(
                        "Stock insuficiente para el producto " + product.sku()
                                + ". Disponible: " + currentStock + ", Requerido: " + quantity);
            }
        }
    }
}
