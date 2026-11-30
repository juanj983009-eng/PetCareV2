package com.petcare.enterprise.clinical.infrastructure.persistence;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.UUID;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers
class ClinicalPhase3MigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withDatabaseName("petcare_mig3_test")
            .withUsername("petcare_mig3")
            .withPassword("local-test-only");

    @Test
    void upgradesFromV27ToV28PreservingDataEnforcingAppendOnlyHistoryAndAssigningProcedurePermissions() throws SQLException {
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;");
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .target("27")
                .load()
                .migrate();

        UUID tenantId = UUID.randomUUID();
        UUID branchId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        UUID vacId = UUID.randomUUID();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())")) {
                ps.setObject(1, tenantId);
                ps.setString(2, "Clinica V27");
                ps.setString(3, "v27-clinic");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())")) {
                ps.setObject(1, branchId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Sede Principal");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())")) {
                ps.setObject(1, userId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Dra.");
                ps.setString(4, "Vet");
                ps.setString(5, "vet-v27@test.local");
                ps.setString(6, "$2a$10$dummyhashvalue12345678901234567890123456");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Luis','Mora','999888777',true)")) {
                ps.setObject(1, ownerId);
                ps.setObject(2, tenantId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,status) VALUES(?,?,?,'Luna','FELINO','HEMBRA','ACTIVO')")) {
                ps.setObject(1, patientId);
                ps.setObject(2, tenantId);
                ps.setObject(3, ownerId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,veterinarian_id,recorded_by,updated_by,vaccine_name,administered_at,origin_type,status) VALUES(?,?,?,?,?,?,?,'Triple Felina',now(),'DIRECTA_CLINICA','ADMINISTRADA')")) {
                ps.setObject(1, vacId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, userId);
                ps.setObject(6, userId);
                ps.setObject(7, userId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement("SELECT ensure_tenant_system_roles(?)")) {
                ps.setObject(1, tenantId);
                ps.execute();
            }
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .load()
                .migrate();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            // Existing V27 data preserved
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT count(*) FROM patient_vaccinations WHERE tenant_id = ? AND id = ?")) {
                ps.setObject(1, tenantId);
                ps.setObject(2, vacId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }

            // Procedure permissions assigned to VETERINARIO (7) and ADMINISTRADOR (PROCEDURE_READ)
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE r.tenant_id = ? AND upper(r.name) = 'VETERINARIO' AND p.code LIKE 'PROCEDURE_%'")) {
                ps.setObject(1, tenantId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(7);
                }
            }

            // Follow-up append-only trigger blocks UPDATE
            UUID procId = UUID.randomUUID();
            UUID followUpId = UUID.randomUUID();
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_procedures(id,tenant_id,patient_id,branch_id,procedure_type,procedure_name,recorded_by,updated_by,origin_type,status) VALUES(?,?,?,?,'CURACION','Curacion de herida',?,?,'DIRECTA_CLINICA','REALIZADO')")) {
                ps.setObject(1, procId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, userId);
                ps.setObject(6, userId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_procedure_follow_ups(id,tenant_id,procedure_id,follow_up_status,recovery_notes,recorded_by) VALUES(?,?,?,'EN_SEGUIMIENTO','Evolucion favorable',?)")) {
                ps.setObject(1, followUpId);
                ps.setObject(2, tenantId);
                ps.setObject(3, procId);
                ps.setObject(4, userId);
                ps.executeUpdate();
            }
            assertThatThrownBy(() -> {
                try (PreparedStatement ps = conn.prepareStatement(
                        "UPDATE patient_procedure_follow_ups SET recovery_notes = 'alterado' WHERE id = ?")) {
                    ps.setObject(1, followUpId);
                    ps.executeUpdate();
                }
            }).isInstanceOf(SQLException.class);
        }
    }
}
