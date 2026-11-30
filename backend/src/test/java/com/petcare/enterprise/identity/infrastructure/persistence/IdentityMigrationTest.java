package com.petcare.enterprise.identity.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.petcare.enterprise.test.PostgreSqlIntegrationTest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class IdentityMigrationTest extends PostgreSqlIntegrationTest {

    private static final String SCHEMA = "hu005_identity_migration";

    @BeforeAll
    static void migrateEmptySchema() {
        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .schemas(SCHEMA, "public")
                .defaultSchema(SCHEMA)
                .createSchemas(true)
                .locations("classpath:db/migration")
                .load()
                .migrate();
    }

    @Test
    void appliesV1ThroughV8FromEmptySchema() throws SQLException {
        try (Connection connection = connection();
                Statement statement = connection.createStatement();
                ResultSet result = statement.executeQuery("""
                        SELECT version
                        FROM flyway_schema_history
                        WHERE success = true AND version IS NOT NULL
                        ORDER BY installed_rank
                        """)) {
            List<String> versions = new ArrayList<>();
            while (result.next()) {
                versions.add(result.getString(1));
            }
            assertThat(versions).containsExactly("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23", "24", "25", "26", "27", "28", "29", "30", "31");
        }
    }

    @Test
    void enforcesTenantEmailAndRoleUniquenessWhilePermissionsRemainGlobal() throws SQLException {
        UUID tenantA = insertTenant("identity-a");
        UUID tenantB = insertTenant("identity-b");
        insertUser(tenantA, "same@example.test");
        insertUser(tenantB, "same@example.test");
        assertThatThrownBy(() -> insertUser(tenantA, "same@example.test"))
                .isInstanceOf(SQLException.class);

        insertRole(tenantA, "ADMINISTRADOR");
        insertRole(tenantB, "ADMINISTRADOR");
        assertThatThrownBy(() -> insertRole(tenantA, "administrador"))
                .isInstanceOf(SQLException.class);

        insertPermission("DASHBOARD_VIEW");
        assertThatThrownBy(() -> insertPermission("DASHBOARD_VIEW"))
                .isInstanceOf(SQLException.class);
    }

    @Test
    void rejectsCrossTenantRoleAndBranchAssignments() throws SQLException {
        UUID tenantA = insertTenant("relations-a");
        UUID tenantB = insertTenant("relations-b");
        UUID userA = insertUser(tenantA, "a@example.test");
        UUID roleB = insertRole(tenantB, "ADMINISTRADOR");
        UUID branchB = insertBranch(tenantB);

        assertThatThrownBy(() -> executeUpdate("""
                INSERT INTO user_roles (tenant_id, user_id, role_id, assigned_at)
                VALUES ('%s', '%s', '%s', now())
                """.formatted(tenantA, userA, roleB))).isInstanceOf(SQLException.class);
        assertThatThrownBy(() -> executeUpdate("""
                INSERT INTO user_branches (tenant_id, user_id, branch_id, primary_branch, assigned_at)
                VALUES ('%s', '%s', '%s', true, now())
                """.formatted(tenantA, userA, branchB))).isInstanceOf(SQLException.class);
    }

    @Test
    void acceptsAuthenticationEventsWithAndWithoutResolvedIdentity() throws SQLException {
        UUID tenantId = insertTenant("events");
        UUID userId = insertUser(tenantId, "events@example.test");
        UUID resolved = insertEvent(tenantId, userId, "SUCCESS", "AUTHENTICATED");
        UUID unresolved = insertEvent(null, null, "FAILURE", "TENANT_NOT_FOUND");

        assertThat(count("authentication_events", resolved)).isOne();
        assertThat(count("authentication_events", unresolved)).isOne();
        assertThatThrownBy(() -> insertEvent(null, userId, "FAILURE", "BAD_PASSWORD"))
                .isInstanceOf(SQLException.class);
    }

    @Test
    void authenticationEventsRejectUpdateDeleteAndTruncate() throws SQLException {
        UUID eventId = insertEvent(null, null, "FAILURE", "TENANT_NOT_FOUND");

        assertThatThrownBy(() -> executeUpdate(
                "UPDATE authentication_events SET internal_reason = 'USER_NOT_FOUND' WHERE id = '" + eventId + "'"))
                .isInstanceOf(SQLException.class)
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> executeUpdate(
                "DELETE FROM authentication_events WHERE id = '" + eventId + "'"))
                .isInstanceOf(SQLException.class)
                .hasMessageContaining("append-only");
        assertThatThrownBy(() -> executeUpdate("TRUNCATE authentication_events"))
                .isInstanceOf(SQLException.class)
                .hasMessageContaining("append-only");
    }

    @Test
    void provisionsCatalogPermissionsToSystemRolesAccordingToV20() throws SQLException {
        UUID tenantId = insertTenant("catalog-perms");
        try (Connection connection = connection(); Statement statement = connection.createStatement()) {
            statement.execute("SELECT ensure_tenant_system_roles('%s')".formatted(tenantId));
        }

        assertThat(catalogPermissions(tenantId, "ADMINISTRADOR"))
                .containsExactly("PRODUCT_CREATE", "PRODUCT_READ", "PRODUCT_UPDATE");
        assertThat(catalogPermissions(tenantId, "ALMACEN"))
                .containsExactly("PRODUCT_CREATE", "PRODUCT_READ", "PRODUCT_UPDATE");
        assertThat(catalogPermissions(tenantId, "VETERINARIO"))
                .containsExactly("PRODUCT_READ");
        assertThat(catalogPermissions(tenantId, "RECEPCIONISTA"))
                .isEmpty();

        assertThat(catalogPermissions(tenantId, "VETERINARIO"))
                .doesNotContain("PRODUCT_CREATE", "PRODUCT_UPDATE");
        assertThat(catalogPermissions(tenantId, "RECEPCIONISTA"))
                .doesNotContain("PRODUCT_CREATE", "PRODUCT_UPDATE");
    }

    private static List<String> catalogPermissions(UUID tenantId, String roleName) throws SQLException {
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        SELECT p.code
                        FROM role_permissions rp
                        JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
                        JOIN permissions p ON p.id = rp.permission_id
                        WHERE rp.tenant_id = ? AND upper(r.name) = ? AND p.code LIKE 'PRODUCT_%'
                        ORDER BY p.code
                        """)) {
            statement.setObject(1, tenantId);
            statement.setString(2, roleName.toUpperCase());
            try (ResultSet result = statement.executeQuery()) {
                List<String> list = new ArrayList<>();
                while (result.next()) {
                    list.add(result.getString(1));
                }
                return list;
            }
        }
    }

    @Test
    void v22AssignsInventoryEntryToSystemRoles() throws SQLException {
        UUID tenantId = insertTenant("inv-entry-roles");
        try (Connection connection = connection(); Statement statement = connection.createStatement()) {
            statement.execute("SELECT ensure_tenant_system_roles('%s')".formatted(tenantId));
        }

        assertThat(inventoryPermissions(tenantId, "ADMINISTRADOR")).containsExactly("INVENTORY_ENTRY", "INVENTORY_READ");
        assertThat(inventoryPermissions(tenantId, "ALMACEN")).containsExactly("INVENTORY_ENTRY", "INVENTORY_READ");
        assertThat(inventoryPermissions(tenantId, "VETERINARIO")).containsExactly("INVENTORY_READ");
        assertThat(inventoryPermissions(tenantId, "RECEPCIONISTA")).isEmpty();
    }

    @Test
    void v21EnforcesTenantIntegrityBetweenBranchProductAndBatch() throws SQLException {
        UUID tenantA = insertTenant("v21-a");
        UUID tenantB = insertTenant("v21-b");
        UUID branchA = insertBranch(tenantA);
        UUID branchB = insertBranch(tenantB);
        UUID productA = insertProduct(tenantA, "SKU-V21-A");

        // Falla: sucursal B no pertenece a tenant A
        assertThatThrownBy(() -> executeUpdate("""
                INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock)
                VALUES ('%s', '%s', '%s', '%s', 10, 5)
                """.formatted(UUID.randomUUID(), tenantA, branchB, productA)))
                .isInstanceOf(SQLException.class);

        // Falla: producto A no pertenece a tenant B
        assertThatThrownBy(() -> executeUpdate("""
                INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock)
                VALUES ('%s', '%s', '%s', '%s', 10, 5)
                """.formatted(UUID.randomUUID(), tenantB, branchB, productA)))
                .isInstanceOf(SQLException.class);

        // Éxito: misma clínica (tenant A) para sucursal y producto
        UUID inventoryId = UUID.randomUUID();
        executeUpdate("""
                INSERT INTO branch_inventories (id, tenant_id, branch_id, product_id, current_stock, minimum_stock)
                VALUES ('%s', '%s', '%s', '%s', 10, 5)
                """.formatted(inventoryId, tenantA, branchA, productA));

        // Falla en lote: lote intenta registrarse bajo tenant B cuando producto/sucursal son de tenant A
        assertThatThrownBy(() -> executeUpdate("""
                INSERT INTO product_batches (
                    id, tenant_id, branch_id, product_id, batch_number,
                    entry_date, expiration_date, initial_quantity, available_quantity, status
                ) VALUES (
                    '%s', '%s', '%s', '%s', 'LOTE-ERR-01',
                    CURRENT_DATE, CURRENT_DATE + INTERVAL '180 days', 10, 10, 'ACTIVO'
                )
                """.formatted(UUID.randomUUID(), tenantB, branchA, productA)))
                .isInstanceOf(SQLException.class);
    }

    private static List<String> inventoryPermissions(UUID tenantId, String roleName) throws SQLException {
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        SELECT p.code
                        FROM role_permissions rp
                        JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
                        JOIN permissions p ON p.id = rp.permission_id
                        WHERE rp.tenant_id = ? AND upper(r.name) = ? AND p.code IN ('INVENTORY_READ', 'INVENTORY_ENTRY')
                        ORDER BY p.code
                        """)) {
            statement.setObject(1, tenantId);
            statement.setString(2, roleName.toUpperCase());
            try (ResultSet result = statement.executeQuery()) {
                List<String> list = new ArrayList<>();
                while (result.next()) {
                    list.add(result.getString(1));
                }
                return list;
            }
        }
    }

    private static UUID insertProduct(UUID tenantId, String sku) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO products (
                            id, tenant_id, sku, name, category, type, unit_of_measure,
                            requires_batch, requires_prescription, active, created_at, updated_at
                        ) VALUES (?, ?, ?, 'Producto Prueba', 'General', 'PRODUCTO', 'Unidad', true, false, true, now(), now())
                        """)) {
            statement.setObject(1, id);
            statement.setObject(2, tenantId);
            statement.setString(3, sku);
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertTenant(String prefix) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO tenants (id, name, slug, plan, status, created_at)
                        VALUES (?, 'Fictional Clinic', ?, 'STARTER', 'ACTIVO', ?)
                        """)) {
            statement.setObject(1, id);
            statement.setString(2, prefix + "-" + id.toString().substring(0, 8));
            statement.setObject(3, now());
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertBranch(UUID tenantId) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO branches (id, tenant_id, name, time_zone, active, created_at)
                        VALUES (?, ?, ?, 'America/Lima', true, ?)
                        """)) {
            statement.setObject(1, id);
            statement.setObject(2, tenantId);
            statement.setString(3, "Branch " + id.toString().substring(0, 8));
            statement.setObject(4, now());
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertUser(UUID tenantId, String email) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO users (
                            id, tenant_id, first_name, last_name, email,
                            password_hash, status, created_at
                        ) VALUES (?, ?, 'Alex', 'Fictional', ?, '$2a$12$fictionalhash', 'ACTIVO', ?)
                        """)) {
            statement.setObject(1, id);
            statement.setObject(2, tenantId);
            statement.setString(3, email);
            statement.setObject(4, now());
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertRole(UUID tenantId, String name) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO roles (id, tenant_id, name, system, created_at)
                        VALUES (?, ?, ?, true, ?)
                        """)) {
            statement.setObject(1, id);
            statement.setObject(2, tenantId);
            statement.setString(3, name);
            statement.setObject(4, now());
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertPermission(String code) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO permissions (id, code, description, module, created_at)
                        VALUES (?, ?, 'Fictional permission', 'IDENTITY', ?)
                        """)) {
            statement.setObject(1, id);
            statement.setString(2, code);
            statement.setObject(3, now());
            statement.executeUpdate();
        }
        return id;
    }

    private static UUID insertEvent(UUID tenantId, UUID userId, String result, String reason) throws SQLException {
        UUID id = UUID.randomUUID();
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement("""
                        INSERT INTO authentication_events (
                            id, tenant_id, user_id, event_type, result,
                            internal_reason, occurred_at, correlation_id
                        ) VALUES (?, ?, ?, 'LOGIN', ?, ?, ?, ?)
                        """)) {
            statement.setObject(1, id);
            statement.setObject(2, tenantId);
            statement.setObject(3, userId);
            statement.setString(4, result);
            statement.setString(5, reason);
            statement.setObject(6, now());
            statement.setObject(7, UUID.randomUUID());
            statement.executeUpdate();
        }
        return id;
    }

    private static int count(String table, UUID id) throws SQLException {
        try (Connection connection = connection();
                PreparedStatement statement = connection.prepareStatement(
                        "SELECT count(*) FROM " + table + " WHERE id = ?")) {
            statement.setObject(1, id);
            try (ResultSet result = statement.executeQuery()) {
                result.next();
                return result.getInt(1);
            }
        }
    }

    private static void executeUpdate(String sql) throws SQLException {
        try (Connection connection = connection(); Statement statement = connection.createStatement()) {
            statement.executeUpdate(sql);
        }
    }

    @Test
    void v23AddsPrescriptionDispensationAndColumns() throws SQLException {
        try (Connection connection = connection(); Statement statement = connection.createStatement()) {
            try (ResultSet rs = statement.executeQuery(
                    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = 'prescription_items' AND column_name IN ('product_id', 'dispense_quantity', 'specified_batch_id', 'dispensed', 'dispensed_at')")) {
                Set<String> cols = new HashSet<>();
                while (rs.next()) {
                    cols.add(rs.getString(1));
                }
                assertThat(cols).containsExactlyInAnyOrder("product_id", "dispense_quantity", "specified_batch_id", "dispensed", "dispensed_at");
            }

            try (ResultSet rs = statement.executeQuery(
                    "SELECT count(*) FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = 'prescription_item_dispensations'")) {
                rs.next();
                assertThat(rs.getInt(1)).isEqualTo(1);
            }
        }
    }

    private static Connection connection() throws SQLException {
        Connection connection = DriverManager.getConnection(
                POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
        try (Statement statement = connection.createStatement()) {
            statement.execute("SET search_path TO " + SCHEMA);
        }
        return connection;
    }

    private static OffsetDateTime now() {
        return OffsetDateTime.ofInstant(Instant.now(), ZoneOffset.UTC);
    }
}
