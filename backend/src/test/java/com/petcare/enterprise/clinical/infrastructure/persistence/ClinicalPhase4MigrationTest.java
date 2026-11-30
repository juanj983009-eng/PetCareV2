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
class ClinicalPhase4MigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withDatabaseName("petcare_mig4_test")
            .withUsername("petcare_mig4")
            .withPassword("local-test-only");

    @Test
    void upgradesFromV28ToV29PreservingDataEnforcingAppendOnlyHistoryAndAssigningTreatmentPermissions() throws SQLException {
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;");
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .target("28")
                .load()
                .migrate();

        UUID tenantId = UUID.randomUUID();
        UUID branchId = UUID.randomUUID();
        UUID userId = UUID.randomUUID();
        UUID ownerId = UUID.randomUUID();
        UUID patientId = UUID.randomUUID();
        UUID procId = UUID.randomUUID();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())")) {
                ps.setObject(1, tenantId);
                ps.setString(2, "Clinica V28");
                ps.setString(3, "v28-clinic");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())")) {
                ps.setObject(1, branchId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Sede Central");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())")) {
                ps.setObject(1, userId);
                ps.setObject(2, tenantId);
                ps.setString(3, "Dr.");
                ps.setString(4, "Vet");
                ps.setString(5, "vet-v28@test.local");
                ps.setString(6, "$2a$10$dummyhashvalue12345678901234567890123456");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Rios','999111222',true)")) {
                ps.setObject(1, ownerId);
                ps.setObject(2, tenantId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,sterilized,status,created_at) VALUES(?,?,?,'Rocky','CANINO','MACHO',false,'ACTIVO',now())")) {
                ps.setObject(1, patientId);
                ps.setObject(2, tenantId);
                ps.setObject(3, ownerId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_procedures(id,tenant_id,patient_id,branch_id,procedure_type,procedure_name,origin_type,status,recorded_by,updated_by) VALUES(?,?,?,?,'CURACION','Limpieza de herida','DIRECTA_CLINICA','REALIZADO',?,?)")) {
                ps.setObject(1, procId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, userId);
                ps.setObject(6, userId);
                ps.executeUpdate();
            }
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .load()
                .migrate();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement("SELECT COUNT(*) FROM patient_procedures WHERE id = ?")) {
                ps.setObject(1, procId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM permissions WHERE code LIKE 'TREATMENT_%'")) {
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(6);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id " +
                    "WHERE r.tenant_id = ? AND r.name = 'ADMINISTRADOR' AND p.code = 'TREATMENT_READ'")) {
                ps.setObject(1, tenantId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }

            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT COUNT(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id " +
                    "WHERE r.tenant_id = ? AND r.name = 'RECEPCIONISTA' AND p.code LIKE 'TREATMENT_%'")) {
                ps.setObject(1, tenantId);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(0);
                }
            }

            UUID trId = UUID.randomUUID();
            UUID fuId = UUID.randomUUID();
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_treatments(id,tenant_id,patient_id,branch_id,procedure_id,treatment_name,origin_type,status,recorded_by,updated_by) VALUES(?,?,?,?,?,'Terapia antibiótica','DIRECTA_CLINICA','ACTIVO',?,?)")) {
                ps.setObject(1, trId);
                ps.setObject(2, tenantId);
                ps.setObject(3, patientId);
                ps.setObject(4, branchId);
                ps.setObject(5, procId);
                ps.setObject(6, userId);
                ps.setObject(7, userId);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_treatment_follow_ups(id,tenant_id,treatment_id,evolution_status,clinical_observations,recorded_by) VALUES(?,?,?,'ESTABLE','Evolución favorable',?)")) {
                ps.setObject(1, fuId);
                ps.setObject(2, tenantId);
                ps.setObject(3, trId);
                ps.setObject(4, userId);
                ps.executeUpdate();
            }
            assertThatThrownBy(() -> {
                try (PreparedStatement ps = conn.prepareStatement(
                        "UPDATE patient_treatment_follow_ups SET clinical_observations = 'Alterado' WHERE id = ?")) {
                    ps.setObject(1, fuId);
                    ps.executeUpdate();
                }
            }).isInstanceOf(SQLException.class)
              .hasMessageContaining("append-only");
        }
    }
}
