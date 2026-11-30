package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.PhysicalInventoryCountRepository;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountDetail;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountItemDetail;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountPage;
import com.petcare.enterprise.inventory.application.PhysicalInventoryCountUseCase.PhysicalCountSummary;
import java.sql.Date;
import java.sql.Timestamp;
import java.sql.Types;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcPhysicalInventoryCountRepositoryAdapter implements PhysicalInventoryCountRepository {

    private final NamedParameterJdbcTemplate jdbc;

    JdbcPhysicalInventoryCountRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Optional<PhysicalCountDetail> findByClientRequestId(UUID tenantId, UUID clientRequestId) {
        String sql = """
                SELECT id FROM inventory_physical_counts
                WHERE tenant_id = :tenantId AND client_request_id = :clientRequestId
                """;
        var ids = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId)
                        .addValue("clientRequestId", clientRequestId),
                (rs, rowNum) -> rs.getObject("id", UUID.class));
        if (ids.isEmpty()) {
            return Optional.empty();
        }
        return findDetailUnchecked(tenantId, ids.get(0));
    }

    @Override
    public Optional<PhysicalCountDetail> findById(UUID tenantId, UUID userId, boolean isAdmin, UUID countId) {
        String accessClause = isAdmin
                ? ""
                : """
                  AND EXISTS (
                      SELECT 1 FROM user_branches ub
                      WHERE ub.tenant_id = c.tenant_id
                        AND ub.user_id = :userId
                        AND ub.branch_id = c.branch_id
                  )
                  """;
        String sql = """
                SELECT c.id
                FROM inventory_physical_counts c
                WHERE c.tenant_id = :tenantId
                  AND c.id = :countId
                """ + accessClause;
        var ids = jdbc.query(
                sql,
                new MapSqlParameterSource()
                        .addValue("tenantId", tenantId)
                        .addValue("userId", userId)
                        .addValue("countId", countId),
                (rs, rowNum) -> rs.getObject("id", UUID.class));
        if (ids.isEmpty()) {
            return Optional.empty();
        }
        return findDetailUnchecked(tenantId, countId);
    }

    private Optional<PhysicalCountDetail> findDetailUnchecked(UUID tenantId, UUID countId) {
        String headerSql = """
                SELECT
                    c.id,
                    c.branch_id,
                    b.name AS branch_name,
                    c.user_id,
                    btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS user_full_name,
                    c.reason,
                    c.total_items,
                    c.items_with_difference,
                    c.occurred_at
                FROM inventory_physical_counts c
                JOIN branches b ON b.tenant_id = c.tenant_id AND b.id = c.branch_id
                LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
                WHERE c.tenant_id = :tenantId AND c.id = :countId
                """;
        var headers = jdbc.query(headerSql, new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("countId", countId), (rs, rowNum) -> {
            Timestamp occurred = rs.getTimestamp("occurred_at");
            String fullName = rs.getString("user_full_name");
            return new PhysicalCountSummary(
                    rs.getObject("id", UUID.class),
                    rs.getObject("branch_id", UUID.class),
                    rs.getString("branch_name"),
                    rs.getObject("user_id", UUID.class),
                    fullName != null && !fullName.isBlank() ? fullName : null,
                    rs.getString("reason"),
                    rs.getInt("total_items"),
                    rs.getInt("items_with_difference"),
                    occurred != null ? occurred.toInstant() : null);
        });
        if (headers.isEmpty()) {
            return Optional.empty();
        }
        PhysicalCountSummary h = headers.get(0);

        String itemsSql = """
                SELECT
                    i.id,
                    i.product_id,
                    p.sku AS product_sku,
                    p.name AS product_name,
                    p.unit_of_measure,
                    i.batch_id,
                    pb.batch_number,
                    pb.expiration_date,
                    i.system_quantity,
                    i.counted_quantity,
                    i.difference_quantity,
                    i.movement_id
                FROM inventory_physical_count_items i
                JOIN products p ON p.tenant_id = i.tenant_id AND p.id = i.product_id
                LEFT JOIN product_batches pb ON pb.tenant_id = i.tenant_id AND pb.id = i.batch_id
                WHERE i.tenant_id = :tenantId AND i.physical_count_id = :countId
                ORDER BY lower(p.name) ASC, pb.batch_number ASC NULLS FIRST, i.id ASC
                """;
        List<PhysicalCountItemDetail> items = jdbc.query(itemsSql, new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("countId", countId), (rs, rowNum) -> {
            Date exp = rs.getDate("expiration_date");
            return new PhysicalCountItemDetail(
                    rs.getObject("id", UUID.class),
                    rs.getObject("product_id", UUID.class),
                    rs.getString("product_sku"),
                    rs.getString("product_name"),
                    rs.getString("unit_of_measure"),
                    rs.getObject("batch_id", UUID.class),
                    rs.getString("batch_number"),
                    exp != null ? exp.toLocalDate() : null,
                    rs.getBigDecimal("system_quantity"),
                    rs.getBigDecimal("counted_quantity"),
                    rs.getBigDecimal("difference_quantity"),
                    rs.getObject("movement_id", UUID.class));
        });

        return Optional.of(new PhysicalCountDetail(
                h.id(),
                h.branchId(),
                h.branchName(),
                h.userId(),
                h.userFullName(),
                h.reason(),
                h.totalItems(),
                h.itemsWithDifference(),
                h.occurredAt(),
                items));
    }

    @Override
    public PhysicalCountPage searchCounts(UUID tenantId, UUID userId, boolean isAdmin, UUID branchId, int page, int size) {
        String accessClause = isAdmin
                ? ""
                : """
                  AND EXISTS (
                      SELECT 1 FROM user_branches ub
                      WHERE ub.tenant_id = c.tenant_id
                        AND ub.user_id = :userId
                        AND ub.branch_id = c.branch_id
                  )
                  """;
        String base = """
                FROM inventory_physical_counts c
                JOIN branches b ON b.tenant_id = c.tenant_id AND b.id = c.branch_id
                LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.user_id
                WHERE c.tenant_id = :tenantId
                  AND (CAST(:branchId AS UUID) IS NULL OR c.branch_id = CAST(:branchId AS UUID))
                """ + accessClause;

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId, Types.OTHER)
                .addValue("userId", userId, Types.OTHER)
                .addValue("branchId", branchId, Types.OTHER)
                .addValue("limit", size, Types.INTEGER)
                .addValue("offset", page * size, Types.INTEGER);

        Long totalObj = jdbc.queryForObject("SELECT count(*) " + base, params, Long.class);
        long totalElements = totalObj != null ? totalObj : 0L;

        String sql = """
                SELECT
                    c.id,
                    c.branch_id,
                    b.name AS branch_name,
                    c.user_id,
                    btrim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS user_full_name,
                    c.reason,
                    c.total_items,
                    c.items_with_difference,
                    c.occurred_at
                """ + base + " ORDER BY c.occurred_at DESC, c.id DESC LIMIT :limit OFFSET :offset";

        List<PhysicalCountSummary> content = totalElements == 0L
                ? List.of()
                : jdbc.query(sql, params, (rs, rowNum) -> {
            Timestamp occurred = rs.getTimestamp("occurred_at");
            String fullName = rs.getString("user_full_name");
            return new PhysicalCountSummary(
                    rs.getObject("id", UUID.class),
                    rs.getObject("branch_id", UUID.class),
                    rs.getString("branch_name"),
                    rs.getObject("user_id", UUID.class),
                    fullName != null && !fullName.isBlank() ? fullName : null,
                    rs.getString("reason"),
                    rs.getInt("total_items"),
                    rs.getInt("items_with_difference"),
                    occurred != null ? occurred.toInstant() : null);
        });

        int totalPages = totalElements == 0L ? 0 : (int) Math.ceil((double) totalElements / size);
        return new PhysicalCountPage(content, page, size, totalElements, totalPages);
    }

    @Override
    public void insertCountHeader(NewPhysicalCountRecord record) {
        String sql = """
                INSERT INTO inventory_physical_counts (
                    id, tenant_id, branch_id, user_id, client_request_id,
                    reason, total_items, items_with_difference, occurred_at, created_at
                ) VALUES (
                    :id, :tenantId, :branchId, :userId, :clientRequestId,
                    :reason, :totalItems, :itemsWithDifference, :occurredAt, :createdAt
                )
                """;
        jdbc.update(sql, new MapSqlParameterSource()
                .addValue("id", record.id())
                .addValue("tenantId", record.tenantId())
                .addValue("branchId", record.branchId())
                .addValue("userId", record.userId())
                .addValue("clientRequestId", record.clientRequestId())
                .addValue("reason", record.reason())
                .addValue("totalItems", record.totalItems())
                .addValue("itemsWithDifference", record.itemsWithDifference())
                .addValue("occurredAt", Timestamp.from(record.occurredAt()))
                .addValue("createdAt", Timestamp.from(record.occurredAt())));
    }

    @Override
    public void insertCountItems(List<NewPhysicalCountItemRecord> items) {
        String sql = """
                INSERT INTO inventory_physical_count_items (
                    id, tenant_id, physical_count_id, branch_id, product_id, batch_id,
                    system_quantity, counted_quantity, difference_quantity, movement_id, created_at
                ) VALUES (
                    :id, :tenantId, :physicalCountId, :branchId, :productId, :batchId,
                    :systemQuantity, :countedQuantity, :differenceQuantity, :movementId, :createdAt
                )
                """;
        MapSqlParameterSource[] batch = items.stream()
                .map(i -> new MapSqlParameterSource()
                        .addValue("id", i.id())
                        .addValue("tenantId", i.tenantId())
                        .addValue("physicalCountId", i.physicalCountId())
                        .addValue("branchId", i.branchId())
                        .addValue("productId", i.productId())
                        .addValue("batchId", i.batchId())
                        .addValue("systemQuantity", i.systemQuantity())
                        .addValue("countedQuantity", i.countedQuantity())
                        .addValue("differenceQuantity", i.differenceQuantity())
                        .addValue("movementId", i.movementId())
                        .addValue("createdAt", Timestamp.from(i.createdAt())))
                .toArray(MapSqlParameterSource[]::new);
        jdbc.batchUpdate(sql, batch);
    }
}
