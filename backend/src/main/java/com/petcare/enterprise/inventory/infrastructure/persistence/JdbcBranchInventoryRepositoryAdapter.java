package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.BranchAlertsSummary;
import com.petcare.enterprise.inventory.application.BranchInventoryRepository;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.BranchStockSearch;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.SortDirection;
import com.petcare.enterprise.inventory.application.BranchInventoryUseCase.SortField;
import com.petcare.enterprise.inventory.application.BranchStockPage;
import com.petcare.enterprise.inventory.application.BranchTenantInfo;
import com.petcare.enterprise.inventory.application.ExpiredBatchCandidate;
import com.petcare.enterprise.inventory.application.InventoryBranchOption;
import com.petcare.enterprise.inventory.application.InventorySummary;
import com.petcare.enterprise.inventory.domain.BranchStock;
import com.petcare.enterprise.inventory.domain.BranchStockStatus;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.math.BigDecimal;
import java.sql.Date;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Repository;

@Repository
class JdbcBranchInventoryRepositoryAdapter implements BranchInventoryRepository {

    private static final String BASE_STOCK_CTE = """
            WITH batch_summary AS (
                SELECT
                    product_id,
                    min(expiration_date) AS earliest_expiration,
                    count(*) FILTER (WHERE expiration_date < :today) AS expired_batch_count,
                    count(*) FILTER (WHERE expiration_date >= :today AND expiration_date <= :expiryLimit) AS near_expiry_batch_count
                FROM product_batches
                WHERE tenant_id = :tenantId
                  AND branch_id = :branchId
                  AND status IN ('ACTIVO', 'VENCIDO')
                  AND available_quantity > 0
                  AND expiration_date IS NOT NULL
                GROUP BY product_id
            ),
            stock_rows AS (
                SELECT
                    p.id AS product_id,
                    p.sku AS sku,
                    p.name AS name,
                    p.category AS category,
                    p.type AS type,
                    p.unit_of_measure AS unit_of_measure,
                    p.requires_batch AS requires_batch,
                    p.requires_prescription AS requires_prescription,
                    p.active AS product_active,
                    bi.id IS NOT NULL AS has_inventory,
                    bi.current_stock AS current_stock,
                    bi.minimum_stock AS minimum_stock,
                    bi.maximum_stock AS maximum_stock,
                    bs.earliest_expiration AS applicable_expiration,
                    COALESCE(bs.expired_batch_count, 0) AS expired_batch_count,
                    COALESCE(bs.near_expiry_batch_count, 0) AS near_expiry_batch_count,
                    CASE
                        WHEN bi.id IS NULL THEN 'SIN_EXISTENCIAS'
                        WHEN bi.current_stock <= 0 THEN 'AGOTADO'
                        WHEN bi.minimum_stock > 0 AND bi.current_stock <= (bi.minimum_stock * 0.30) THEN 'CRITICO'
                        WHEN bi.minimum_stock > 0 AND bi.current_stock <= bi.minimum_stock THEN 'BAJO'
                        ELSE 'NORMAL'
                    END AS stock_status,
                    CASE
                        WHEN bs.earliest_expiration IS NULL THEN 'NO_APLICA'
                        WHEN bs.expired_batch_count > 0 OR bs.earliest_expiration < :today THEN 'VENCIDO'
                        WHEN bs.near_expiry_batch_count > 0 OR bs.earliest_expiration <= :expiryLimit THEN 'PROXIMO_A_VENCER'
                        ELSE 'VIGENTE'
                    END AS expiration_status,
                    CASE
                        WHEN bi.id IS NULL THEN 'SIN_EXISTENCIAS'
                        WHEN bs.expired_batch_count > 0 OR (bs.earliest_expiration IS NOT NULL AND bs.earliest_expiration < :today) THEN 'VENCIDO'
                        WHEN bi.current_stock <= 0 THEN 'AGOTADO'
                        WHEN bi.minimum_stock > 0 AND bi.current_stock <= (bi.minimum_stock * 0.30) THEN 'CRITICO'
                        WHEN bs.near_expiry_batch_count > 0 OR (bs.earliest_expiration IS NOT NULL AND bs.earliest_expiration <= :expiryLimit) THEN 'PROXIMO_A_VENCER'
                        WHEN bi.minimum_stock > 0 AND bi.current_stock <= bi.minimum_stock THEN 'BAJO'
                        ELSE 'NORMAL'
                    END AS computed_status
                FROM products p
                LEFT JOIN branch_inventories bi
                    ON bi.tenant_id = p.tenant_id
                   AND bi.branch_id = :branchId
                   AND bi.product_id = p.id
                LEFT JOIN batch_summary bs
                    ON bs.product_id = p.id
                WHERE p.tenant_id = :tenantId
            )
            """;

