package com.petcare.enterprise.inventory.domain;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class ProductTest {

    @Test
    void createsValidProduct() {
        UUID id = UUID.randomUUID();
        UUID tenantId = UUID.randomUUID();
        Instant now = Instant.now();

        Product product = new Product(
                id,
                tenantId,
                "MED-001",
                "Amoxicilina 500mg",
                "Antibióticos",
                ProductType.MEDICAMENTO,
                "Frasco",
                true,
                true,
                true,
                now,
                now);

        assertThat(product.id()).isEqualTo(id);
        assertThat(product.tenantId()).isEqualTo(tenantId);
        assertThat(product.sku()).isEqualTo("MED-001");
        assertThat(product.name()).isEqualTo("Amoxicilina 500mg");
        assertThat(product.category()).isEqualTo("Antibióticos");
        assertThat(product.type()).isEqualTo(ProductType.MEDICAMENTO);
        assertThat(product.unitOfMeasure()).isEqualTo("Frasco");
        assertThat(product.requiresBatch()).isTrue();
        assertThat(product.requiresPrescription()).isTrue();
        assertThat(product.active()).isTrue();
    }

    @Test
    void rejectsBlankOrInvalidFields() {
        UUID id = UUID.randomUUID();
        UUID tenantId = UUID.randomUUID();
        Instant now = Instant.now();

        assertThatThrownBy(() -> new Product(id, tenantId, "", "Name", "Cat", ProductType.MEDICAMENTO, "Unidad", false, false, true, now, now))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> new Product(id, tenantId, "SKU", " ", "Cat", ProductType.MEDICAMENTO, "Unidad", false, false, true, now, now))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> new Product(id, tenantId, "SKU", "Name", "", ProductType.MEDICAMENTO, "Unidad", false, false, true, now, now))
                .isInstanceOf(IllegalArgumentException.class);

        assertThatThrownBy(() -> new Product(id, tenantId, "SKU", "Name", "Cat", null, "Unidad", false, false, true, now, now))
                .isInstanceOf(NullPointerException.class);

        assertThatThrownBy(() -> new Product(id, tenantId, "SKU", "Name", "Cat", ProductType.PRODUCTO, " ", false, false, true, now, now))
                .isInstanceOf(IllegalArgumentException.class);
    }
}
