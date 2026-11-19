package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.InventoryConsumptionRepository;
import com.petcare.enterprise.inventory.application.InventoryConsumptionUseCase.AvailableBatchSummary;
import com.petcare.enterprise.inventory.application.InventoryEntryRepository.BatchStockInfo;
import com.petcare.enterprise.inventory.application.InventoryEntryRepository.ProductStockInfo;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.EmptyResultDataAccessException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
public class JdbcInventoryConsumptionRepositoryAdapter implements InventoryConsumptionRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public JdbcInventoryConsumptionRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<ProductStockInfo> findProduct(UUID tenantId, UUID productId) {
        String sql = """
                SELECT id, tenant_id, sku, name, active, requires_batch, unit_of_measure
                FROM products
                WHERE tenant_id = :tenant_id AND id = :product_id
                """;
        try {
            ProductStockInfo info = jdbc.queryForObject(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("tenant_id", tenantId)
                            .addValue("product_id", productId),
                    (rs, rowNum) -> new ProductStockInfo(
                            rs.getObject("id", UUID.class),
                            rs.getObject("tenant_id", UUID.class),
                            rs.getString("sku"),
                            rs.getString("name"),
                            rs.getBoolean("active"),
                            rs.getBoolean("requires_batch"),
                            rs.getString("unit_of_measure")));
            return Optional.ofNullable(info);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    @Override
    public Optional<StockBalanceInfo> lockStockForUpdate(UUID tenantId, UUID branchId, UUID productId) {
        String sql = """
                SELECT id, tenant_id, branch_id, product_id, current_stock, version
                FROM branch_inventories
                WHERE tenant_id = :tenant_id AND branch_id = :branch_id AND product_id = :product_id
                FOR UPDATE
                """;
        try {
            StockBalanceInfo stock = jdbc.queryForObject(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("tenant_id", tenantId)
                            .addValue("branch_id", branchId)
                            .addValue("product_id", productId),
                    (rs, rowNum) -> new StockBalanceInfo(
                            rs.getObject("id", UUID.class),
                            rs.getObject("tenant_id", UUID.class),
                            rs.getObject("branch_id", UUID.class),
                            rs.getObject("product_id", UUID.class),
                            rs.getBigDecimal("current_stock"),
                            rs.getLong("version")));
            return Optional.ofNullable(stock);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    @Override
    public void decrementStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity) {
        String sql = """
                UPDATE branch_inventories
                SET current_stock = current_stock - :quantity,
                    version = version + 1,
                    updated_at = now()
                WHERE tenant_id = :tenant_id AND branch_id = :branch_id AND product_id = :product_id
                """;
        jdbc.update(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("branch_id", branchId)
                        .addValue("product_id", productId)
                        .addValue("quantity", quantity));
    }

    @Override
    public Optional<BatchStockInfo> lockBatchForUpdate(
            UUID tenantId, UUID branchId, UUID productId, UUID batchId) {
        String sql = """
                SELECT id, tenant_id, branch_id, product_id, batch_number, expiration_date,
                       initial_quantity, available_quantity, status
                FROM product_batches
                WHERE tenant_id = :tenant_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                  AND id = :batch_id
                FOR UPDATE
                """;
        try {
            BatchStockInfo batch = jdbc.queryForObject(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("tenant_id", tenantId)
                            .addValue("branch_id", branchId)
                            .addValue("product_id", productId)
                            .addValue("batch_id", batchId),
                    (rs, rowNum) -> new BatchStockInfo(
                            rs.getObject("id", UUID.class),
                            rs.getObject("tenant_id", UUID.class),
                            rs.getObject("branch_id", UUID.class),
                            rs.getObject("product_id", UUID.class),
                            rs.getString("batch_number"),
                            rs.getDate("expiration_date") != null ? rs.getDate("expiration_date").toLocalDate() : null,
                            rs.getBigDecimal("initial_quantity"),
                            rs.getBigDecimal("available_quantity"),
                            rs.getString("status")));
            return Optional.ofNullable(batch);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    @Override
    public List<BatchStockInfo> lockAvailableBatchesForUpdate(UUID tenantId, UUID branchId, UUID productId) {
        String sql = """
                SELECT id, tenant_id, branch_id, product_id, batch_number, expiration_date,
                       initial_quantity, available_quantity, status
                FROM product_batches
                WHERE tenant_id = :tenant_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                  AND status = 'ACTIVO'
                  AND available_quantity > 0
                ORDER BY expiration_date ASC NULLS LAST, created_at ASC, id ASC
                FOR UPDATE
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("branch_id", branchId)
                        .addValue("product_id", productId),
                (rs, rowNum) -> new BatchStockInfo(
                        rs.getObject("id", UUID.class),
                        rs.getObject("tenant_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getObject("product_id", UUID.class),
                        rs.getString("batch_number"),
                        rs.getDate("expiration_date") != null ? rs.getDate("expiration_date").toLocalDate() : null,
                        rs.getBigDecimal("initial_quantity"),
                        rs.getBigDecimal("available_quantity"),
                        rs.getString("status")));
    }

    @Override
    public void decrementBatchQuantity(UUID batchId, BigDecimal quantity, String newStatus) {
        String sql = """
                UPDATE product_batches
                SET available_quantity = available_quantity - :quantity,
                    status = :new_status,
                    updated_at = now()
                WHERE id = :batch_id
                """;
        jdbc.update(
                sql,
                new MapSqlParameterSource()
                        .addValue("batch_id", batchId)
                        .addValue("quantity", quantity)
                        .addValue("new_status", newStatus));
    }

    @Override
    public void recordMovement(InventoryMovement movement) {
        String sql = """
                INSERT INTO inventory_movements (
                    id, tenant_id, branch_id, product_id, batch_id,
                    type, quantity, sign, occurred_at, reference_type,
                    reference_id, user_id, notes, created_at
                ) VALUES (
                    :id, :tenant_id, :branch_id, :product_id, :batch_id,
                    :type, :quantity, :sign, :occurred_at, :reference_type,
                    :reference_id, :user_id, :notes, :created_at
                )
                """;
        jdbc.update(
                sql,
                new MapSqlParameterSource()
                        .addValue("id", movement.id())
                        .addValue("tenant_id", movement.tenantId())
                        .addValue("branch_id", movement.branchId())
                        .addValue("product_id", movement.productId())
                        .addValue("batch_id", movement.batchId())
                        .addValue("type", movement.type().name())
                        .addValue("quantity", movement.quantity())
                        .addValue("sign", movement.sign())
                        .addValue("occurred_at", Timestamp.from(movement.occurredAt()))
                        .addValue("reference_type", movement.referenceType())
                        .addValue("reference_id", movement.referenceId())
                        .addValue("user_id", movement.userId())
                        .addValue("notes", movement.notes())
                        .addValue("created_at", Timestamp.from(movement.createdAt())));
    }

    @Override
    public Optional<BigDecimal> findCurrentStock(UUID tenantId, UUID branchId, UUID productId) {
        String sql = """
                SELECT current_stock
                FROM branch_inventories
                WHERE tenant_id = :tenant_id AND branch_id = :branch_id AND product_id = :product_id
                """;
        try {
            BigDecimal stock = jdbc.queryForObject(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("tenant_id", tenantId)
                            .addValue("branch_id", branchId)
                            .addValue("product_id", productId),
                    BigDecimal.class);
            return Optional.ofNullable(stock);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    @Override
    public Optional<BatchStockInfo> findBatch(
            UUID tenantId, UUID branchId, UUID productId, UUID batchId) {
        String sql = """
                SELECT id, tenant_id, branch_id, product_id, batch_number, expiration_date,
                       initial_quantity, available_quantity, status
                FROM product_batches
                WHERE tenant_id = :tenant_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                  AND id = :batch_id
                """;
        try {
            BatchStockInfo batch = jdbc.queryForObject(
                    sql,
                    new MapSqlParameterSource()
                            .addValue("tenant_id", tenantId)
                            .addValue("branch_id", branchId)
                            .addValue("product_id", productId)
                            .addValue("batch_id", batchId),
                    (rs, rowNum) -> new BatchStockInfo(
                            rs.getObject("id", UUID.class),
                            rs.getObject("tenant_id", UUID.class),
                            rs.getObject("branch_id", UUID.class),
                            rs.getObject("product_id", UUID.class),
                            rs.getString("batch_number"),
                            rs.getDate("expiration_date") != null ? rs.getDate("expiration_date").toLocalDate() : null,
                            rs.getBigDecimal("initial_quantity"),
                            rs.getBigDecimal("available_quantity"),
                            rs.getString("status")));
            return Optional.ofNullable(batch);
        } catch (EmptyResultDataAccessException ex) {
            return Optional.empty();
        }
    }

    @Override
    public List<AvailableBatchSummary> findAvailableBatches(
            UUID tenantId, UUID branchId, UUID productId, LocalDate today) {
        String sql = """
                SELECT id, batch_number, expiration_date, available_quantity, status
                FROM product_batches
                WHERE tenant_id = :tenant_id
                  AND branch_id = :branch_id
                  AND product_id = :product_id
                  AND status = 'ACTIVO'
                  AND available_quantity > 0
                  AND (expiration_date IS NULL OR expiration_date >= :today)
                ORDER BY expiration_date ASC NULLS LAST, created_at ASC, id ASC
                """;
        return jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenant_id", tenantId)
                        .addValue("branch_id", branchId)
                        .addValue("product_id", productId)
                        .addValue("today", Date.valueOf(today)),
                (rs, rowNum) -> new AvailableBatchSummary(
                        rs.getObject("id", UUID.class),
                        rs.getString("batch_number"),
                        rs.getDate("expiration_date") != null ? rs.getDate("expiration_date").toLocalDate() : null,
                        rs.getBigDecimal("available_quantity"),
                        rs.getString("status")));
    }
}