    private final NamedParameterJdbcTemplate jdbc;

    JdbcBranchInventoryRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<InventoryBranchOption> findAccessibleBranches(UUID tenantId, UUID actorUserId, boolean isAdmin) {
        if (isAdmin) {
            return jdbc.query("""
                    SELECT id, name, time_zone, active
                    FROM branches
                    WHERE tenant_id = :tenantId AND active = true
                    ORDER BY lower(name) ASC, id ASC
                    """,
                    Map.of("tenantId", tenantId),
                    this::mapBranchOption);
        }

        return jdbc.query("""
                SELECT b.id, b.name, b.time_zone, b.active
                FROM branches b
                JOIN user_branches ub
                  ON ub.tenant_id = b.tenant_id AND ub.branch_id = b.id
                WHERE b.tenant_id = :tenantId
                  AND ub.user_id = :userId
                  AND b.active = true
                ORDER BY lower(b.name) ASC, b.id ASC
                """,
                Map.of("tenantId", tenantId, "userId", actorUserId),
                this::mapBranchOption);
    }

    @Override
    public Optional<InventoryBranchOption> findBranch(UUID tenantId, UUID branchId) {
        List<InventoryBranchOption> results = jdbc.query("""
                SELECT id, name, time_zone, active
                FROM branches
                WHERE tenant_id = :tenantId AND id = :branchId AND active = true
                """,
                Map.of("tenantId", tenantId, "branchId", branchId),
                this::mapBranchOption);

        return results.isEmpty() ? Optional.empty() : Optional.of(results.get(0));
    }

    @Override
    public boolean hasBranchAccess(UUID tenantId, UUID actorUserId, UUID branchId, boolean isAdmin) {
        if (isAdmin) {
            return true;
        }

        Integer count = jdbc.queryForObject("""
                SELECT count(*)
                FROM user_branches
                WHERE tenant_id = :tenantId AND user_id = :userId AND branch_id = :branchId
                """,
                Map.of("tenantId", tenantId, "userId", actorUserId, "branchId", branchId),
                Integer.class);

        return count != null && count > 0;
    }

    @Override
    public boolean isAdministrator(UUID tenantId, UUID actorUserId) {
        Integer count = jdbc.queryForObject("""
                SELECT count(*)
                FROM user_roles ur
                JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
                WHERE ur.tenant_id = :tenantId AND ur.user_id = :userId AND upper(r.name) = 'ADMINISTRADOR'
                """,
                Map.of("tenantId", tenantId, "userId", actorUserId),
                Integer.class);

        return count != null && count > 0;
    }

