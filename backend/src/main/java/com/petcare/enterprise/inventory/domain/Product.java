package com.petcare.enterprise.inventory.domain;

import java.time.Instant;
import java.util.Objects;
import java.util.UUID;

public final class Product {
    private final UUID id;
    private final UUID tenantId;
    private final String sku;
    private final String name;
    private final String category;
    private final ProductType type;
    private final String unitOfMeasure;
    private final boolean requiresBatch;
    private final boolean requiresPrescription;
    private final boolean active;
    private final Instant createdAt;
    private final Instant updatedAt;

    public Product(
            UUID id,
            UUID tenantId,
            String sku,
            String name,
            String category,
            ProductType type,
            String unitOfMeasure,
            boolean requiresBatch,
            boolean requiresPrescription,
            boolean active,
            Instant createdAt,
            Instant updatedAt) {
        this.id = Objects.requireNonNull(id, "id must not be null");
        this.tenantId = Objects.requireNonNull(tenantId, "tenantId must not be null");
        this.sku = validateSku(sku);
        this.name = validateName(name);
        this.category = validateCategory(category);
        this.type = Objects.requireNonNull(type, "type must not be null");
        this.unitOfMeasure = validateUnitOfMeasure(unitOfMeasure);
        this.requiresBatch = requiresBatch;
        this.requiresPrescription = requiresPrescription;
        this.active = active;
        this.createdAt = Objects.requireNonNull(createdAt, "createdAt must not be null");
        this.updatedAt = Objects.requireNonNull(updatedAt, "updatedAt must not be null");
    }

    private static String validateSku(String sku) {
        if (sku == null || sku.isBlank()) {
            throw new IllegalArgumentException("SKU must not be blank");
        }
        String trimmed = sku.trim();
        if (trimmed.length() > 80) {
            throw new IllegalArgumentException("SKU must not exceed 80 characters");
        }
        return trimmed;
    }

    private static String validateName(String name) {
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("Name must not be blank");
        }
        String trimmed = name.trim();
        if (trimmed.length() > 180) {
            throw new IllegalArgumentException("Name must not exceed 180 characters");
        }
        return trimmed;
    }

    private static String validateCategory(String category) {
        if (category == null || category.isBlank()) {
            throw new IllegalArgumentException("Category must not be blank");
        }
        String trimmed = category.trim();
        if (trimmed.length() > 80) {
            throw new IllegalArgumentException("Category must not exceed 80 characters");
        }
        return trimmed;
    }

    private static String validateUnitOfMeasure(String unit) {
        if (unit == null || unit.isBlank()) {
            throw new IllegalArgumentException("Unit of measure must not be blank");
        }
        String trimmed = unit.trim();
        if (trimmed.length() > 30) {
            throw new IllegalArgumentException("Unit of measure must not exceed 30 characters");
        }
        return trimmed;
    }

    public UUID id() {
        return id;
    }

    public UUID tenantId() {
        return tenantId;
    }

    public String sku() {
        return sku;
    }

    public String name() {
        return name;
    }

    public String category() {
        return category;
    }

    public ProductType type() {
        return type;
    }

    public String unitOfMeasure() {
        return unitOfMeasure;
    }

    public boolean requiresBatch() {
        return requiresBatch;
    }

    public boolean requiresPrescription() {
        return requiresPrescription;
    }

    public boolean active() {
        return active;
    }

    public Instant createdAt() {
        return createdAt;
    }

    public Instant updatedAt() {
        return updatedAt;
    }

    @Override
    public boolean equals(Object o) {
        if (this == o) return true;
        if (o == null || getClass() != o.getClass()) return false;
        Product product = (Product) o;
        return Objects.equals(id, product.id) && Objects.equals(tenantId, product.tenantId);
    }

    @Override
    public int hashCode() {
        return Objects.hash(id, tenantId);
    }

    @Override
    public String toString() {
        return "Product{" +
                "id=" + id +
                ", tenantId=" + tenantId +
                ", sku='" + sku + '\'' +
                ", name='" + name + '\'' +
                ", category='" + category + '\'' +
                ", type=" + type +
                ", unitOfMeasure='" + unitOfMeasure + '\'' +
                ", active=" + active +
                '}';
    }
}
