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
class ClinicalPhase2MigrationTest {

    @Container
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:18-alpine")
            .withDatabaseName("petcare_mig2_test")
            .withUsername("petcare_mig2")
            .withPassword("local-test-only");

    @Test
    void upgradesFromV25ToV27PreservingDataAndAssigningPreventivePermissions() throws SQLException {
        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
             Statement stmt = conn.createStatement()) {
            stmt.execute("CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;");
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .target("25")
                .load()
                .migrate();

        UUID tenantA = UUID.randomUUID();
        UUID tenantB = UUID.randomUUID();
        UUID branchA = UUID.randomUUID();
        UUID userA = UUID.randomUUID();
        UUID ownerA = UUID.randomUUID();
        UUID patientA = UUID.randomUUID();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO tenants(id,name,slug,plan,status,created_at) VALUES(?,?,?,'STARTER','ACTIVO',now())")) {
                ps.setObject(1, tenantA);
                ps.setString(2, "Clinica V25 A");
                ps.setString(3, "v25-a");
                ps.executeUpdate();
                ps.setObject(1, tenantB);
                ps.setString(2, "Clinica V25 B");
                ps.setString(3, "v25-b");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO branches(id,tenant_id,name,time_zone,active,created_at) VALUES(?,?,?,'America/Lima',true,now())")) {
                ps.setObject(1, branchA);
                ps.setObject(2, tenantA);
                ps.setString(3, "Sede A");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO users(id,tenant_id,first_name,last_name,email,password_hash,status,created_at) VALUES(?,?,?,?,?,?,'ACTIVO',now())")) {
                ps.setObject(1, userA);
                ps.setObject(2, tenantA);
                ps.setString(3, "Vet");
                ps.setString(4, "A");
                ps.setString(5, "vet-a@test.local");
                ps.setString(6, "$2a$10$dummyhashvalue12345678901234567890123456");
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO owners(id,tenant_id,first_name,last_name,phone,active) VALUES(?,?,'Ana','Diaz','999111222',true)")) {
                ps.setObject(1, ownerA);
                ps.setObject(2, tenantA);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patients(id,tenant_id,owner_id,name,species,sex,status) VALUES(?,?,?,'Nala','CANINO','HEMBRA','ACTIVO')")) {
                ps.setObject(1, patientA);
                ps.setObject(2, tenantA);
                ps.setObject(3, ownerA);
                ps.executeUpdate();
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_allergies(id,tenant_id,patient_id,allergy_type,allergen,severity,status,recorded_by,updated_by) VALUES(?,?,?,'ALIMENTO','Soja','LEVE','ACTIVA',?,?)")) {
                ps.setObject(1, UUID.randomUUID());
                ps.setObject(2, tenantA);
                ps.setObject(3, patientA);
                ps.setObject(4, userA);
                ps.setObject(5, userA);
                ps.executeUpdate();
            }
        }

        Flyway.configure()
                .dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
                .locations("classpath:db/migration")
                .load()
                .migrate();

        try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())) {
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT count(*) FROM patient_allergies WHERE tenant_id = ? AND patient_id = ?")) {
                ps.setObject(1, tenantA);
                ps.setObject(2, patientA);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(1);
                }
            }
            try (PreparedStatement ps = conn.prepareStatement(
                    "SELECT count(*) FROM role_permissions rp JOIN roles r ON r.id = rp.role_id JOIN permissions p ON p.id = rp.permission_id WHERE r.tenant_id = ? AND upper(r.name) = 'VETERINARIO' AND p.code IN ('VACCINATION_CREATE','DEWORMING_CREATE')")) {
                ps.setObject(1, tenantA);
                try (ResultSet rs = ps.executeQuery()) {
                    assertThat(rs.next()).isTrue();
                    assertThat(rs.getInt(1)).isEqualTo(2);
                }
            }
            // Cross-tenant FK must fail
            try (PreparedStatement ps = conn.prepareStatement(
                    "INSERT INTO patient_vaccinations(id,tenant_id,patient_id,branch_id,recorded_by,updated_by,vaccine_name,administered_at,origin_type,status) VALUES(?,?,?,?,?,?,'Rabia',now(),'HISTORICO_EXTERNO','HISTORICA')")) {
                ps.setObject(1, UUID.randomUUID());
                ps.setObject(2, tenantB);
                ps.setObject(3, patientA);
                ps.setObject(4, branchA);
                ps.setObject(5, userA);
                ps.setObject(6, userA);
                assertThatThrownBy(ps::executeUpdate).isInstanceOf(SQLException.class);
            }
        }
    }
}
