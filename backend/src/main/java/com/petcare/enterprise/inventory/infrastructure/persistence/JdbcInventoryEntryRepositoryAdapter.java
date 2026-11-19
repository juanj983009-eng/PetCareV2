package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.InventoryEntryRepository;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcInventoryEntryRepositoryAdapter implements InventoryEntryRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcInventoryEntryRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<ProductStockInfo> findProduct(UUID tenantId, UUID productId) {
        String sql = """
                SELECT id, tenant_id, sku, name, active, requires_batch, unit_of_measure
                FROM products
                WHERE tenant_id = :tenantId AND id = :productId
                """;
        var results = jdbc.query(sql, Map.of("tenantId", tenantId, "productId", productId), (rs, rowNum) ->
                new ProductStockInfo(
                        rs.getObject("id", UUID.class),
                        rs.getObject("tenant_id", UUID.class),
                        rs.getString("sku"),
                        rs.getString("name"),
                        rs.getBoolean("active"),
                        rs.getBoolean("requires_batch"),
                        rs.getString("unit_of_measure")));
        return results.isEmpty() ? Optional.empty() : Optional.of(results.get(0));
    }

    @Override
    public Optional<BatchStockInfo> findBatchForUpdate(UUID tenantId, UUID branchId, UUID productId, String batchNumber) {
        String sql = """
                SELECT id, tenant_id, branch_id, product_id, batch_number, expiration_date, initial_quantity, available_quantity, status
                FROM product_batches
                WHERE tenant_id = :tenantId AND branch_id = :branchId AND product_id = :productId AND batch_number = :batchNumber
                FOR UPDATE
                """;
        var results = jdbc.query(sql, Map.of(
                "tenantId", tenantId,
                "branchId", branchId,
                "productId", productId,
                "batchNumber", batchNumber), (rs, rowNum) -> {
            Date exp = rs.getDate("expiration_date");
            return new BatchStockInfo(
                    rs.getObject("id", UUID.class),
                    rs.getObject("tenant_id", UUID.class),
                    rs.getObject("branch_id", UUID.class),
                    rs.getObject("product_id", UUID.class),
                    rs.getString("batch_number"),
                    exp != null ? exp.toLocalDate() : null,
                    rs.getBigDecimal("initial_quantity"),
                    rs.getBigDecimal("available_quantity"),
                    rs.getString("status"));
        });
        return results.isEmpty() ? Optional.empty() : Optional.of(results.get(0));
    }

    @Override
    public UUID createBatch(
            UUID tenantId,
            UUID branchId,
            UUID productId,
            String batchNumber,
            LocalDate entryDate,
            LocalDate expirationDate,
            BigDecimal quantity) {
        UUID id = UUID.randomUUID();
        String sql = """
                INSERT INTO product_batches (
                    id, tenant_id, branch_id, product_id, batch_number,
                    entry_date, expiration_date, initial_quantity, available_quantity, status, created_at, updated_at
                ) VALUES (
                    :id, :tenantId, :branchId, :productId, :batchNumber,
                    :entryDate, :expirationDate, :quantity, :quantity, 'ACTIVO', now(), now()
                )
                """;
        var params = new MapSqlParameterSource()
                .addValue("id", id)
                .addValue("tenantId", tenantId)
                .addValue("branchId", branchId)
                .addValue("productId", productId)
                .addValue("batchNumber", batchNumber)
                .addValue("entryDate", Date.valueOf(entryDate))
                .addValue("expirationDate", expirationDate != null ? Date.valueOf(expirationDate) : null)
                .addValue("quantity", quantity);
        jdbc.update(sql, params);
        return id;
    }

    @Override
    public void updateBatchQuantity(UUID batchId, BigDecimal addedQuantity) {
        String sql = """
                UPDATE product_batches
                SET initial_quantity = initial_quantity + :addedQuantity,
                    available_quantity = available_quantity + :addedQuantity,
                    status = 'ACTIVO',
                    updated_at = now()
                WHERE id = :batchId
                """;
        jdbc.update(sql, Map.of("batchId", batchId, "addedQuantity", addedQuantity));
    }

    @Override
    public StockUpsertResult upsertStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal quantity) {
        UUID newId = UUID.randomUUID();
        String sql = """
                INSERT INTO branch_inventories (
                    id, tenant_id, branch_id, product_id, current_stock, minimum_stock, maximum_stock, version, created_at, updated_at
                ) VALUES (
                    :id, :tenantId, :branchId, :productId, :quantity, 0, null, 0, now(), now()
                )
                ON CONFLICT (tenant_id, branch_id, product_id)
                DO UPDATE SET
                    current_stock = branch_inventories.current_stock + EXCLUDED.current_stock,
                    version = branch_inventories.version + 1,
                    updated_at = now()
                RETURNING id, (current_stock - :quantity) AS previous_stock, current_stock AS new_stock
                """;
        var params = new MapSqlParameterSource()
                .addValue("id", newId)
                .addValue("tenantId", tenantId)
                .addValue("branchId", branchId)
                .addValue("productId", productId)
                .addValue("quantity", quantity);

        return jdbc.queryForObject(sql, params, (rs, rowNum) -> new StockUpsertResult(
                rs.getObject("id", UUID.class),
                rs.getBigDecimal("previous_stock"),
                rs.getBigDecimal("new_stock")));
    }

    @Override
    public void recordMovement(InventoryMovement movement) {
        String sql = """
                INSERT INTO inventory_movements (
                    id, tenant_id, branch_id, product_id, batch_id, type,
                    quantity, sign, occurred_at, reference_type, reference_id, user_id, notes, created_at
                ) VALUES (
                    :id, :tenantId, :branchId, :productId, :batchId, :type,
                    :quantity, :sign, :occurredAt, :referenceType, :referenceId, :userId, :notes, :createdAt
                )
                """;
        var params = new MapSqlParameterSource()
                .addValue("id", movement.id())
                .addValue("tenantId", movement.tenantId())
                .addValue("branchId", movement.branchId())
                .addValue("productId", movement.productId())
                .addValue("batchId", movement.batchId())
                .addValue("type", movement.type().name())
                .addValue("quantity", movement.quantity())
                .addValue("sign", movement.sign())
                .addValue("occurredAt", Timestamp.from(movement.occurredAt()))
                .addValue("referenceType", movement.referenceType())
                .addValue("referenceId", movement.referenceId())
                .addValue("userId", movement.userId())
                .addValue("notes", movement.notes())
                .addValue("createdAt", Timestamp.from(movement.createdAt()));
        jdbc.update(sql, params);
    }
}
