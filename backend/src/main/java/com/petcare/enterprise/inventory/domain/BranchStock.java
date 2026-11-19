package com.petcare.enterprise.inventory.domain;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.Objects;
import java.util.UUID;

public record BranchStock(
        UUID productId,
        String sku,
        String name,
        String category,
        ProductType type,
        String unitOfMeasure,
        boolean requiresBatch,
        boolean requiresPrescription,
        boolean productActive,
        boolean hasInventoryRecord,
        BigDecimal currentStock,
        BigDecimal minimumStock,
        BigDecimal maximumStock,
        LocalDate applicableExpirationDate,
        InventoryStockStatus stockStatus,
        InventoryExpirationStatus expirationStatus,
        BranchStockStatus status,
        long expiredBatchesCount,
        long nearExpiryBatchesCount) {

    public static final int EXPIRATION_THRESHOLD_DAYS = 30;
    public static final BigDecimal CRITICAL_STOCK_RATIO = new BigDecimal("0.30");

    public BranchStock {
        Objects.requireNonNull(productId, "productId is required");
        Objects.requireNonNull(sku, "sku is required");
        Objects.requireNonNull(name, "name is required");
        Objects.requireNonNull(category, "category is required");
        Objects.requireNonNull(type, "type is required");
        Objects.requireNonNull(unitOfMeasure, "unitOfMeasure is required");
        Objects.requireNonNull(stockStatus, "stockStatus is required");
        Objects.requireNonNull(expirationStatus, "expirationStatus is required");
        Objects.requireNonNull(status, "status is required");
    }

    public BranchStock(
            UUID productId,
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean productActive,
            boolean hasInventoryRecord,
            BigDecimal currentStock,
            BigDecimal minimumStock,
            BigDecimal maximumStock,
            LocalDate applicableExpirationDate,
            InventoryStockStatus stockStatus,
            InventoryExpirationStatus expirationStatus,
            BranchStockStatus status) {
        this(
                productId,
                sku,
                name,
                category,
                type,
                unitOfMeasure,
                requiresBatch,
                requiresPrescription,
                productActive,
                hasInventoryRecord,
                currentStock,
                minimumStock,
                maximumStock,
                applicableExpirationDate,
                stockStatus,
                expirationStatus,
                status,
                expirationStatus == InventoryExpirationStatus.VENCIDO ? 1L : 0L,
                expirationStatus == InventoryExpirationStatus.PROXIMO_A_VENCER ? 1L : 0L);
    }

    public boolean hasExpiredBatch() {
        return expiredBatchesCount > 0 || expirationStatus == InventoryExpirationStatus.VENCIDO;
    }

    public boolean hasNearExpiryBatch() {
        return nearExpiryBatchesCount > 0 || expirationStatus == InventoryExpirationStatus.PROXIMO_A_VENCER;
    }

    public boolean hasStockAlert() {
        return stockStatus == InventoryStockStatus.BAJO
                || stockStatus == InventoryStockStatus.CRITICO
                || stockStatus == InventoryStockStatus.AGOTADO;
    }

    public static BranchStock create(
            UUID productId,
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean productActive,
            boolean hasInventoryRecord,
            BigDecimal currentStock,
            BigDecimal minimumStock,
            BigDecimal maximumStock,
            LocalDate applicableExpirationDate,
            LocalDate today) {
        return create(
                productId,
                sku,
                name,
                category,
                type,
                unitOfMeasure,
                requiresBatch,
                requiresPrescription,
                productActive,
                hasInventoryRecord,
                currentStock,
                minimumStock,
                maximumStock,
                applicableExpirationDate,
                today,
                0L,
                0L);
    }

    public static BranchStock create(
            UUID productId,
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean productActive,
            boolean hasInventoryRecord,
            BigDecimal currentStock,
            BigDecimal minimumStock,
            BigDecimal maximumStock,
            LocalDate applicableExpirationDate,
            LocalDate today,
            long expiredBatchesCount,
            long nearExpiryBatchesCount) {

        InventoryStockStatus stockStatus = computeStockStatus(hasInventoryRecord, currentStock, minimumStock);
        InventoryExpirationStatus expirationStatus = computeExpirationStatus(applicableExpirationDate, today);
        if (expiredBatchesCount > 0) {
            expirationStatus = InventoryExpirationStatus.VENCIDO;
        } else if (nearExpiryBatchesCount > 0 && expirationStatus != InventoryExpirationStatus.VENCIDO) {
            expirationStatus = InventoryExpirationStatus.PROXIMO_A_VENCER;
        }
        BranchStockStatus combinedStatus = computeCombinedStatus(stockStatus, expirationStatus);

        return new BranchStock(
                productId,
                sku,
                name,
                category,
                type,
                unitOfMeasure,
                requiresBatch,
                requiresPrescription,
                productActive,
                hasInventoryRecord,
                currentStock,
                minimumStock,
                maximumStock,
                applicableExpirationDate,
                stockStatus,
                expirationStatus,
                combinedStatus,
                expiredBatchesCount,
                nearExpiryBatchesCount);
    }

    public static InventoryStockStatus computeStockStatus(
            boolean hasInventoryRecord,
            BigDecimal currentStock,
            BigDecimal minimumStock) {
        if (!hasInventoryRecord || currentStock == null) {
            return InventoryStockStatus.SIN_EXISTENCIAS;
        }
        if (currentStock.compareTo(BigDecimal.ZERO) <= 0) {
            return InventoryStockStatus.AGOTADO;
        }
        if (minimumStock != null && minimumStock.compareTo(BigDecimal.ZERO) > 0) {
            BigDecimal criticalThreshold = minimumStock.multiply(CRITICAL_STOCK_RATIO);
            if (currentStock.compareTo(criticalThreshold) <= 0) {
                return InventoryStockStatus.CRITICO;
            }
            if (currentStock.compareTo(minimumStock) <= 0) {
                return InventoryStockStatus.BAJO;
            }
        }
        return InventoryStockStatus.NORMAL;
    }

    public static InventoryExpirationStatus computeExpirationStatus(
            LocalDate applicableExpirationDate,
            LocalDate today) {
        if (applicableExpirationDate == null || today == null) {
            return InventoryExpirationStatus.NO_APLICA;
        }
        if (applicableExpirationDate.isBefore(today)) {
            return InventoryExpirationStatus.VENCIDO;
        }
        if (!applicableExpirationDate.isAfter(today.plusDays(EXPIRATION_THRESHOLD_DAYS))) {
            return InventoryExpirationStatus.PROXIMO_A_VENCER;
        }
        return InventoryExpirationStatus.VIGENTE;
    }

    public static BranchStockStatus computeCombinedStatus(
            InventoryStockStatus stockStatus,
            InventoryExpirationStatus expirationStatus) {
        if (stockStatus == InventoryStockStatus.SIN_EXISTENCIAS) {
            return BranchStockStatus.SIN_EXISTENCIAS;
        }
        if (expirationStatus == InventoryExpirationStatus.VENCIDO) {
            return BranchStockStatus.VENCIDO;
        }
        if (stockStatus == InventoryStockStatus.AGOTADO) {
            return BranchStockStatus.AGOTADO;
        }
        if (stockStatus == InventoryStockStatus.CRITICO) {
            return BranchStockStatus.CRITICO;
        }
        if (expirationStatus == InventoryExpirationStatus.PROXIMO_A_VENCER) {
            return BranchStockStatus.PROXIMO_A_VENCER;
        }
        if (stockStatus == InventoryStockStatus.BAJO) {
            return BranchStockStatus.BAJO;
        }
        return BranchStockStatus.NORMAL;
    }
}
