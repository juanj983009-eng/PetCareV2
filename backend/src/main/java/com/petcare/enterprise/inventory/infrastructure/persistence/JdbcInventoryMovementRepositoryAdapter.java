package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.InventoryMovementRepository;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementItem;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementPage;
import com.petcare.enterprise.inventory.application.InventoryMovementUseCase.InventoryMovementQuery;
import com.petcare.enterprise.inventory.domain.InventoryMovement;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.Timestamp;
import java.sql.Types;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcInventoryMovementRepositoryAdapter implements InventoryMovementRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcInventoryMovementRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public InventoryMovementPage searchMovements(
            UUID tenantId,
            UUID userId,
            boolean isAdmin,
            InventoryMovementQuery query) {

        String accessClause = isAdmin
                ? ""
                : """
                  AND EXISTS (
                      SELECT 1 FROM user_branches ub
                      WHERE ub.tenant_id = m.tenant_id
                        AND ub.user_id = :userId
                        AND ub.branch_id = m.branch_id
                  )
                  """;

        String baseFromAndWhere = """
                FROM inventory_movements m
                JOIN branches b
                  ON b.tenant_id = m.tenant_id AND b.id = m.branch_id
                JOIN products p
                  ON p.tenant_id = m.tenant_id AND p.id = m.product_id
                LEFT JOIN product_batches pb
                  ON pb.tenant_id = m.tenant_id AND pb.id = m.batch_id
                LEFT JOIN users u
                  ON u.tenant_id = m.tenant_id AND u.id = m.user_id
                WHERE m.tenant_id = :tenantId
                  AND (CAST(:branchId AS UUID) IS NULL OR m.branch_id = CAST(:branchId AS UUID))
                  AND (CAST(:productId AS UUID) IS NULL OR m.product_id = CAST(:productId AS UUID))
                  AND (CAST(:startDate AS DATE) IS NULL OR (m.occurred_at AT TIME ZONE b.time_zone)::date >= :startDate)
                  AND (CAST(:endDate AS DATE) IS NULL OR (m.occurred_at AT TIME ZONE b.time_zone)::date <= :endDate)
                """ + accessClause;

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("userId", userId, Types.OTHER)
                .addValue("branchId", query.branchId(), Types.OTHER)
                .addValue("productId", query.productId(), Types.OTHER)
                .addValue("startDate", query.startDate() != null ? Date.valueOf(query.startDate()) : null, Types.DATE)
                .addValue("endDate", query.endDate() != null ? Date.valueOf(query.endDate()) : null, Types.DATE)
                .addValue("limit", query.size(), Types.INTEGER)
                .addValue("offset", query.page() * query.size(), Types.INTEGER);

        Long totalObj = jdbc.queryForObject("SELECT count(*) " + baseFromAndWhere, params, Long.class);
        long totalElements = totalObj != null ? totalObj : 0L;

        String selectSql = """
                SELECT
                    m.id,
                    m.branch_id,
                    b.name AS branch_name,
                    m.product_id,
                    p.sku AS product_sku,
                    p.name AS product_name,
                    p.unit_of_measure,
                    m.batch_id,
                    pb.batch_number,
                    pb.expiration_date,
                    m.type,
                    m.quantity,
                    m.sign,
                    m.occurred_at,
                    m.reference_type,
                    m.reference_id,
                    m.user_id,
                    btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS user_full_name,
                    m.notes
                """
                + baseFromAndWhere
                + " ORDER BY m.occurred_at DESC, m.id DESC LIMIT :limit OFFSET :offset";

        List<InventoryMovementItem> content = totalElements == 0L
                ? List.of()
                : jdbc.query(selectSql, params, (rs, rowNum) -> {
            Date exp = rs.getDate("expiration_date");
            Timestamp occurred = rs.getTimestamp("occurred_at");
            String fullName = rs.getString("user_full_name");
            return new InventoryMovementItem(
                    rs.getObject("id", UUID.class),
                    rs.getObject("branch_id", UUID.class),
                    rs.getString("branch_name"),
                    rs.getObject("product_id", UUID.class),
                    rs.getString("product_sku"),
                    rs.getString("product_name"),
                    rs.getString("unit_of_measure"),
                    rs.getObject("batch_id", UUID.class),
                    rs.getString("batch_number"),
                    exp != null ? exp.toLocalDate() : null,
                    rs.getString("type"),
                    rs.getBigDecimal("quantity"),
                    rs.getInt("sign"),
                    occurred != null ? occurred.toInstant() : null,
                    rs.getString("reference_type"),
                    rs.getObject("reference_id", UUID.class),
                    rs.getObject("user_id", UUID.class),
                    fullName != null && !fullName.isBlank() ? fullName : null,
                    rs.getString("notes"));
        });

        int totalPages = totalElements == 0L
                ? 0
                : (int) Math.ceil((double) totalElements / query.size());

        return new InventoryMovementPage(content, query.page(), query.size(), totalElements, totalPages);
    }

    @Override
    public void adjustBatchQuantity(UUID batchId, BigDecimal signedDelta, boolean markExhaustedWhenZero) {
        String sql = """
                UPDATE product_batches
                SET available_quantity = available_quantity + :delta,
                    status = CASE
                        WHEN :markExhausted AND (available_quantity + :delta) <= 0 THEN 'AGOTADO'
                        WHEN (available_quantity + :delta) > 0 AND status = 'AGOTADO' THEN 'ACTIVO'
                        ELSE status
                    END,
                    updated_at = now()
                WHERE id = :batchId
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("batchId", batchId)
                .addValue("delta", signedDelta)
                .addValue("markExhausted", markExhaustedWhenZero));
    }

    @Override
    public void adjustBranchStock(UUID tenantId, UUID branchId, UUID productId, BigDecimal signedDelta) {
        String sql = """
                UPDATE branch_inventories
                SET current_stock = current_stock + :delta,
                    version = version + 1,
                    updated_at = now()
                WHERE tenant_id = :tenantId
                  AND branch_id = :branchId
                  AND product_id = :productId
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("branchId", branchId)
                .addValue("productId", productId)
                .addValue("delta", signedDelta));
    }

    @Override
    public void recordMovement(InventoryMovement movement) {
        String sql = """
                INSERT INTO inventory_movements (
                    id, tenant_id, branch_id, product_id, batch_id,
                    type, quantity, sign, occurred_at, reference_type,
                    reference_id, user_id, notes, created_at
                ) VALUES (
                    :id, :tenantId, :branchId, :productId, :batchId,
                    :type, :quantity, :sign, :occurredAt, :referenceType,
                    :referenceId, :userId, :notes, :createdAt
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
