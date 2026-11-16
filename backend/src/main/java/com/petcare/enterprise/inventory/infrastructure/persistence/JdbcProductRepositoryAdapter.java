package com.petcare.enterprise.inventory.infrastructure.persistence;

import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductPage;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.ProductSearch;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortDirection;
import com.petcare.enterprise.inventory.application.ProductCatalogUseCase.SortField;
import com.petcare.enterprise.inventory.application.ProductRepository;
import com.petcare.enterprise.inventory.domain.Product;
import com.petcare.enterprise.inventory.domain.ProductType;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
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
public class JdbcProductRepositoryAdapter implements ProductRepository {

    private final NamedParameterJdbcTemplate jdbc;

    public JdbcProductRepositoryAdapter(NamedParameterJdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public Product save(Product product) {
        MapSqlParameterSource parameters = new MapSqlParameterSource()
                .addValue("id", product.id())
                .addValue("tenantId", product.tenantId())
                .addValue("sku", product.sku())
                .addValue("name", product.name())
                .addValue("category", product.category())
                .addValue("type", product.type().name())
                .addValue("unitOfMeasure", product.unitOfMeasure())
                .addValue("requiresBatch", product.requiresBatch())
                .addValue("requiresPrescription", product.requiresPrescription())
                .addValue("active", product.active())
                .addValue("createdAt", Timestamp.from(product.createdAt()))
                .addValue("updatedAt", Timestamp.from(product.updatedAt()));

        jdbc.update("""
                INSERT INTO products (
                    id, tenant_id, sku, name, category, type, unit_of_measure,
                    requires_batch, requires_prescription, active, created_at, updated_at
                ) VALUES (
                    :id, :tenantId, :sku, :name, :category, :type, :unitOfMeasure,
                    :requiresBatch, :requiresPrescription, :active, :createdAt, :updatedAt
                )
                """, parameters);

        return product;
    }

    @Override
    public Product update(Product product) {
        MapSqlParameterSource parameters = new MapSqlParameterSource()
                .addValue("id", product.id())
                .addValue("tenantId", product.tenantId())
                .addValue("sku", product.sku())
                .addValue("name", product.name())
                .addValue("category", product.category())
                .addValue("type", product.type().name())
                .addValue("unitOfMeasure", product.unitOfMeasure())
                .addValue("requiresBatch", product.requiresBatch())
                .addValue("requiresPrescription", product.requiresPrescription())
                .addValue("active", product.active())
                .addValue("updatedAt", Timestamp.from(product.updatedAt()));

        jdbc.update("""
                UPDATE products SET
                    sku = :sku,
                    name = :name,
                    category = :category,
                    type = :type,
                    unit_of_measure = :unitOfMeasure,
                    requires_batch = :requiresBatch,
                    requires_prescription = :requiresPrescription,
                    active = :active,
                    updated_at = :updatedAt
                WHERE tenant_id = :tenantId AND id = :id
                """, parameters);

        return product;
    }

    @Override
    public Optional<Product> findById(UUID tenantId, UUID productId) {
        List<Product> results = jdbc.query("""
                SELECT id, tenant_id, sku, name, category, type, unit_of_measure,
                       requires_batch, requires_prescription, active, created_at, updated_at
                FROM products
                WHERE tenant_id = :tenantId AND id = :productId
                """,
                Map.of("tenantId", tenantId, "productId", productId),
                this::mapProduct);

        return results.stream().findFirst();
    }

    @Override
    public boolean existsBySkuExcluding(UUID tenantId, String sku, UUID excludedProductId) {
        if (excludedProductId == null) {
            Integer count = jdbc.queryForObject(
                    "SELECT count(*) FROM products WHERE tenant_id = :tenantId AND sku = :sku",
                    Map.of("tenantId", tenantId, "sku", sku),
                    Integer.class);
            return count != null && count > 0;
        }

        Integer count = jdbc.queryForObject("""
                SELECT count(*) FROM products
                WHERE tenant_id = :tenantId AND sku = :sku AND id <> :excludedId
                """,
                Map.of("tenantId", tenantId, "sku", sku, "excludedId", excludedProductId),
                Integer.class);
        return count != null && count > 0;
    }

    @Override
    public ProductPage search(UUID tenantId, ProductSearch query) {
        List<String> conditions = new ArrayList<>();
        long offset = (long) query.page() * query.size();
        MapSqlParameterSource parameters = new MapSqlParameterSource()
                .addValue("tenantId", tenantId)
                .addValue("limit", query.size())
                .addValue("offset", offset);

        conditions.add("tenant_id = :tenantId");

        if (query.query() != null && !query.query().isBlank()) {
            parameters.addValue("pattern", "%" + query.query().trim().toLowerCase(Locale.ROOT) + "%");
            conditions.add("(lower(sku) LIKE :pattern OR lower(name) LIKE :pattern OR lower(category) LIKE :pattern)");
        }

        if (query.category() != null && !query.category().isBlank()) {
            parameters.addValue("category", query.category().trim().toLowerCase(Locale.ROOT));
            conditions.add("lower(category) = :category");
        }

        if (query.type() != null) {
            parameters.addValue("type", query.type().name());
            conditions.add("type = :type");
        }

        if (query.active() != null) {
            parameters.addValue("active", query.active());
            conditions.add("active = :active");
        }

        String whereClause = String.join(" AND ", conditions);
        Long total = jdbc.queryForObject("SELECT count(*) FROM products WHERE " + whereClause, parameters, Long.class);
        long totalElements = total == null ? 0L : total;

        String orderCol = orderColumn(query.sortBy());
        String dir = query.direction() == SortDirection.DESC ? "DESC" : "ASC";

        List<Product> content = jdbc.query("""
                SELECT id, tenant_id, sku, name, category, type, unit_of_measure,
                       requires_batch, requires_prescription, active, created_at, updated_at
                FROM products
                WHERE %s
                ORDER BY %s %s, id ASC
                LIMIT :limit OFFSET :offset
                """.formatted(whereClause, orderCol, dir), parameters, this::mapProduct);

        int totalPages = totalElements == 0 ? 0 : (int) Math.ceil((double) totalElements / query.size());
        return new ProductPage(content, query.page(), query.size(), totalElements, totalPages);
    }

    private static String orderColumn(SortField sortField) {
        if (sortField == null) return "name";
        return switch (sortField) {
            case SKU -> "sku";
            case CATEGORY -> "category";
            case CREATED_AT -> "created_at";
            case NAME -> "name";
        };
    }

    private Product mapProduct(ResultSet rs, int rowNum) throws SQLException {
        return new Product(
                (UUID) rs.getObject("id"),
                (UUID) rs.getObject("tenant_id"),
                rs.getString("sku"),
                rs.getString("name"),
                rs.getString("category"),
                ProductType.valueOf(rs.getString("type")),
                rs.getString("unit_of_measure"),
                rs.getBoolean("requires_batch"),
                rs.getBoolean("requires_prescription"),
                rs.getBoolean("active"),
                rs.getTimestamp("created_at").toInstant(),
                rs.getTimestamp("updated_at").toInstant());
    }
}