    @Override
    public BranchStockPage queryStocks(UUID tenantId, UUID branchId, BranchStockSearch search, LocalDate today) {
        LocalDate expiryLimit = today.plusDays(BranchStock.EXPIRATION_THRESHOLD_DAYS);
        long offset = (long) search.page() * search.size();

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("branchId", branchId)
                .addValue("today", Date.valueOf(today))
                .addValue("expiryLimit", Date.valueOf(expiryLimit))
                .addValue("limit", search.size())
                .addValue("offset", offset);

        // 1. Obtener métricas / summary global de la sucursal para los productos de la clínica
        String summarySql = BASE_STOCK_CTE + """
                SELECT
                    count(*) AS total_count,
                    count(*) FILTER (WHERE stock_status = 'NORMAL') AS normal_count,
                    count(*) FILTER (WHERE stock_status = 'BAJO') AS low_count,
                    count(*) FILTER (WHERE stock_status = 'CRITICO') AS critical_count,
                    count(*) FILTER (WHERE stock_status = 'AGOTADO') AS out_of_stock_count,
                    count(*) FILTER (WHERE stock_status = 'SIN_EXISTENCIAS') AS without_inv_count,
                    (
                        SELECT count(*)
                        FROM product_batches pb
                        WHERE pb.tenant_id = :tenantId
                          AND pb.branch_id = :branchId
                          AND pb.status IN ('ACTIVO', 'VENCIDO')
                          AND pb.available_quantity > 0
                          AND pb.expiration_date IS NOT NULL
                          AND pb.expiration_date >= :today
                          AND pb.expiration_date <= :expiryLimit
                    ) AS near_expiry_count,
                    (
                        SELECT count(*)
                        FROM product_batches pb
                        WHERE pb.tenant_id = :tenantId
                          AND pb.branch_id = :branchId
                          AND pb.status IN ('ACTIVO', 'VENCIDO')
                          AND pb.available_quantity > 0
                          AND pb.expiration_date IS NOT NULL
                          AND pb.expiration_date < :today
                    ) AS expired_count
                FROM stock_rows
                """;

        InventorySummary summary = jdbc.queryForObject(summarySql, params, (rs, rowNum) -> {
            long total = rs.getLong("total_count");
            long normal = rs.getLong("normal_count");
            long low = rs.getLong("low_count");
            long critical = rs.getLong("critical_count");
            long outOfStock = rs.getLong("out_of_stock_count");
            long withoutInv = rs.getLong("without_inv_count");
            long nearExpiryBatches = rs.getLong("near_expiry_count");
            long expiredBatches = rs.getLong("expired_count");
            return new InventorySummary(
                    total,
                    normal,
                    low,
                    critical,
                    outOfStock,
                    withoutInv,
                    nearExpiryBatches,
                    expiredBatches,
                    nearExpiryBatches,
                    expiredBatches,
                    low,
                    critical,
                    outOfStock);
        });

        if (summary == null) {
            summary = new InventorySummary(0, 0, 0, 0, 0, 0, 0, 0);
        }

        // 2. Query de elementos filtrados y paginados
        List<String> conditions = new ArrayList<>();
        if (search.query() != null && !search.query().isBlank()) {
            params.addValue("term", "%" + search.query().trim().toLowerCase(Locale.ROOT) + "%");
            conditions.add("(lower(sku) LIKE :term OR lower(name) LIKE :term OR lower(category) LIKE :term)");
        }

        if (search.status() != null) {
            params.addValue("filterStatus", search.status().name());
            if (search.status() == BranchStockStatus.VENCIDO) {
                conditions.add("(expired_batch_count > 0 OR expiration_status = 'VENCIDO')");
            } else if (search.status() == BranchStockStatus.PROXIMO_A_VENCER) {
                conditions.add("(near_expiry_batch_count > 0 OR expiration_status = 'PROXIMO_A_VENCER')");
            } else if (search.status() == BranchStockStatus.ALERTA_STOCK) {
                conditions.add("stock_status IN ('BAJO', 'CRITICO', 'AGOTADO')");
            } else if (search.status() == BranchStockStatus.ALERTAS_OPERATIVAS) {
                conditions.add("""
                        (stock_status IN ('BAJO', 'CRITICO', 'AGOTADO')
                         OR expired_batch_count > 0
                         OR expiration_status = 'VENCIDO'
                         OR near_expiry_batch_count > 0
                         OR expiration_status = 'PROXIMO_A_VENCER')
                        """);
            } else {
                conditions.add("stock_status = :filterStatus");
            }
        }

        String filterWhereClause = conditions.isEmpty() ? "" : "WHERE " + String.join(" AND ", conditions);

        String countFilteredSql = BASE_STOCK_CTE + """
                SELECT count(*) FROM stock_rows
                """ + filterWhereClause;

        Long totalElements = jdbc.queryForObject(countFilteredSql, params, Long.class);
        long total = totalElements != null ? totalElements : 0L;
        int totalPages = (int) Math.ceil((double) total / (double) search.size());

        if (total == 0) {
            return new BranchStockPage(List.of(), search.page(), search.size(), 0L, 0, summary);
        }

        String orderByClause = buildOrderByClause(search.sortBy(), search.direction());

        String dataSql = BASE_STOCK_CTE + """
                SELECT * FROM stock_rows
                """ + filterWhereClause + " " + orderByClause + " LIMIT :limit OFFSET :offset";

        List<BranchStock> content = jdbc.query(dataSql, params, (rs, rowNum) -> mapBranchStock(rs, today));

        return new BranchStockPage(content, search.page(), search.size(), total, totalPages, summary);
    }

