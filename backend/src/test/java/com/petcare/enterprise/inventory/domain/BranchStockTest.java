package com.petcare.enterprise.inventory.domain;

import static org.assertj.core.api.Assertions.assertThat;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class BranchStockTest {

    private static final LocalDate TODAY = LocalDate.of(2026, 11, 16);

    @Test
    void distinguishesProductWithoutInventoryRecordFromZeroStock() {
        // Sin registro de existencias
        BranchStock sinRegistro = BranchStock.create(
                UUID.randomUUID(), "SKU-01", "Amoxicilina", "Antibióticos",
                ProductType.MEDICAMENTO, "Frasco", true, true, true,
                false, null, null, null, null, TODAY);

        assertThat(sinRegistro.hasInventoryRecord()).isFalse();
        assertThat(sinRegistro.currentStock()).isNull();
        assertThat(sinRegistro.minimumStock()).isNull();
        assertThat(sinRegistro.stockStatus()).isEqualTo(InventoryStockStatus.SIN_EXISTENCIAS);
        assertThat(sinRegistro.status()).isEqualTo(BranchStockStatus.SIN_EXISTENCIAS);

        // Con saldo cero (agotado)
        BranchStock saldoCero = BranchStock.create(
                UUID.randomUUID(), "SKU-02", "Ketamina", "Anestésicos",
                ProductType.MEDICAMENTO, "Frasco", true, true, true,
                true, BigDecimal.ZERO, new BigDecimal("10.00"), new BigDecimal("50.00"), null, TODAY);

        assertThat(saldoCero.hasInventoryRecord()).isTrue();
        assertThat(saldoCero.currentStock()).isEqualByComparingTo(BigDecimal.ZERO);
        assertThat(saldoCero.minimumStock()).isEqualByComparingTo("10.00");
        assertThat(saldoCero.stockStatus()).isEqualTo(InventoryStockStatus.AGOTADO);
        assertThat(saldoCero.status()).isEqualTo(BranchStockStatus.AGOTADO);
    }

    @Test
    void identifiesCriticalStockWhenAtOrBelowThirtyPercentOfMinimum() {
        // Mínimo 10, stock 3 -> 30% -> CRITICO
        BranchStock critico = BranchStock.create(
                UUID.randomUUID(), "SKU-03", "Vacuna Triple", "Vacunas",
                ProductType.MEDICAMENTO, "Dosis", true, false, true,
                true, new BigDecimal("3.00"), new BigDecimal("10.00"), new BigDecimal("50.00"), null, TODAY);

        assertThat(critico.stockStatus()).isEqualTo(InventoryStockStatus.CRITICO);
        assertThat(critico.status()).isEqualTo(BranchStockStatus.CRITICO);

        // Mínimo 20, stock 6 -> 30% -> CRITICO
        BranchStock critico2 = BranchStock.create(
                UUID.randomUUID(), "SKU-04", "Algodón", "Insumos",
                ProductType.INSUMO, "Paquete", false, false, true,
                true, new BigDecimal("6.00"), new BigDecimal("20.00"), null, null, TODAY);

        assertThat(critico2.stockStatus()).isEqualTo(InventoryStockStatus.CRITICO);
        assertThat(critico2.status()).isEqualTo(BranchStockStatus.CRITICO);
    }

    @Test
    void identifiesLowStockWhenBelowMinimumButAboveCriticalThreshold() {
        // Mínimo 20, stock 17 -> >30% pero <100% -> BAJO
        BranchStock bajo = BranchStock.create(
                UUID.randomUUID(), "SKU-05", "Amoxicilina 500mg", "Antibióticos",
                ProductType.MEDICAMENTO, "Frasco", true, true, true,
                true, new BigDecimal("17.00"), new BigDecimal("20.00"), new BigDecimal("100.00"), null, TODAY);

        assertThat(bajo.stockStatus()).isEqualTo(InventoryStockStatus.BAJO);
        assertThat(bajo.status()).isEqualTo(BranchStockStatus.BAJO);
    }

    @Test
    void classifiesStockEqualToMinimumAsLowStock() {
        // Mínimo 10, stock 10 -> Saldo positivo igual al mínimo -> BAJO
        BranchStock igualAlMinimo = BranchStock.create(
                UUID.randomUUID(), "SKU-EQ", "Ibuprofeno", "Analgésicos",
                ProductType.MEDICAMENTO, "Frasco", true, false, true,
                true, new BigDecimal("10.00"), new BigDecimal("10.00"), new BigDecimal("50.00"), null, TODAY);

        assertThat(igualAlMinimo.stockStatus()).isEqualTo(InventoryStockStatus.BAJO);
        assertThat(igualAlMinimo.status()).isEqualTo(BranchStockStatus.BAJO);
    }

    @Test
    void identifiesNormalStockWhenAboveMinimum() {
        // Mínimo 5, stock 14 -> >5 -> NORMAL
        BranchStock normal = BranchStock.create(
                UUID.randomUUID(), "SKU-06", "Meloxicam", "Antiinflamatorios",
                ProductType.MEDICAMENTO, "Caja", true, false, true,
                true, new BigDecimal("14.00"), new BigDecimal("5.00"), new BigDecimal("30.00"), null, TODAY);

        assertThat(normal.stockStatus()).isEqualTo(InventoryStockStatus.NORMAL);
        assertThat(normal.status()).isEqualTo(BranchStockStatus.NORMAL);
    }

    @Test
    void identifiesExpirationAlertsAccordingToThirtyDayThreshold() {
        // Lote vencido ayer
        BranchStock vencido = BranchStock.create(
                UUID.randomUUID(), "SKU-07", "Solución Fisiológica", "Sueros",
                ProductType.INSUMO, "Bolsa", true, false, true,
                true, new BigDecimal("10.00"), new BigDecimal("5.00"), null,
                TODAY.minusDays(1), TODAY);

        assertThat(vencido.expirationStatus()).isEqualTo(InventoryExpirationStatus.VENCIDO);
        assertThat(vencido.status()).isEqualTo(BranchStockStatus.VENCIDO);

        // Lote por vencer en 15 días (<= 30 días)
        BranchStock proximo = BranchStock.create(
                UUID.randomUUID(), "SKU-08", "Ketamina 100mg", "Anestésicos",
                ProductType.MEDICAMENTO, "Frasco", true, true, true,
                true, new BigDecimal("14.00"), new BigDecimal("5.00"), null,
                TODAY.plusDays(15), TODAY);

        assertThat(proximo.expirationStatus()).isEqualTo(InventoryExpirationStatus.PROXIMO_A_VENCER);
        assertThat(proximo.status()).isEqualTo(BranchStockStatus.PROXIMO_A_VENCER);

        // Lote con vencimiento lejano (6 meses)
        BranchStock vigente = BranchStock.create(
                UUID.randomUUID(), "SKU-09", "Cefalexina", "Antibióticos",
                ProductType.MEDICAMENTO, "Frasco", true, true, true,
                true, new BigDecimal("20.00"), new BigDecimal("10.00"), null,
                TODAY.plusMonths(6), TODAY);

        assertThat(vigente.expirationStatus()).isEqualTo(InventoryExpirationStatus.VIGENTE);
        assertThat(vigente.status()).isEqualTo(BranchStockStatus.NORMAL);
    }
}
