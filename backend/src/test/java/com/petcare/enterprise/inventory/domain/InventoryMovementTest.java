package com.petcare.enterprise.inventory.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class InventoryMovementTest {

    @Test
    void createsValidEntryMovement() {
        UUID tenantId = UUID.randomUUID();
        UUID branchId = UUID.randomUUID();
        UUID productId = UUID.randomUUID();
        UUID batchId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        Instant now = Instant.now();

        InventoryMovement movement = InventoryMovement.createEntry(
                tenantId,
                branchId,
                productId,
                batchId,
                new BigDecimal("15.250"),
                userId,
                "Compra inicial",
                now);

        assertThat(movement.id()).isNotNull();
        assertThat(movement.tenantId()).isEqualTo(tenantId);
        assertThat(movement.branchId()).isEqualTo(branchId);
        assertThat(movement.productId()).isEqualTo(productId);
        assertThat(movement.batchId()).isEqualTo(batchId);
        assertThat(movement.type()).isEqualTo(InventoryMovementType.ENTRADA);
        assertThat(movement.quantity()).isEqualByComparingTo("15.250");
        assertThat(movement.sign()).isEqualTo(1);
        assertThat(movement.userId()).isEqualTo(userId);
        assertThat(movement.notes()).isEqualTo("Compra inicial");
        assertThat(movement.occurredAt()).isEqualTo(now);
    }

    @Test
    void rejectsNullZeroOrNegativeQuantity() {
        assertThatThrownBy(() -> InventoryMovement.validateQuantity(null))
                .isInstanceOf(InvalidInventoryQuantityException.class);

        assertThatThrownBy(() -> InventoryMovement.validateQuantity(BigDecimal.ZERO))
                .isInstanceOf(InvalidInventoryQuantityException.class);

        assertThatThrownBy(() -> InventoryMovement.validateQuantity(new BigDecimal("-1.000")))
                .isInstanceOf(InvalidInventoryQuantityException.class);
    }

    @Test
    void rejectsQuantityWithMoreThanThreeDecimals() {
        assertThatThrownBy(() -> InventoryMovement.validateQuantity(new BigDecimal("10.1234")))
                .isInstanceOf(InvalidInventoryQuantityException.class);
    }

    @Test
    void rejectsQuantityExceedingMaximumAllowed() {
        assertThatThrownBy(() -> InventoryMovement.validateQuantity(new BigDecimal("1000000000.000")))
                .isInstanceOf(InvalidInventoryQuantityException.class);
    }

    @Test
    void acceptsValidQuantityBoundaries() {
        InventoryMovement.validateQuantity(new BigDecimal("0.001"));
        InventoryMovement.validateQuantity(new BigDecimal("999999999.999"));
    }
}