    private static String buildOrderByClause(SortField sortField, SortDirection direction) {
        String dir = direction == SortDirection.DESC ? "DESC" : "ASC";
        String nulls = direction == SortDirection.DESC ? "NULLS LAST" : "NULLS FIRST";

        return switch (sortField) {
            case SKU -> "ORDER BY lower(sku) " + dir + ", lower(name) ASC";
            case CATEGORY -> "ORDER BY lower(category) " + dir + ", lower(name) ASC";
            case CURRENT_STOCK -> "ORDER BY current_stock " + dir + " " + nulls + ", lower(name) ASC";
            case MINIMUM_STOCK -> "ORDER BY minimum_stock " + dir + " " + nulls + ", lower(name) ASC";
            case EXPIRATION_DATE -> "ORDER BY applicable_expiration " + dir + " " + nulls + ", lower(name) ASC";
            case STATUS -> "ORDER BY computed_status " + dir + ", lower(name) ASC";
            default -> "ORDER BY lower(name) " + dir + ", lower(sku) ASC";
        };
    }

    private InventoryBranchOption mapBranchOption(ResultSet rs, int rowNum) throws SQLException {
        return new InventoryBranchOption(
                rs.getObject("id", UUID.class),
                rs.getString("name"),
                rs.getString("time_zone"),
                rs.getBoolean("active"));
    }

    private BranchStock mapBranchStock(ResultSet rs, LocalDate today) throws SQLException {
        UUID productId = rs.getObject("product_id", UUID.class);
        String sku = rs.getString("sku");
        String name = rs.getString("name");
        String category = rs.getString("category");
        ProductType type = ProductType.valueOf(rs.getString("type"));
        String unitOfMeasure = rs.getString("unit_of_measure");
        boolean requiresBatch = rs.getBoolean("requires_batch");
        boolean requiresPrescription = rs.getBoolean("requires_prescription");
        boolean productActive = rs.getBoolean("product_active");

        boolean hasInventory = rs.getBoolean("has_inventory");
        BigDecimal currentStock = hasInventory ? rs.getBigDecimal("current_stock") : null;
        BigDecimal minimumStock = hasInventory ? rs.getBigDecimal("minimum_stock") : null;
        BigDecimal maximumStock = hasInventory ? rs.getBigDecimal("maximum_stock") : null;

        Date expDateSql = rs.getDate("applicable_expiration");
        LocalDate applicableExpiration = expDateSql != null ? expDateSql.toLocalDate() : null;

        long expiredBatchesCount = rs.getLong("expired_batch_count");
        long nearExpiryBatchesCount = rs.getLong("near_expiry_batch_count");

        return BranchStock.create(
                productId,
                sku,
                name,
                category,
                type,
                unitOfMeasure,
                requiresBatch,
                requiresPrescription,
                productActive,
                hasInventory,
                currentStock,
                minimumStock,
                maximumStock,
                applicableExpiration,
                today,
                expiredBatchesCount,
                nearExpiryBatchesCount);
    }

    @Override
    public BranchAlertsSummary queryAlertsSummary(UUID tenantId, UUID branchId, String branchName, LocalDate today) {
        LocalDate expiryLimit = today.plusDays(BranchStock.EXPIRATION_THRESHOLD_DAYS);

        MapSqlParameterSource params = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("branchId", branchId)
                .addValue("today", Date.valueOf(today))
                .addValue("expiryLimit", Date.valueOf(expiryLimit));

        String sql = BASE_STOCK_CTE + """
                SELECT
                    count(*) FILTER (WHERE stock_status = 'BAJO') AS low_count,
                    count(*) FILTER (WHERE stock_status = 'CRITICO') AS critical_count,
                    count(*) FILTER (WHERE stock_status = 'AGOTADO') AS out_of_stock_count,
                    (
                        SELECT count(*)
                        FROM product_batches pb
                        WHERE pb.tenant_id = :tenantId
                          AND pb.branch_id = :branchId
                          AND pb.status IN ('ACTIVO', 'VENCIDO')
                          AND pb.available_quantity > 0
                          AND pb.expiration_date IS NOT NULL
                          AND pb.expiration_date >= :today
                          AND pb.expiration_date <= :expiryLimit
                    ) AS near_expiry_batches_count,
                    (
                        SELECT count(*)
                        FROM product_batches pb
                        WHERE pb.tenant_id = :tenantId
                          AND pb.branch_id = :branchId
                          AND pb.status IN ('ACTIVO', 'VENCIDO')
                          AND pb.available_quantity > 0
                          AND pb.expiration_date IS NOT NULL
                          AND pb.expiration_date < :today
                    ) AS expired_batches_count
                FROM stock_rows
                """;

        return jdbc.queryForObject(sql, params, (rs, rowNum) -> {
            long low = rs.getLong("low_count");
            long critical = rs.getLong("critical_count");
            long outOfStock = rs.getLong("out_of_stock_count");
            long nearExpiry = rs.getLong("near_expiry_batches_count");
            long expired = rs.getLong("expired_batches_count");
            long stockAlerts = low + critical + outOfStock;
            long expAlerts = nearExpiry + expired;
            long total = stockAlerts + expAlerts;
            return new BranchAlertsSummary(
                    branchId,
                    branchName,
                    low,
                    critical,
                    outOfStock,
                    nearExpiry,
                    expired,
                    stockAlerts,
                    expAlerts,
                    total);
        });
    }

    @Override
    public List<BranchTenantInfo> findAllActiveBranches() {
        return jdbc.query("""
                SELECT tenant_id, id AS branch_id, time_zone
                FROM branches
                WHERE active = true
                ORDER BY tenant_id, id
                """,
                Map.of(),
                (rs, rowNum) -> new BranchTenantInfo(
                        rs.getObject("tenant_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getString("time_zone")));
    }

    @Override
    public List<ExpiredBatchCandidate> findExpiredActiveBatchesForUpdate(UUID tenantId, UUID branchId, LocalDate today) {
        return jdbc.query("""
                SELECT id, tenant_id, branch_id, product_id, batch_number, expiration_date, available_quantity
                FROM product_batches
                WHERE tenant_id = :tenantId
                  AND branch_id = :branchId
                  AND status = 'ACTIVO'
                  AND available_quantity > 0
                  AND expiration_date IS NOT NULL
                  AND expiration_date < :today
                ORDER BY product_id ASC, expiration_date ASC NULLS LAST, created_at ASC, id ASC
                FOR UPDATE
                """,
                Map.of(
                        "tenantId", tenantId,
                        "branchId", branchId,
                        "today", Date.valueOf(today)),
                (rs, rowNum) -> new ExpiredBatchCandidate(
                        rs.getObject("id", UUID.class),
                        rs.getObject("tenant_id", UUID.class),
                        rs.getObject("branch_id", UUID.class),
                        rs.getObject("product_id", UUID.class),
                        rs.getString("batch_number"),
                        rs.getDate("expiration_date").toLocalDate(),
                        rs.getBigDecimal("available_quantity")));
    }

    @Override
    public void markBatchesAsExpired(UUID tenantId, UUID branchId, List<UUID> batchIds) {
        if (batchIds == null || batchIds.isEmpty()) {
            return;
        }
        jdbc.update("""
                UPDATE product_batches
                SET status = 'VENCIDO',
                    updated_at = clock_timestamp()
                WHERE tenant_id = :tenantId
                  AND branch_id = :branchId
                  AND id IN (:batchIds)
                  AND status = 'ACTIVO'
                """,
                Map.of(
                        "tenantId", tenantId,
                        "branchId", branchId,
                        "batchIds", batchIds));
    }
}
